import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Check,
  Circle,
  Columns2,
  Copy,
  DoorOpen,
  Eraser,
  Hexagon,
  Layers,
  Magnet,
  MousePointer2,
  Paintbrush,
  PenTool,
  Plus,
  Ruler,
  Save,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  CustomFloorPart,
  CustomFloorShape2D,
  FloorComponentTemplate,
  FloorFurniture,
  FloorOpening,
  MeasurementUnit,
  SurfaceTextureId,
} from '../../types/diagram';
import { CUSTOM_FLOOR_BLUEPRINTS } from '../../engine/customFloorComponents';
import {
  ASSET_COLOR_SWATCHES,
  SURFACE_TEXTURES,
} from '../../engine/floor3dMaterials';
import {
  formatLength,
  getDimensionInputSuffix,
  inputValueToMeters,
  metersToInputValue,
} from '../../engine/geometry';
import { SurfaceMaterialPicker } from '../editor/SurfaceMaterialPicker';
import {
  InteractiveAsset3DPreview,
  InteractiveOpening3DPreview,
} from '../editor/Asset3DPreview';

export interface CustomFloorComponentModalProps {
  mode: 'create' | 'edit-component' | 'edit-placed';
  initialTemplate?: FloorComponentTemplate;
  existingComponentId?: string;
  unit: MeasurementUnit;
  darkMode: boolean;
  canPlaceOnPlan?: boolean;
  onClose: () => void;
  onSaveComponent: (
    template: FloorComponentTemplate,
    existingId?: string,
    placeImmediately?: boolean
  ) => void;
  onApplyToPlaced?: (template: FloorComponentTemplate) => void;
}

type DrawTool = 'select' | 'freehand' | 'polygon' | 'rect' | 'circle';

const CATEGORIES_FURNITURE = [
  'Bedroom',
  'Living Room',
  'Kitchen & Dining',
  'Bathroom',
  'Office & Studio',
  'Storage & Shelving',
  'Outdoor & Garage',
  'Custom',
];

const CATEGORIES_OPENING = [
  'Windows',
  'Doors',
  'Patio & Exterior',
  'Custom Openings',
];

const SHAPE_2D_OPTIONS: Array<{ id: CustomFloorShape2D; label: string }> = [
  { id: 'custom', label: 'Drawn' },
  { id: 'rect', label: 'Rect' },
  { id: 'rounded', label: 'Round' },
  { id: 'circle', label: 'Oval' },
  { id: 'l-shape', label: 'L-Shape' },
];

const OPENING_KINDS: Array<{ id: FloorOpening['kind']; label: string }> = [
  { id: 'window', label: 'Window' },
  { id: 'door', label: 'Single Door' },
  { id: 'double-door', label: 'Double Door' },
  { id: 'sliding-door', label: 'Sliding Door' },
];

const EXTRUDE_PRESETS: Array<{ id: string; label: string; ry: number; rh: number }> = [
  { id: 'full', label: 'Full (0–100%)', ry: 0, rh: 1 },
  { id: 'base', label: 'Body (0–85%)', ry: 0, rh: 0.85 },
  { id: 'top', label: 'Top (85–100%)', ry: 0.85, rh: 0.15 },
  { id: 'legs', label: 'Base/Legs (0–25%)', ry: 0, rh: 0.25 },
];

function cloneTemplate(tpl: FloorComponentTemplate): FloorComponentTemplate {
  return {
    ...tpl,
    parts: tpl.parts
      ? tpl.parts.map((p) => ({
          ...p,
          points: p.points ? p.points.map((pt) => ({ ...pt })) : undefined,
        }))
      : undefined,
  };
}

