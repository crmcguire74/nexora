import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Box,
  CheckCircle2,
  FileImage,
  FileText,
  Layers,
  Loader2,
  ScanLine,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { FloorLevel, MeasurementUnit } from '../../types/diagram';
import {
  buildLevelsFromScannedPayload,
  ScannedFloorPlanPayload,
} from '../../engine/floorLevels';
import {
  formatArea,
  getDimensionInputSuffix,
  inputValueToMeters,
  isUSUnit,
} from '../../engine/geometry';

interface UploadedPlanFile {
  id: string;
  file: File;
  name: string;
  mimeType: string;
  sizeBytes: number;
  previewUrl: string | null;
  levelHint: string;
}

interface FloorPlanScanModalProps {
  unit: MeasurementUnit;
  existingLevelCount: number;
  defaultWallHeight: number;
  onClose: () => void;
  onApplyScanned: (
    payload: ScannedFloorPlanPayload,
    mode: 'replace' | 'append',
    openIn3D: boolean
  ) => void;
}

const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
]);
const MAX_FILES = 6;
const MAX_FILE_BYTES = 12 * 1024 * 1024; // 12 MB per file
const MAX_IMAGE_DIMENSION = 2048;

function resolveFloorPlanMime(file: File): string {
  const raw = (file.type || '').trim().toLowerCase();
  if (raw === 'image/jpg') return 'image/jpeg';
  if (ALLOWED_MIME_TYPES.has(raw)) return raw;
  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith('.png')) return 'image/png';
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) return 'image/jpeg';
  if (lowerName.endsWith('.webp')) return 'image/webp';
  if (lowerName.endsWith('.pdf')) return 'application/pdf';
  return raw;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',').pop() || '' : result;
      if (!base64) {
        reject(new Error(`Unable to read "${file.name}"`));
      } else {
        resolve(base64);
      }
    };
    reader.onerror = () => reject(new Error(`Failed to read "${file.name}"`));
    reader.readAsDataURL(file);
  });
}

/**
 * Resize oversized raster floor plan images (e.g. >2048px or >2MB) into crisp,
 * compact payloads so uploads stay fast and never hit proxy size/timeout limits.
 */
