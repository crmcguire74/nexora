import {
  FloorFurniture,
  FloorLevel,
  FloorOpening,
  FloorPlanData,
  FloorRoom,
  FloorWall,
  MeasurementUnit,
  SurfaceTextureId,
} from '../types/diagram';
import {
  clampOpeningRatioForWall,
  detectRoomsFromWalls,
  pointInPolygon,
  polygonCentroid,
} from './geometry';
import { FLOORPLAN_LIBRARY } from './libraries';
import { getDefaultAsset3DMetrics } from './floor3dAssets';
import { makeId } from './templates';

export const SLAB_THICKNESS_M = 0.22;

const VALID_FLOOR_MATERIALS: ReadonlySet<FloorRoom['floorMaterial']> = new Set([
  'hardwood',
  'walnut',
  'parquet',
  'carpet',
  'tile',
  'terrazzo',
  'concrete',
  'marble',
  'carrara',
  'stone',
  'slate',
  'solid',
]);

const VALID_OPENING_KINDS: ReadonlySet<FloorOpening['kind']> = new Set([
  'door',
  'double-door',
  'sliding-door',
  'window',
]);

// ==========================================
// Scanned Floor Plan Payload Types
// ==========================================

export interface ScannedWallInput {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind?: 'exterior' | 'interior';
  thickness?: number;
}

export interface ScannedOpeningInput {
  wallIndex: number;
  kind?: string;
  offsetRatio?: number;
  width?: number;
  swing?: 'left' | 'right';
  swingInward?: boolean;
}

export interface ScannedRoomInput {
  name: string;
  roomType?: string;
  floorMaterial?: string;
  centerX: number;
  centerY: number;
}

export interface ScannedFurnitureInput {
  type: string;
  label?: string;
  x: number;
  y: number;
  width?: number;
  depth?: number;
  rotation?: number;
}

export interface ScannedLevelInput {
  name: string;
  order?: number;
  wallHeight?: number;
  walls: ScannedWallInput[];
  openings?: ScannedOpeningInput[];
  rooms?: ScannedRoomInput[];
  furniture?: ScannedFurnitureInput[];
}

export interface ScannedFloorPlanPayload {
  title?: string;
  summary?: string;
  detectedUnit?: MeasurementUnit;
  levels: ScannedLevelInput[];
}

// ==========================================
// Multi-Level Structure Helpers
// ==========================================

export function recomputeLevelElevations(levels: FloorLevel[]): FloorLevel[] {
  const sorted = [...levels].sort((a, b) => a.order - b.order);
  let currentY = 0;
  return sorted.map((lvl, idx) => {
    const height = clampNumber(lvl.wallHeight, 1.8, 8.0, 2.75);
    const updated: FloorLevel = {
      ...lvl,
      order: idx,
      wallHeight: Number(height.toFixed(2)),
      elevation: Number(currentY.toFixed(2)),
    };
    currentY += height + SLAB_THICKNESS_M;
    return updated;
  });
}

/**
 * Lazily normalizes any legacy single-level FloorPlanData into a synchronized
 * multi-level structure while keeping top-level walls/openings/rooms/furniture in sync.
 */
export function ensureFloorLevels(fp: FloorPlanData): FloorPlanData {
  const fallbackHeight = clampNumber(fp.wallHeight, 1.8, 8.0, 2.75);

  if (!fp.levels || fp.levels.length === 0) {
    const baseLevel: FloorLevel = {
      id: fp.activeLevelId || 'lvl_ground',
      name: fp.floorName?.trim() || 'Level 1',
      order: 0,
      elevation: 0,
      wallHeight: fallbackHeight,
      walls: fp.walls,
      openings: fp.openings,
      rooms: fp.rooms,
      furniture: fp.furniture,
    };
    return {
      ...fp,
      levels: [baseLevel],
      activeLevelId: baseLevel.id,
      floorName: baseLevel.name,
      wallHeight: baseLevel.wallHeight,
      view3dScope: fp.view3dScope ?? 'active',
      showLevelUnderlay: fp.showLevelUnderlay ?? false,
    };
  }

  const ordered = recomputeLevelElevations(fp.levels);
  const active =
    ordered.find((l) => l.id === fp.activeLevelId) ?? ordered[0];

  return {
    ...fp,
    levels: ordered,
    activeLevelId: active.id,
    floorName: active.name,
    wallHeight: active.wallHeight,
    view3dScope: fp.view3dScope ?? 'active',
  };
}

