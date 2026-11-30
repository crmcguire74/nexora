import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveServerPort(): number {
  const portFlagIdx = process.argv.indexOf('--port');
  if (portFlagIdx !== -1 && process.argv[portFlagIdx + 1]) {
    const cliPort = Number(process.argv[portFlagIdx + 1]);
    if (Number.isFinite(cliPort) && cliPort > 0) return cliPort;
  }
  if (process.env.NODE_ENV === 'production') {
    const prodPort = Number(process.env.PORT);
    if (Number.isFinite(prodPort) && prodPort > 0) return prodPort;
    return 3000;
  }
  const devPort = Number(process.env.DEFAULT_APP_PORT) || 3000;
  return devPort;
}

const PORT = resolveServerPort();

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function extractApiErrorInfo(err: unknown): { status: number; message: string; retryable: boolean } {
  const rawMessage = err instanceof Error ? err.message : String(err || 'AI request failed');
  let status =
    typeof (err as { status?: unknown })?.status === 'number'
      ? (err as { status: number }).status
      : 500;
  let cleanMessage = rawMessage;

  // Unwrap nested JSON error payloads returned by @google/genai SDK
  try {
    const jsonStart = rawMessage.indexOf('{');
    if (jsonStart !== -1) {
      const parsed = JSON.parse(rawMessage.slice(jsonStart)) as {
        error?: { code?: number; message?: string; status?: string };
      };
      if (parsed?.error?.code && Number.isFinite(parsed.error.code)) {
        status = parsed.error.code;
      }
      if (parsed?.error?.message) {
        cleanMessage = parsed.error.message;
      }
    }
  } catch {
    // keep rawMessage
  }

  const lower = `${rawMessage} ${cleanMessage}`.toLowerCase();
  const isOverloaded =
    status === 503 ||
    status === 504 ||
    status === 500 ||
    status === 429 ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('deadline_exceeded') ||
    lower.includes('econnreset') ||
    lower.includes('fetch failed');

  if (status === 403 || lower.includes('permission_denied') || lower.includes('api_key_invalid')) {
    cleanMessage =
      'Gemini API authentication failed. Please verify the API key in Settings > Secrets.';
  } else if (status === 429 || lower.includes('resource_exhausted')) {
    cleanMessage =
      'The AI service is currently rate-limited. Please wait a moment and try again.';
  } else if (status === 503 || lower.includes('high demand') || lower.includes('unavailable')) {
    cleanMessage =
      'The AI scanner is temporarily busy due to high demand. Please click "Scan & Digitize" to try again.';
  }

  return { status: status >= 400 && status < 600 ? status : 500, message: cleanMessage, retryable: isOverloaded };
}

function parseModelJsonResponse<T = unknown>(rawText: string | undefined): T {
  const trimmed = (rawText ?? '').trim();
  if (!trimmed) {
    throw new Error('The AI model returned an empty response. Please try scanning again.');
  }
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(unfenced) as T;
}

async function generateContentWithRetry(
  ai: GoogleGenAI,
  request: Parameters<GoogleGenAI['models']['generateContent']>[0],
  options?: { fallbackModel?: string; maxRetriesPerModel?: number }
) {
  const modelsToTry = [request.model];
  if (options?.fallbackModel && options.fallbackModel !== request.model) {
    modelsToTry.push(options.fallbackModel);
  }
  const maxRetries = options?.maxRetriesPerModel ?? 2;
  let lastError: unknown;

  for (let mIdx = 0; mIdx < modelsToTry.length; mIdx++) {
    const modelName = modelsToTry[mIdx];
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const nextConfig = request.config ? { ...request.config } : undefined;
        // gemini-3.1-flash-lite uses minimal/default thinking and should not receive gemini-4-specific levels if unsupported
        if (modelName === 'gemini-3.1-flash-lite' && nextConfig && 'thinkingConfig' in nextConfig) {
          delete (nextConfig as Record<string, unknown>).thinkingConfig;
        }
        return await ai.models.generateContent({
          ...request,
          model: modelName,
          config: nextConfig,
        });
      } catch (err) {
        lastError = err;
        const info = extractApiErrorInfo(err);
        console.warn(
          `Gemini call failed (model=${modelName}, attempt=${attempt + 1}/${maxRetries + 1}, status=${info.status}): ${info.message}`
        );
        if (!info.retryable) {
          throw err;
        }
        if (attempt < maxRetries) {
          const delayMs = 800 * Math.pow(2, attempt) + Math.floor(Math.random() * 250);
          await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
      }
    }
  }

  throw lastError;
}