async function prepareFileForScan(
  file: File,
  mimeType: string
): Promise<{ mimeType: string; dataBase64: string }> {
  if (!mimeType.startsWith('image/')) {
    return { mimeType, dataBase64: await readFileAsBase64(file) };
  }

  // Only compress if the image is large or high-res
  try {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image decode failed'));
        el.src = objectUrl;
      });

      const longest = Math.max(img.naturalWidth || 0, img.naturalHeight || 0);
      if (longest === 0 || (longest <= MAX_IMAGE_DIMENSION && file.size <= 1.8 * 1024 * 1024)) {
        return { mimeType, dataBase64: await readFileAsBase64(file) };
      }

      const scale = Math.min(1, MAX_IMAGE_DIMENSION / longest);
      const targetW = Math.max(1, Math.round(img.naturalWidth * scale));
      const targetH = Math.max(1, Math.round(img.naturalHeight * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        return { mimeType, dataBase64: await readFileAsBase64(file) };
      }
      // White background prevents transparent PNG line-art from turning black in JPEG
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(img, 0, 0, targetW, targetH);

      const outMime = 'image/jpeg';
      const dataUrl = canvas.toDataURL(outMime, 0.9);
      const base64 = dataUrl.includes(',') ? dataUrl.split(',').pop() || '' : dataUrl;
      if (base64) {
        return { mimeType: outMime, dataBase64: base64 };
      }
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    // Fallback to raw file base64 if canvas resize isn't possible
  }

  return { mimeType, dataBase64: await readFileAsBase64(file) };
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const LevelFootprintPreview: React.FC<{ level: FloorLevel }> = ({ level }) => {
  const bounds = useMemo(() => {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const w of level.walls) {
      minX = Math.min(minX, w.x1, w.x2);
      minY = Math.min(minY, w.y1, w.y2);
      maxX = Math.max(maxX, w.x1, w.x2);
      maxY = Math.max(maxY, w.y1, w.y2);
    }
    if (!Number.isFinite(minX)) {
      return { minX: 0, minY: 0, width: 10, height: 8 };
    }
    const pad = 0.8;
    return {
      minX: minX - pad,
      minY: minY - pad,
      width: Math.max(2, maxX - minX + pad * 2),
      height: Math.max(2, maxY - minY + pad * 2),
    };
  }, [level.walls]);

  return (
    <svg
      viewBox={`${bounds.minX} ${bounds.minY} ${bounds.width} ${bounds.height}`}
      className="w-full h-36 rounded-lg bg-slate-50 dark:bg-[#080D16] border border-slate-200/80 dark:border-slate-800"
      preserveAspectRatio="xMidYMid meet"
    >
      {level.rooms.map((r) => (
        <polygon
          key={r.id}
          points={r.polygon.map((p) => `${p.x},${p.y}`).join(' ')}
          fill="rgba(13, 148, 136, 0.12)"
          stroke="rgba(13, 148, 136, 0.25)"
          strokeWidth={0.05}
        />
      ))}
      {level.walls.map((w) => (
        <line
          key={w.id}
          x1={w.x1}
          y1={w.y1}
          x2={w.x2}
          y2={w.y2}
          stroke={w.kind === 'exterior' ? '#0F766E' : '#475569'}
          strokeWidth={Math.max(0.14, w.thickness)}
          strokeLinecap="square"
        />
      ))}
      {level.openings.map((op) => {
        const w = level.walls.find((item) => item.id === op.wallId);
        if (!w) return null;
        const cx = w.x1 + (w.x2 - w.x1) * op.offsetRatio;
        const cy = w.y1 + (w.y2 - w.y1) * op.offsetRatio;
        return (
          <circle
            key={op.id}
            cx={cx}
            cy={cy}
            r={0.18}
            fill={op.kind === 'window' ? '#0284C7' : '#F59E0B'}
          />
        );
      })}
      {level.rooms.map((r) => {
        if (r.polygon.length < 3) return null;
        const cx = r.polygon.reduce((s, p) => s + p.x, 0) / r.polygon.length;
        const cy = r.polygon.reduce((s, p) => s + p.y, 0) / r.polygon.length;
        return (
          <text
            key={`${r.id}_lbl`}
            x={cx}
            y={cy}
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize={Math.max(0.32, Math.min(0.65, bounds.width * 0.032))}
            fill="#0F172A"
            className="dark:fill-slate-200 font-semibold"
          >
            {r.name.slice(0, 14)}
          </text>
        );
      })}
    </svg>
  );
};