/**
 * Writes the current top-level walls/openings/rooms/furniture/wallHeight back into
 * the active FloorLevel entry inside fp.levels[]. Call on every floorplan mutation
 * so 2D/3D/Inspector updates never desynchronize from multi-level storage.
 */
export function syncActiveLevelToLevels(fp: FloorPlanData): FloorPlanData {
  const normalized = ensureFloorLevels(fp);
  const activeId = normalized.activeLevelId!;
  const activeWallHeight = clampNumber(
    fp.wallHeight ?? normalized.wallHeight,
    1.8,
    8.0,
    2.75
  );

  const updatedLevels = recomputeLevelElevations(
    normalized.levels!.map((lvl) =>
      lvl.id === activeId
        ? {
            ...lvl,
            name: fp.floorName !== undefined ? fp.floorName : lvl.name,
            wallHeight: activeWallHeight,
            walls: fp.walls,
            openings: fp.openings,
            rooms: fp.rooms,
            furniture: fp.furniture,
          }
        : lvl
    )
  );

  const active = updatedLevels.find((l) => l.id === activeId) ?? updatedLevels[0];

  return {
    ...fp,
    levels: updatedLevels,
    activeLevelId: active.id,
    floorName: active.name,
    wallHeight: active.wallHeight,
    view3dScope: fp.view3dScope ?? normalized.view3dScope ?? 'active',
    showLevelUnderlay: fp.showLevelUnderlay ?? normalized.showLevelUnderlay ?? false,
  };
}

export function getOrderedLevels(fp: FloorPlanData): FloorLevel[] {
  return ensureFloorLevels(fp).levels!;
}

export function getActiveLevel(fp: FloorPlanData): FloorLevel {
  const normalized = ensureFloorLevels(fp);
  return (
    normalized.levels!.find((l) => l.id === normalized.activeLevelId) ??
    normalized.levels![0]
  );
}

export function getUnderlayLevel(fp: FloorPlanData): FloorLevel | null {
  const levels = getOrderedLevels(fp);
  if (levels.length < 2) return null;
  const activeId = ensureFloorLevels(fp).activeLevelId;
  const idx = levels.findIndex((l) => l.id === activeId);
  if (idx <= 0) return null;
  return levels[idx - 1];
}

export function switchFloorLevel(
  fp: FloorPlanData,
  targetLevelId: string
): FloorPlanData {
  const synced = syncActiveLevelToLevels(fp);
  const target = synced.levels!.find((l) => l.id === targetLevelId);
  if (!target) return synced;

  return {
    ...synced,
    activeLevelId: target.id,
    floorName: target.name,
    wallHeight: target.wallHeight,
    walls: target.walls,
    openings: target.openings,
    rooms: target.rooms,
    furniture: target.furniture,
  };
}

