/**
 * Motore geometrico e analitico per Sottotetti / Mansarde (abitabili o di servizio) in PianteStudio:
 * - Altezza esatta dell'intradosso tetto in qualunque punto (x, y) per 1 falda, 2 falde, 4 falde e piano
 * - Calcolo pendenze, normali 3D, posizioni lucernari (Velux) e linee di colmo / iso-altezze 2D
 * - Verifica abitabilità per stanza (altezza media ponderata, superficie utile >= 1.50 m, zona bassa)
 * - Rilevamento collisioni in altezza tra arredi e falde inclinate
 * - Calcolo aree reali di pareti sagomate e soffitto spiovente per computo vernice / impianti
 */
import type {
  Furniture,
  Point2D,
  RoofConfig,
  RoofInnerFinish,
  RoofOuterMaterial,
  RoofShedHighSide,
  RoofType,
  Wall,
} from '../types/project';
import { getFurnitureCorners, getWallsBounds, wallLength } from './geometry';
import type { DetectedRoom } from './rooms';

export interface RoofFootprintBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
}

export type RoofSlopeFaceId = 'north' | 'south' | 'west' | 'east' | 'flat';

export interface RoofSlopeInfo {
  /** Altezza interna intradosso tetto (m) al punto (x, y) */
  height: number;
  /** Faccia della falda su cui cade il punto */
  faceId: RoofSlopeFaceId;
  /** Normale unitaria uscente verso l'alto in coordinate 3D Three.js (X = worldX, Y = up, Z = worldY) */
  normal: [number, number, number];
  /** Angolo di inclinazione della falda rispetto all'orizzontale (radianti, >= 0) */
  slopeAngleRad: number;
  /** Direzione di massima pendenza discendente in pianta 2D (versore dx, dy) */
  downSlopeDir2D: Point2D;
}

export interface RoofIsoSegment {
  a: Point2D;
  b: Point2D;
  heightM: number;
}

export interface RoofOverlay2DGeometry {
  ridgeSegments: Array<{ a: Point2D; b: Point2D }>;
  hipSegments: Array<{ a: Point2D; b: Point2D }>;
  isoSegments: RoofIsoSegment[];
  /** Poligoni della zona a bassa altezza (h < habitableMinHeight, es. < 1.50 m) */
  lowZones: Point2D[][];
  /** Frecce di pendenza (da punto più alto a punto più basso lungo ogni falda) */
  slopeArrows: Array<{ from: Point2D; to: Point2D; pitchDeg: number }>;
}

export interface RoomAtticMetrics {
  roomId: string;
  totalAreaSqm: number;
  /** Superficie con altezza >= habitableMinHeight (default 1.50 m) */
  usableAreaSqm: number;
  /** Superficie con altezza < habitableMinHeight (ripostigli / armadi bassi) */
  lowAreaSqm: number;
  /** Altezza media ponderata su tutta la stanza (m) */
  avgHeightM: number;
  /** Altezza media ponderata sulla superficie utile >= soglia (m, riferimento normativo italiano) */
  usableAvgHeightM: number;
  minHeightM: number;
  maxHeightM: number;
  /** Soglia minima richiesta per abitabilità (2.40 m locali principali, 2.20 m accessori/bagni) */
  requiredAvgM: number;
  /** Esito verifica indicativa di abitabilità */
  isHabitable: boolean;
}

export interface FurnitureRoofCollision {
  furnitureId: string;
  requiredHeightM: number;
  availableHeightM: number;
  message: string;
}

export const ROOF_TYPE_LABELS: Record<RoofType, string> = {
  gable: '2 falde (Capanna)',
  shed: '1 falda (Inclinato)',
  hip: '4 falde (Padiglione)',
  flat: 'Tetto piano',
};

export const ROOF_OUTER_MATERIAL_LABELS: Record<RoofOuterMaterial, string> = {
  terracotta: 'Tegole / Coppi',
  slate: 'Ardesia scura',
  metal: 'Lamiera aggraffata',
  wood: 'Scandole legno',
};

export const ROOF_INNER_FINISH_LABELS: Record<RoofInnerFinish, string> = {
  wood_beams: 'Legno con travi a vista',
  wood_white: 'Legno sbiancato + travi',
  plaster: 'Intonaco bianco',
};

export const ROOF_SHED_SIDE_LABELS: Record<RoofShedHighSide, string> = {
  north: 'Alto in alto (Nord)',
  south: 'Alto in basso (Sud)',
  west: 'Alto a sinistra (Ovest)',
  east: 'Alto a destra (Est)',
};

export function createDefaultRoofConfig(enabled = true): RoofConfig {
  return {
    enabled,
    type: 'gable',
    ridgeDirection: 'x',
    ridgePosition: 0.5,
    shedHighSide: 'north',
    eaveHeight: 1.35,
    ridgeHeight: 3.1,
    overhang: 0.45,
    thickness: 0.24,
    outerMaterial: 'terracotta',
    innerFinish: 'wood_beams',
    showOverlay2D: true,
    habitableMinHeight: 1.5,
    skylights: [],
  };
}