function makePartId(): string {
  return `pt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

// Ramer-Douglas-Peucker simplification for crisp freehand 3D extrusions
function simplifyPoints(
  pts: Array<{ x: number; z: number }>,
  epsilon: number
): Array<{ x: number; z: number }> {
  if (pts.length <= 3) return pts;
  const first = pts[0];
  const last = pts[pts.length - 1];
  let maxDist = 0;
  let maxIdx = 0;

  const dx = last.x - first.x;
  const dz = last.z - first.z;
  const lenSq = dx * dx + dz * dz;

  for (let i = 1; i < pts.length - 1; i++) {
    let dist: number;
    if (lenSq < 1e-8) {
      dist = Math.hypot(pts[i].x - first.x, pts[i].z - first.z);
    } else {
      const t = Math.max(
        0,
        Math.min(1, ((pts[i].x - first.x) * dx + (pts[i].z - first.z) * dz) / lenSq)
      );
      const px = first.x + t * dx;
      const pz = first.z + t * dz;
      dist = Math.hypot(pts[i].x - px, pts[i].z - pz);
    }
    if (dist > maxDist) {
      maxDist = dist;
      maxIdx = i;
    }
  }

  if (maxDist > epsilon) {
    const left = simplifyPoints(pts.slice(0, maxIdx + 1), epsilon);
    const right = simplifyPoints(pts.slice(maxIdx), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

// Closed-loop Chaikin subdivision for smooth organic curves
function smoothClosedPolygon(
  pts: Array<{ x: number; z: number }>,
  maxVerts = 36
): Array<{ x: number; z: number }> {
  if (pts.length < 3 || pts.length * 2 > maxVerts) return pts;
  const out: Array<{ x: number; z: number }> = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    out.push({
      x: Number((a.x * 0.75 + b.x * 0.25).toFixed(3)),
      z: Number((a.z * 0.75 + b.z * 0.25).toFixed(3)),
    });
    out.push({
      x: Number((a.x * 0.25 + b.x * 0.75).toFixed(3)),
      z: Number((a.z * 0.25 + b.z * 0.75).toFixed(3)),
    });
  }
  return out;
}

function clampNorm(v: number): number {
  return Math.max(-0.5, Math.min(0.5, Number(v.toFixed(3))));
}

function computePointsBounds(pts: Array<{ x: number; z: number }>) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const pt of pts) {
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.z < minZ) minZ = pt.z;
    if (pt.z > maxZ) maxZ = pt.z;
  }
  return {
    minX,
    maxX,
    minZ,
    maxZ,
    w: Math.max(0.05, maxX - minX),
    d: Math.max(0.05, maxZ - minZ),
  };
}

export const CustomFloorComponentModal: React.FC<CustomFloorComponentModalProps> = ({
  mode,
  initialTemplate,
  existingComponentId,
  unit,
  darkMode,
  canPlaceOnPlan = false,
  onClose,
  onSaveComponent,
  onApplyToPlaced,
}) => {
  const defaultBlueprint = useMemo(
    () =>
      CUSTOM_FLOOR_BLUEPRINTS.find((b) => b.id === 'bp-dresser-6') ??
      CUSTOM_FLOOR_BLUEPRINTS[0],
    []
  );

  const [tpl, setTpl] = useState<FloorComponentTemplate>(() =>
    initialTemplate ? cloneTemplate(initialTemplate) : defaultBlueprint.create()
  );
  const [previewMode, setPreviewMode] = useState<'split' | '2d' | '3d'>('split');
  const [activeTab, setActiveTab] = useState<'specs' | 'material' | 'parts'>('specs');
  const [selectedPartId, setSelectedPartId] = useState<string | null>(
    () => initialTemplate?.parts?.[0]?.id ?? defaultBlueprint.create().parts?.[0]?.id ?? null
  );
  const [showBlueprints, setShowBlueprints] = useState<boolean>(mode === 'create');

  // Interactive 2D Drawing Board state
  const [drawTool, setDrawTool] = useState<DrawTool>('select');
  const [snapGrid, setSnapGrid] = useState<boolean>(true);
  const [drawLayerBand, setDrawLayerBand] = useState<{ ry: number; rh: number }>({
    ry: 0,
    rh: 1,
  });
  const [polyDraft, setPolyDraft] = useState<Array<{ x: number; z: number }>>([]);
  const [cursorNorm, setCursorNorm] = useState<{ x: number; z: number } | null>(null);
  const [freehandDraft, setFreehandDraft] = useState<Array<{ x: number; z: number }>>([]);
  const [dragShapeDraft, setDragShapeDraft] = useState<{
    start: { x: number; z: number };
    end: { x: number; z: number };
    tool: 'rect' | 'circle';
  } | null>(null);
  const [draggingHandle, setDraggingHandle] = useState<
    | { kind: 'vertex'; partId: string; index: number }
    | {
        kind: 'move-part';
        partId: string;
        startNorm: { x: number; z: number };
        origRx: number;
        origRz: number;
      }
    | null
  >(null);

  const svgDrawRef = useRef<SVGSVGElement | null>(null);

  const unitSuffix = getDimensionInputSuffix(unit);
  const dimStep = unit === 'mm' ? 25 : unit === 'cm' ? 2 : 0.1;

  const isOpening = tpl.kind === 'opening';
  const parts = tpl.parts ?? [];
  const selectedPart = useMemo(
    () => parts.find((p) => p.id === selectedPartId) ?? parts[0] ?? null,
    [parts, selectedPartId]
  );

  // Keyboard shortcuts for polygon drawing (Enter closes, Esc cancels)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (polyDraft.length > 0) {
          e.stopPropagation();
          setPolyDraft([]);
        }
      } else if (e.key === 'Enter' && polyDraft.length >= 3) {
        e.preventDefault();
        commitPolygonPart(polyDraft, 'Custom Polygon');
        setPolyDraft([]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [polyDraft, drawLayerBand, tpl.parts]);

  // Convert template to live FloorFurniture object for 3D preview
  const previewFurniture: FloorFurniture = useMemo(
    () => ({
      id: 'studio-preview',
      type: 'custom-furniture',
      label: tpl.label || 'Custom Object',
      x: 0,
      y: 0,
      width: Math.max(0.2, tpl.width),
      depth: Math.max(0.2, tpl.depth),
      height: Math.max(0.05, tpl.height),
      elevation: tpl.elevation ?? 0,
      rotation: 0,
      color: tpl.color,
      texture: tpl.texture,
      layerId: 'studio-preview',
      customShape2d: tpl.shape2d ?? 'rect',
      customParts: tpl.parts,
    }),
    [tpl]
  );

  const switchKind = (nextKind: 'furniture' | 'opening') => {
    if (nextKind === tpl.kind) return;
    const starter =
      nextKind === 'furniture'
        ? defaultBlueprint
        : CUSTOM_FLOOR_BLUEPRINTS.find((bp) => bp.kind === 'opening');
    if (starter) {
      const next = starter.create();
      setTpl(next);
      setSelectedPartId(next.parts?.[0]?.id ?? null);
      setPolyDraft([]);
      setFreehandDraft([]);
      setDrawTool('select');
      if (nextKind === 'opening' && activeTab === 'parts') {
        setActiveTab('specs');
      }
    }
  };

  const applyBlueprint = (bpId: string) => {
    const bp = CUSTOM_FLOOR_BLUEPRINTS.find((b) => b.id === bpId);
    if (!bp) return;
    const next = bp.create();
    setTpl(next);
    setSelectedPartId(next.parts?.[0]?.id ?? null);
    setPolyDraft([]);
    setFreehandDraft([]);
    if (bpId === 'bp-draw-blank') {
      setDrawTool('freehand');
      setPreviewMode('split');
    } else {
      setDrawTool('select');
    }
  };

  const startBlankDrawing = (tool: DrawTool = 'freehand') => {
    setTpl((prev) => ({
      ...prev,
      shape2d: 'custom',
      parts: [],
    }));
    setSelectedPartId(null);
    setPolyDraft([]);
    setFreehandDraft([]);
    setDrawTool(tool);
  };

  const updateTpl = (patch: Partial<FloorComponentTemplate>) => {
    setTpl((prev) => ({ ...prev, ...patch }));
  };

  const updatePart = (partId: string, patch: Partial<CustomFloorPart>) => {
    setTpl((prev) => ({
      ...prev,
      parts: (prev.parts ?? []).map((p) =>
        p.id === partId ? { ...p, ...patch } : p
      ),
    }));
  };

  const commitPolygonPart = (
    rawPts: Array<{ x: number; z: number }>,
    namePrefix = 'Drawn Shape'
  ) => {
    if (rawPts.length < 3) return;
    const bounds = computePointsBounds(rawPts);
    if (bounds.w < 0.03 && bounds.d < 0.03) return;
    const id = makePartId();
    const newPart: CustomFloorPart = {
      id,
      name: `${namePrefix} ${(tpl.parts?.length ?? 0) + 1}`,
      shape: 'polygon',
      rx: 0,
      ry: drawLayerBand.ry,
      rz: 0,
      rw: Number(bounds.w.toFixed(3)),
      rh: drawLayerBand.rh,
      rd: Number(bounds.d.toFixed(3)),
      bevel: true,
      points: rawPts.map((pt) => ({
        x: clampNorm(pt.x),
        z: clampNorm(pt.z),
      })),
    };
    setTpl((prev) => ({
      ...prev,
      shape2d: prev.parts && prev.parts.length === 0 ? 'custom' : prev.shape2d ?? 'custom',
      parts: [...(prev.parts ?? []), newPart],
    }));
    setSelectedPartId(id);
    setActiveTab('parts');
  };

  const addPart = (shape: Exclude<CustomFloorPart['shape'], 'polygon'>) => {
    const id = makePartId();
    const newPart: CustomFloorPart = {
      id,
      name:
        shape === 'cylinder'
          ? `Cylinder ${parts.length + 1}`
          : shape === 'sphere'
          ? `Sphere ${parts.length + 1}`
          : `Block ${parts.length + 1}`,
      shape,
      rx: 0,
      ry: drawLayerBand.ry,
      rz: 0,
      rw: 0.35,
      rh: Math.min(0.4, drawLayerBand.rh),
      rd: 0.35,
    };
    setTpl((prev) => ({
      ...prev,
      parts: [...(prev.parts ?? []), newPart],
    }));
    setSelectedPartId(id);
  };

  const duplicatePart = (part: CustomFloorPart) => {
    const id = makePartId();
    const copy: CustomFloorPart = {
      ...part,
      id,
      name: `${part.name} Copy`,
      rx: Math.max(-0.45, Math.min(0.45, Number((part.rx + 0.06).toFixed(2)))),
      points: part.points ? part.points.map((pt) => ({ ...pt })) : undefined,
    };
    setTpl((prev) => ({
      ...prev,
      parts: [...(prev.parts ?? []), copy],
    }));
    setSelectedPartId(id);
  };

  const deletePart = (partId: string) => {
    const nextParts = parts.filter((p) => p.id !== partId);
    setTpl((prev) => ({ ...prev, parts: nextParts }));
    if (selectedPartId === partId) {
      setSelectedPartId(nextParts[0]?.id ?? null);
    }
  };

  const filteredBlueprints = useMemo(
    () => CUSTOM_FLOOR_BLUEPRINTS.filter((bp) => bp.kind === tpl.kind),
    [tpl.kind]
  );

  const canSave = isOpening || parts.length > 0;

  // ============================================================================
  // 2D Blueprint Coordinate Helpers & Interactive Drawing Handlers
  // ============================================================================
  const getDrawMetrics = (tall: boolean) => {
    const viewW = 360;
    const viewH = tall ? 340 : 210;
    const padX = 56;
    const padY = 38;
    const availW = viewW - padX * 2;
    const availH = viewH - padY * 2;
    const scale = Math.min(
      availW / Math.max(0.2, tpl.width),
      availH / Math.max(0.2, tpl.depth)
    );
    const drawW = Math.max(40, tpl.width * scale);
    const drawH = Math.max(40, tpl.depth * scale);
    const cx = viewW / 2 + 8;
    const cy = viewH / 2 + 4;
    return { viewW, viewH, drawW, drawH, cx, cy };
  };

  const clientToNorm = (
    e: React.PointerEvent<SVGSVGElement>,
    metrics: ReturnType<typeof getDrawMetrics>,
    applySnap = snapGrid
  ): { x: number; z: number } => {
    const svg = svgDrawRef.current;
    if (!svg) return { x: 0, z: 0 };
    const rect = svg.getBoundingClientRect();
    const svgX = ((e.clientX - rect.left) / rect.width) * metrics.viewW;
    const svgY = ((e.clientY - rect.top) / rect.height) * metrics.viewH;
    let nx = (svgX - metrics.cx) / metrics.drawW;
    let nz = (svgY - metrics.cy) / metrics.drawH;
    if (applySnap) {
      nx = Math.round(nx * 20) / 20;
      nz = Math.round(nz * 20) / 20;
    }
    return { x: clampNorm(nx), z: clampNorm(nz) };
  };

  // ============================================================================
  // Live Interactive 2D Blueprint Plan & Drawing Canvas
  // ============================================================================
  const render2DBlueprint = (tall: boolean) => {
    const gridStroke = darkMode ? '#1E293B' : '#E2E8F0';
    const dimColor = darkMode ? '#94A3B8' : '#475569';
    const accentColor = '#0D9488';

    if (isOpening) {
      const viewW = 360;
      const viewH = tall ? 340 : 195;
      const opKind = tpl.openingKind ?? 'window';
      const opPx = Math.min(viewW * 0.56, Math.max(84, tpl.width * 74));
      const halfW = opPx / 2;
      const cx = viewW / 2;
      const cy = viewH / 2 - (opKind === 'window' ? 0 : 18);
      const wallT = 16;
      const swingDir = tpl.swingInward !== false ? 1 : -1;
      const frameColor = tpl.color || (opKind === 'window' ? '#0284C7' : '#B98A5D');
      const cols = Math.max(1, Math.min(6, tpl.mullionsX ?? 1));

      return (
        <svg viewBox={`0 0 ${viewW} ${viewH}`} className="w-full h-full select-none">
          <defs>
            <pattern id="studio-grid-op" width="20" height="20" patternUnits="userSpaceOnUse">
              <path d="M 20 0 L 0 0 0 20" fill="none" stroke={gridStroke} strokeWidth="0.7" />
            </pattern>
          </defs>
          <rect width={viewW} height={viewH} fill="url(#studio-grid-op)" />

          <rect
            x={24}
            y={cy - wallT / 2}
            width={cx - halfW - 24}
            height={wallT}
            fill={darkMode ? '#334155' : '#475569'}
          />
          <rect
            x={cx + halfW}
            y={cy - wallT / 2}
            width={viewW - 24 - (cx + halfW)}
            height={wallT}
            fill={darkMode ? '#334155' : '#475569'}
          />

          <g transform={`translate(${cx}, ${cy})`}>
            {opKind === 'window' ? (
              <g>
                <rect
                  x={-halfW}
                  y={-6}
                  width={opPx}
                  height={12}
                  fill={darkMode ? '#0C4A6E' : '#E0F2FE'}
                  stroke={frameColor === '#F8FAFC' ? '#0284C7' : frameColor}
                  strokeWidth={2}
                />
                <line x1={-halfW} y1={0} x2={halfW} y2={0} stroke="#0284C7" strokeWidth={1.1} />
                {cols > 1 &&
                  Array.from({ length: cols - 1 }, (_, i) => {
                    const mx = -halfW + (opPx * (i + 1)) / cols;
                    return (
                      <line
                        key={i}
                        x1={mx}
                        y1={-6}
                        x2={mx}
                        y2={6}
                        stroke={frameColor === '#F8FAFC' ? '#0284C7' : frameColor}
                        strokeWidth={2}
                      />
                    );
                  })}
              </g>
            ) : opKind === 'sliding-door' ? (
              <g>
                <line x1={-halfW} y1={-4} x2={6} y2={-4} stroke={frameColor} strokeWidth={3.5} />
                <line x1={-6} y1={4} x2={halfW} y2={4} stroke="#0284C7" strokeWidth={3.5} />
                <line x1={-halfW} y1={-8} x2={-halfW} y2={8} stroke={dimColor} strokeWidth={2} />
                <line x1={halfW} y1={-8} x2={halfW} y2={8} stroke={dimColor} strokeWidth={2} />
              </g>
            ) : opKind === 'double-door' ? (
              <g>
                <line x1={-halfW} y1={0} x2={-halfW} y2={swingDir * halfW} stroke={frameColor} strokeWidth={3} />
                <path
                  d={`M ${-halfW} ${swingDir * halfW} A ${halfW} ${halfW} 0 0 ${swingDir > 0 ? 0 : 1} 0 0`}
                  fill="none"
                  stroke="#0284C7"
                  strokeWidth={1.3}
                  strokeDasharray="4 3"
                />
                <line x1={halfW} y1={0} x2={halfW} y2={swingDir * halfW} stroke={frameColor} strokeWidth={3} />
                <path
                  d={`M ${halfW} ${swingDir * halfW} A ${halfW} ${halfW} 0 0 ${swingDir > 0 ? 1 : 0} 0 0`}
                  fill="none"
                  stroke="#0284C7"
                  strokeWidth={1.3}
                  strokeDasharray="4 3"
                />
              </g>
            ) : (
              <g>
                <line
                  x1={tpl.swing === 'left' ? -halfW : halfW}
                  y1={0}
                  x2={tpl.swing === 'left' ? -halfW : halfW}
                  y2={swingDir * Math.min(opPx, 82)}
                  stroke={frameColor}
                  strokeWidth={3}
                />
                <path
                  d={
                    tpl.swing === 'left'
                      ? `M ${-halfW} ${swingDir * Math.min(opPx, 82)} A ${Math.min(opPx, 82)} ${Math.min(opPx, 82)} 0 0 ${swingDir > 0 ? 0 : 1} ${halfW} 0`
                      : `M ${halfW} ${swingDir * Math.min(opPx, 82)} A ${Math.min(opPx, 82)} ${Math.min(opPx, 82)} 0 0 ${swingDir > 0 ? 1 : 0} ${-halfW} 0`
                  }
                  fill="none"
                  stroke="#0284C7"
                  strokeWidth={1.3}
                  strokeDasharray="4 3"
                />
              </g>
            )}
          </g>

          <line x1={cx - halfW} y1={cy - 28} x2={cx + halfW} y2={cy - 28} stroke={accentColor} strokeWidth={1.2} />
          <line x1={cx - halfW} y1={cy - 33} x2={cx - halfW} y2={cy - 23} stroke={accentColor} strokeWidth={1.2} />
          <line x1={cx + halfW} y1={cy - 33} x2={cx + halfW} y2={cy - 23} stroke={accentColor} strokeWidth={1.2} />
          <text
            x={cx}
            y={cy - 36}
            textAnchor="middle"
            fill={dimColor}
            fontSize={11}
            fontWeight={600}
            fontFamily="monospace"
          >
            W {formatLength(tpl.width, unit)} · H {formatLength(tpl.height, unit)}
            {opKind === 'window' ? ` · Sill ${formatLength(tpl.sillHeight ?? 0.9, unit)}` : ''}
          </text>
        </svg>
      );
    }

    // Furniture Interactive 2D Drafting & Drawing Canvas
    const metrics = getDrawMetrics(tall);
    const { viewW, viewH, drawW, drawH, cx, cy } = metrics;
    const shape2d = tpl.shape2d ?? 'rect';
    const sortedParts = [...parts].sort((a, b) => a.ry - b.ry);

    const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
      if (drawTool === 'freehand') {
        const pt = clientToNorm(e, metrics, false);
        e.currentTarget.setPointerCapture(e.pointerId);
        setFreehandDraft([pt]);
        return;
      }

      if (drawTool === 'polygon') {
        const pt = clientToNorm(e, metrics, snapGrid);
        // Close polygon if clicking near the first vertex with >= 3 points
        if (polyDraft.length >= 3) {
          const first = polyDraft[0];
          if (Math.hypot(pt.x - first.x, pt.z - first.z) < 0.08) {
            commitPolygonPart(polyDraft, 'Drawn Polygon');
            setPolyDraft([]);
            return;
          }
        }
        setPolyDraft((prev) => [...prev, pt]);
        return;
      }

      if (drawTool === 'rect' || drawTool === 'circle') {
        const pt = clientToNorm(e, metrics, snapGrid);
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragShapeDraft({ start: pt, end: pt, tool: drawTool });
      }
    };

    const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
      const norm = clientToNorm(e, metrics, drawTool === 'freehand' ? false : snapGrid);
      setCursorNorm(norm);

      if (draggingHandle) {
        if (draggingHandle.kind === 'vertex') {
          setTpl((prev) => ({
            ...prev,
            parts: (prev.parts ?? []).map((p) => {
              if (p.id !== draggingHandle.partId || !p.points) return p;
              const nextPts = p.points.map((pt, i) =>
                i === draggingHandle.index
                  ? { x: clampNorm(norm.x - p.rx), z: clampNorm(norm.z - p.rz) }
                  : pt
              );
              const b = computePointsBounds(nextPts);
              return {
                ...p,
                points: nextPts,
                rw: Number(b.w.toFixed(3)),
                rd: Number(b.d.toFixed(3)),
              };
            }),
          }));
        } else if (draggingHandle.kind === 'move-part') {
          const dx = norm.x - draggingHandle.startNorm.x;
          const dz = norm.z - draggingHandle.startNorm.z;
          updatePart(draggingHandle.partId, {
            rx: clampNorm(draggingHandle.origRx + dx),
            rz: clampNorm(draggingHandle.origRz + dz),
          });
        }
        return;
      }

      if (drawTool === 'freehand' && freehandDraft.length > 0) {
        const last = freehandDraft[freehandDraft.length - 1];
        if (Math.hypot(norm.x - last.x, norm.z - last.z) >= 0.025) {
          setFreehandDraft((prev) => [...prev, norm]);
        }
        return;
      }

      if (dragShapeDraft) {
        setDragShapeDraft((prev) => (prev ? { ...prev, end: norm } : null));
      }
    };

    const handleSvgPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }

      if (draggingHandle) {
        setDraggingHandle(null);
        return;
      }

      if (drawTool === 'freehand' && freehandDraft.length >= 3) {
        const simplified = simplifyPoints(freehandDraft, 0.026);
        const cleanPts =
          simplified.length >= 3 ? simplified : freehandDraft.filter((_, i) => i % 2 === 0);
        if (cleanPts.length >= 3) {
          commitPolygonPart(cleanPts, 'Sketched Shape');
        }
        setFreehandDraft([]);
        return;
      }
      setFreehandDraft([]);

      if (dragShapeDraft) {
        const x1 = Math.min(dragShapeDraft.start.x, dragShapeDraft.end.x);
        const x2 = Math.max(dragShapeDraft.start.x, dragShapeDraft.end.x);
        const z1 = Math.min(dragShapeDraft.start.z, dragShapeDraft.end.z);
        const z2 = Math.max(dragShapeDraft.start.z, dragShapeDraft.end.z);
        const rw = Math.max(0.06, Number((x2 - x1).toFixed(3)));
        const rd = Math.max(0.06, Number((z2 - z1).toFixed(3)));
        const rx = clampNorm((x1 + x2) / 2);
        const rz = clampNorm((z1 + z2) / 2);
        const id = makePartId();
        const isCircle = dragShapeDraft.tool === 'circle';
        const newPart: CustomFloorPart = {
          id,
          name: `${isCircle ? 'Cylinder' : 'Block'} ${parts.length + 1}`,
          shape: isCircle ? 'cylinder' : 'box',
          rx,
          ry: drawLayerBand.ry,
          rz,
          rw,
          rh: drawLayerBand.rh,
          rd,
        };
        setTpl((prev) => ({
          ...prev,
          parts: [...(prev.parts ?? []), newPart],
        }));
        setSelectedPartId(id);
        setActiveTab('parts');
        setDragShapeDraft(null);
      }
    };

    const closingHover =
      drawTool === 'polygon' &&
      polyDraft.length >= 3 &&
      cursorNorm !== null &&
      Math.hypot(cursorNorm.x - polyDraft[0].x, cursorNorm.z - polyDraft[0].z) < 0.08;

    return (
      <svg
        ref={svgDrawRef}
        viewBox={`0 0 ${viewW} ${viewH}`}
        onPointerDown={handleSvgPointerDown}
        onPointerMove={handleSvgPointerMove}
        onPointerUp={handleSvgPointerUp}
        onPointerLeave={() => setCursorNorm(null)}
        className={`w-full h-full select-none touch-none ${
          drawTool === 'select' ? 'cursor-default' : 'cursor-crosshair'
        }`}
      >
        <defs>
          <pattern id="studio-grid-furn" width="18" height="18" patternUnits="userSpaceOnUse">
            <path d="M 18 0 L 0 0 0 18" fill="none" stroke={gridStroke} strokeWidth="0.7" />
          </pattern>
        </defs>
        <rect width={viewW} height={viewH} fill="url(#studio-grid-furn)" />

        {/* Drafting Bounding Box Guide (always visible in studio for exact scale reference) */}
        <g transform={`translate(${cx}, ${cy})`}>
          {shape2d === 'custom' ? (
            <rect
              x={-drawW / 2}
              y={-drawH / 2}
              width={drawW}
              height={drawH}
              rx={3}
              fill="none"
              stroke={darkMode ? '#334155' : '#CBD5E1'}
              strokeWidth={1.2}
              strokeDasharray="5 4"
            />
          ) : shape2d === 'circle' ? (
            <ellipse
              cx={0}
              cy={0}
              rx={drawW / 2}
              ry={drawH / 2}
              fill={tpl.color}
              fillOpacity={darkMode ? 0.38 : 0.72}
              stroke={darkMode ? '#94A3B8' : '#334155'}
              strokeWidth={1.5}
            />
          ) : shape2d === 'l-shape' ? (
            <path
              d={`M ${-drawW / 2} ${-drawH / 2} H ${drawW / 2} V ${-drawH * 0.05} H ${-drawW * 0.05} V ${drawH / 2} H ${-drawW / 2} Z`}
              fill={tpl.color}
              fillOpacity={darkMode ? 0.38 : 0.72}
              stroke={darkMode ? '#94A3B8' : '#334155'}
              strokeWidth={1.5}
              strokeLinejoin="round"
            />
          ) : (
            <rect
              x={-drawW / 2}
              y={-drawH / 2}
              width={drawW}
              height={drawH}
              rx={shape2d === 'rounded' ? Math.min(drawW, drawH) * 0.2 : 3}
              fill={tpl.color}
              fillOpacity={darkMode ? 0.38 : 0.72}
              stroke={darkMode ? '#94A3B8' : '#334155'}
              strokeWidth={1.5}
            />
          )}

          {/* Subtle center crosshairs inside drawing box */}
          <line
            x1={-drawW / 2}
            y1={0}
            x2={drawW / 2}
            y2={0}
            stroke={darkMode ? '#1E293B' : '#E2E8F0'}
            strokeWidth={0.8}
            strokeDasharray="3 3"
          />
          <line
            x1={0}
            y1={-drawH / 2}
            x2={0}
            y2={drawH / 2}
            stroke={darkMode ? '#1E293B' : '#E2E8F0'}
            strokeWidth={0.8}
            strokeDasharray="3 3"
          />

          {/* Existing Parts */}
          {sortedParts.map((part) => {
            const pw = Math.max(4, part.rw * drawW);
            const pd = Math.max(4, part.rd * drawH);
            const px = part.rx * drawW;
            const pz = part.rz * drawH;
            const isSelPart = selectedPart?.id === part.id;
            const pFill = part.color ?? tpl.color;
            const pStroke = isSelPart ? '#0D9488' : darkMode ? '#CBD5E1' : '#334155';

            const handlePartPointerDown = (e: React.PointerEvent<SVGElement>) => {
              if (drawTool !== 'select') return;
              e.stopPropagation();
              setSelectedPartId(part.id);
              setActiveTab('parts');
              if (svgDrawRef.current) {
                const startNorm = clientToNorm(
                  e as unknown as React.PointerEvent<SVGSVGElement>,
                  metrics,
                  snapGrid
                );
                svgDrawRef.current.setPointerCapture(e.pointerId);
                setDraggingHandle({
                  kind: 'move-part',
                  partId: part.id,
                  startNorm,
                  origRx: part.rx,
                  origRz: part.rz,
                });
              }
            };

            if (part.shape === 'polygon' && part.points && part.points.length >= 3) {
              const ptsAttr = part.points
                .map(
                  (pt) =>
                    `${((part.rx + pt.x) * drawW).toFixed(1)},${((part.rz + pt.z) * drawH).toFixed(1)}`
                )
                .join(' ');
              return (
                <g key={part.id}>
                  <polygon
                    points={ptsAttr}
                    fill={pFill}
                    fillOpacity={darkMode ? 0.68 : 0.85}
                    stroke={pStroke}
                    strokeWidth={isSelPart ? 2.2 : 1.2}
                    strokeLinejoin="round"
                    className={drawTool === 'select' ? 'cursor-move' : 'pointer-events-none'}
                    onPointerDown={handlePartPointerDown}
                  />

                  {/* Draggable vertex & edge-insert handles when selected in Select tool */}
                  {drawTool === 'select' && isSelPart && (
                    <>
                      {/* Edge midpoints to insert vertices */}
                      {part.points.map((pt, idx) => {
                        const nextPt = part.points![(idx + 1) % part.points!.length];
                        const mx = (part.rx + (pt.x + nextPt.x) / 2) * drawW;
                        const mz = (part.rz + (pt.z + nextPt.z) / 2) * drawH;
                        return (
                          <circle
                            key={`mid-${idx}`}
                            cx={mx}
                            cy={mz}
                            r={3.3}
                            fill={darkMode ? '#0F172A' : '#FFFFFF'}
                            stroke="#0D9488"
                            strokeWidth={1.2}
                            strokeOpacity={0.75}
                            className="cursor-copy hover:scale-125"
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              const inserted = {
                                x: clampNorm((pt.x + nextPt.x) / 2),
                                z: clampNorm((pt.z + nextPt.z) / 2),
                              };
                              const nextPts = [
                                ...part.points!.slice(0, idx + 1),
                                inserted,
                                ...part.points!.slice(idx + 1),
                              ];
                              updatePart(part.id, { points: nextPts });
                            }}
                          />
                        );
                      })}
                      {/* Vertex drag handles */}
                      {part.points.map((pt, idx) => {
                        const vx = (part.rx + pt.x) * drawW;
                        const vz = (part.rz + pt.z) * drawH;
                        return (
                          <circle
                            key={`v-${idx}`}
                            cx={vx}
                            cy={vz}
                            r={4.8}
                            fill="#0D9488"
                            stroke="#FFFFFF"
                            strokeWidth={1.6}
                            className="cursor-grab active:cursor-grabbing"
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              if (svgDrawRef.current) {
                                svgDrawRef.current.setPointerCapture(e.pointerId);
                              }
                              setDraggingHandle({
                                kind: 'vertex',
                                partId: part.id,
                                index: idx,
                              });
                            }}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              if (!part.points || part.points.length <= 3) return;
                              const nextPts = part.points.filter((_, i) => i !== idx);
                              const b = computePointsBounds(nextPts);
                              updatePart(part.id, {
                                points: nextPts,
                                rw: Number(b.w.toFixed(3)),
                                rd: Number(b.d.toFixed(3)),
                              });
                            }}
                          />
                        );
                      })}
                    </>
                  )}
                </g>
              );
            }

            const commonProps = {
              fill: pFill,
              fillOpacity: darkMode ? 0.65 : 0.8,
              stroke: pStroke,
              strokeWidth: isSelPart ? 2 : 1.1,
              className: drawTool === 'select' ? 'cursor-move' : 'pointer-events-none',
              onPointerDown: handlePartPointerDown,
            };

            if (part.shape === 'cylinder' || part.shape === 'sphere') {
              return (
                <ellipse
                  key={part.id}
                  cx={px}
                  cy={pz}
                  rx={pw / 2}
                  ry={pd / 2}
                  {...commonProps}
                />
              );
            }
            return (
              <rect
                key={part.id}
                x={px - pw / 2}
                y={pz - pd / 2}
                width={pw}
                height={pd}
                rx={1.5}
                {...commonProps}
              />
            );
          })}

          {/* Empty Blank Canvas Callout */}
          {parts.length === 0 && freehandDraft.length === 0 && polyDraft.length === 0 && (
            <text
              x={0}
              y={0}
              textAnchor="middle"
              dominantBaseline="middle"
              fill={darkMode ? '#64748B' : '#94A3B8'}
              fontSize={11}
              fontWeight={600}
              style={{ pointerEvents: 'none' }}
            >
              {drawTool === 'freehand'
                ? 'Click & drag here to sketch your 3D shape'
                : drawTool === 'polygon'
                ? 'Click points to trace a custom polygon'
                : 'Drag here to draw your custom shape'}
            </text>
          )}

          {/* Live Freehand Stroke Preview */}
          {freehandDraft.length > 1 && (
            <polygon
              points={freehandDraft
                .map((pt) => `${(pt.x * drawW).toFixed(1)},${(pt.z * drawH).toFixed(1)}`)
                .join(' ')}
              fill="rgba(13, 148, 136, 0.25)"
              stroke="#0D9488"
              strokeWidth={2}
              strokeDasharray="4 2"
              strokeLinejoin="round"
            />
          )}

          {/* Live Polygon Trace Preview */}
          {polyDraft.length > 0 && (
            <g style={{ pointerEvents: 'none' }}>
              <polyline
                points={[...polyDraft, ...(cursorNorm ? [cursorNorm] : [])]
                  .map((pt) => `${(pt.x * drawW).toFixed(1)},${(pt.z * drawH).toFixed(1)}`)
                  .join(' ')}
                fill={polyDraft.length >= 3 ? 'rgba(13, 148, 136, 0.16)' : 'none'}
                stroke="#0D9488"
                strokeWidth={2}
                strokeDasharray="4 3"
              />
              {polyDraft.map((pt, idx) => (
                <circle
                  key={idx}
                  cx={pt.x * drawW}
                  cy={pt.z * drawH}
                  r={idx === 0 && closingHover ? 7 : 4.2}
                  fill={idx === 0 && closingHover ? '#10B981' : '#0D9488'}
                  stroke="#FFFFFF"
                  strokeWidth={1.6}
                />
              ))}
            </g>
          )}

          {/* Live Rect / Circle Drag Draft */}
          {dragShapeDraft &&
            (() => {
              const x1 = Math.min(dragShapeDraft.start.x, dragShapeDraft.end.x) * drawW;
              const x2 = Math.max(dragShapeDraft.start.x, dragShapeDraft.end.x) * drawW;
              const z1 = Math.min(dragShapeDraft.start.z, dragShapeDraft.end.z) * drawH;
              const z2 = Math.max(dragShapeDraft.start.z, dragShapeDraft.end.z) * drawH;
              if (dragShapeDraft.tool === 'circle') {
                return (
                  <ellipse
                    cx={(x1 + x2) / 2}
                    cy={(z1 + z2) / 2}
                    rx={Math.max(4, (x2 - x1) / 2)}
                    ry={Math.max(4, (z2 - z1) / 2)}
                    fill="rgba(13, 148, 136, 0.25)"
                    stroke="#0D9488"
                    strokeWidth={2}
                    strokeDasharray="4 2"
                  />
                );
              }
              return (
                <rect
                  x={x1}
                  y={z1}
                  width={Math.max(4, x2 - x1)}
                  height={Math.max(4, z2 - z1)}
                  fill="rgba(13, 148, 136, 0.25)"
                  stroke="#0D9488"
                  strokeWidth={2}
                  strokeDasharray="4 2"
                />
              );
            })()}
        </g>

        {/* Top Width Dimension */}
        <line x1={cx - drawW / 2} y1={cy - drawH / 2 - 12} x2={cx + drawW / 2} y2={cy - drawH / 2 - 12} stroke={accentColor} strokeWidth={1.2} />
        <line x1={cx - drawW / 2} y1={cy - drawH / 2 - 17} x2={cx - drawW / 2} y2={cy - drawH / 2 - 7} stroke={accentColor} strokeWidth={1.2} />
        <line x1={cx + drawW / 2} y1={cy - drawH / 2 - 17} x2={cx + drawW / 2} y2={cy - drawH / 2 - 7} stroke={accentColor} strokeWidth={1.2} />
        <text
          x={cx}
          y={cy - drawH / 2 - 18}
          textAnchor="middle"
          fill={dimColor}
          fontSize={10}
          fontWeight={600}
          fontFamily="monospace"
        >
          W {formatLength(tpl.width, unit)}
        </text>

        {/* Left Depth Dimension */}
        <line x1={cx - drawW / 2 - 12} y1={cy - drawH / 2} x2={cx - drawW / 2 - 12} y2={cy + drawH / 2} stroke={accentColor} strokeWidth={1.2} />
        <line x1={cx - drawW / 2 - 17} y1={cy - drawH / 2} x2={cx - drawW / 2 - 7} y2={cy - drawH / 2} stroke={accentColor} strokeWidth={1.2} />
        <line x1={cx - drawW / 2 - 17} y1={cy + drawH / 2} x2={cx - drawW / 2 - 7} y2={cy + drawH / 2} stroke={accentColor} strokeWidth={1.2} />
        <text
          x={cx - drawW / 2 - 20}
          y={cy}
          textAnchor="middle"
          fill={dimColor}
          fontSize={10}
          fontWeight={600}
          fontFamily="monospace"
          transform={`rotate(-90 ${cx - drawW / 2 - 20} ${cy})`}
        >
          D {formatLength(tpl.depth, unit)}
        </text>

        <text
          x={cx}
          y={cy + drawH / 2 + 14}
          textAnchor="middle"
          fill={dimColor}
          fontSize={9}
          fontWeight={600}
          letterSpacing="0.08em"
        >
          FRONT · H {formatLength(tpl.height, unit)}
        </text>
      </svg>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 sm:p-5"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-5xl max-h-[92vh] flex flex-col rounded-2xl bg-white dark:bg-[#0D1422] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0 bg-slate-50/70 dark:bg-[#0B1220]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-teal-600/12 dark:bg-teal-500/15 border border-teal-600/20 flex items-center justify-center shrink-0">
              {isOpening ? (
                <DoorOpen className="w-4.5 h-4.5 text-teal-600 dark:text-teal-400" />
              ) : (
                <PenTool className="w-4.5 h-4.5 text-teal-600 dark:text-teal-400" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                {mode === 'edit-placed'
                  ? `Customize 2D & 3D Object — ${tpl.label || 'Component'}`
                  : mode === 'edit-component'
                  ? `Edit Saved Component — ${tpl.label || 'Component'}`
                  : 'Custom Floor Plan Component Studio'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Draw unique freeform or polygon shapes, start from blueprints, or configure custom windows &amp; doors in 2D &amp; 3D.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors"
            aria-label="Close component studio"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </div>

        {/* Main 2-Column Body */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
          {/* LEFT: Interactive 2D Drawing Board & Live 3D Studio Preview */}
          <div className="lg:col-span-6 p-4 flex flex-col gap-2.5 bg-slate-50/60 dark:bg-[#080D17] border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 overflow-y-auto">
            {/* View Mode Segmented Toggle */}
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800/90 border border-slate-300/60 dark:border-slate-700/70">
                {(
                  [
                    { id: 'split', label: 'Split 2D + 3D', icon: Columns2 },
                    { id: '2d', label: '2D Draw', icon: PenTool },
                    { id: '3d', label: '3D View', icon: Box },
                  ] as const
                ).map(({ id, label, icon: Icon }) => {
                  const active = previewMode === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setPreviewMode(id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all ${
                        active
                          ? 'bg-white dark:bg-[#0D1422] text-teal-700 dark:text-teal-300 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>

              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {formatLength(tpl.width, unit)} ×{' '}
                {isOpening
                  ? formatLength(tpl.height, unit)
                  : `${formatLength(tpl.depth, unit)} × ${formatLength(tpl.height, unit)}`}
              </span>
            </div>

            {/* Interactive 2D Drawing Toolbar (for Furniture) */}
            {!isOpening && (previewMode === 'split' || previewMode === '2d') && (
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-white dark:bg-[#0D1422] border border-slate-200 dark:border-slate-800">
                    {(
                      [
                        { id: 'select', label: 'Select', icon: MousePointer2, tip: 'Select, drag parts, or reshape polygon vertices' },
                        { id: 'freehand', label: 'Freehand', icon: PenTool, tip: 'Sketch any unique organic shape directly into 3D' },
                        { id: 'polygon', label: 'Polygon', icon: Hexagon, tip: 'Click points to trace exact architectural angles' },
                        { id: 'rect', label: 'Box', icon: Square, tip: 'Drag to draw a rectangular block or panel' },
                        { id: 'circle', label: 'Circle', icon: Circle, tip: 'Drag to draw a cylinder, column, or round top' },
                      ] as const
                    ).map(({ id, label, icon: Icon, tip }) => {
                      const active = drawTool === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          title={tip}
                          onClick={() => {
                            setDrawTool(id);
                            if (id !== 'polygon') setPolyDraft([]);
                          }}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10.5px] font-semibold transition-all ${
                            active
                              ? 'bg-teal-600 text-white shadow-xs'
                              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Icon className="w-3 h-3" />
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setSnapGrid((v) => !v)}
                      title="Toggle 5% architectural grid snapping"
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10.5px] font-semibold border transition-colors ${
                        snapGrid
                          ? 'border-teal-500/60 bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1422] text-slate-500'
                      }`}
                    >
                      <Magnet className="w-3 h-3" />
                      <span>Snap</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => startBlankDrawing(drawTool === 'select' ? 'freehand' : drawTool)}
                      title="Clear starter parts to sketch a unique component from scratch"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10.5px] font-semibold border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1422] text-slate-600 dark:text-slate-300 hover:border-rose-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
                    >
                      <Eraser className="w-3 h-3" />
                      <span>Blank</span>
                    </button>
                  </div>
                </div>

                {/* Height Layer Band Selector for newly drawn shapes + Polygon Close Bar */}
                {drawTool !== 'select' && (
                  <div className="flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg bg-teal-50/60 dark:bg-teal-950/30 border border-teal-500/25">
                    <div className="flex items-center gap-1 flex-wrap">
                      <span className="text-[10px] font-semibold text-teal-800 dark:text-teal-300 mr-1">
                        3D Extrude Band:
                      </span>
                      {EXTRUDE_PRESETS.map((band) => {
                        const active =
                          Math.abs(drawLayerBand.ry - band.ry) < 0.01 &&
                          Math.abs(drawLayerBand.rh - band.rh) < 0.01;
                        return (
                          <button
                            key={band.id}
                            type="button"
                            onClick={() => setDrawLayerBand({ ry: band.ry, rh: band.rh })}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-semibold transition-colors ${
                              active
                                ? 'bg-teal-600 text-white'
                                : 'bg-white/80 dark:bg-[#0D1422] text-slate-600 dark:text-slate-300 hover:bg-white'
                            }`}
                          >
                            {band.label}
                          </button>
                        );
                      })}
                    </div>

                    {drawTool === 'polygon' && polyDraft.length > 0 && (
                      <div className="flex items-center gap-1">
                        {polyDraft.length >= 3 && (
                          <button
                            type="button"
                            onClick={() => {
                              commitPolygonPart(polyDraft, 'Drawn Polygon');
                              setPolyDraft([]);
                            }}
                            className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-600 text-white hover:bg-emerald-700"
                          >
                            Close Shape ({polyDraft.length} pts)
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setPolyDraft([])}
                          className="px-1.5 py-0.5 rounded text-[10px] font-semibold text-slate-500 hover:text-rose-600"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* 2D Plan & Drawing Viewport */}
            {(previewMode === 'split' || previewMode === '2d') && (
              <div className="flex flex-col">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {isOpening
                      ? '2D Architectural Plan View'
                      : drawTool === 'select'
                      ? '2D Blueprint (Drag parts or polygon points)'
                      : drawTool === 'freehand'
                      ? 'Freehand Sketch Board (Drag to draw)'
                      : drawTool === 'polygon'
                      ? 'Polygon Tracer (Click points, click start to close)'
                      : `Drag to Draw ${drawTool === 'circle' ? 'Cylinder' : 'Block'}`}
                  </span>
                  {!isOpening && selectedPart?.shape === 'polygon' && drawTool === 'select' && (
                    <span className="text-[10px] text-teal-600 dark:text-teal-400">
                      Double-click point to remove · Click edge dot to add
                    </span>
                  )}
                </div>
                <div
                  className={`rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1220] ${
                    previewMode === '2d' ? 'h-[360px]' : 'h-[210px]'
                  }`}
                >
                  {render2DBlueprint(previewMode === '2d')}
                </div>
              </div>
            )}

            {/* 3D Interactive Turntable Viewport */}
            {(previewMode === 'split' || previewMode === '3d') && (
              <div className="flex flex-col">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Live 3D Extruded Model
                  </span>
                  <span className="text-[10px] font-mono text-slate-400 uppercase">
                    {tpl.texture} · {tpl.color}
                  </span>
                </div>
                {isOpening ? (
                  <InteractiveOpening3DPreview
                    opening={tpl}
                    darkMode={darkMode}
                    height={previewMode === '3d' ? 360 : 195}
                  />
                ) : (
                  <InteractiveAsset3DPreview
                    furniture={previewFurniture}
                    darkMode={darkMode}
                    height={previewMode === '3d' ? 360 : 195}
                  />
                )}
              </div>
            )}
          </div>

          {/* RIGHT: Parametric Editor Tabs */}
          <div className="lg:col-span-6 flex flex-col min-h-0 overflow-hidden">
            {/* Tab Bar */}
            <div className="px-4 pt-3 pb-2 border-b border-slate-200 dark:border-slate-800 flex items-center gap-1.5 shrink-0">
              {(
                [
                  { id: 'specs', label: 'Specs & Size', icon: Ruler },
                  { id: 'material', label: 'Texture & Color', icon: Paintbrush },
                  ...(!isOpening
                    ? [
                        {
                          id: 'parts' as const,
                          label: `Shapes & Parts (${parts.length})`,
                          icon: Layers,
                        },
                      ]
                    : []),
                ] as Array<{
                  id: 'specs' | 'material' | 'parts';
                  label: string;
                  icon: React.FC<{ className?: string }>;
                }>
              ).map(({ id, label, icon: Icon }) => {
                const active = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setActiveTab(id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                      active
                        ? 'bg-teal-600 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/80'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            {/* Scrollable Tab Content */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {activeTab === 'specs' && (
                <>
                  {/* Component Kind Toggle (only when creating fresh) */}
                  {mode === 'create' && (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => switchKind('furniture')}
                        className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-left transition-all ${
                          !isOpening
                            ? 'border-teal-500 bg-teal-50/70 dark:bg-teal-950/40 text-teal-900 dark:text-teal-200 ring-1 ring-teal-500/40'
                            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1220] text-slate-600 dark:text-slate-400 hover:border-slate-300'
                        }`}
                      >
                        <Box className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
                        <div>
                          <div className="text-xs font-bold">Furniture / Drawn Object</div>
                          <div className="text-[10px] opacity-75">
                            Draw custom shapes, dressers, islands
                          </div>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => switchKind('opening')}
                        className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-left transition-all ${
                          isOpening
                            ? 'border-teal-500 bg-teal-50/70 dark:bg-teal-950/40 text-teal-900 dark:text-teal-200 ring-1 ring-teal-500/40'
                            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1220] text-slate-600 dark:text-slate-400 hover:border-slate-300'
                        }`}
                      >
                        <DoorOpen className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
                        <div>
                          <div className="text-xs font-bold">Window / Door</div>
                          <div className="text-[10px] opacity-75">
                            Custom-size wall openings &amp; grids
                          </div>
                        </div>
                      </button>
                    </div>
                  )}

                  {/* Starter Blueprints Picker */}
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0A101C] p-3">
                    <button
                      type="button"
                      onClick={() => setShowBlueprints((v) => !v)}
                      className="w-full flex items-center justify-between text-left"
                    >
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                        <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                        <span>Starter Blueprints ({filteredBlueprints.length})</span>
                      </span>
                      <span className="text-[11px] font-medium text-teal-600 dark:text-teal-400">
                        {showBlueprints ? 'Hide' : 'Browse presets'}
                      </span>
                    </button>

                    {showBlueprints && (
                      <div className="mt-2.5 grid grid-cols-2 gap-1.5 max-h-40 overflow-y-auto pr-0.5">
                        {filteredBlueprints.map((bp) => (
                          <button
                            key={bp.id}
                            type="button"
                            onClick={() => applyBlueprint(bp.id)}
                            className={`p-2 rounded-lg border text-left transition-colors ${
                              bp.id === 'bp-draw-blank'
                                ? 'border-teal-500/45 bg-teal-50/60 dark:bg-teal-950/35 hover:border-teal-500'
                                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1422] hover:border-teal-500/70'
                            }`}
                          >
                            <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                              {bp.name}
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400 line-clamp-1 mt-0.5">
                              {bp.description}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Name & Category */}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                        Component Name
                      </label>
                      <input
                        type="text"
                        value={tpl.label}
                        onChange={(e) => updateTpl({ label: e.target.value })}
                        placeholder={
                          isOpening ? 'e.g. 72" Picture Window' : 'e.g. Bespoke Curved Island'
                        }
                        className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#080D16] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                        Category
                      </label>
                      <select
                        value={tpl.category}
                        onChange={(e) => updateTpl({ category: e.target.value })}
                        className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#080D16] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                      >
                        {(isOpening ? CATEGORIES_OPENING : CATEGORIES_FURNITURE).map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Opening Type Selector */}
                  {isOpening && (
                    <div>
                      <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1.5">
                        Opening Style
                      </label>
                      <div className="grid grid-cols-4 gap-1.5">
                        {OPENING_KINDS.map((ok) => {
                          const active = (tpl.openingKind ?? 'window') === ok.id;
                          return (
                            <button
                              key={ok.id}
                              type="button"
                              onClick={() =>
                                updateTpl({
                                  openingKind: ok.id,
                                  height:
                                    ok.id === 'window'
                                      ? Math.min(tpl.height, 1.5)
                                      : Math.max(tpl.height, 2.08),
                                  sillHeight: ok.id === 'window' ? tpl.sillHeight ?? 0.9 : 0,
                                })
                              }
                              className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold border transition-all ${
                                active
                                  ? 'border-teal-500 bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300'
                                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#080D16] text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              {ok.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Exact Dimensions in Active Unit */}
                  <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                        Overall Bounding Size ({unitSuffix})
                      </span>
                      <span className="text-[10px] font-mono text-slate-400">
                        {formatLength(tpl.width, unit)} W · {formatLength(tpl.height, unit)} H
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2.5">
                      <div>
                        <label className="text-[10px] font-medium text-slate-500 block mb-1">
                          Width ({unitSuffix})
                        </label>
                        <input
                          type="number"
                          step={dimStep}
                          min={0.2}
                          value={metersToInputValue(tpl.width, unit)}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value);
                            if (Number.isFinite(val) && val > 0) {
                              updateTpl({
                                width: Math.max(0.25, Math.min(10, inputValueToMeters(val, unit))),
                              });
                            }
                          }}
                          className="w-full h-8 px-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#080D16] text-slate-900 dark:text-slate-100"
                        />
                      </div>

                      {!isOpening ? (
                        <div>
                          <label className="text-[10px] font-medium text-slate-500 block mb-1">
                            Depth ({unitSuffix})
                          </label>
                          <input
                            type="number"
                            step={dimStep}
                            min={0.15}
                            value={metersToInputValue(tpl.depth, unit)}
                            onChange={(e) => {
                              const val = parseFloat(e.target.value);
                              if (Number.isFinite(val) && val > 0) {
                                updateTpl({
                                  depth: Math.max(0.15, Math.min(10, inputValueToMeters(val, unit))),
                                });
                              }
                            }}
                            className="w-full h-8 px-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#080D16] text-slate-900 dark:text-slate-100"
                          />
                        </div>
                      ) : (
                        <div>
                          <label className="text-[10px] font-medium text-slate-500 block mb-1">
                            {tpl.openingKind === 'window'
                              ? `Sill Height (${unitSuffix})`
                              : `Frame Depth (${unitSuffix})`}
                          </label>
                          <input
                            type="number"
                            step={dimStep}
                            min={0}
                            disabled={tpl.openingKind !== 'window'}
                            value={metersToInputValue(
                              tpl.openingKind === 'window' ? tpl.sillHeight ?? 0.9 : 0.18,
                              unit
                            )}
                            onChange={(e) => {
                              const val = parseFloat(e.target.value);
                              if (Number.isFinite(val) && val >= 0) {
                                updateTpl({
                                  sillHeight: Math.max(0, Math.min(2.4, inputValueToMeters(val, unit))),
                                });
                              }
                            }}
                            className="w-full h-8 px-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#080D16] text-slate-900 dark:text-slate-100 disabled:opacity-50"
                          />
                        </div>
                      )}

                      <div>
                        <label className="text-[10px] font-medium text-slate-500 block mb-1">
                          Height ({unitSuffix})
                        </label>
                        <input
                          type="number"
                          step={dimStep}
                          min={0.05}
                          value={metersToInputValue(tpl.height, unit)}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value);
                            if (Number.isFinite(val) && val > 0) {
                              updateTpl({
                                height: Math.max(0.05, Math.min(4.5, inputValueToMeters(val, unit))),
                              });
                            }
                          }}
                          className="w-full h-8 px-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#080D16] text-slate-900 dark:text-slate-100"
                        />
                      </div>
                    </div>

                    {/* Furniture Floor Elevation & 2D Footprint Shape */}
                    {!isOpening && (
                      <div className="grid grid-cols-12 gap-2.5 pt-1">
                        <div className="col-span-4">
                          <label className="text-[10px] font-medium text-slate-500 block mb-1">
                            Elevation ({unitSuffix})
                          </label>
                          <input
                            type="number"
                            step={dimStep}
                            min={0}
                            value={metersToInputValue(tpl.elevation ?? 0, unit)}
                            onChange={(e) => {
                              const val = parseFloat(e.target.value);
                              if (Number.isFinite(val) && val >= 0) {
                                updateTpl({
                                  elevation: Math.max(0, Math.min(3.0, inputValueToMeters(val, unit))),
                                });
                              }
                            }}
                            className="w-full h-8 px-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#080D16] text-slate-900 dark:text-slate-100"
                          />
                        </div>
                        <div className="col-span-8">
                          <label className="text-[10px] font-medium text-slate-500 block mb-1">
                            2D Plan Base Footprint
                          </label>
                          <div className="grid grid-cols-5 gap-1">
                            {SHAPE_2D_OPTIONS.map((opt) => {
                              const active = (tpl.shape2d ?? 'rect') === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => updateTpl({ shape2d: opt.id })}
                                  className={`h-8 rounded-lg text-[10px] font-semibold border transition-colors ${
                                    active
                                      ? 'border-teal-500 bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300'
                                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#080D16] text-slate-600 dark:text-slate-400'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Window Mullions or Door Swing Controls */}
                    {isOpening && tpl.openingKind === 'window' && (
                      <div className="grid grid-cols-2 gap-3 pt-1">
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-[10px] font-medium text-slate-500">
                              Vertical Panes
                            </label>
                            <span className="text-[11px] font-mono font-semibold text-teal-600 dark:text-teal-400">
                              {tpl.mullionsX ?? 1}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={1}
                            max={6}
                            step={1}
                            value={tpl.mullionsX ?? 1}
                            onChange={(e) =>
                              updateTpl({ mullionsX: parseInt(e.target.value, 10) })
                            }
                            className="w-full accent-teal-600"
                          />
                        </div>
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-[10px] font-medium text-slate-500">
                              Horizontal Panes
                            </label>
                            <span className="text-[11px] font-mono font-semibold text-teal-600 dark:text-teal-400">
                              {tpl.mullionsY ?? 1}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={1}
                            max={4}
                            step={1}
                            value={tpl.mullionsY ?? 1}
                            onChange={(e) =>
                              updateTpl({ mullionsY: parseInt(e.target.value, 10) })
                            }
                            className="w-full accent-teal-600"
                          />
                        </div>
                      </div>
                    )}

                    {isOpening &&
                      (tpl.openingKind === 'door' || tpl.openingKind === 'double-door') && (
                        <div className="grid grid-cols-2 gap-2.5 pt-1">
                          {tpl.openingKind === 'door' && (
                            <div>
                              <label className="text-[10px] font-medium text-slate-500 block mb-1">
                                Hinge Side
                              </label>
                              <div className="grid grid-cols-2 gap-1">
                                {(['left', 'right'] as const).map((side) => (
                                  <button
                                    key={side}
                                    type="button"
                                    onClick={() => updateTpl({ swing: side })}
                                    className={`h-8 rounded-lg text-[11px] font-semibold capitalize border ${
                                      (tpl.swing ?? 'left') === side
                                        ? 'border-teal-500 bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300'
                                        : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                                    }`}
                                  >
                                    {side}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                          <div>
                            <label className="text-[10px] font-medium text-slate-500 block mb-1">
                              Swing Direction
                            </label>
                            <div className="grid grid-cols-2 gap-1">
                              {[
                                { val: true, label: 'Inward' },
                                { val: false, label: 'Outward' },
                              ].map((opt) => (
                                <button
                                  key={opt.label}
                                  type="button"
                                  onClick={() => updateTpl({ swingInward: opt.val })}
                                  className={`h-8 rounded-lg text-[11px] font-semibold border ${
                                    (tpl.swingInward ?? true) === opt.val
                                      ? 'border-teal-500 bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300'
                                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      )}
                  </div>
                </>
              )}

              {activeTab === 'material' && (
                <SurfaceMaterialPicker
                  title={
                    isOpening
                      ? 'Frame & Leaf Texture & Color'
                      : 'Primary Surface Texture & Color'
                  }
                  target="asset"
                  selectedTexture={tpl.texture}
                  selectedColor={tpl.color}
                  colorSwatches={ASSET_COLOR_SWATCHES}
                  onChangeTexture={(tex) => updateTpl({ texture: tex })}
                  onChangeColor={(hex) => updateTpl({ color: hex })}
                />
              )}

              {activeTab === 'parts' && !isOpening && (
                <div className="space-y-3">
                  {/* Add Part / Draw Toolbar */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                      Drawn Shapes &amp; 3D Parts
                    </span>
                    <div className="flex items-center gap-1 flex-wrap">
                      <button
                        type="button"
                        onClick={() => {
                          setDrawTool('freehand');
                          if (previewMode === '3d') setPreviewMode('split');
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold bg-teal-600 hover:bg-teal-700 text-white transition-colors"
                      >
                        <PenTool className="w-3 h-3" />
                        <span>Draw</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => addPart('box')}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Box</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => addPart('cylinder')}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                      >
                        <Circle className="w-3 h-3" />
                        <span>Cyl</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => addPart('sphere')}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Sphere</span>
                      </button>
                    </div>
                  </div>

                  {/* Parts Selector List */}
                  {parts.length === 0 ? (
                    <div className="p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-2">
                      <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Blank Canvas Ready
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Use the Freehand, Polygon, Box, or Circle tool on the 2D Blueprint to sketch your unique shape and watch it extrude live in 3D.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-1.5 max-h-36 overflow-y-auto pr-0.5">
                      {parts.map((part) => {
                        const active = selectedPart?.id === part.id;
                        return (
                          <div
                            key={part.id}
                            onClick={() => setSelectedPartId(part.id)}
                            className={`group flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg border cursor-pointer transition-all ${
                              active
                                ? 'border-teal-500 bg-teal-50/70 dark:bg-teal-950/40'
                                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#080D16] hover:border-slate-300'
                            }`}
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className="w-3 h-3 rounded-xs border border-black/15 shrink-0"
                                style={{ backgroundColor: part.color ?? tpl.color }}
                              />
                              <span className="text-[11px] font-medium text-slate-800 dark:text-slate-200 truncate">
                                {part.name}
                              </span>
                            </div>
                            <div className="flex items-center gap-0.5 shrink-0 opacity-75 group-hover:opacity-100">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  duplicatePart(part);
                                }}
                                title="Duplicate part"
                                className="p-0.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-500"
                              >
                                <Copy className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  deletePart(part.id);
                                }}
                                title="Delete part"
                                className="p-0.5 rounded hover:bg-rose-100 dark:hover:bg-rose-950/60 text-slate-400 hover:text-rose-600"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Selected Part Inspector */}
                  {selectedPart && (
                    <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0A101C] space-y-3">
                      <div className="grid grid-cols-12 gap-2">
                        <div className="col-span-7">
                          <label className="text-[10px] font-semibold text-slate-500 block mb-1">
                            Part Label
                          </label>
                          <input
                            type="text"
                            value={selectedPart.name}
                            onChange={(e) =>
                              updatePart(selectedPart.id, { name: e.target.value })
                            }
                            className="w-full h-8 px-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#080D16] text-slate-900 dark:text-slate-100"
                          />
                        </div>
                        <div className="col-span-5">
                          <label className="text-[10px] font-semibold text-slate-500 block mb-1">
                            3D Shape
                          </label>
                          {selectedPart.shape === 'polygon' ? (
                            <div className="h-8 px-2 flex items-center justify-between text-xs rounded-lg border border-teal-500/40 bg-teal-50/60 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 font-semibold">
                              <span>Drawn Polygon</span>
                              <span className="text-[10px] font-mono">
                                {selectedPart.points?.length ?? 0}pts
                              </span>
                            </div>
                          ) : (
                            <select
                              value={selectedPart.shape}
                              onChange={(e) =>
                                updatePart(selectedPart.id, {
                                  shape: e.target.value as CustomFloorPart['shape'],
                                })
                              }
                              className="w-full h-8 px-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#080D16] text-slate-900 dark:text-slate-100"
                            >
                              <option value="box">Box / Panel</option>
                              <option value="cylinder">Cylinder / Leg</option>
                              <option value="sphere">Sphere / Dome</option>
                            </select>
                          )}
                        </div>
                      </div>

                      {/* Polygon-specific Sculpting Controls */}
                      {selectedPart.shape === 'polygon' && selectedPart.points && (
                        <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-white dark:bg-[#080D16] border border-slate-200 dark:border-slate-800">
                          <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={selectedPart.bevel !== false}
                              onChange={(e) =>
                                updatePart(selectedPart.id, { bevel: e.target.checked })
                              }
                              className="rounded accent-teal-600"
                            />
                            <span>Beveled 3D Edges</span>
                          </label>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={(selectedPart.points?.length ?? 0) > 18}
                              onClick={() => {
                                if (!selectedPart.points) return;
                                const smoothed = smoothClosedPolygon(selectedPart.points);
                                updatePart(selectedPart.id, { points: smoothed });
                              }}
                              className="px-2 py-1 rounded text-[10.5px] font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-teal-500 disabled:opacity-40"
                              title="Round sharp corners into smoother curves"
                            >
                              Smooth Curves
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDrawTool('select');
                                if (previewMode === '3d') setPreviewMode('split');
                              }}
                              className="px-2 py-1 rounded text-[10.5px] font-semibold bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 border border-teal-500/40"
                            >
                              Edit Vertices
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Position Sliders */}
                      <div className="grid grid-cols-3 gap-2.5">
                        {(
                          [
                            { key: 'rx', label: 'Offset X', min: -0.5, max: 0.5 },
                            { key: 'ry', label: 'Base Y', min: 0, max: 0.96 },
                            { key: 'rz', label: 'Offset Z', min: -0.5, max: 0.5 },
                          ] as const
                        ).map(({ key, label, min, max }) => (
                          <div key={key}>
                            <div className="flex justify-between text-[10px] text-slate-500 mb-0.5">
                              <span>{label}</span>
                              <span className="font-mono">
                                {Math.round(selectedPart[key] * 100)}%
                              </span>
                            </div>
                            <input
                              type="range"
                              min={min}
                              max={max}
                              step={0.01}
                              value={selectedPart[key]}
                              onChange={(e) =>
                                updatePart(selectedPart.id, {
                                  [key]: parseFloat(e.target.value),
                                })
                              }
                              className="w-full accent-teal-600"
                            />
                          </div>
                        ))}
                      </div>

                      {/* Size Sliders (Extrusion Height for Polygons, Full W/H/D for primitives) */}
                      <div
                        className={`grid gap-2.5 ${
                          selectedPart.shape === 'polygon' ? 'grid-cols-1' : 'grid-cols-3'
                        }`}
                      >
                        {(selectedPart.shape === 'polygon'
                          ? ([{ key: 'rh', label: '3D Extrusion Thickness / Height', min: 0.02, max: 1.0 }] as const)
                          : ([
                              { key: 'rw', label: 'Width', min: 0.03, max: 1.05 },
                              { key: 'rh', label: 'Height', min: 0.02, max: 1.05 },
                              { key: 'rd', label: 'Depth', min: 0.03, max: 1.05 },
                            ] as const)
                        ).map(({ key, label, min, max }) => (
                          <div key={key}>
                            <div className="flex justify-between text-[10px] text-slate-500 mb-0.5">
                              <span>{label}</span>
                              <span className="font-mono">
                                {Math.round(selectedPart[key] * 100)}%
                              </span>
                            </div>
                            <input
                              type="range"
                              min={min}
                              max={max}
                              step={0.01}
                              value={selectedPart[key]}
                              onChange={(e) =>
                                updatePart(selectedPart.id, {
                                  [key]: parseFloat(e.target.value),
                                })
                              }
                              className="w-full accent-teal-600"
                            />
                          </div>
                        ))}
                      </div>

                      {/* Optional Per-Part Material & Color Override */}
                      <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 grid grid-cols-12 gap-2 items-end">
                        <div className="col-span-6">
                          <label className="text-[10px] font-semibold text-slate-500 block mb-1">
                            Part Texture Override
                          </label>
                          <select
                            value={selectedPart.texture ?? ''}
                            onChange={(e) =>
                              updatePart(selectedPart.id, {
                                texture: e.target.value
                                  ? (e.target.value as SurfaceTextureId)
                                  : undefined,
                              })
                            }
                            className="w-full h-8 px-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#080D16] text-slate-900 dark:text-slate-100"
                          >
                            <option value="">Inherit Primary ({tpl.texture})</option>
                            {SURFACE_TEXTURES.filter((t) => t.forAssets).map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="col-span-4">
                          <label className="text-[10px] font-semibold text-slate-500 block mb-1">
                            Part Color
                          </label>
                          <div className="flex items-center gap-1.5 h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#080D16]">
                            <input
                              type="color"
                              value={selectedPart.color ?? tpl.color}
                              onChange={(e) =>
                                updatePart(selectedPart.id, { color: e.target.value })
                              }
                              className="w-5 h-5 border-0 p-0 bg-transparent cursor-pointer"
                            />
                            <span className="text-[10px] font-mono text-slate-600 dark:text-slate-300 truncate">
                              {selectedPart.color
                                ? selectedPart.color.toUpperCase()
                                : 'Primary'}
                            </span>
                          </div>
                        </div>

                        <div className="col-span-2">
                          <button
                            type="button"
                            disabled={!selectedPart.color && !selectedPart.texture}
                            onClick={() =>
                              updatePart(selectedPart.id, {
                                color: undefined,
                                texture: undefined,
                              })
                            }
                            className="w-full h-8 rounded-lg text-[10px] font-semibold border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                            title="Reset part to inherit primary color and texture"
                          >
                            Reset
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B1220] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <Sliders className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
            <span>
              {canSave
                ? 'Saved components persist locally and work across both 2D & 3D floor plans.'
                : 'Draw at least one shape on the 2D canvas or pick a starter blueprint to save.'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              Cancel
            </button>

            {mode === 'edit-placed' ? (
              <>
                <button
                  type="button"
                  disabled={!canSave}
                  onClick={() => {
                    onApplyToPlaced?.(tpl);
                    onSaveComponent(tpl, undefined, false);
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-teal-600/40 bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/50 transition-colors disabled:opacity-40"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Apply &amp; Save as Reusable</span>
                </button>
                <button
                  type="button"
                  disabled={!canSave}
                  onClick={() => {
                    onApplyToPlaced?.(tpl);
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-teal-600 hover:bg-teal-700 text-white shadow-xs transition-colors disabled:opacity-40"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Apply to Selected</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={!canSave}
                  onClick={() => {
                    onSaveComponent(tpl, existingComponentId, false);
                    onClose();
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors disabled:opacity-40 ${
                    canPlaceOnPlan
                      ? 'border border-teal-600/40 bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/50'
                      : 'bg-teal-600 hover:bg-teal-700 text-white shadow-xs'
                  }`}
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>
                    {mode === 'edit-component' ? 'Update Component' : 'Save Component'}
                  </span>
                </button>
                {canPlaceOnPlan && (
                  <button
                    type="button"
                    disabled={!canSave}
                    onClick={() => {
                      onSaveComponent(tpl, existingComponentId, true);
                      onClose();
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-teal-600 hover:bg-teal-700 text-white shadow-xs transition-colors disabled:opacity-40"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>
                      {mode === 'edit-component'
                        ? 'Update & Place'
                        : 'Save & Place on Plan'}
                    </span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