function cloneLevelContents(
  source: FloorLevel,
  mode: 'blank' | 'exterior' | 'duplicate'
): Pick<FloorLevel, 'walls' | 'openings' | 'rooms' | 'furniture'> {
  if (mode === 'blank') {
    return { walls: [], openings: [], rooms: [], furniture: [] };
  }

  const wallIdMap = new Map<string, string>();
  const sourceWalls =
    mode === 'exterior'
      ? (() => {
          const ext = source.walls.filter((w) => w.kind === 'exterior');
          return ext.length >= 3 ? ext : source.walls;
        })()
      : source.walls;

  const clonedWalls: FloorWall[] = sourceWalls.map((w) => {
    const newId = makeId('w');
    wallIdMap.set(w.id, newId);
    return { ...w, id: newId };
  });

  if (mode === 'exterior') {
    // Also carry vertical circulation (stairs/elevators) so stories align naturally
    const verticalFurn: FloorFurniture[] = source.furniture
      .filter(
        (f) =>
          f.type === 'stairs' ||
          f.type === 'spiral-stairs' ||
          f.type === 'elevator'
      )
      .map((f) => ({
        ...f,
        id: makeId('furn'),
      }));
    const rooms = detectRoomsFromWalls(clonedWalls, []);
    return {
      walls: clonedWalls,
      openings: [],
      rooms,
      furniture: verticalFurn,
    };
  }

  // Full duplicate
  const clonedOpenings: FloorOpening[] = source.openings
    .filter((op) => wallIdMap.has(op.wallId))
    .map((op) => ({
      ...op,
      id: makeId('op'),
      wallId: wallIdMap.get(op.wallId)!,
    }));

  const clonedRooms: FloorRoom[] = source.rooms.map((r) => ({
    ...r,
    id: makeId('room'),
    polygon: r.polygon.map((p) => ({ ...p })),
  }));

  const clonedFurniture: FloorFurniture[] = source.furniture.map((f) => ({
    ...f,
    id: makeId('furn'),
    customParts: f.customParts
      ? f.customParts.map((p) => ({
          ...p,
          points: p.points ? p.points.map((pt) => ({ ...pt })) : undefined,
        }))
      : undefined,
  }));

  return {
    walls: clonedWalls,
    openings: clonedOpenings,
    rooms: clonedRooms,
    furniture: clonedFurniture,
  };
}

export function addFloorLevel(
  fp: FloorPlanData,
  options: {
    name?: string;
    position?: 'above' | 'below';
    copyMode?: 'blank' | 'exterior' | 'duplicate';
    wallHeight?: number;
  } = {}
): FloorPlanData {
  const synced = syncActiveLevelToLevels(fp);
  const levels = synced.levels!;
  const active = getActiveLevel(synced);
  const position = options.position ?? 'above';
  const copyMode = options.copyMode ?? 'exterior';

  const cloned = cloneLevelContents(active, copyMode);
  const defaultName =
    options.name?.trim() ||
    (position === 'below'
      ? levels.some((l) => /basement/i.test(l.name))
        ? `Sub-Level ${levels.length}`
        : 'Basement'
      : `Level ${levels.length + 1}`);

  const newLevel: FloorLevel = {
    id: makeId('lvl'),
    name: defaultName,
    order: position === 'below' ? -1 : levels.length,
    elevation: 0,
    wallHeight: clampNumber(
      options.wallHeight ?? active.wallHeight,
      1.8,
      8.0,
      2.75
    ),
    ...cloned,
  };

  const nextLevels = recomputeLevelElevations(
    position === 'below' ? [newLevel, ...levels] : [...levels, newLevel]
  );
  const target = nextLevels.find((l) => l.id === newLevel.id)!;

  return {
    ...synced,
    levels: nextLevels,
    activeLevelId: target.id,
    floorName: target.name,
    wallHeight: target.wallHeight,
    walls: target.walls,
    openings: target.openings,
    rooms: target.rooms,
    furniture: target.furniture,
    showLevelUnderlay:
      position === 'above' && copyMode === 'blank'
        ? true
        : synced.showLevelUnderlay,
  };
}