export function cloneRoofConfig(roof?: RoofConfig): RoofConfig | undefined {
  if (!roof) return undefined;
  return {
    ...roof,
    skylights: (roof.skylights ?? []).map((s) => ({ ...s })),
  };
}

/** Calcola il perimetro esterno dei muri attivi (includendo metà spessore muro per allineare la gronda) */
export function getRoofFootprintBounds(walls: Wall[]): RoofFootprintBounds {
  const active = walls.filter((w) => !w.demolished);
  if (active.length === 0) {
    return {
      minX: 0,
      maxX: 8,
      minY: 0,
      maxY: 6,
      width: 8,
      height: 6,
      centerX: 4,
      centerY: 3,
    };
  }
  const base = getWallsBounds(active);
  let pad = 0.1;
  for (const w of active) {
    pad = Math.max(pad, w.thickness / 2);
  }
  pad = Math.min(0.25, pad);
  const minX = base.minX - pad;
  const maxX = base.maxX + pad;
  const minY = base.minY - pad;
  const maxY = base.maxY + pad;
  const width = Math.max(1.2, maxX - minX);
  const height = Math.max(1.2, maxY - minY);
  return {
    minX,
    maxX,
    minY,
    maxY,
    width,
    height,
    centerX: (minX + maxX) / 2,
    centerY: (minY + maxY) / 2,
  };
}

/**
 * Restituisce altezza intradosso, faccia attiva e normale 3D della falda in un punto (x, y).
 * Funziona anche fuori dal perimetro (sporgenza gronda), continuando il piano della falda.
 */
export function getRoofSlopeInfoAt(
  x: number,
  y: number,
  roof: RoofConfig,
  bounds: RoofFootprintBounds
): RoofSlopeInfo {
  const eave = Math.max(0, roof.eaveHeight);
  const eaveSecond = Math.max(0, roof.eaveHeightSecond ?? roof.eaveHeight);
  const ridge = Math.max(eave, eaveSecond, roof.ridgeHeight);
  const dH = ridge - eave;
  const dHSecond = ridge - eaveSecond;

  if (roof.type === 'flat' || (dH < 0.005 && dHSecond < 0.005)) {
    return {
      height: ridge,
      faceId: 'flat',
      normal: [0, 1, 0],
      slopeAngleRad: 0,
      downSlopeDir2D: { x: 0, y: 1 },
    };
  }

  const makePlaneInfo = (
    height: number,
    faceId: RoofSlopeFaceId,
    dhDx: number,
    dhDy: number
  ): RoofSlopeInfo => {
    // Piano: Y = h(X, Z) -> normale uscente verso +Y è (-dh/dX, 1, -dh/dZ) normalizzato
    const nx = -dhDx;
    const ny = 1;
    const nz = -dhDy;
    const nLen = Math.hypot(nx, ny, nz) || 1;
    const gradLen = Math.hypot(dhDx, dhDy);
    const slopeAngleRad = Math.atan(gradLen);
    const downSlopeDir2D =
      gradLen > 1e-6
        ? { x: -dhDx / gradLen, y: -dhDy / gradLen }
        : { x: 0, y: 1 };
    return {
      height,
      faceId,
      normal: [nx / nLen, ny / nLen, nz / nLen],
      slopeAngleRad,
      downSlopeDir2D,
    };
  };

  if (roof.type === 'gable') {
    const pos = Math.max(0.15, Math.min(0.85, roof.ridgePosition ?? 0.5));
    if (roof.ridgeDirection === 'x') {
      const ridgeY = bounds.minY + pos * bounds.height;
      if (y <= ridgeY) {
        const span = Math.max(0.2, ridgeY - bounds.minY);
        const slope = dH / span; // dh/dy > 0 (sale verso colmo)
        const h = ridge - (ridgeY - y) * slope;
        return makePlaneInfo(h, 'north', 0, slope);
      } else {
        const span = Math.max(0.2, bounds.maxY - ridgeY);
        const slope = dHSecond / span; // dh/dy < 0 (scende verso gronda opposta oltre il colmo)
        const h = ridge - (y - ridgeY) * slope;
        return makePlaneInfo(h, 'south', 0, -slope);
      }
    } else {
      const ridgeX = bounds.minX + pos * bounds.width;
      if (x <= ridgeX) {
        const span = Math.max(0.2, ridgeX - bounds.minX);
        const slope = dH / span; // dh/dx > 0
        const h = ridge - (ridgeX - x) * slope;
        return makePlaneInfo(h, 'west', slope, 0);
      } else {
        const span = Math.max(0.2, bounds.maxX - ridgeX);
        const slope = dHSecond / span; // dh/dx < 0 (oltre il colmo)
        const h = ridge - (x - ridgeX) * slope;
        return makePlaneInfo(h, 'east', -slope, 0);
      }
    }
  }

  if (roof.type === 'shed') {
    const side: RoofShedHighSide = roof.shedHighSide ?? 'north';
    if (side === 'north') {
      const slope = dH / Math.max(0.2, bounds.height);
      return makePlaneInfo(ridge - (y - bounds.minY) * slope, 'south', 0, -slope);
    }
    if (side === 'south') {
      const slope = dH / Math.max(0.2, bounds.height);
      return makePlaneInfo(ridge - (bounds.maxY - y) * slope, 'north', 0, slope);
    }
    if (side === 'west') {
      const slope = dH / Math.max(0.2, bounds.width);
      return makePlaneInfo(ridge - (x - bounds.minX) * slope, 'east', -slope, 0);
    }
    const slope = dH / Math.max(0.2, bounds.width);
    return makePlaneInfo(ridge - (bounds.maxX - x) * slope, 'west', slope, 0);
  }

  // Tetto a 4 falde (padiglione / hip): tutte e 4 le falde hanno la stessa pendenza dH / halfSpan
  const halfSpan = Math.max(0.2, Math.min(bounds.width, bounds.height) / 2);
  const slope = dH / halfSpan;
  const dNorth = y - bounds.minY;
  const dSouth = bounds.maxY - y;
  const dWest = x - bounds.minX;
  const dEast = bounds.maxX - x;

  const minD = Math.min(dNorth, dSouth, dWest, dEast);
  const h = eave + Math.min(halfSpan, minD) * slope;

  if (dNorth <= dSouth && dNorth <= dWest && dNorth <= dEast) {
    return makePlaneInfo(h, 'north', 0, slope);
  }
  if (dSouth <= dNorth && dSouth <= dWest && dSouth <= dEast) {
    return makePlaneInfo(h, 'south', 0, -slope);
  }
  if (dWest <= dEast) {
    return makePlaneInfo(h, 'west', slope, 0);
  }
  return makePlaneInfo(h, 'east', -slope, 0);
}

