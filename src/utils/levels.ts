/**
 * Utility condivise per la gestione di edifici multi-piano in PianteStudio:
 * - Normalizzazione retrocompatibile di progetti singoli/multi-livello
 * - Calcolo automatico delle quote verticali (elevationY) in metri reali
 * - Identificazione del livello di riferimento "Ghost" (carta lucida 2D)
 * - Calcolo del bounding box globale su tutti i piani dell'edificio
 */
import type { FloorLevel, ProjectData, RoofConfig } from '../types/project';
import { getWallsBounds } from './geometry';
import { cloneRoofConfig } from './roof';

export interface LevelWithElevation extends FloorLevel {
  /** Quota altimetrica del piano di calpestio in metri (Piano Terra = 0.00 m) */
  elevationY: number;
  /** Sigla compatta (es. S1, PT, P1, P2, ST) */
  shortCode: string;
}

export function getLevelShortCode(order: number, roof?: RoofConfig): string {
  if (roof?.enabled) return 'ST';
  if (order === 0) return 'PT';
  if (order > 0) return `P${order}`;
  return `S${Math.abs(order)}`;
}

export function defaultLevelName(order: number): string {
  if (order === 0) return 'Piano Terra';
  if (order === 1) return 'Piano Primo';
  if (order === 2) return 'Piano Secondo';
  if (order === 3) return 'Piano Terzo';
  if (order === -1) return 'Seminterrato';
  if (order < -1) return `Interrato ${order}`;
  return `Piano ${order}`;
}

export function cloneFloorLevel(lvl: FloorLevel): FloorLevel {
  const clonedFinishes = lvl.roomFinishes
    ? Object.fromEntries(
        Object.entries(lvl.roomFinishes).map(([k, v]) => [
          k,
          { ...v, anchor: v.anchor ? { ...v.anchor } : undefined },
        ])
      )
    : undefined;
  return {
    ...lvl,
    floorplan: lvl.floorplan ? { ...lvl.floorplan } : null,
    calibration: {
      ...lvl.calibration,
      pointA: lvl.calibration.pointA ? { ...lvl.calibration.pointA } : null,
      pointB: lvl.calibration.pointB ? { ...lvl.calibration.pointB } : null,
    },
    walls: lvl.walls.map((w) => ({
      ...w,
      start: { ...w.start },
      end: { ...w.end },
    })),
    openings: lvl.openings.map((o) => ({ ...o })),
    furniture: lvl.furniture.map((f) => ({ ...f })),
    roomFinishes: clonedFinishes,
    roof: cloneRoofConfig(lvl.roof),
  };
}

/**
 * Assicura che il progetto abbia sempre un array `levels` valido (almeno 1 livello)
 * e che i campi top-level (`walls`, `openings`, `furniture`, `floorplan`, `calibration`)
 * siano sincronizzati con il livello attivo.
 */
export function ensureProjectLevels(p: ProjectData): ProjectData {
  if (!Array.isArray(p.levels) || p.levels.length === 0) {
    const inferredHeight =
      p.walls.length > 0
        ? Math.max(2.0, Math.min(5.0, p.walls.reduce((m, w) => Math.max(m, w.height), 2.7)))
        : 2.7;
    const baseLevel: FloorLevel = {
      id: 'level_0',
      name: 'Piano Terra',
      order: 0,
      floorHeight: Number(inferredHeight.toFixed(2)),
      slabThickness: 0.25,
      floorplan: p.floorplan,
      calibration: p.calibration,
      walls: p.walls,
      openings: p.openings,
      furniture: p.furniture,
      roomFinishes: p.roomFinishes,
      roof: p.roof,
    };
    return {
      ...p,
      version: '2.0',
      levels: [baseLevel],
      activeLevelId: baseLevel.id,
    };
  }

  const activeId = p.levels.some((l) => l.id === p.activeLevelId)
    ? (p.activeLevelId as string)
    : p.levels[0].id;

  const syncedLevels = p.levels.map((l) =>
    l.id === activeId
      ? {
          ...l,
          floorplan: p.floorplan,
          calibration: p.calibration,
          walls: p.walls,
          openings: p.openings,
          furniture: p.furniture,
          roomFinishes: p.roomFinishes,
          roof: p.roof,
        }
      : l
  );

  return {
    ...p,
    levels: syncedLevels,
    activeLevelId: activeId,
  };
}