export function deleteFloorLevel(
  fp: FloorPlanData,
  levelId: string
): FloorPlanData {
  const synced = syncActiveLevelToLevels(fp);
  const levels = synced.levels!;
  if (levels.length <= 1) return synced;

  const idx = levels.findIndex((l) => l.id === levelId);
  if (idx === -1) return synced;

  const remaining = recomputeLevelElevations(
    levels.filter((l) => l.id !== levelId)
  );
  const nextActive =
    synced.activeLevelId === levelId
      ? remaining[Math.max(0, idx - 1)] ?? remaining[0]
      : remaining.find((l) => l.id === synced.activeLevelId) ?? remaining[0];

  return {
    ...synced,
    levels: remaining,
    activeLevelId: nextActive.id,
    floorName: nextActive.name,
    wallHeight: nextActive.wallHeight,
    walls: nextActive.walls,
    openings: nextActive.openings,
    rooms: nextActive.rooms,
    furniture: nextActive.furniture,
    view3dScope: remaining.length === 1 ? 'active' : synced.view3dScope,
  };
}

export function renameFloorLevel(
  fp: FloorPlanData,
  levelId: string,
  name: string
): FloorPlanData {
  const synced = syncActiveLevelToLevels(fp);
  const clean = name.slice(0, 48);
  const nextLevels = synced.levels!.map((l) =>
    l.id === levelId ? { ...l, name: clean } : l
  );
  return {
    ...synced,
    levels: nextLevels,
    floorName: synced.activeLevelId === levelId ? clean : synced.floorName,
  };
}

export function updateFloorLevelHeight(
  fp: FloorPlanData,
  levelId: string,
  wallHeight: number
): FloorPlanData {
  const synced = syncActiveLevelToLevels(fp);
  const clamped = Number(clampNumber(wallHeight, 1.8, 8.0, 2.75).toFixed(2));
  const nextLevels = recomputeLevelElevations(
    synced.levels!.map((l) =>
      l.id === levelId ? { ...l, wallHeight: clamped } : l
    )
  );
  return {
    ...synced,
    levels: nextLevels,
    wallHeight: synced.activeLevelId === levelId ? clamped : synced.wallHeight,
  };
}

export function moveFloorLevelOrder(
  fp: FloorPlanData,
  levelId: string,
  direction: 'up' | 'down'
): FloorPlanData {
  const synced = syncActiveLevelToLevels(fp);
  const levels = [...synced.levels!];
  const idx = levels.findIndex((l) => l.id === levelId);
  if (idx === -1) return synced;
  const swapIdx = direction === 'up' ? idx + 1 : idx - 1;
  if (swapIdx < 0 || swapIdx >= levels.length) return synced;

  const temp = levels[idx];
  levels[idx] = levels[swapIdx];
  levels[swapIdx] = temp;

  const nextLevels = recomputeLevelElevations(
    levels.map((l, i) => ({ ...l, order: i }))
  );
  return {
    ...synced,
    levels: nextLevels,
  };
}

// ==========================================
// Scanned Floor Plan Normalization & Builder
// ==========================================