/** Altezza intradosso tetto al punto (x, y) in metri (clamped >= 0.05 m per sicurezza) */
export function getRoofInteriorHeightAt(
  x: number,
  y: number,
  roof: RoofConfig,
  bounds: RoofFootprintBounds
): number {
  return Math.max(0.05, getRoofSlopeInfoAt(x, y, roof, bounds).height);
}

/**
 * Restituisce l'altezza massima effettiva di un muro nel punto (x, y) quando il livello ha un tetto attivo:
 * - I muri standard (height >= 2.0 m) si adattano automaticamente fino all'intradosso della falda (anche fino al colmo!)
 * - I muretti bassi / parapetti (height < 2.0 m) mantengono la loro altezza, tagliati solo se superano la falda.
 */
export function getEffectiveWallHeightAt(
  wall: Wall,
  worldX: number,
  worldY: number,
  roof: RoofConfig | undefined,
  bounds: RoofFootprintBounds | undefined
): number {
  if (!roof?.enabled || !bounds) {
    return wall.height;
  }
  const roofH = getRoofInteriorHeightAt(worldX, worldY, roof, bounds);
  if (wall.height < 2.0) {
    return Math.max(0.05, Math.min(wall.height, roofH));
  }
  return Math.max(0.05, roofH);
}

/**
 * Restituisce i parametri normalizzati t in [0..1] lungo un muro in cui il muro attraversa
 * linee di colmo o displuvi (diagonali 4 falde), così la mesh 3D piega esattamente sullo spigolo!
 */
export function getWallRoofCreaseParams(
  start: Point2D,
  end: Point2D,
  roof: RoofConfig,
  bounds: RoofFootprintBounds
): number[] {
  const ts = new Set<number>([0, 1]);
  const dx = end.x - start.x;
  const dy = end.y - start.y;

  const pushIfInside = (t: number) => {
    if (Number.isFinite(t) && t > 0.002 && t < 0.998) {
      ts.add(Number(t.toFixed(5)));
    }
  };

  if (roof.type === 'gable') {
    const pos = Math.max(0.15, Math.min(0.85, roof.ridgePosition ?? 0.5));
    if (roof.ridgeDirection === 'x' && Math.abs(dy) > 1e-6) {
      const ridgeY = bounds.minY + pos * bounds.height;
      pushIfInside((ridgeY - start.y) / dy);
    } else if (roof.ridgeDirection === 'y' && Math.abs(dx) > 1e-6) {
      const ridgeX = bounds.minX + pos * bounds.width;
      pushIfInside((ridgeX - start.x) / dx);
    }
  } else if (roof.type === 'hip') {
    // Intersezioni con linee di colmo centrale e 4 diagonali a 45° dagli angoli del perimetro
    // Linee: y - minY = x - minX, y - minY = maxX - x, maxY - y = x - minX, maxY - y = maxX - x,
    // più asse centrale x = centerX o y = centerY
    const lines: Array<[number, number, number]> = [
      // a*x + b*y + c = 0
      [1, -1, bounds.minY - bounds.minX],
      [1, 1, -bounds.maxX - bounds.minY],
      [1, 1, -bounds.minX - bounds.maxY],
      [1, -1, bounds.maxY - bounds.maxX],
      [0, 1, -bounds.centerY],
      [1, 0, -bounds.centerX],
    ];
    for (const [a, b, c] of lines) {
      const denom = a * dx + b * dy;
      if (Math.abs(denom) > 1e-6) {
        const t = -(a * start.x + b * start.y + c) / denom;
        pushIfInside(t);
      }
    }
  }

  return Array.from(ts).sort((a, b) => a - b);
}