/**
 * Restituisce tutti i piani ordinati dal basso verso l'alto con la loro quota `elevationY`.
 * Il Piano Terra (order === 0, o il primo piano >= 0) si trova a quota 0.00 m.
 */
export function getOrderedLevelsWithElevation(project: ProjectData): LevelWithElevation[] {
  const normalized = ensureProjectLevels(project);
  const sorted = [...(normalized.levels ?? [])].sort((a, b) => a.order - b.order);
  if (sorted.length === 0) return [];

  // Trova l'indice di riferimento a quota 0 (preferibilmente order === 0, altrimenti primo >= 0)
  let zeroIdx = sorted.findIndex((l) => l.order === 0);
  if (zeroIdx === -1) {
    zeroIdx = sorted.findIndex((l) => l.order > 0);
  }
  if (zeroIdx === -1) {
    zeroIdx = sorted.length - 1;
  }

  const elevations = new Array<number>(sorted.length).fill(0);

  // Calcola quote sopra lo zero
  for (let i = zeroIdx + 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const prevWallH =
      prev.walls.length > 0
        ? Math.max(prev.floorHeight, prev.walls.reduce((m, w) => Math.max(m, w.height), prev.floorHeight))
        : prev.floorHeight;
    elevations[i] = Number((elevations[i - 1] + prevWallH + (prev.slabThickness || 0.25)).toFixed(3));
  }

  // Calcola quote sotto lo zero (seminterrati)
  for (let i = zeroIdx - 1; i >= 0; i--) {
    const cur = sorted[i];
    const curWallH =
      cur.walls.length > 0
        ? Math.max(cur.floorHeight, cur.walls.reduce((m, w) => Math.max(m, w.height), cur.floorHeight))
        : cur.floorHeight;
    elevations[i] = Number((elevations[i + 1] - (curWallH + (cur.slabThickness || 0.25))).toFixed(3));
  }

  return sorted.map((l, idx) => ({
    ...l,
    elevationY: elevations[idx],
    shortCode: getLevelShortCode(l.order, l.roof),
  }));
}

/** Restituisce il livello di riferimento (piano immediatamente inferiore, o superiore se si è al piano più basso) per l'overlay Ghost 2D */
export function getReferenceGhostLevel(project: ProjectData): LevelWithElevation | null {
  const ordered = getOrderedLevelsWithElevation(project);
  if (ordered.length <= 1) return null;
  const activeIdx = ordered.findIndex((l) => l.id === project.activeLevelId);
  if (activeIdx === -1) return null;
  if (activeIdx > 0) return ordered[activeIdx - 1];
  return ordered[1] ?? null;
}

/** Calcola il bounding box globale che racchiude tutti i muri e mobili di tutti i piani */
export function getAllLevelsBounds(levels: FloorLevel[]): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  centerX: number;
  centerY: number;
  width: number;
  height: number;
} {
  const allWalls = levels.flatMap((l) => l.walls.filter((w) => !w.demolished));
  const base = getWallsBounds(allWalls);
  let minX = base.minX;
  let maxX = base.maxX;
  let minY = base.minY;
  let maxY = base.maxY;

  for (const lvl of levels) {
    for (const f of lvl.furniture) {
      const r = Math.max(f.width, f.depth) / 2;
      minX = Math.min(minX, f.x - r);
      maxX = Math.max(maxX, f.x + r);
      minY = Math.min(minY, f.y - r);
      maxY = Math.max(maxY, f.y + r);
    }
  }

  return {
    minX,
    maxX,
    minY,
    maxY,
    centerX: (minX + maxX) / 2,
    centerY: (minY + maxY) / 2,
    width: Math.max(2, maxX - minX),
    height: Math.max(2, maxY - minY),
  };
}