function clampNumber(val: unknown, min: number, max: number, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function normalizeFloorMaterial(raw: string | undefined, roomName: string): FloorRoom['floorMaterial'] {
  const lower = (raw || '').toLowerCase().trim();
  if (VALID_FLOOR_MATERIALS.has(lower as FloorRoom['floorMaterial'])) {
    return lower as FloorRoom['floorMaterial'];
  }
  const combined = `${lower} ${roomName.toLowerCase()}`;
  if (/bath|powder|toilet|wc|shower|laundry|mudroom/.test(combined)) return 'tile';
  if (/kitchen|pantry/.test(combined)) return 'terrazzo';
  if (/garage|basement|utility|mechanical|storage|patio|deck|porch/.test(combined)) return 'concrete';
  if (/bed|closet|wardrobe|nursery|master/.test(combined)) return 'carpet';
  if (/foyer|entry|lobby|vestibule/.test(combined)) return 'marble';
  return 'hardwood';
}

const FURNITURE_LIBRARY_BY_TYPE = new Map(
  FLOORPLAN_LIBRARY.filter((i) => i.floorItemKind === 'furniture').map((i) => [
    i.type,
    i,
  ])
);

const FURNITURE_ALIAS_MAP: Record<string, string> = {
  couch: 'sofa',
  loveseat: 'sofa',
  sectional: 'sectional-sofa',
  chair: 'armchair',
  recliner: 'armchair',
  table: 'dining-table',
  'dining table': 'dining-table',
  dining: 'dining-table',
  'coffee table': 'coffee-table',
  tv: 'tv-console',
  media: 'tv-console',
  'queen-bed': 'bed',
  'double-bed': 'bed',
  'master-bed': 'king-bed',
  'single-bed': 'twin-bed',
  closet: 'wardrobe',
  dresser: 'wardrobe',
  kitchen: 'kitchen-counter',
  counter: 'kitchen-counter',
  sink: 'vanity',
  island: 'kitchen-island',
  range: 'stove',
  oven: 'stove',
  refrigerator: 'fridge',
  tub: 'bathtub',
  bath: 'bathtub',
  wc: 'toilet',
  washer: 'washer-dryer',
  dryer: 'washer-dryer',
  laundry: 'washer-dryer',
  stair: 'stairs',
  staircase: 'stairs',
  stairway: 'stairs',
  lift: 'elevator',
  car: 'car-sedan',
  vehicle: 'car-sedan',
  truck: 'car-suv',
  suv: 'car-suv',
  office: 'desk',
  workstation: 'desk',
  conference: 'conference-table',
  pool: 'swimming-pool',
};

function resolveFurnitureLibraryItem(rawType: string, label?: string) {
  const clean = (rawType || '').toLowerCase().trim().replace(/\s+/g, '-');
  if (FURNITURE_LIBRARY_BY_TYPE.has(clean)) {
    return FURNITURE_LIBRARY_BY_TYPE.get(clean)!;
  }
  const alias = FURNITURE_ALIAS_MAP[clean] || FURNITURE_ALIAS_MAP[(rawType || '').toLowerCase().trim()];
  if (alias && FURNITURE_LIBRARY_BY_TYPE.has(alias)) {
    return FURNITURE_LIBRARY_BY_TYPE.get(alias)!;
  }
  const hint = `${clean} ${(label || '').toLowerCase()}`;
  for (const [key, mapped] of Object.entries(FURNITURE_ALIAS_MAP)) {
    if (hint.includes(key) && FURNITURE_LIBRARY_BY_TYPE.has(mapped)) {
      return FURNITURE_LIBRARY_BY_TYPE.get(mapped)!;
    }
  }
  return FURNITURE_LIBRARY_BY_TYPE.get('desk') ?? FLOORPLAN_LIBRARY[0];
}

function normalizeScannedLevel(
  input: ScannedLevelInput,
  index: number,
  defaultWallHeight: number
): FloorLevel {
  const wallHeight = Number(
    clampNumber(input.wallHeight, 2.0, 6.0, defaultWallHeight).toFixed(2)
  );

  // 1. Clean & snap wall endpoints so corners close watertightly for auto room detection
  const rawWalls = (Array.isArray(input.walls) ? input.walls : []).slice(0, 140);
  const snappedVertices: Array<{ x: number; y: number }> = [];

  const snapVertex = (rx: number, ry: number): { x: number; y: number } => {
    const x = clampNumber(rx, -40, 120, 0);
    const y = clampNumber(ry, -40, 120, 0);
    for (const v of snappedVertices) {
      if (Math.hypot(v.x - x, v.y - y) <= 0.24) {
        return { x: v.x, y: v.y };
      }
    }
    const created = {
      x: Number((Math.round(x * 20) / 20).toFixed(2)),
      y: Number((Math.round(y * 20) / 20).toFixed(2)),
    };
    snappedVertices.push(created);
    return created;
  };

  const walls: FloorWall[] = [];
  const wallIndexToId = new Map<number, string>();

  rawWalls.forEach((rw, rawIdx) => {
    let x1 = clampNumber(rw.x1, -40, 120, 0);
    let y1 = clampNumber(rw.y1, -40, 120, 0);
    let x2 = clampNumber(rw.x2, -40, 120, 0);
    let y2 = clampNumber(rw.y2, -40, 120, 0);

    // Rectify near-orthogonal walls (within ~3.5°) so architectural lines stay crisp
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 0.28) return;
    if (Math.abs(dy) / len < 0.06) {
      const avgY = (y1 + y2) / 2;
      y1 = avgY;
      y2 = avgY;
    } else if (Math.abs(dx) / len < 0.06) {
      const avgX = (x1 + x2) / 2;
      x1 = avgX;
      x2 = avgX;
    }

    const p1 = snapVertex(x1, y1);
    const p2 = snapVertex(x2, y2);
    if (Math.hypot(p2.x - p1.x, p2.y - p1.y) < 0.28) return;

    const kind = rw.kind === 'exterior' ? 'exterior' : 'interior';
    const thickness = Number(
      clampNumber(
        rw.thickness,
        0.1,
        0.45,
        kind === 'exterior' ? 0.24 : 0.14
      ).toFixed(2)
    );
    const wallId = makeId('w');
    wallIndexToId.set(rawIdx, wallId);
    walls.push({
      id: wallId,
      x1: p1.x,
      y1: p1.y,
      x2: p2.x,
      y2: p2.y,
      thickness,
      kind,
      height: wallHeight,
      color: '#F5F3EE',
      texture: 'plaster',
    });
  });

  // Snap near-touching wall endpoints onto nearby wall segments (closes tiny 0.1–0.28m AI gaps at T-junctions)
  for (let i = 0; i < walls.length; i++) {
    const w = walls[i];
    const snapEnd = (ex: number, ey: number): { x: number; y: number } => {
      let bestDist = 0.28;
      let bestPt = { x: ex, y: ey };
      for (let j = 0; j < walls.length; j++) {
        if (i === j) continue;
        const other = walls[j];
        const dx = other.x2 - other.x1;
        const dy = other.y2 - other.y1;
        const lenSq = dx * dx + dy * dy;
        if (lenSq < 1e-4) continue;
        const t = Math.max(0, Math.min(1, ((ex - other.x1) * dx + (ey - other.y1) * dy) / lenSq));
        const px = other.x1 + t * dx;
        const py = other.y1 + t * dy;
        const d = Math.hypot(ex - px, ey - py);
        if (d > 0.005 && d < bestDist) {
          bestDist = d;
          bestPt = { x: Number(px.toFixed(2)), y: Number(py.toFixed(2)) };
        }
      }
      return bestPt;
    };
    const s1 = snapEnd(w.x1, w.y1);
    const s2 = snapEnd(w.x2, w.y2);
    if (Math.hypot(s2.x - s1.x, s2.y - s1.y) >= 0.25) {
      w.x1 = s1.x;
      w.y1 = s1.y;
      w.x2 = s2.x;
      w.y2 = s2.y;
    }
  }

  // Normalize origin so min coordinate starts cleanly at (1, 1) if shifted far away
  let shiftX = 0;
  let shiftY = 0;
  if (walls.length > 0) {
    let minX = Infinity;
    let minY = Infinity;
    for (const w of walls) {
      minX = Math.min(minX, w.x1, w.x2);
      minY = Math.min(minY, w.y1, w.y2);
    }
    if (minX < 0.2 || minX > 4 || minY < 0.2 || minY > 4) {
      shiftX = Number((1 - minX).toFixed(2));
      shiftY = Number((1 - minY).toFixed(2));
      for (const w of walls) {
        w.x1 = Number((w.x1 + shiftX).toFixed(2));
        w.y1 = Number((w.y1 + shiftY).toFixed(2));
        w.x2 = Number((w.x2 + shiftX).toFixed(2));
        w.y2 = Number((w.y2 + shiftY).toFixed(2));
      }
    }
  }

  // 2. Openings mapped onto validated walls
  const openings: FloorOpening[] = [];
  const rawOpenings = (Array.isArray(input.openings) ? input.openings : []).slice(0, 80);
  for (const ro of rawOpenings) {
    const wallId = wallIndexToId.get(Number(ro.wallIndex));
    if (!wallId) continue;
    const hostWall = walls.find((w) => w.id === wallId);
    if (!hostWall) continue;
    const wallLen = Math.hypot(hostWall.x2 - hostWall.x1, hostWall.y2 - hostWall.y1);
    if (wallLen < 0.55) continue;

    const rawKind = (ro.kind || 'door').toLowerCase().trim();
    const kind: FloorOpening['kind'] = VALID_OPENING_KINDS.has(
      rawKind as FloorOpening['kind']
    )
      ? (rawKind as FloorOpening['kind'])
      : rawKind.includes('window')
      ? 'window'
      : rawKind.includes('slid')
      ? 'sliding-door'
      : rawKind.includes('double')
      ? 'double-door'
      : 'door';

    const defaultW =
      kind === 'double-door'
        ? 1.5
        : kind === 'sliding-door'
        ? 2.0
        : kind === 'window'
        ? 1.4
        : 0.9;
    const maxAllowedW = Math.max(0.5, wallLen - 0.16);
    const width = Number(
      clampNumber(ro.width, 0.5, Math.min(4.8, maxAllowedW), Math.min(defaultW, maxAllowedW)).toFixed(2)
    );
    const offsetRatio = clampOpeningRatioForWall(
      clampNumber(ro.offsetRatio, 0.08, 0.92, 0.5),
      width,
      hostWall
    );

    openings.push({
      id: makeId('op'),
      wallId,
      kind,
      offsetRatio,
      width,
      swing: ro.swing === 'left' ? 'left' : 'right',
      swingInward: ro.swingInward !== false,
    });
  }

  // 3. Auto-detect rooms from closed wall loops and apply AI-detected room names & materials
  const detectedRooms = detectRoomsFromWalls(walls, []);
  const rawRooms = (Array.isArray(input.rooms) ? input.rooms : []).slice(0, 40);
  const usedRoomLabels = new Set<number>();

  const rooms: FloorRoom[] = detectedRooms.map((room) => {
    // First look for a scanned room center inside this room polygon
    let matchIdx = -1;
    for (let i = 0; i < rawRooms.length; i++) {
      if (usedRoomLabels.has(i)) continue;
      const rx = clampNumber(rawRooms[i].centerX, -40, 120, 0) + shiftX;
      const ry = clampNumber(rawRooms[i].centerY, -40, 120, 0) + shiftY;
      if (pointInPolygon({ x: rx, y: ry }, room.polygon, 0.25)) {
        matchIdx = i;
        break;
      }
    }
    // Fallback: closest unmatched label within 2.5m of polygon centroid
    if (matchIdx === -1) {
      const c = polygonCentroid(room.polygon);
      let bestDist = 2.6;
      for (let i = 0; i < rawRooms.length; i++) {
        if (usedRoomLabels.has(i)) continue;
        const rx = clampNumber(rawRooms[i].centerX, -40, 120, 0) + shiftX;
        const ry = clampNumber(rawRooms[i].centerY, -40, 120, 0) + shiftY;
        const d = Math.hypot(c.x - rx, c.y - ry);
        if (d < bestDist) {
          bestDist = d;
          matchIdx = i;
        }
      }
    }

    if (matchIdx !== -1) {
      usedRoomLabels.add(matchIdx);
      const spec = rawRooms[matchIdx];
      const cleanName = (spec.name || room.name).trim().slice(0, 48);
      return {
        ...room,
        name: cleanName || room.name,
        roomType: (spec.roomType || cleanName || 'Room').trim().slice(0, 32),
        floorMaterial: normalizeFloorMaterial(spec.floorMaterial, cleanName),
        color: '#FFFFFF',
      };
    }

    return room;
  });

  // 4. Furniture & fixtures
  const furniture: FloorFurniture[] = [];
  const rawFurniture = (Array.isArray(input.furniture) ? input.furniture : []).slice(0, 90);
  for (const rf of rawFurniture) {
    const libItem = resolveFurnitureLibraryItem(rf.type, rf.label);
    const metrics = getDefaultAsset3DMetrics(libItem.type);
    const fx = Number((clampNumber(rf.x, -40, 120, 2) + shiftX).toFixed(2));
    const fy = Number((clampNumber(rf.y, -40, 120, 2) + shiftY).toFixed(2));
    const width = Number(
      clampNumber(rf.width, 0.3, 8.0, libItem.realWidthM ?? 1.2).toFixed(2)
    );
    const depth = Number(
      clampNumber(rf.depth, 0.25, 8.0, libItem.realDepthM ?? 0.8).toFixed(2)
    );
    const rotation = Math.round(clampNumber(rf.rotation, -360, 360, 0) / 15) * 15;

    furniture.push({
      id: makeId('furn'),
      type: libItem.type,
      label: (rf.label || libItem.label).trim().slice(0, 42) || libItem.label,
      x: fx,
      y: fy,
      width,
      depth,
      height: metrics.height,
      rotation: ((rotation % 360) + 360) % 360,
      color: libItem.fill,
      texture: metrics.defaultTexture as SurfaceTextureId,
      layerId: 'layer-furniture',
    });
  }

  return {
    id: makeId('lvl'),
    name: (input.name || `Level ${index + 1}`).trim().slice(0, 40) || `Level ${index + 1}`,
    order: Number.isFinite(Number(input.order)) ? Number(input.order) : index,
    elevation: 0,
    wallHeight,
    walls,
    openings,
    rooms,
    furniture,
  };
}