/** Calcola la geometria 2D per l'overlay del sottotetto (colmo, iso-altezze 1.50/2.00/2.40 m, fascia bassa, frecce pendenza) */
export function computeRoofOverlay2D(
  roof: RoofConfig,
  bounds: RoofFootprintBounds
): RoofOverlay2DGeometry {
  const ridgeSegments: Array<{ a: Point2D; b: Point2D }> = [];
  const hipSegments: Array<{ a: Point2D; b: Point2D }> = [];
  const isoSegments: RoofIsoSegment[] = [];
  const lowZones: Point2D[][] = [];
  const slopeArrows: Array<{ from: Point2D; to: Point2D; pitchDeg: number }> = [];

  const eave = Math.max(0, roof.eaveHeight);
  const eaveSecond = Math.max(0, roof.eaveHeightSecond ?? roof.eaveHeight);
  const ridge = Math.max(eave, eaveSecond, roof.ridgeHeight);
  const dH = ridge - eave;
  const dHSecond = ridge - eaveSecond;
  const lowThreshold = roof.habitableMinHeight ?? 1.5;

  if (!roof.enabled || roof.type === 'flat' || (dH < 0.02 && dHSecond < 0.02)) {
    return { ridgeSegments, hipSegments, isoSegments, lowZones, slopeArrows };
  }

  const targetHeights = Array.from(new Set([lowThreshold, 2.0, 2.4])).sort((a, b) => a - b);
  const { minX, maxX, minY, maxY, width, height, centerX, centerY } = bounds;

  if (roof.type === 'gable') {
    const pos = Math.max(0.15, Math.min(0.85, roof.ridgePosition ?? 0.5));
    if (roof.ridgeDirection === 'x') {
      const ridgeY = minY + pos * height;
      ridgeSegments.push({ a: { x: minX, y: ridgeY }, b: { x: maxX, y: ridgeY } });

      const spanN = Math.max(0.2, ridgeY - minY);
      const spanS = Math.max(0.2, maxY - ridgeY);
      const pitchN = (Math.atan(dH / spanN) * 180) / Math.PI;
      const pitchS = (Math.atan(dHSecond / spanS) * 180) / Math.PI;
      slopeArrows.push(
        {
          from: { x: centerX, y: ridgeY - spanN * 0.2 },
          to: { x: centerX, y: minY + spanN * 0.22 },
          pitchDeg: Math.round(pitchN),
        },
        {
          from: { x: centerX, y: ridgeY + spanS * 0.2 },
          to: { x: centerX, y: maxY - spanS * 0.22 },
          pitchDeg: Math.round(pitchS),
        }
      );

      for (const hTarget of targetHeights) {
        if (dH > 0.01 && hTarget > eave + 0.01 && hTarget < ridge - 0.01) {
          const fracN = (hTarget - eave) / dH;
          const yN = minY + fracN * spanN;
          isoSegments.push({ a: { x: minX, y: yN }, b: { x: maxX, y: yN }, heightM: hTarget });
        }
        if (dHSecond > 0.01 && hTarget > eaveSecond + 0.01 && hTarget < ridge - 0.01) {
          const fracS = (hTarget - eaveSecond) / dHSecond;
          const yS = maxY - fracS * spanS;
          isoSegments.push({ a: { x: minX, y: yS }, b: { x: maxX, y: yS }, heightM: hTarget });
        }
      }

      if (dH > 0.01 && lowThreshold > eave + 0.01) {
        const fracN = Math.min(1, (lowThreshold - eave) / dH);
        const yN = minY + fracN * spanN;
        lowZones.push([
          { x: minX, y: minY },
          { x: maxX, y: minY },
          { x: maxX, y: yN },
          { x: minX, y: yN },
        ]);
      }
      if (dHSecond > 0.01 && lowThreshold > eaveSecond + 0.01) {
        const fracS = Math.min(1, (lowThreshold - eaveSecond) / dHSecond);
        const yS = maxY - fracS * spanS;
        lowZones.push([
          { x: minX, y: yS },
          { x: maxX, y: yS },
          { x: maxX, y: maxY },
          { x: minX, y: maxY },
        ]);
      }
    } else {
      const ridgeX = minX + pos * width;
      ridgeSegments.push({ a: { x: ridgeX, y: minY }, b: { x: ridgeX, y: maxY } });

      const spanW = Math.max(0.2, ridgeX - minX);
      const spanE = Math.max(0.2, maxX - ridgeX);
      const pitchW = (Math.atan(dH / spanW) * 180) / Math.PI;
      const pitchE = (Math.atan(dHSecond / spanE) * 180) / Math.PI;
      slopeArrows.push(
        {
          from: { x: ridgeX - spanW * 0.2, y: centerY },
          to: { x: minX + spanW * 0.22, y: centerY },
          pitchDeg: Math.round(pitchW),
        },
        {
          from: { x: ridgeX + spanE * 0.2, y: centerY },
          to: { x: maxX - spanE * 0.22, y: centerY },
          pitchDeg: Math.round(pitchE),
        }
      );

      for (const hTarget of targetHeights) {
        if (dH > 0.01 && hTarget > eave + 0.01 && hTarget < ridge - 0.01) {
          const fracW = (hTarget - eave) / dH;
          const xW = minX + fracW * spanW;
          isoSegments.push({ a: { x: xW, y: minY }, b: { x: xW, y: maxY }, heightM: hTarget });
        }
        if (dHSecond > 0.01 && hTarget > eaveSecond + 0.01 && hTarget < ridge - 0.01) {
          const fracE = (hTarget - eaveSecond) / dHSecond;
          const xE = maxX - fracE * spanE;
          isoSegments.push({ a: { x: xE, y: minY }, b: { x: xE, y: maxY }, heightM: hTarget });
        }
      }

      if (dH > 0.01 && lowThreshold > eave + 0.01) {
        const fracW = Math.min(1, (lowThreshold - eave) / dH);
        const xW = minX + fracW * spanW;
        lowZones.push([
          { x: minX, y: minY },
          { x: xW, y: minY },
          { x: xW, y: maxY },
          { x: minX, y: maxY },
        ]);
      }
      if (dHSecond > 0.01 && lowThreshold > eaveSecond + 0.01) {
        const fracE = Math.min(1, (lowThreshold - eaveSecond) / dHSecond);
        const xE = maxX - fracE * spanE;
        lowZones.push([
          { x: xE, y: minY },
          { x: maxX, y: minY },
          { x: maxX, y: maxY },
          { x: xE, y: maxY },
        ]);
      }
    }
  } else if (roof.type === 'shed') {
    const side: RoofShedHighSide = roof.shedHighSide ?? 'north';
    if (side === 'north' || side === 'south') {
      const pitch = Math.round((Math.atan(dH / Math.max(0.2, height)) * 180) / Math.PI);
      const highY = side === 'north' ? minY : maxY;
      ridgeSegments.push({ a: { x: minX, y: highY }, b: { x: maxX, y: highY } });
      slopeArrows.push({
        from: { x: centerX, y: side === 'north' ? minY + height * 0.22 : maxY - height * 0.22 },
        to: { x: centerX, y: side === 'north' ? maxY - height * 0.22 : minY + height * 0.22 },
        pitchDeg: pitch,
      });

      for (const hTarget of targetHeights) {
        if (hTarget <= eave + 0.01 || hTarget >= ridge - 0.01) continue;
        const frac = (hTarget - eave) / dH;
        const yIso = side === 'north' ? maxY - frac * height : minY + frac * height;
        isoSegments.push({ a: { x: minX, y: yIso }, b: { x: maxX, y: yIso }, heightM: hTarget });
      }
      if (lowThreshold > eave + 0.01) {
        const frac = Math.min(1, (lowThreshold - eave) / dH);
        if (side === 'north') {
          const yIso = maxY - frac * height;
          lowZones.push([
            { x: minX, y: yIso },
            { x: maxX, y: yIso },
            { x: maxX, y: maxY },
            { x: minX, y: maxY },
          ]);
        } else {
          const yIso = minY + frac * height;
          lowZones.push([
            { x: minX, y: minY },
            { x: maxX, y: minY },
            { x: maxX, y: yIso },
            { x: minX, y: yIso },
          ]);
        }
      }
    } else {
      const pitch = Math.round((Math.atan(dH / Math.max(0.2, width)) * 180) / Math.PI);
      const highX = side === 'west' ? minX : maxX;
      ridgeSegments.push({ a: { x: highX, y: minY }, b: { x: highX, y: maxY } });
      slopeArrows.push({
        from: { x: side === 'west' ? minX + width * 0.22 : maxX - width * 0.22, y: centerY },
        to: { x: side === 'west' ? maxX - width * 0.22 : minX + width * 0.22, y: centerY },
        pitchDeg: pitch,
      });

      for (const hTarget of targetHeights) {
        if (hTarget <= eave + 0.01 || hTarget >= ridge - 0.01) continue;
        const frac = (hTarget - eave) / dH;
        const xIso = side === 'west' ? maxX - frac * width : minX + frac * width;
        isoSegments.push({ a: { x: xIso, y: minY }, b: { x: xIso, y: maxY }, heightM: hTarget });
      }
      if (lowThreshold > eave + 0.01) {
        const frac = Math.min(1, (lowThreshold - eave) / dH);
        if (side === 'west') {
          const xIso = maxX - frac * width;
          lowZones.push([
            { x: xIso, y: minY },
            { x: maxX, y: minY },
            { x: maxX, y: maxY },
            { x: xIso, y: maxY },
          ]);
        } else {
          const xIso = minX + frac * width;
          lowZones.push([
            { x: minX, y: minY },
            { x: xIso, y: minY },
            { x: xIso, y: maxY },
            { x: minX, y: maxY },
          ]);
        }
      }
    }
  } else if (roof.type === 'hip') {
    const halfSpan = Math.max(0.2, Math.min(width, height) / 2);
    const pitch = Math.round((Math.atan(dH / halfSpan) * 180) / Math.PI);

    if (width >= height) {
      const rA = { x: minX + halfSpan, y: centerY };
      const rB = { x: maxX - halfSpan, y: centerY };
      if (rB.x - rA.x > 0.05) {
        ridgeSegments.push({ a: rA, b: rB });
      }
      hipSegments.push(
        { a: { x: minX, y: minY }, b: rA },
        { a: { x: minX, y: maxY }, b: rA },
        { a: { x: maxX, y: minY }, b: rB },
        { a: { x: maxX, y: maxY }, b: rB }
      );
      slopeArrows.push(
        {
          from: { x: centerX, y: centerY - halfSpan * 0.2 },
          to: { x: centerX, y: minY + halfSpan * 0.22 },
          pitchDeg: pitch,
        },
        {
          from: { x: centerX, y: centerY + halfSpan * 0.2 },
          to: { x: centerX, y: maxY - halfSpan * 0.22 },
          pitchDeg: pitch,
        }
      );
    } else {
      const rA = { x: centerX, y: minY + halfSpan };
      const rB = { x: centerX, y: maxY - halfSpan };
      if (rB.y - rA.y > 0.05) {
        ridgeSegments.push({ a: rA, b: rB });
      }
      hipSegments.push(
        { a: { x: minX, y: minY }, b: rA },
        { a: { x: maxX, y: minY }, b: rA },
        { a: { x: minX, y: maxY }, b: rB },
        { a: { x: maxX, y: maxY }, b: rB }
      );
      slopeArrows.push(
        {
          from: { x: centerX - halfSpan * 0.2, y: centerY },
          to: { x: minX + halfSpan * 0.22, y: centerY },
          pitchDeg: pitch,
        },
        {
          from: { x: centerX + halfSpan * 0.2, y: centerY },
          to: { x: maxX - halfSpan * 0.22, y: centerY },
          pitchDeg: pitch,
        }
      );
    }

    // Per il tetto a 4 falde ogni linea di iso-altezza è un rettangolo concentrico rientrato di inset = frac * halfSpan
    for (const hTarget of targetHeights) {
      if (hTarget <= eave + 0.01 || hTarget >= ridge - 0.01) continue;
      const inset = ((hTarget - eave) / dH) * halfSpan;
      const ix0 = minX + inset;
      const ix1 = maxX - inset;
      const iy0 = minY + inset;
      const iy1 = maxY - inset;
      if (ix1 > ix0 + 0.05 && iy1 > iy0 + 0.05) {
        isoSegments.push(
          { a: { x: ix0, y: iy0 }, b: { x: ix1, y: iy0 }, heightM: hTarget },
          { a: { x: ix1, y: iy0 }, b: { x: ix1, y: iy1 }, heightM: hTarget },
          { a: { x: ix1, y: iy1 }, b: { x: ix0, y: iy1 }, heightM: hTarget },
          { a: { x: ix0, y: iy1 }, b: { x: ix0, y: iy0 }, heightM: hTarget }
        );
      }
    }

    if (lowThreshold > eave + 0.01) {
      const inset = Math.min(halfSpan, ((lowThreshold - eave) / dH) * halfSpan);
      const ix0 = minX + inset;
      const ix1 = maxX - inset;
      const iy0 = minY + inset;
      const iy1 = maxY - inset;
      // 4 trapezi perimetrali attorno al rettangolo utile
      lowZones.push(
        [
          { x: minX, y: minY },
          { x: maxX, y: minY },
          { x: ix1, y: iy0 },
          { x: ix0, y: iy0 },
        ],
        [
          { x: maxX, y: minY },
          { x: maxX, y: maxY },
          { x: ix1, y: iy1 },
          { x: ix1, y: iy0 },
        ],
        [
          { x: maxX, y: maxY },
          { x: minX, y: maxY },
          { x: ix0, y: iy1 },
          { x: ix1, y: iy1 },
        ],
        [
          { x: minX, y: maxY },
          { x: minX, y: minY },
          { x: ix0, y: iy0 },
          { x: ix0, y: iy1 },
        ]
      );
    }
  }

  return { ridgeSegments, hipSegments, isoSegments, lowZones, slopeArrows };
}