export const FloorPlanScanModal: React.FC<FloorPlanScanModalProps> = ({
  unit,
  existingLevelCount,
  defaultWallHeight,
  onClose,
  onApplyScanned,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const bodyScrollRef = useRef<HTMLDivElement>(null);
  const [uploads, setUploads] = useState<UploadedPlanFile[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [importMode, setImportMode] = useState<'replace' | 'append'>('replace');
  const [approxWidthInput, setApproxWidthInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [scanning, setScanning] = useState(false);
  const [scanStage, setScanStage] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [scannedPayload, setScannedPayload] = useState<ScannedFloorPlanPayload | null>(null);
  const [previewLevels, setPreviewLevels] = useState<FloorLevel[]>([]);

  // Revoke object URLs safely on unmount
  const uploadsRef = useRef(uploads);
  uploadsRef.current = uploads;
  useEffect(() => {
    return () => {
      for (const u of uploadsRef.current) {
        if (u.previewUrl) URL.revokeObjectURL(u.previewUrl);
      }
    };
  }, []);

  const addFiles = (fileList: FileList | File[]) => {
    setError(null);
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const next: UploadedPlanFile[] = [];
    for (const file of incoming) {
      if (uploads.length + next.length >= MAX_FILES) {
        setError(`You can upload up to ${MAX_FILES} floor plan files at once.`);
        break;
      }
      const mime = resolveFloorPlanMime(file);
      if (!ALLOWED_MIME_TYPES.has(mime)) {
        setError(
          `"${file.name}" is not a supported floor plan format. Please upload PNG, JPG, WEBP, or PDF files.`
        );
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        setError(`"${file.name}" exceeds the 12 MB per-file limit.`);
        continue;
      }
      const idx = uploads.length + next.length;
      const previewUrl = mime.startsWith('image/') ? URL.createObjectURL(file) : null;
      next.push({
        id: `up_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        file,
        name: file.name,
        mimeType: mime,
        sizeBytes: file.size,
        previewUrl,
        levelHint:
          incoming.length > 1 || uploads.length > 0 ? `Level ${idx + 1}` : '',
      });
    }

    if (next.length > 0) {
      setUploads((prev) => [...prev, ...next]);
      setScannedPayload(null);
      setPreviewLevels([]);
    }
  };

  const removeUpload = (id: string) => {
    setUploads((prev) => {
      const target = prev.find((u) => u.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((u) => u.id !== id);
    });
    setScannedPayload(null);
    setPreviewLevels([]);
  };

  const moveUpload = (id: string, delta: -1 | 1) => {
    setUploads((prev) => {
      const idx = prev.findIndex((u) => u.id === id);
      const nextIdx = idx + delta;
      if (idx === -1 || nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  };

  const handleScan = async () => {
    if (uploads.length === 0) {
      setError('Upload at least one floor plan image or PDF to scan.');
      return;
    }
    setScanning(true);
    setScanStage('Preparing floor plan file(s)...');
    setError(null);
    try {
      const encodedFiles = await Promise.all(
        uploads.map(async (u) => {
          const prepared = await prepareFileForScan(u.file, u.mimeType);
          return {
            name: u.name,
            mimeType: prepared.mimeType,
            dataBase64: prepared.dataBase64,
            levelHint: u.levelHint.trim() || undefined,
          };
        })
      );

      setScanStage('Analyzing walls, rooms, doors, windows, and building stories...');

      const parsedWidth = Number(approxWidthInput);
      const approxWidthMeters =
        approxWidthInput.trim() && Number.isFinite(parsedWidth) && parsedWidth > 0
          ? inputValueToMeters(parsedWidth, unit)
          : undefined;

      const resp = await fetch('/api/ai/scan-floorplan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          files: encodedFiles,
          preferredUnit: unit,
          approxWidthMeters,
          hints: notesInput.trim() || undefined,
        }),
      });

      const rawText = await resp.text();
      let data: (ScannedFloorPlanPayload & { error?: string }) | null = null;
      try {
        data = JSON.parse(rawText) as ScannedFloorPlanPayload & { error?: string };
      } catch {
        data = null;
      }

      if (!resp.ok) {
        const fallbackMsg =
          resp.status === 413
            ? 'The uploaded floor plan file is too large. Please try a smaller image or PDF.'
            : resp.status === 503
            ? 'The AI scanner is temporarily busy due to high demand. Please click "Scan & Digitize" to try again.'
            : resp.status === 504
            ? 'Scanning took too long and timed out. Try scanning one floor plan image at a time.'
            : `Scan request failed (HTTP ${resp.status}). Please try again.`;
        throw new Error(data?.error || fallbackMsg);
      }

      if (!data) {
        throw new Error('Received an unexpected empty response from the scanner. Please try again.');
      }

      const builtLevels = buildLevelsFromScannedPayload(data, defaultWallHeight);
      if (builtLevels.length === 0 || builtLevels.every((l) => l.walls.length === 0)) {
        const summaryHint = data.summary ? ` (${data.summary})` : '';
        throw new Error(
          `No architectural walls were detected in the uploaded file(s)${summaryHint}. Try a clearer top-down floor plan drawing or PDF.`
        );
      }

      setScannedPayload(data);
      setPreviewLevels(builtLevels);
      requestAnimationFrame(() => {
        bodyScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to scan floor plan');
    } finally {
      setScanning(false);
      setScanStage('');
    }
  };

  const handleApply = (openIn3D: boolean) => {
    if (!scannedPayload) return;
    // Propagate any edited level names from preview into payload before applying
    const mergedPayload: ScannedFloorPlanPayload = {
      ...scannedPayload,
      levels: scannedPayload.levels.map((lvl, idx) => ({
        ...lvl,
        name: previewLevels[idx]?.name ?? lvl.name,
      })),
    };
    onApplyScanned(mergedPayload, importMode, openIn3D);
    onClose();
  };

  const unitSuffix = getDimensionInputSuffix(unit);
  const widthPlaceholder = isUSUnit(unit) ? 'e.g. 42' : 'e.g. 13';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
      onMouseDown={() => {
        if (!scanning) onClose();
      }}
    >
      <div
        className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl bg-white dark:bg-[#0D1422] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden nx-menu-enter"
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Upload and Scan Floor Plan"
      >
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/70 flex items-center justify-center text-teal-700 dark:text-teal-400 shrink-0">
              <ScanLine className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white truncate">
                Upload &amp; Scan Floor Plan
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Convert single-level or multi-level floor plan images &amp; PDFs into editable 2D &amp; 3D designs
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={scanning}
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
            aria-label="Close scanner modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Pinned Error Banner (always visible without scrolling) */}
        {error && (
          <div
            role="alert"
            className="shrink-0 mx-5 mt-3.5 flex items-start gap-2.5 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/80 text-xs text-rose-700 dark:text-rose-200"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
            <span className="flex-1 leading-relaxed">{error}</span>
            {uploads.length > 0 && !scanning && !scannedPayload && (
              <button
                type="button"
                onClick={() => void handleScan()}
                className="shrink-0 px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-semibold transition-colors"
              >
                Retry
              </button>
            )}
            <button
              type="button"
              onClick={() => setError(null)}
              className="shrink-0 p-0.5 rounded text-rose-500 hover:text-rose-700 dark:hover:text-rose-200"
              aria-label="Dismiss error"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Body */}
        <div ref={bodyScrollRef} className="flex-1 overflow-y-auto p-5 space-y-5">
          {!scannedPayload ? (
            <>
              {/* Drop Zone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  if (e.dataTransfer.files?.length) {
                    addFiles(e.dataTransfer.files);
                  }
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`rounded-xl border-2 border-dashed p-6 text-center cursor-pointer transition-colors ${
                  dragActive
                    ? 'border-teal-500 bg-teal-50/70 dark:bg-teal-950/35'
                    : 'border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-[#080D16] hover:border-teal-500/70'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,application/pdf"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.length) {
                      addFiles(e.target.files);
                      e.target.value = '';
                    }
                  }}
                />
                <div className="mx-auto w-11 h-11 rounded-xl bg-white dark:bg-[#111928] border border-slate-200 dark:border-slate-700 flex items-center justify-center text-teal-700 dark:text-teal-400 shadow-xs mb-3">
                  <Upload className="w-5 h-5" />
                </div>
                <div className="text-xs font-semibold text-slate-900 dark:text-white">
                  Drop floor plan image(s) or PDF here, or click to browse
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 max-w-lg mx-auto leading-relaxed">
                  Supports PNG, JPG, WEBP, or PDF (up to {MAX_FILES} files, 12 MB each). Upload a single sheet showing one or multiple levels, or upload one file per story.
                </p>
              </div>

              {/* Uploaded Files List */}
              {uploads.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Files to Scan ({uploads.length}/{MAX_FILES}) — Ordered Bottom to Top
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        uploads.forEach((u) => {
                          if (u.previewUrl) URL.revokeObjectURL(u.previewUrl);
                        });
                        setUploads([]);
                      }}
                      className="text-[11px] text-slate-500 hover:text-rose-600 dark:hover:text-rose-400"
                    >
                      Clear all
                    </button>
                  </div>
                  <div className="space-y-2">
                    {uploads.map((item, idx) => (
                      <div
                        key={item.id}
                        className="flex items-center gap-3 p-2.5 rounded-xl bg-slate-50 dark:bg-[#080D16] border border-slate-200/80 dark:border-slate-800"
                      >
                        <div className="w-12 h-12 rounded-lg bg-white dark:bg-[#111928] border border-slate-200 dark:border-slate-700 overflow-hidden flex items-center justify-center shrink-0">
                          {item.previewUrl ? (
                            <img
                              src={item.previewUrl}
                              alt={item.name}
                              className="w-full h-full object-cover"
                            />
                          ) : item.mimeType === 'application/pdf' ? (
                            <FileText className="w-5 h-5 text-rose-500" />
                          ) : (
                            <FileImage className="w-5 h-5 text-teal-600" />
                          )}
                        </div>

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                              {item.name}
                            </span>
                            <span className="text-[10px] font-mono text-slate-400 shrink-0">
                              {formatBytes(item.sizeBytes)}
                            </span>
                          </div>
                          <input
                            type="text"
                            value={item.levelHint}
                            onChange={(e) =>
                              setUploads((prev) =>
                                prev.map((u) =>
                                  u.id === item.id
                                    ? { ...u, levelHint: e.target.value }
                                    : u
                                )
                              )
                            }
                            placeholder="Optional level label hint (e.g. Ground Floor, Level 2, or Both Floors)"
                            className="w-full px-2 py-1 text-[11px] rounded-md bg-white dark:bg-[#0D1422] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 focus:border-teal-500 focus:outline-none"
                          />
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {uploads.length > 1 && (
                            <>
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => moveUpload(item.id, -1)}
                                className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-30"
                                title="Move earlier (lower level)"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === uploads.length - 1}
                                onClick={() => moveUpload(item.id, 1)}
                                className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-30"
                                title="Move later (upper level)"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => removeUpload(item.id)}
                            className="p-1.5 rounded text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                            title="Remove file"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Scan Options */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div className="space-y-1.5">
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Import Target
                  </span>
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#080D16] border border-slate-200/80 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => setImportMode('replace')}
                      className={`py-1.5 px-2 text-[11px] font-semibold rounded-md transition-colors ${
                        importMode === 'replace'
                          ? 'bg-white dark:bg-[#141F32] text-teal-800 dark:text-teal-300 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Replace Plan
                    </button>
                    <button
                      type="button"
                      onClick={() => setImportMode('append')}
                      className={`py-1.5 px-2 text-[11px] font-semibold rounded-md transition-colors ${
                        importMode === 'append'
                          ? 'bg-white dark:bg-[#141F32] text-teal-800 dark:text-teal-300 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Append Level(s)
                    </button>
                  </div>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    {importMode === 'append'
                      ? `Adds scanned level(s) above your current ${existingLevelCount} level(s).`
                      : 'Replaces current floor plan geometry (undoable with ⌘Z).'}
                  </p>
                </div>

                <label className="block space-y-1.5">
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Approx. Exterior Width ({unitSuffix}, optional)
                  </span>
                  <input
                    type="number"
                    min={1}
                    step="any"
                    value={approxWidthInput}
                    onChange={(e) => setApproxWidthInput(e.target.value)}
                    placeholder={widthPlaceholder}
                    className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
                  />
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    Leave blank to auto-read dimensions printed on the blueprint.
                  </p>
                </label>
              </div>

              <label className="block space-y-1.5">
                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Additional Hints (optional)
                </span>
                <input
                  type="text"
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                  placeholder="e.g. Two-story home: left side is First Floor, right side is Second Floor"
                  className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-[#080D16] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
                />
              </label>
            </>
          ) : (
            /* Scan Review Preview */
            <div className="space-y-4">
              <div className="flex items-start gap-3 p-3.5 rounded-xl bg-teal-50/80 dark:bg-teal-950/35 border border-teal-200/80 dark:border-teal-800/70">
                <CheckCircle2 className="w-4.5 h-4.5 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-teal-950 dark:text-teal-100">
                    Scan Complete — {previewLevels.length}{' '}
                    {previewLevels.length === 1 ? 'Level' : 'Levels'} Digitized
                    {scannedPayload.title ? ` · ${scannedPayload.title}` : ''}
                  </div>
                  {scannedPayload.summary && (
                    <p className="text-[11px] text-teal-800/85 dark:text-teal-300/85 mt-0.5 leading-relaxed">
                      {scannedPayload.summary}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setScannedPayload(null);
                    setPreviewLevels([]);
                  }}
                  className="text-[11px] font-medium text-teal-800 dark:text-teal-300 hover:underline shrink-0"
                >
                  Re-scan
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {previewLevels.map((lvl, idx) => {
                  const totalArea = lvl.rooms.reduce((s, r) => s + r.areaSqM, 0);
                  return (
                    <div
                      key={lvl.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A101C] p-3 space-y-2.5"
                    >
                      <div className="flex items-center gap-2">
                        <span className="inline-flex items-center justify-center w-5 h-5 rounded bg-teal-700 text-white text-[10px] font-mono font-bold shrink-0">
                          L{idx + 1}
                        </span>
                        <input
                          type="text"
                          value={lvl.name}
                          onChange={(e) =>
                            setPreviewLevels((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, name: e.target.value } : item
                              )
                            )
                          }
                          className="flex-1 min-w-0 px-2 py-0.5 text-xs font-semibold rounded bg-slate-50 dark:bg-[#0D1422] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:border-teal-500 focus:outline-none"
                        />
                      </div>

                      <LevelFootprintPreview level={lvl} />

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                        <span>{lvl.walls.length} walls</span>
                        <span>{lvl.rooms.length} rooms</span>
                        <span>{lvl.openings.length} doors/win</span>
                        <span>{lvl.furniture.length} fixtures</span>
                        {totalArea > 0 && (
                          <span className="text-teal-700 dark:text-teal-400 font-semibold">
                            {formatArea(totalArea, unit)}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-3.5 bg-slate-50/90 dark:bg-[#080D16] border-t border-slate-200 dark:border-slate-800">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {scanning
              ? scanStage || 'Analyzing walls, rooms, doors, windows, and building stories...'
              : scannedPayload
              ? 'All scanned walls, rooms, and fixtures remain 100% editable in 2D & 3D.'
              : 'Tip: Higher-resolution top-down plans yield the cleanest room loops.'}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={scanning}
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-[#141F32] disabled:opacity-40"
            >
              Cancel
            </button>

            {!scannedPayload ? (
              <button
                type="button"
                disabled={scanning || uploads.length === 0}
                onClick={() => void handleScan()}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-600 text-white text-xs font-semibold transition-colors disabled:opacity-50"
              >
                {scanning ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Scanning Plan...</span>
                  </>
                ) : (
                  <>
                    <ScanLine className="w-3.5 h-3.5" />
                    <span>Scan &amp; Digitize</span>
                  </>
                )}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => handleApply(false)}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-teal-600/50 dark:border-teal-500/50 bg-white dark:bg-[#111928] text-teal-800 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/50 text-xs font-semibold transition-colors"
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>Apply in 2D</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleApply(true)}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-600 text-white text-xs font-semibold transition-colors"
                >
                  <Box className="w-3.5 h-3.5" />
                  <span>
                    Apply &amp; View {previewLevels.length > 1 ? 'All Levels in 3D' : 'in 3D'}
                  </span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