export function buildLevelsFromScannedPayload(
  payload: ScannedFloorPlanPayload,
  defaultWallHeight = 2.75
): FloorLevel[] {
  const rawLevels = Array.isArray(payload.levels) ? payload.levels : [];
  if (rawLevels.length === 0) return [];

  const normalized = rawLevels.map((lvl, idx) =>
    normalizeScannedLevel(lvl, idx, defaultWallHeight)
  );
  return recomputeLevelElevations(normalized);
}

export function applyScannedFloorPlan(
  currentFp: FloorPlanData,
  payload: ScannedFloorPlanPayload,
  mode: 'replace' | 'append'
): FloorPlanData {
  const synced = syncActiveLevelToLevels(currentFp);
  const scannedLevels = buildLevelsFromScannedPayload(
    payload,
    synced.wallHeight ?? 2.75
  );
  if (scannedLevels.length === 0) return synced;

  const combinedLevels =
    mode === 'append'
      ? recomputeLevelElevations([
          ...synced.levels!,
          ...scannedLevels.map((l, i) => ({
            ...l,
            order: synced.levels!.length + i,
          })),
        ])
      : scannedLevels;

  const targetLevel =
    mode === 'append'
      ? combinedLevels[synced.levels!.length] ?? combinedLevels[0]
      : combinedLevels[0];

  return {
    ...synced,
    unit: payload.detectedUnit && mode === 'replace' ? payload.detectedUnit : synced.unit,
    levels: combinedLevels,
    activeLevelId: targetLevel.id,
    floorName: targetLevel.name,
    wallHeight: targetLevel.wallHeight,
    walls: targetLevel.walls,
    openings: targetLevel.openings,
    rooms: targetLevel.rooms,
    furniture: targetLevel.furniture,
    view3dScope: combinedLevels.length > 1 ? 'all' : 'active',
  };
}