/** Calcola le metriche di abitabilità (superficie utile >= 1.50 m, altezza media ponderata, ecc.) per una stanza */
export function computeRoomAtticMetrics(
  room: DetectedRoom,
  roof: RoofConfig,
  bounds: RoofFootprintBounds,
  displayNameOverride?: string
): RoomAtticMetrics {
  const minUsableH = roof.habitableMinHeight ?? 1.5;
  const lowerName = (displayNameOverride || room.name || '').toLowerCase();
  const isAccessory =
    room.kind === 'bagno' ||
    room.kind === 'scale' ||
    /corridoio|disimpegno|ripostiglio|ingresso|lavanderia|bagno|cabina/.test(lowerName);
  const requiredAvgM = isAccessory ? 2.2 : 2.4;

  let totalArea = 0;
  let usableArea = 0;
  let sumHArea = 0;
  let sumUsableHArea = 0;
  let minH = Infinity;
  let maxH = -Infinity;

  const strips = room.floorStrips;
  if (strips.length > 0) {
    for (const s of strips) {
      const nx = Math.max(2, Math.min(18, Math.ceil(s.width / 0.25)));
      const ny = Math.max(2, Math.min(18, Math.ceil(s.height / 0.25)));
      const cellW = s.width / nx;
      const cellH = s.height / ny;
      const cellArea = cellW * cellH;

      for (let ix = 0; ix < nx; ix++) {
        const cx = s.x + (ix + 0.5) * cellW;
        for (let iy = 0; iy < ny; iy++) {
          const cy = s.y + (iy + 0.5) * cellH;
          const h = getRoofInteriorHeightAt(cx, cy, roof, bounds);
          totalArea += cellArea;
          sumHArea += h * cellArea;
          if (h < minH) minH = h;
          if (h > maxH) maxH = h;
          if (h >= minUsableH - 0.005) {
            usableArea += cellArea;
            sumUsableHArea += h * cellArea;
          }
        }
      }
    }
  } else {
    totalArea = room.areaSqm;
    const h = getRoofInteriorHeightAt(room.bounds.centerX, room.bounds.centerY, roof, bounds);
    minH = h;
    maxH = h;
    sumHArea = h * totalArea;
    if (h >= minUsableH) {
      usableArea = totalArea;
      sumUsableHArea = sumHArea;
    }
  }

  const safeTotal = Math.max(0.01, totalArea);
  const avgHeightM = sumHArea / safeTotal;
  const usableAvgHeightM = usableArea > 0.01 ? sumUsableHArea / usableArea : avgHeightM;
  const lowAreaSqm = Math.max(0, totalArea - usableArea);

  // Scala leggermente al room.areaSqm rilevato per coerenza visiva con l'etichetta stanza
  const areaScale = totalArea > 0.05 && room.areaSqm > 0.05 ? room.areaSqm / totalArea : 1;

  return {
    roomId: room.id,
    totalAreaSqm: Number((totalArea * areaScale).toFixed(1)),
    usableAreaSqm: Number((usableArea * areaScale).toFixed(1)),
    lowAreaSqm: Number((lowAreaSqm * areaScale).toFixed(1)),
    avgHeightM: Number(avgHeightM.toFixed(2)),
    usableAvgHeightM: Number(usableAvgHeightM.toFixed(2)),
    minHeightM: Number((Number.isFinite(minH) ? minH : roof.eaveHeight).toFixed(2)),
    maxHeightM: Number((Number.isFinite(maxH) ? maxH : roof.ridgeHeight).toFixed(2)),
    requiredAvgM,
    isHabitable: usableArea * areaScale >= 1.5 && usableAvgHeightM >= requiredAvgM - 0.01,
  };
}