async function startServer() {
  const app = express();
  const defaultJsonParser = express.json({ limit: '4mb' });
  app.use((req, res, next) => {
    if (req.path === '/api/ai/scan-floorplan') return next();
    return defaultJsonParser(req, res, next);
  });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', aiAvailable: Boolean(process.env.GEMINI_API_KEY) });
  });

  app.post('/api/ai/generate', async (req, res) => {
    try {
      const { prompt, diagramType } = req.body as {
        prompt?: string;
        diagramType?: string;
      };

      if (!prompt || typeof prompt !== 'string' || prompt.trim().length < 3) {
        return res.status(400).json({ error: 'Please provide a clear description of the diagram to generate.' });
      }

      const ai = getAiClient();
      const targetType = diagramType || 'flowchart';

      if (targetType === 'sequence') {
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Create a realistic, well-structured software sequence diagram for the following request:\n"${prompt.trim()}"`,
          config: {
            systemInstruction:
              'You are a senior software architect creating clean, realistic sequence diagrams. Generate 3 to 7 participants with concise names and appropriate participant types (user, browser, mobile, web-ui, api, microservice, auth, cache, database, queue, external). Generate 5 to 14 ordered messages with clear labels, accurate types (sync, async, return, self, event), optional HTTP/protocol tags, and optional endpoint paths. Include 0 to 2 logical combined fragments (alt, opt, loop, par) only when genuinely helpful.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                participants: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      name: { type: Type.STRING },
                      role: { type: Type.STRING },
                      subtitle: { type: Type.STRING },
                    },
                    required: ['id', 'name', 'role'],
                  },
                },
                messages: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      fromId: { type: Type.STRING },
                      toId: { type: Type.STRING },
                      label: { type: Type.STRING },
                      type: { type: Type.STRING },
                      protocol: { type: Type.STRING },
                      endpoint: { type: Type.STRING },
                    },
                    required: ['fromId', 'toId', 'label', 'type'],
                  },
                },
                fragments: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      kind: { type: Type.STRING },
                      guard: { type: Type.STRING },
                      startIndex: { type: Type.INTEGER },
                      endIndex: { type: Type.INTEGER },
                    },
                    required: ['kind', 'guard', 'startIndex', 'endIndex'],
                  },
                },
              },
              required: ['title', 'participants', 'messages'],
            },
          },
        });

        const parsed = JSON.parse((response.text ?? '{}').trim());
        return res.json({ diagramType: 'sequence', data: parsed });
      }

      const typeGuidance: Record<string, string> = {
        flowchart:
          'Use node types from: start, process, decision, io, document, database, subprocess, delay, end. Always include a start and end node, and label decision branches clearly (e.g. Yes / No).',
        architecture:
          'Use node types from: arch-user, arch-browser, arch-mobile, arch-cdn, arch-webapp, arch-gateway, arch-api, arch-service, arch-function, arch-auth, arch-db, arch-cache, arch-queue, arch-storage, arch-external, arch-container. Include 1 or 2 logical containers (e.g. Cloud VPC) if helpful, and specify protocols (HTTPS, REST, gRPC, SQL, Event) on connections.',
        network:
          'Use node types from: net-internet, net-firewall, net-router, net-switch, net-server, net-workstation, net-ap, net-subnet. Label connections with protocols or VLANs.',
        erd:
          'Use node type "erd-entity" for all entities. Put comma-separated fields in description (e.g. "PK id: uuid, email: string, FK org_id: uuid"). Label relationships with cardinality like "1:N", "1:1", or "N:M".',
        orgchart:
          'Use node types "org-exec", "org-manager", "org-member", "org-team". Put role title in subtitle.',
        journey:
          'Use node types "journey-stage", "journey-action", "journey-touchpoint", "journey-pain", "journey-opportunity".',
      };

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Generate a structured ${targetType} diagram for:\n"${prompt.trim()}"`,
        config: {
          systemInstruction: `You are a principal visual systems designer. Generate a clean, presentation-ready ${targetType} diagram with 4 to 12 nodes and logical directed connections. ${typeGuidance[targetType] || typeGuidance.flowchart} Keep labels crisp (2 to 5 words).`,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              nodes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    type: { type: Type.STRING },
                    label: { type: Type.STRING },
                    subtitle: { type: Type.STRING },
                    description: { type: Type.STRING },
                    technology: { type: Type.STRING },
                    parentId: { type: Type.STRING },
                  },
                  required: ['id', 'type', 'label'],
                },
              },
              connections: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    fromId: { type: Type.STRING },
                    toId: { type: Type.STRING },
                    label: { type: Type.STRING },
                    protocol: { type: Type.STRING },
                    style: { type: Type.STRING },
                  },
                  required: ['fromId', 'toId'],
                },
              },
            },
            required: ['title', 'nodes', 'connections'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      return res.json({ diagramType: targetType, data: parsed });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to generate diagram';
      console.error('AI generation error:', err);
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/ai/analyze', async (req, res) => {
    try {
      const { document } = req.body as { document?: unknown };
      if (!document) {
        return res.status(400).json({ error: 'Diagram document payload is required.' });
      }

      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Analyze this diagram document and provide a clear architectural summary, potential gaps or missing steps, and actionable improvement suggestions.\n\nDocument JSON:\n${JSON.stringify(document).slice(0, 18000)}`,
        config: {
          systemInstruction:
            'You are a pragmatic systems architect reviewing a visual diagram. Be concise, concrete, and structured. Clearly label technical observations as suggestions.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
              risksAndGaps: { type: Type.ARRAY, items: { type: Type.STRING } },
              suggestions: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['summary', 'strengths', 'risksAndGaps', 'suggestions'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      return res.json(parsed);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to analyze diagram';
      console.error('AI analysis error:', err);
      res.status(500).json({ error: message });
    }
  });

  const ALLOWED_FLOORPLAN_MIME_TYPES = new Set([
    'image/png',
    'image/jpeg',
    'image/webp',
    'application/pdf',
  ]);
  const MAX_SCAN_FILES = 6;
  const MAX_FILE_BASE64_CHARS = 16 * 1024 * 1024; // ~12MB decoded per file

  app.post(
    '/api/ai/scan-floorplan',
    express.json({ limit: '25mb' }),
    async (req, res) => {
      try {
        const { files, preferredUnit, approxWidthMeters, hints } = req.body as {
          files?: Array<{
            name?: string;
            mimeType?: string;
            dataBase64?: string;
            levelHint?: string;
          }>;
          preferredUnit?: string;
          approxWidthMeters?: number;
          hints?: string;
        };

        if (!Array.isArray(files) || files.length === 0) {
          return res
            .status(400)
            .json({ error: 'Please upload at least one floor plan image or PDF file.' });
        }
        if (files.length > MAX_SCAN_FILES) {
          return res.status(400).json({
            error: `You can scan up to ${MAX_SCAN_FILES} floor plan files at once.`,
          });
        }

        const mediaParts: Array<{ inlineData: { mimeType: string; data: string } }> = [];
        const fileManifest: string[] = [];

        for (let i = 0; i < files.length; i++) {
          const f = files[i];
          const mimeType = typeof f?.mimeType === 'string' ? f.mimeType.trim().toLowerCase() : '';
          if (!ALLOWED_FLOORPLAN_MIME_TYPES.has(mimeType)) {
            return res.status(400).json({
              error: `Unsupported file type "${mimeType || 'unknown'}". Upload PNG, JPG, WEBP, or PDF floor plans.`,
            });
          }

          const rawData = typeof f?.dataBase64 === 'string' ? f.dataBase64.trim() : '';
          if (!rawData || rawData.length > MAX_FILE_BASE64_CHARS) {
            return res.status(400).json({
              error: `File #${i + 1} is empty or exceeds the 12 MB per-file limit.`,
            });
          }

          // Strip optional data URI prefix if present and validate base64 characters
          const cleanBase64 = rawData.includes(',') ? rawData.split(',').pop() || '' : rawData;
          if (!cleanBase64 || !/^[A-Za-z0-9+/=\s]+$/.test(cleanBase64)) {
            return res.status(400).json({
              error: `File #${i + 1} contains invalid base64 payload data.`,
            });
          }

          const safeName =
            typeof f?.name === 'string' ? f.name.replace(/[^\w.\-\s()]/g, '').slice(0, 80) : `plan_${i + 1}`;
          const safeHint =
            typeof f?.levelHint === 'string' ? f.levelHint.trim().slice(0, 80) : '';
          fileManifest.push(
            `File ${i + 1}: "${safeName}" (${mimeType})${safeHint ? ` — user label hint: "${safeHint}"` : ''}`
          );
          mediaParts.push({
            inlineData: {
              mimeType,
              data: cleanBase64,
            },
          });
        }

        const safeApproxWidth =
          typeof approxWidthMeters === 'number' &&
          Number.isFinite(approxWidthMeters) &&
          approxWidthMeters >= 2 &&
          approxWidthMeters <= 120
            ? approxWidthMeters
            : null;
        const safeHints = typeof hints === 'string' ? hints.trim().slice(0, 400) : '';
        const safeUnit =
          typeof preferredUnit === 'string' &&
          ['ft-in', 'ft', 'm', 'cm', 'mm'].includes(preferredUnit)
            ? preferredUnit
            : 'ft-in';

        const ai = getAiClient();
        const promptLines = [
          'Digitize the uploaded architectural floor plan(s) into COMPLETE, detailed 2D/3D vector geometry in meters — including ALL exterior walls AND ALL interior partition walls, closets, bathrooms, hallways, stair enclosures, doors, windows, room labels, and visible fixtures.',
          `Uploaded files (${files.length}):`,
          ...fileManifest,
          safeApproxWidth
            ? `User scale hint: total exterior footprint width is approximately ${safeApproxWidth.toFixed(1)} meters.`
            : 'Read printed room dimensions (e.g., 16\'3" x 23\'9", 12\'3" x 17\'1", 17\'8" x 46\'9") or scale bars directly from the drawing and convert accurately to meters (1 ft = 0.3048 m).',
          safeHints ? `Additional user notes: ${safeHints}` : '',
          `Preferred display unit context: ${safeUnit}.`,
          'CRITICAL COMPLETENESS RULES (DO NOT SIMPLIFY):',
          '- NEVER output only an empty outer perimeter rectangle! Trace EVERY visible interior partition wall (`kind: "interior"`) separating every bedroom, bathroom, ensuite, powder room, kitchen, living/dining/family area, utility room, laundry, mudroom, storage room, walk-in closet (WIC), foyer, balcony, terrace, and stairwell.',
          '- Every enclosed room shown in the drawing MUST have its own closed loop of walls (exterior + interior) sharing exact vertex coordinates so planar room detection detects every single room separately.',
          '- When an interior wall meets an exterior wall or another interior wall at a T-junction, make sure its endpoint coordinate lies EXACTLY on the intersecting wall line (zero gap!).',
          'IMPORTANT MULTI-LEVEL RULES:',
          '- If a single image or PDF shows multiple stories side-by-side or on separate pages (e.g., "LOWER", "MAIN", "SECOND", "THIRD"), extract EACH story as its own entry in `levels`, ordered from lowest story (`order: 0`) to highest story.',
          '- Align all levels to the SAME building footprint origin (starting near x=1.0, y=1.0 in meters) so upper stories stack accurately above lower stories in 3D.',
          'IMPORTANT GEOMETRY RULES:',
          '- Express ALL coordinates (`x1, y1, x2, y2`, `centerX, centerY`, `x, y`, `width`, `depth`) in METERS with top-left origin (x increases right, y increases downward).',
          '- Use `kind: "exterior"` (thickness ~0.24) for outer perimeter walls and `kind: "interior"` (thickness ~0.14) for inner partitions.',
          '- Attach every door and window to the 0-based `wallIndex` of the wall it belongs to in that level, with `offsetRatio` between 0.1 and 0.9.',
          '- For `rooms`, list EVERY labeled room/space on that level with its exact name (e.g. "Primary Bedroom", "Ensuite", "Walk-in Closet", "Kitchen", "Recreation", "Utilities", "Bath", "Terrace"), `roomType`, `floorMaterial` (one of: hardwood, walnut, parquet, carpet, tile, terrazzo, concrete, marble, stone, slate), and an interior point (`centerX, centerY`) strictly inside that room.',
          '- For `furniture`, include all clearly visible architectural fixtures & furniture (`stairs`, `spiral-stairs`, `elevator`, `kitchen-counter`, `kitchen-island`, `stove`, `fridge`, `dining-table`, `sofa`, `sectional-sofa`, `armchair`, `coffee-table`, `tv-console`, `king-bed`, `bed`, `twin-bed`, `wardrobe`, `bathtub`, `shower`, `toilet`, `vanity`, `washer-dryer`, `desk`, `conference-table`, `car-sedan`, `fireplace`).',
        ].filter(Boolean);

        const response = await generateContentWithRetry(
          ai,
          {
            model: 'gemini-4-hydrogen',
            contents: {
              parts: [
                ...mediaParts,
                {
                  text: promptLines.join('\n'),
                },
              ],
            },
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              systemInstruction:
                'You are a precision architectural CAD digitizer. Analyze floor plan drawings, blueprints, sketches, or multi-page architectural PDFs and output COMPLETE, closed-polygon wall graphs (both exterior AND every interior partition wall), snapped door/window openings, every labeled room, and visible architectural fixtures in meters. Never omit interior walls or simplify a floor into an empty outer box.',
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  summary: { type: Type.STRING },
                  detectedUnit: {
                    type: Type.STRING,
                    enum: ['ft-in', 'ft', 'm', 'cm', 'mm'],
                  },
                  levels: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        name: { type: Type.STRING },
                        order: { type: Type.INTEGER },
                        wallHeight: { type: Type.NUMBER },
                        walls: {
                          type: Type.ARRAY,
                          items: {
                            type: Type.OBJECT,
                            properties: {
                              x1: { type: Type.NUMBER },
                              y1: { type: Type.NUMBER },
                              x2: { type: Type.NUMBER },
                              y2: { type: Type.NUMBER },
                              kind: {
                                type: Type.STRING,
                                enum: ['exterior', 'interior'],
                              },
                              thickness: { type: Type.NUMBER },
                            },
                            required: ['x1', 'y1', 'x2', 'y2', 'kind'],
                          },
                        },
                        openings: {
                          type: Type.ARRAY,
                          items: {
                            type: Type.OBJECT,
                            properties: {
                              wallIndex: { type: Type.INTEGER },
                              kind: {
                                type: Type.STRING,
                                enum: ['door', 'double-door', 'sliding-door', 'window'],
                              },
                              offsetRatio: { type: Type.NUMBER },
                              width: { type: Type.NUMBER },
                              swing: {
                                type: Type.STRING,
                                enum: ['left', 'right'],
                              },
                              swingInward: { type: Type.BOOLEAN },
                            },
                            required: ['wallIndex', 'kind', 'offsetRatio', 'width'],
                          },
                        },
                        rooms: {
                          type: Type.ARRAY,
                          items: {
                            type: Type.OBJECT,
                            properties: {
                              name: { type: Type.STRING },
                              roomType: { type: Type.STRING },
                              floorMaterial: {
                                type: Type.STRING,
                                enum: [
                                  'hardwood',
                                  'walnut',
                                  'parquet',
                                  'carpet',
                                  'tile',
                                  'terrazzo',
                                  'concrete',
                                  'marble',
                                  'stone',
                                  'slate',
                                ],
                              },
                              centerX: { type: Type.NUMBER },
                              centerY: { type: Type.NUMBER },
                            },
                            required: ['name', 'centerX', 'centerY'],
                          },
                        },
                        furniture: {
                          type: Type.ARRAY,
                          items: {
                            type: Type.OBJECT,
                            properties: {
                              type: { type: Type.STRING },
                              label: { type: Type.STRING },
                              x: { type: Type.NUMBER },
                              y: { type: Type.NUMBER },
                              width: { type: Type.NUMBER },
                              depth: { type: Type.NUMBER },
                              rotation: { type: Type.NUMBER },
                            },
                            required: ['type', 'x', 'y'],
                          },
                        },
                      },
                      required: ['name', 'order', 'walls', 'openings', 'rooms', 'furniture'],
                    },
                  },
                },
                required: ['title', 'levels'],
              },
            },
          },
          { maxRetriesPerModel: 4 }
        );

        const parsed = parseModelJsonResponse(response.text);
        return res.json(parsed);
      } catch (err: unknown) {
        const info = extractApiErrorInfo(err);
        console.error('Floor plan scan error:', err);
        res.status(info.status).json({ error: info.message });
      }
    }
  );

  // Ensure API errors (such as body-parser 413 PayloadTooLargeError or invalid JSON) always return JSON
  app.use(
    '/api',
    (
      err: { status?: number; type?: string; message?: string },
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (!err) return next();
      if (err.type === 'entity.too.large' || err.status === 413) {
        return res.status(413).json({
          error:
            'The uploaded floor plan payload is too large. Please upload fewer or smaller files (under 12 MB each).',
        });
      }
      const status = typeof err.status === 'number' && err.status >= 400 ? err.status : 500;
      return res.status(status).json({
        error: err.message || 'An unexpected server error occurred while processing the request.',
      });
    }
  );

  const httpServer = http.createServer(app);
  let viteServer: { close: () => Promise<void> } | null = null;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const disableClientWsPlugin = {
      name: 'nexora-disable-hmr-client-ws',
      enforce: 'post' as const,
      transform(code: string, id: string) {
        if (id.includes('vite/dist/client/client.mjs')) {
          return code
            .replace(
              /transport\.connect\s*\(\s*createHMRHandler\s*\(\s*handleMessage\s*\)\s*\)\s*;?/,
              '/* WebSocket disabled when DISABLE_HMR=true */'
            )
            .replace(
              /else\s+throw\s+new\s+SendBeforeConnectError\s*\(\s*["']send was called before connect["']\s*\)\s*;?/,
              'else return;'
            )
            .replace(
              /else\s+throw\s+new\s+SendBeforeConnectError\s*\(\s*["']invoke was called before connect["']\s*\)\s*;?/,
              'else return;'
            );
        }
        return null;
      },
    };
    const vite = await createViteServer({
      plugins: disableHmr ? [disableClientWsPlugin] : [],
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: disableHmr ? false : true,
        ws: disableHmr ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    viteServer = vite;
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Nexora server running on http://0.0.0.0:${PORT}`);
  });

  const shutdown = async () => {
    try {
      if (viteServer) {
        await viteServer.close();
      }
    } catch {
      // ignore close errors during shutdown
    }
    httpServer.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 1500).unref();
  };

  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start Nexora server:', err);
  process.exit(1);
});