/** Rileva i mobili che interferiscono in altezza con le falde inclinate del sottotetto */
export function detectFurnitureRoofCollisions(
  furniture: Furniture[],
  roof: RoofConfig | undefined,
  bounds: RoofFootprintBounds | undefined
): Record<string, FurnitureRoofCollision> {
  const result: Record<string, FurnitureRoofCollision> = {};
  if (!roof?.enabled || !bounds || roof.type === 'flat') return result;

  const ignored = new Set([
    'rug',
    'garden_lawn',
    'garden_deck',
    'garden_pool',
    'terrace_slab',
    'balcony_railing',
    'balcony_glass',
    'balcony_wall',
    'balcony_arches',
    'stairs_retractable',
  ]);

  for (const item of furniture) {
    if (ignored.has(item.geometryType)) continue;
    // Controlla centro + 4 spigoli (leggermente rientrati di 5 cm per tolleranza)
    const corners = getFurnitureCorners(item, 0.05);
    const pts: Point2D[] = [{ x: item.x, y: item.y }, ...corners];
    let minAvail = Infinity;
    for (const p of pts) {
      // Verifica solo punti dentro o molto vicini al perimetro tetto
      if (
        p.x < bounds.minX - 0.3 ||
        p.x > bounds.maxX + 0.3 ||
        p.y < bounds.minY - 0.3 ||
        p.y > bounds.maxY + 0.3
      ) {
        continue;
      }
      const h = getRoofInteriorHeightAt(p.x, p.y, roof, bounds);
      if (h < minAvail) minAvail = h;
    }

    if (Number.isFinite(minAvail) && item.height > minAvail + 0.02) {
      const reqCm = Math.round(item.height * 100);
      const availCm = Math.round(minAvail * 100);
      result[item.id] = {
        furnitureId: item.id,
        requiredHeightM: item.height,
        availableHeightM: Number(minAvail.toFixed(2)),
        message: `Urta il tetto inclinato: alto ${reqCm} cm ma la falda qui è a ${availCm} cm`,
      };
    }
  }

  return result;
}

/** Calcola l'area reale di un muro sagomato sotto la falda (per computo pittura MEP) */
export function computeWallAreaUnderRoof(
  wall: Wall,
  roof: RoofConfig | undefined,
  bounds: RoofFootprintBounds | undefined
): number {
  const len = wallLength(wall);
  if (len < 0.02) return 0;
  if (!roof?.enabled || !bounds) return len * wall.height;

  const ts = getWallRoofCreaseParams(wall.start, wall.end, roof, bounds);
  let area = 0;
  for (let i = 0; i < ts.length - 1; i++) {
    const t0 = ts[i];
    const t1 = ts[i + 1];
    const p0x = wall.start.x + (wall.end.x - wall.start.x) * t0;
    const p0y = wall.start.y + (wall.end.y - wall.start.y) * t0;
    const p1x = wall.start.x + (wall.end.x - wall.start.x) * t1;
    const p1y = wall.start.y + (wall.end.y - wall.start.y) * t1;
    const h0 = getEffectiveWallHeightAt(wall, p0x, p0y, roof, bounds);
    const h1 = getEffectiveWallHeightAt(wall, p1x, p1y, roof, bounds);
    area += ((h0 + h1) / 2) * (len * (t1 - t0));
  }
  return area;
}

/** Calcola la superficie inclinata reale dell'intradosso soffitto (area_pianta / cos(angolo)) */
export function computeSlopedCeilingAreaSqm(
  floorAreaSqm: number,
  roof: RoofConfig | undefined,
  bounds: RoofFootprintBounds | undefined
): number {
  if (!roof?.enabled || !bounds || roof.type === 'flat' || floorAreaSqm <= 0) {
    return floorAreaSqm;
  }
  const eave = Math.max(0, roof.eaveHeight);
  const eaveSecond = Math.max(0, roof.eaveHeightSecond ?? roof.eaveHeight);
  const ridge = Math.max(eave, eaveSecond, roof.ridgeHeight);
  const dH = ridge - eave;
  const dHSecond = ridge - eaveSecond;
  if (dH < 0.01 && dHSecond < 0.01) return floorAreaSqm;

  let factor = 1;
  if (roof.type === 'gable') {
    const pos = Math.max(0.15, Math.min(0.85, roof.ridgePosition ?? 0.5));
    const totalSpan = roof.ridgeDirection === 'x' ? bounds.height : bounds.width;
    const s1 = Math.max(0.2, pos * totalSpan);
    const s2 = Math.max(0.2, (1 - pos) * totalSpan);
    const slopedLen = Math.hypot(s1, dH) + Math.hypot(s2, dHSecond);
    factor = slopedLen / Math.max(0.2, totalSpan);
  } else if (roof.type === 'shed') {
    const side = roof.shedHighSide ?? 'north';
    const span = side === 'north' || side === 'south' ? bounds.height : bounds.width;
    factor = Math.hypot(span, dH) / Math.max(0.2, span);
  } else if (roof.type === 'hip') {
    const halfSpan = Math.max(0.2, Math.min(bounds.width, bounds.height) / 2);
    factor = Math.hypot(halfSpan, dH) / halfSpan;
  }

  // Sottrai superficie netta eventuali lucernari (Velux)
  const skylightArea = (roof.skylights ?? []).reduce((s, sk) => s + sk.width * sk.height, 0);
  return Number(Math.max(0, floorAreaSqm * factor - skylightArea).toFixed(1));
}
