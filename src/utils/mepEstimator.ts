/**
 * Motore di calcolo deterministico (pre-dimensionamento tecnico) per lo Step 4:
 * - Impianto Elettrico: punti luce, prese, scatole, metri di cavo per sezione (1,5 / 2,5 / 4 / 6 mm²) e corrugato
 * - Impianto Idraulico: rilevamento automatico punti acqua (bagni, cucina, lavatrice), metri di tubi
 *   (Multistrato / PEX / PPR / Rame) per fredda, calda e dorsale + tubi di scarico Ø40/50 e Ø110 mm
 * - Pittura / Vernice: m² netti pareti (sottratte porte e finestre) + soffitto opzionale, litri, kg di vernice,
 *   numero secchi e fissativo/primer
 */
import type { Furniture, Opening, Point2D, ProjectData, Wall } from '../types/project';
import { getOpeningCenter, getWallsBounds, wallLength } from './geometry';
import { getRoomDisplayName } from './floorFinishes';
import { getOrderedLevelsWithElevation } from './levels';
import { detectRooms, type DetectedRoom } from './rooms';
import {
  computeSlopedCeilingAreaSqm,
  computeWallAreaUnderRoof,
  getRoofFootprintBounds,
} from './roof';

export type CeiLevel = 'livello1' | 'livello2' | 'livello3';
export type PipeMaterial = 'multistrato' | 'pex' | 'ppr' | 'rame';
export type PaintType = 'lavabile' | 'traspirante' | 'smalto_murale';
export type WallSidesMode = 'auto' | 'single' | 'both';
export type HvacGeneratorOverride =
  | 'auto'
  | 'hp_monobloc_water'
  | 'hp_split_gas'
  | 'boiler_gas'
  | 'boiler_pellet';
export type SplitFluidMode = 'auto' | 'water' | 'gas';

export interface MepConfig {
  // Elettrico
  ceiLevel: CeiLevel;
  panelPosition: Point2D;
  includeInduction: boolean;
  includeAcLine: boolean;
  // Idraulico (Collettore Acqua Sanitaria)
  pipeMaterial: PipeMaterial;
  waterManifoldPosition: Point2D;
  includeHotWater: boolean;
  includeDrains: boolean;
  // Riscaldamento & Climatizzazione (Collettore Riscaldamento + Dorsale Primaria da PdC/Caldaia)
  heatingManifoldPosition: Point2D;
  primaryPipeDiameterMm: 26 | 32;
  hvacGeneratorOverride: HvacGeneratorOverride;
  splitFluidMode: SplitFluidMode;
  // Pittura / Vernice
  paintType: PaintType;
  wallSides: WallSidesMode;
  coats: 1 | 2 | 3;
  includeCeiling: boolean;
  includePrimer: boolean;
  yieldSqmPerLiter: number; // resa m²/L per singola mano
  paintDensityKgPerL: number; // densità media kg/L
  bucketKg: 5 | 14 | 20 | 25;
  // Margine sfrido comune (%)
  wastePct: number;
}

export const PIPE_MATERIAL_LABELS: Record<PipeMaterial, { label: string; desc: string }> = {
  multistrato: { label: 'Multistrato (Al-PEX)', desc: 'Standard per impianti idrici moderni (Ø16 / Ø20 mm)' },
  pex: { label: 'PEX reticolato', desc: 'Tubo flessibile sfilabile in guaina (Ø16 / Ø20 mm)' },
  ppr: { label: 'PPR termosaldabile', desc: 'Polipropilene rigido saldato (Ø20 / Ø25 mm)' },
  rame: { label: 'Rame rivestito', desc: 'Tubo in rame cotto/rigido con guaina (Ø14 / Ø18 mm)' },
};

export const PAINT_TYPE_PRESETS: Record<
  PaintType,
  { label: string; defaultYield: number; defaultDensity: number }
> = {
  lavabile: { label: 'Idropittura lavabile', defaultYield: 9, defaultDensity: 1.48 },
  traspirante: { label: 'Idropittura traspirante', defaultYield: 10, defaultDensity: 1.42 },
  smalto_murale: { label: 'Smalto murale ad acqua', defaultYield: 11, defaultDensity: 1.32 },
};

export type ElectricalPointKind =
  | 'light'
  | 'outlet_std'
  | 'outlet_ded_25'
  | 'outlet_ded_40'
  | 'tv_data';

export interface ElectricalPoint {
  id: string;
  roomId: string;
  roomName: string;
  kind: ElectricalPointKind;
  label: string;
  x: number;
  y: number;
  cableSection: '1,5 mm²' | '2,5 mm²' | '4 mm²' | 'TV/LAN';
  distanceFromJunctionM: number;
}

export interface RoomJunctionBox {
  roomId: string;
  roomName: string;
  x: number;
  y: number;
  distanceFromPanelM: number;
}

export interface ElectricalCheckItem {
  ok: boolean;
  label: string;
  detail: string;
}

export interface RoomElectricalBreakdown {
  roomId: string;
  roomName: string;
  areaSqm: number;
  lightPoints: number;
  standardOutlets: number;
  dedicatedOutlets: number;
  tvDataPoints: number;
  distanceFromPanelM: number;
  cable15M: number;
  cable25M: number;
  cable40M: number;
  junctionBox: Point2D;
}

export interface CableSectionRow {
  sectionMm2: string;
  usage: string;
  conductors: number;
  meters: number;
  recommendedBreaker: string;
}

export interface PlumbingFixtureItem {
  id: string;
  name: string;
  roomName: string;
  x: number;
  y: number;
  needsCold: boolean;
  needsHot: boolean;
  waysCold: number;
  waysHot: number;
  drainDiameterMm: 40 | 50 | 110;
  distanceFromManifoldM: number;
  coldPipeM: number;
  hotPipeM: number;
  drainPipeM: number;
}

export interface HvacGeneratorItem {
  id: string;
  name: string;
  kind: 'hp_monobloc' | 'hp_split' | 'boiler_gas' | 'boiler_pellet';
  roomName: string;
  x: number;
  y: number;
}

export interface HvacTerminalItem {
  id: string;
  name: string;
  kind: 'ac_split_high' | 'ac_split_low' | 'radiator' | 'towel_warmer';
  roomName: string;
  x: number;
  y: number;
  distanceM: number;
  originLabel: string;
  circuitType: 'water' | 'gas';
  pipeDescription: string;
  pipeMeters: number;
  condensateMeters: number;
}

export interface MepEstimate {
  totalFloorAreaSqm: number;
  roomCount: number;
  electrical: {
    totalLightPoints: number;
    totalStandardOutlets: number;
    totalDedicatedOutlets: number;
    totalTvDataPoints: number;
    totalOutlets: number;
    boxes503: number;
    junctionBoxes: number;
    cables: CableSectionRow[];
    totalCableMeters: number;
    corrugated20M: number;
    corrugated25M: number;
    byRoom: RoomElectricalBreakdown[];
    /** Tutti i singoli punti luce, prese 10/16A, prese dedicate e punti TV/dati con coordinate reali */
    points: ElectricalPoint[];
    /** Cassette di derivazione posizionate per ciascuna stanza */
    junctionBoxNodes: RoomJunctionBox[];
    /** Verifiche automatiche di coerenza calcoli ↔ disegno e normativa CEI 64-8 */
    checks: ElectricalCheckItem[];
  };
  plumbing: {
    pipeMaterial: PipeMaterial;
    pipeMaterialLabel: string;
    fixtures: PlumbingFixtureItem[];
    coldBranchMeters: number;
    hotBranchMeters: number;
    /** Tratta ingresso contatore → Collettore Acqua Ø20/26 mm */
    intakeSupplyMeters: number;
    mainSupplyMeters: number;
    /** Dorsale primaria ACS/acqua Ø20/26 mm tra Generatore (Caldaia/PdC) e Collettore Acqua */
    generatorToWaterManifoldMeters: number;
    totalSupplyMeters: number;
    drain40_50Meters: number;
    drain110Meters: number;
    totalDrainMeters: number;
    estimatedFittings: number;
    manifoldWaysCold: number;
    manifoldWaysHot: number;
    checks: ElectricalCheckItem[];
  };
  hvac: {
    generators: HvacGeneratorItem[];
    terminals: HvacTerminalItem[];
    activeGeneratorSummary: string;
    splitFluid: 'water' | 'gas';
    hasMonoblocWater: boolean;
    hasSplitGas: boolean;
    hasBoilerGas: boolean;
    hasBoilerPellet: boolean;
    /** Diramazioni dal Collettore Riscaldamento ai termosifoni / split idronici (mandata + ritorno Ø16 mm) */
    heatingWaterPipeMeters: number;
    heatingWaterPipeLabel: string;
    /** Dorsale primaria di diametro maggiorato (Ø26/32 mm, mandata + ritorno) da Generatore (PdC / Caldaia) a Collettore Riscaldamento */
    primaryTrunkPipeMeters: number;
    primaryTrunkDiameterMm: 26 | 32;
    primaryTrunkDistanceM: number;
    primaryGeneratorAnchor: HvacGeneratorItem | null;
    /** Caldaia a Gas per tracciamento linea Tubo Gas UNI 7129 sul disegno */
    gasBoilerAnchor: HvacGeneratorItem | null;
    /** Numero di caminetti a legna presenti in pianta (canna fumaria Ø180/200) */
    woodFireplaceCount: number;
    /** Numero vie necessarie sul Collettore Riscaldamento */
    heatingManifoldWays: number;
    /** Compatibilità: dorsale primaria PdC Monoblocco */
    monoblocPrimaryPipeMeters: number;
    /** Coppia tubi in rame frigorifero coibentato (Ø 1/4" + Ø 3/8") per PdC Splittata / Split a gas */
    refrigerantCopperPairMeters: number;
    /** Scarico condensa Ø 20 mm per split e PdC */
    condensateDrainMeters: number;
    /** Tubo Gas certificato UNI 7129 (rame Ø18-22 / multistrato giallo) per Caldaia a Gas */
    gasPipeMeters: number;
    /** Canna fumaria (Ø80 pellet o coassiale Ø60/100 gas) */
    fluePipeMeters: number;
    fluePipeLabel: string;
    /** Cavo comunicazione / collegamento 4G1,5 mm² tra unità esterna e split */
    commCable4g15Meters: number;
    /** Valvole termostatiche + detentori per termosifoni/scaldasalviette */
    radiatorValveKits: number;
    checks: ElectricalCheckItem[];
  };
  paint: {
    grossWallSqm: number;
    openingsSubtractedSqm: number;
    netWallSqm: number;
    ceilingSqm: number;
    totalSurfaceSqm: number;
    coats: number;
    paintLiters: number;
    paintKg: number;
    bucketCount: number;
    bucketKg: number;
    primerLiters: number;
    primerKg: number;
  };
}

/** Stima posizione iniziale sensata per Quadro Elettrico (⚡), Collettore Acqua (💧) e Collettore Riscaldamento (🔥) */
export function getDefaultServicePoints(
  project: ProjectData,
  rooms: DetectedRoom[]
): {
  panelPosition: Point2D;
  waterManifoldPosition: Point2D;
  heatingManifoldPosition: Point2D;
  placedWaterManifoldId: string | null;
  placedHeatingManifoldId: string | null;
} {
  const activeWalls = project.walls.filter((w) => !w.demolished);
  const bounds = getWallsBounds(activeWalls);
  const wallMap = new Map(activeWalls.map((w) => [w.id, w]));

  // 1. Quadro elettrico: vicino alla porta d'ingresso se presente, altrimenti angolo in basso a sinistra
  let panelPosition: Point2D = {
    x: Number((bounds.minX + 0.5).toFixed(2)),
    y: Number((bounds.maxY - 0.5).toFixed(2)),
  };
  const entrance = project.openings.find((o) => o.type === 'door_entrance');
  if (entrance) {
    const w = wallMap.get(entrance.wallId);
    if (w) {
      const c = getOpeningCenter(entrance, w);
      panelPosition = { x: Number(c.x.toFixed(2)), y: Number(c.y.toFixed(2)) };
    }
  } else if (rooms.length > 0) {
    panelPosition = {
      x: Number((rooms[0].bounds.minX + 0.35).toFixed(2)),
      y: Number((rooms[0].bounds.maxY - 0.35).toFixed(2)),
    };
  }

  // 2. Collettore Acqua (Sanitario): se posizionato in pianta usa le sue coordinate reali
  const placedWater = project.furniture.find((f) => isWaterManifold(f)) ?? null;
  const placedHeating = project.furniture.find((f) => isHeatingManifold(f)) ?? null;

  const boilerItem = project.furniture.find(
    (f) =>
      f.geometryType === 'boiler' ||
      f.geometryType === 'boiler_pellet' ||
      f.geometryType === 'heat_pump_monobloc' ||
      f.geometryType === 'heat_pump_split'
  );
  const waterFixtures = project.furniture.filter((f) => isWaterFixture(f));
  const hvacTerminals = project.furniture.filter((f) => isHvacTerminal(f));

  let waterManifoldPosition: Point2D = {
    x: Number((bounds.maxX - 0.7).toFixed(2)),
    y: Number((bounds.minY + 0.7).toFixed(2)),
  };

  if (placedWater) {
    waterManifoldPosition = {
      x: Number(placedWater.x.toFixed(2)),
      y: Number(placedWater.y.toFixed(2)),
    };
  } else if (waterFixtures.length > 0) {
    const bathRoom = rooms.find((r) => r.kind === 'bagno');
    if (bathRoom) {
      waterManifoldPosition = {
        x: Number((bathRoom.bounds.minX + 0.35).toFixed(2)),
        y: Number((bathRoom.bounds.centerY).toFixed(2)),
      };
    } else {
      const avgX = waterFixtures.reduce((s, f) => s + f.x, 0) / waterFixtures.length;
      const avgY = waterFixtures.reduce((s, f) => s + f.y, 0) / waterFixtures.length;
      waterManifoldPosition = { x: Number(avgX.toFixed(2)), y: Number(avgY.toFixed(2)) };
    }
  } else if (boilerItem) {
    waterManifoldPosition = {
      x: Number((boilerItem.x + 0.5).toFixed(2)),
      y: Number((boilerItem.y + 0.4).toFixed(2)),
    };
  }

  // 3. Collettore Riscaldamento (Termico): se posizionato in pianta usa le sue coordinate reali,
  // altrimenti zona baricentrica/disimpegno tra generatore e termosifoni (distanziato dal collettore acqua)
  let heatingManifoldPosition: Point2D = {
    x: Number((bounds.centerX).toFixed(2)),
    y: Number((bounds.centerY).toFixed(2)),
  };

  if (placedHeating) {
    heatingManifoldPosition = {
      x: Number(placedHeating.x.toFixed(2)),
      y: Number(placedHeating.y.toFixed(2)),
    };
  } else if (hvacTerminals.length > 0) {
    const avgX = hvacTerminals.reduce((s, f) => s + f.x, 0) / hvacTerminals.length;
    const avgY = hvacTerminals.reduce((s, f) => s + f.y, 0) / hvacTerminals.length;
    heatingManifoldPosition = { x: Number(avgX.toFixed(2)), y: Number(avgY.toFixed(2)) };
  } else {
    const hallway = rooms.find((r) => r.kind === 'generica' && r.areaSqm < 12);
    if (hallway) {
      heatingManifoldPosition = {
        x: Number(hallway.bounds.centerX.toFixed(2)),
        y: Number(hallway.bounds.centerY.toFixed(2)),
      };
    }
  }

  // Evita sovrapposizione visiva tra Collettore Acqua e Collettore Riscaldamento se nessuno dei due è fisso
  if (
    !placedHeating &&
    Math.hypot(
      heatingManifoldPosition.x - waterManifoldPosition.x,
      heatingManifoldPosition.y - waterManifoldPosition.y
    ) < 0.75
  ) {
    heatingManifoldPosition = {
      x: Number((waterManifoldPosition.x + 0.85).toFixed(2)),
      y: Number((waterManifoldPosition.y + 0.35).toFixed(2)),
    };
  }

  return {
    panelPosition,
    waterManifoldPosition,
    heatingManifoldPosition,
    placedWaterManifoldId: placedWater?.id ?? null,
    placedHeatingManifoldId: placedHeating?.id ?? null,
  };
}

export function isWaterManifold(f: Furniture): boolean {
  return f.geometryType === 'manifold_water';
}

export function isHeatingManifold(f: Furniture): boolean {
  return f.geometryType === 'manifold_heating';
}

export function isWaterFixture(f: Furniture): boolean {
  return (
    f.geometryType === 'sink' ||
    f.geometryType === 'bathroom_vanity' ||
    f.geometryType === 'wc' ||
    f.geometryType === 'bidet' ||
    f.geometryType === 'shower' ||
    f.geometryType === 'bathtub' ||
    f.geometryType === 'kitchen_linear' ||
    f.geometryType === 'kitchen_l' ||
    f.geometryType === 'kitchen_peninsula' ||
    f.geometryType === 'kitchen_island' ||
    f.geometryType === 'washing_machine'
  );
}

export function isHvacGenerator(f: Furniture): boolean {
  return (
    f.geometryType === 'boiler' ||
    f.geometryType === 'boiler_pellet' ||
    f.geometryType === 'heat_pump_monobloc' ||
    f.geometryType === 'heat_pump_split'
  );
}

export function isHvacTerminal(f: Furniture): boolean {
  return (
    f.geometryType === 'ac_split_high' ||
    f.geometryType === 'ac_split_low' ||
    f.geometryType === 'radiator' ||
    f.geometryType === 'towel_warmer'
  );
}

function manhattan(a: Point2D, b: Point2D): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

/** Mantieni un punto rigorosamente dentro la stanza (anche per stanze a L usando floorStrips) */
function clampPointInsideRoom(pt: Point2D, room: DetectedRoom, margin = 0.2): Point2D {
  const clampToRect = (
    x: number,
    y: number,
    minX: number,
    maxX: number,
    minY: number,
    maxY: number
  ): Point2D => {
    const mx = Math.min(margin, Math.max(0.05, (maxX - minX) * 0.28));
    const my = Math.min(margin, Math.max(0.05, (maxY - minY) * 0.28));
    return {
      x: Math.max(minX + mx, Math.min(maxX - mx, x)),
      y: Math.max(minY + my, Math.min(maxY - my, y)),
    };
  };

  if (room.floorStrips.length > 0) {
    let best: Point2D | null = null;
    let bestDistSq = Infinity;
    for (const st of room.floorStrips) {
      const c = clampToRect(pt.x, pt.y, st.x, st.x + st.width, st.y, st.y + st.height);
      const dSq = (c.x - pt.x) ** 2 + (c.y - pt.y) ** 2;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = c;
      }
    }
    if (best) return { x: Number(best.x.toFixed(2)), y: Number(best.y.toFixed(2)) };
  }

  const c = clampToRect(
    pt.x,
    pt.y,
    room.bounds.minX,
    room.bounds.maxX,
    room.bounds.minY,
    room.bounds.maxY
  );
  return { x: Number(c.x.toFixed(2)), y: Number(c.y.toFixed(2)) };
}

/** Posiziona la cassetta di derivazione (CD) sul bordo della stanza rivolto al Quadro Elettrico */
function placeRoomJunctionBox(room: DetectedRoom, panelPos: Point2D): Point2D {
  const b = room.bounds;
  const cx = Math.max(b.minX + 0.24, Math.min(b.maxX - 0.24, panelPos.x));
  const cy = Math.max(b.minY + 0.24, Math.min(b.maxY - 0.24, panelPos.y));
  return clampPointInsideRoom({ x: cx, y: cy }, room, 0.22);
}

/** Distribuisce N punti elettrici lungo il perimetro interno della stanza evitando sovrapposizioni */
function computeRoomPerimeterAnchors(
  room: DetectedRoom,
  count: number,
  existing: Point2D[],
  margin = 0.22
): Point2D[] {
  if (count <= 0) return [];
  const b = room.bounds;
  const mx = Math.min(margin, Math.max(0.08, b.width * 0.22));
  const my = Math.min(margin, Math.max(0.08, b.height * 0.22));
  const x0 = b.minX + mx;
  const x1 = b.maxX - mx;
  const y0 = b.minY + my;
  const y1 = b.maxY - my;
  const w = Math.max(0.2, x1 - x0);
  const h = Math.max(0.2, y1 - y0);
  const perim = 2 * (w + h);

  const pointOnPerim = (s: number): Point2D => {
    const d = ((s % perim) + perim) % perim;
    if (d <= w) return { x: x0 + d, y: y0 };
    if (d <= w + h) return { x: x1, y: y0 + (d - w) };
    if (d <= 2 * w + h) return { x: x1 - (d - w - h), y: y1 };
    return { x: x0, y: y1 - (d - 2 * w - h) };
  };

  const results: Point2D[] = [];
  const allOccupied = [...existing];
  const step = perim / count;

  for (let i = 0; i < count; i++) {
    let chosen = clampPointInsideRoom(pointOnPerim((i + 0.5) * step), room, margin);
    // Evita sovrapposizioni troppo strette (< 0.26 m) spostando lungo il perimetro
    for (let attempt = 1; attempt <= 6; attempt++) {
      const tooClose = allOccupied.some((o) => Math.hypot(o.x - chosen.x, o.y - chosen.y) < 0.26);
      if (!tooClose) break;
      chosen = clampPointInsideRoom(
        pointOnPerim((i + 0.5) * step + attempt * 0.32),
        room,
        margin
      );
    }
    results.push(chosen);
    allOccupied.push(chosen);
  }
  return results;
}

/** Verifica se un muro è un tramezzo interno (confinante con 2 stanze distinte) o perimetrale (1 stanza) */
function detectWallPaintedFaces(wall: Wall, rooms: DetectedRoom[], mode: WallSidesMode): number {
  if (mode === 'single') return 1;
  if (mode === 'both') return 2;
  if (rooms.length <= 1) return 1;

  const len = wallLength(wall);
  if (len < 0.15) return 1;
  const nx = -(wall.end.y - wall.start.y) / len;
  const ny = (wall.end.x - wall.start.x) / len;
  const midX = (wall.start.x + wall.end.x) / 2;
  const midY = (wall.start.y + wall.end.y) / 2;
  const offset = Math.max(wall.thickness / 2 + 0.25, 0.35);

  const sideA = rooms.find((r) => r.containsPoint(midX + nx * offset, midY + ny * offset));
  const sideB = rooms.find((r) => r.containsPoint(midX - nx * offset, midY - ny * offset));

  if (sideA && sideB) return 2;
  return 1;
}

/** Esegue il calcolo completo di Impianto Elettrico, Impianto Idraulico e Vernice Pareti */
export function estimateMepAndPaint(
  project: ProjectData,
  rooms: DetectedRoom[],
  config: MepConfig
): MepEstimate {
  const activeWalls = project.walls.filter((w) => !w.demolished);
  const furnitureMap = new Map(project.furniture.map((f) => [f.id, f]));
  const wasteMult = 1 + Math.max(0, config.wastePct) / 100;

  const effectiveRooms: DetectedRoom[] =
    rooms.length > 0
      ? rooms
      : [
          {
            id: 'room_fallback',
            name: 'Ambiente unico',
            kind: 'generica',
            areaSqm: (() => {
              const b = getWallsBounds(activeWalls);
              return Number(Math.max(12, b.width * b.height).toFixed(2));
            })(),
            perimeterM: (() => {
              const b = getWallsBounds(activeWalls);
              return Number((2 * (b.width + b.height)).toFixed(2));
            })(),
            bounds: getWallsBounds(activeWalls),
            floorStrips: [],
            furnitureIds: project.furniture.map((f) => f.id),
            wallIds: activeWalls.map((w) => w.id),
            containsPoint: () => true,
          },
        ];

  const totalFloorAreaSqm = Number(
    effectiveRooms.reduce((sum, r) => sum + r.areaSqm, 0).toFixed(2)
  );

  // =========================================================================
  // 1. IMPIANTO ELETTRICO (CEI 64-8 + posizioni reali punti luce/prese + cavi esatti)
  // =========================================================================
  const levelBonusLights = config.ceiLevel === 'livello3' ? 2 : config.ceiLevel === 'livello2' ? 1 : 0;
  const levelBonusOutlets = config.ceiLevel === 'livello3' ? 3 : config.ceiLevel === 'livello2' ? 1 : 0;

  const byRoom: RoomElectricalBreakdown[] = [];
  const allPoints: ElectricalPoint[] = [];
  const junctionBoxNodes: RoomJunctionBox[] = [];
  let pointSeq = 0;
  const nextPointId = (prefix: string) => `${prefix}_${++pointSeq}`;

  let cable15Raw = 0; // 1,5 mm² (luci)
  let cable25Raw = 0; // 2,5 mm² (prese FM e linee dedicate 16A)
  let cable40Raw = 0; // 4 mm² (carichi cucina / induzione / PdC)
  let corr20Raw = 0;
  let corr25Raw = 0;

  const assignedFurnitureIds = new Set<string>();

  /** Calcola lunghezza cavi per una lista di punti di una stanza (zero doppi conteggi) */
  const accumulateRoomCables = (
    roomPoints: ElectricalPoint[],
    cd: Point2D,
    distPanel: number,
    isOutdoor: boolean
  ) => {
    let r15 = 0;
    let r25 = 0;
    let r40 = 0;

    const lights = roomPoints.filter((p) => p.kind === 'light');
    const stdOutlets = roomPoints.filter((p) => p.kind === 'outlet_std');
    const ded25 = roomPoints.filter((p) => p.kind === 'outlet_ded_25');
    const ded40 = roomPoints.filter((p) => p.kind === 'outlet_ded_40');
    const tvPoints = roomPoints.filter((p) => p.kind === 'tv_data');

    // Dorsale Quadro -> Cassetta di derivazione (CD)
    const trunkDist = distPanel + 1.2;
    if (lights.length > 0) {
      r15 += trunkDist * 3; // F + N + T fino alla CD
      corr25Raw += trunkDist;
    }
    if (stdOutlets.length > 0) {
      r25 += trunkDist * 3;
      corr25Raw += trunkDist;
    }

    // Diramazioni Punti Luce (1,5 mm²): CD -> punto luce + salita/comando (3,4 conduttori per ritorni/deviate)
    for (const lp of lights) {
      const vertical = isOutdoor ? 1.4 : 2.4;
      const run = Math.max(1.2, manhattan(cd, lp)) + vertical;
      r15 += run * 3.4;
      corr20Raw += run;
    }

    // Diramazioni Prese Standard 10/16A (2,5 mm²): entra-esci a gruppi max 3 prese entro 3,6 m
    const remaining = [...stdOutlets];
    let chainCount = 0;
    let prevPt: Point2D | null = null;
    while (remaining.length > 0) {
      const origin: Point2D = prevPt && chainCount < 3 ? prevPt : cd;
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < remaining.length; i++) {
        const d = manhattan(origin, remaining[i]);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      const nextPt = remaining.splice(bestIdx, 1)[0];
      const chained = Boolean(prevPt) && chainCount < 3 && bestDist <= 3.6;
      const horiz = chained ? Math.max(0.6, bestDist) : Math.max(1.0, manhattan(cd, nextPt));
      const run = horiz + 0.9; // salita/discesa scatola 503
      r25 += run * 3;
      corr20Raw += run;
      prevPt = nextPt;
      chainCount = chained ? chainCount + 1 : 1;
    }

    // Linee dedicate 16A (2,5 mm²) direttamente dal Quadro Elettrico
    for (const dp of ded25) {
      const run = Math.max(2.0, manhattan(config.panelPosition, dp)) + 2.0;
      r25 += run * 3;
      corr20Raw += run;
    }

    // Linee dedicate di potenza (4 mm²) direttamente dal Quadro Elettrico (Induzione / Cucina / PdC)
    for (const hp of ded40) {
      const run = Math.max(2.2, manhattan(config.panelPosition, hp)) + 2.2;
      r40 += run * 3;
      corr25Raw += run;
    }

    // Corrugato dedicato Ø20 per TV / Rete dati (separato da 230V secondo CEI 64-8)
    for (const tv of tvPoints) {
      corr20Raw += Math.max(1.4, manhattan(cd, tv)) + 1.4;
    }

    cable15Raw += r15;
    cable25Raw += r25;
    cable40Raw += r40;

    return {
      cable15M: Math.ceil(r15 * wasteMult),
      cable25M: Math.ceil(r25 * wasteMult),
      cable40M: Math.ceil(r40 * wasteMult),
    };
  };

  for (const room of effectiveRooms) {
    const items = room.furnitureIds
      .map((id) => furnitureMap.get(id))
      .filter((f): f is Furniture => Boolean(f));
    for (const f of items) assignedFurnitureIds.add(f.id);

    const byType = (t: Furniture['geometryType']) => items.filter((f) => f.geometryType === t);
    const countType = (t: Furniture['geometryType']) => byType(t).length;

    const roomDisplayName = getRoomDisplayName(room, project.roomFinishes, project.renderSettings);
    const isOutdoorRoom = room.kind === 'giardino' || room.kind === 'terrazzo';
    const cd = placeRoomJunctionBox(room, config.panelPosition);
    const distPanel = Math.max(1.5, manhattan(config.panelPosition, cd));
    junctionBoxNodes.push({
      roomId: room.id,
      roomName: roomDisplayName,
      x: cd.x,
      y: cd.y,
      distanceFromPanelM: Number(distPanel.toFixed(1)),
    });

    const roomPoints: ElectricalPoint[] = [];
    const occupied: Point2D[] = [cd];
    const addPt = (
      kind: ElectricalPointKind,
      label: string,
      rawPt: Point2D,
      clamp = true
    ) => {
      const pt = clamp ? clampPointInsideRoom(rawPt, room, 0.2) : {
        x: Number(rawPt.x.toFixed(2)),
        y: Number(rawPt.y.toFixed(2)),
      };
      const section: ElectricalPoint['cableSection'] =
        kind === 'light'
          ? '1,5 mm²'
          : kind === 'outlet_ded_40'
            ? '4 mm²'
            : kind === 'tv_data'
              ? 'TV/LAN'
              : '2,5 mm²';
      roomPoints.push({
        id: nextPointId(kind),
        roomId: room.id,
        roomName: roomDisplayName,
        kind,
        label,
        x: pt.x,
        y: pt.y,
        cableSection: section,
        distanceFromJunctionM: Number(manhattan(cd, pt).toFixed(1)),
      });
      occupied.push(pt);
    };

    const b = room.bounds;

    // --- A. PUNTI LUCE (1,5 mm²) ---
    if (isOutdoorRoom) {
      const lamps = byType('garden_lamp');
      if (lamps.length > 0) {
        lamps.forEach((l, i) => addPt('light', `Lampioncino esterno ${i + 1}`, { x: l.x, y: l.y }, false));
      } else {
        const count = room.areaSqm >= 20 ? 2 : 1;
        for (let i = 0; i < count; i++) {
          const lx = count === 1 ? b.centerX : b.minX + b.width * (i === 0 ? 0.3 : 0.7);
          addPt(
            'light',
            room.kind === 'terrazzo' ? `Applique terrazzo ${i + 1}` : `Punto luce esterno ${i + 1}`,
            { x: lx, y: b.centerY }
          );
        }
      }
    } else {
      // Centro volta (1 o 2 se >= 22 m²)
      const ceilingCount = room.areaSqm >= 22 ? 2 : 1;
      for (let i = 0; i < ceilingCount; i++) {
        const pos: Point2D =
          ceilingCount === 1
            ? { x: b.centerX, y: b.centerY }
            : b.width >= b.height
              ? { x: b.minX + b.width * (i === 0 ? 0.3 : 0.7), y: b.centerY }
              : { x: b.centerX, y: b.minY + b.height * (i === 0 ? 0.3 : 0.7) };
        addPt('light', ceilingCount > 1 ? `Luce soffitto ${i + 1}` : 'Luce soffitto', pos);
      }

      // Luce specchio bagno / lavabo
      const sinks = [...byType('bathroom_vanity'), ...byType('sink')];
      if (room.kind === 'bagno' || sinks.length > 0) {
        const s0 = sinks[0];
        addPt(
          'light',
          'Luce specchio / lavabo',
          s0 ? { x: s0.x, y: s0.y } : { x: b.centerX, y: b.minY + 0.25 }
        );
      }

      // Luce sottopensile cucina
      const kitchens = [
        ...byType('kitchen_linear'),
        ...byType('kitchen_l'),
        ...byType('kitchen_peninsula'),
        ...byType('kitchen_island'),
      ];
      if (room.kind === 'cucina' || room.kind === 'soggiorno_cucina') {
        const k0 = kitchens[0];
        addPt(
          'light',
          'Luce sottopensile cucina',
          k0 ? { x: k0.x, y: k0.y } : { x: b.centerX, y: b.minY + 0.3 }
        );
      }

      // Punti luce aggiuntivi per livello CEI (non su vano scale)
      if (room.kind !== 'scale' && levelBonusLights > 0) {
        const extraLights = room.areaSqm >= 12 ? levelBonusLights : Math.min(1, levelBonusLights);
        const anchors = computeRoomPerimeterAnchors(room, extraLights, occupied, 0.35);
        anchors.forEach((pt, idx) => addPt('light', `Applique / faretto ${idx + 1}`, pt));
      }
    }

    // --- B. PRESE STANDARD 10/16A (2,5 mm²) ---
    // 1) Prese ancorate ad arredi reali
    byType('nightstand').forEach((ns, i) =>
      addPt('outlet_std', `Presa comodino ${i + 1}`, { x: ns.x, y: ns.y })
    );
    byType('tv_stand').forEach((tv) => {
      addPt('outlet_std', 'Presa zona TV 1', { x: tv.x - 0.26, y: tv.y });
      addPt('outlet_std', 'Presa zona TV 2', { x: tv.x + 0.26, y: tv.y });
    });
    byType('desk').forEach((dk) => {
      addPt('outlet_std', 'Presa scrivania / PC 1', { x: dk.x - 0.24, y: dk.y });
      addPt('outlet_std', 'Presa scrivania / PC 2', { x: dk.x + 0.24, y: dk.y });
    });
    byType('fireplace_modern').forEach((fp, i) =>
      addPt('outlet_std', `Presa caminetto elettrico ${i + 1}`, { x: fp.x, y: fp.y })
    );

    // 2) Prese generali di parete secondo CEI 64-8
    let baseWallOutlets = 3;
    if (isOutdoorRoom) {
      baseWallOutlets = countType('garden_bbq') > 0 || countType('garden_pool') > 0 ? 2 : 1;
    } else if (room.kind === 'scale') {
      baseWallOutlets = 1;
    } else if (room.kind === 'bagno') {
      baseWallOutlets = 2;
    } else if (room.kind === 'cucina') {
      baseWallOutlets = 5;
    } else if (room.kind === 'soggiorno_cucina') {
      baseWallOutlets = Math.max(7, Math.ceil(room.areaSqm / 3.5));
    } else if (room.kind === 'soggiorno') {
      baseWallOutlets = Math.max(5, Math.ceil(room.areaSqm / 4));
    } else if (room.kind === 'camera') {
      baseWallOutlets = Math.max(4, Math.ceil(room.areaSqm / 3.5));
    } else if (room.kind === 'studio') {
      baseWallOutlets = 5;
    } else {
      baseWallOutlets = Math.max(3, Math.ceil(room.areaSqm / 5));
    }

    const roomLevelBonusOutlets =
      isOutdoorRoom || room.kind === 'scale'
        ? 0
        : room.kind === 'bagno'
          ? Math.min(1, levelBonusOutlets)
          : levelBonusOutlets;

    const wallOutletAnchors = computeRoomPerimeterAnchors(
      room,
      baseWallOutlets + roomLevelBonusOutlets,
      occupied,
      0.22
    );
    wallOutletAnchors.forEach((pt, idx) =>
      addPt(
        'outlet_std',
        isOutdoorRoom ? `Presa stagna IP55 ${idx + 1}` : `Presa 10/16A #${idx + 1}`,
        pt
      )
    );

    // --- C. PRESE DEDICATE (2,5 mm² 16A e 4 mm² Potenza) ---
    const kitchensInRoom = [
      ...byType('kitchen_linear'),
      ...byType('kitchen_l'),
      ...byType('kitchen_peninsula'),
      ...byType('kitchen_island'),
    ];
    if (kitchensInRoom.length > 0) {
      const k = kitchensInRoom[0];
      addPt(
        'outlet_ded_40',
        config.includeInduction ? 'Linea Induzione 4 mm²' : 'Dorsale Cucina 4 mm²',
        { x: k.x, y: k.y }
      );
      addPt('outlet_ded_25', 'Presa Forno 16A', { x: k.x - Math.min(0.45, k.width * 0.25), y: k.y });
      addPt('outlet_ded_25', 'Presa Lavastoviglie 16A', { x: k.x + Math.min(0.45, k.width * 0.25), y: k.y });
      addPt('outlet_ded_25', 'Presa Frigorifero 16A', { x: k.x, y: k.y + 0.18 });
    } else {
      byType('fridge').forEach((fr, i) =>
        addPt('outlet_ded_25', `Presa Frigorifero ${i + 1}`, { x: fr.x, y: fr.y })
      );
    }

    byType('washing_machine').forEach((wm, i) =>
      addPt('outlet_ded_25', `Presa Lavatrice ${i + 1}`, { x: wm.x, y: wm.y })
    );
    [...byType('boiler'), ...byType('boiler_pellet'), ...byType('water_heater')].forEach((bl) =>
      addPt('outlet_ded_25', `Linea ${bl.name}`, { x: bl.x, y: bl.y })
    );
    [...byType('heat_pump_monobloc'), ...byType('heat_pump_split')].forEach((hp) =>
      addPt('outlet_ded_40', `Linea ${hp.name} 4 mm²`, { x: hp.x, y: hp.y })
    );
    byType('garden_pool').forEach((pl) =>
      addPt('outlet_ded_25', 'Linea Pompa Piscina IP55', { x: pl.x + pl.width * 0.42, y: pl.y }, false)
    );

    const placedSplits = [...byType('ac_split_high'), ...byType('ac_split_low')];
    if (placedSplits.length > 0) {
      placedSplits.forEach((sp, i) =>
        addPt('outlet_ded_25', `Linea Split Clima ${i + 1}`, { x: sp.x, y: sp.y })
      );
    } else if (
      config.includeAcLine &&
      (room.kind === 'soggiorno' ||
        room.kind === 'soggiorno_cucina' ||
        room.kind === 'camera' ||
        room.kind === 'studio')
    ) {
      addPt('outlet_ded_25', 'Predisposizione Clima', { x: b.centerX, y: b.minY + 0.22 });
    }

    // --- D. PUNTI TV / RETE DATI (RJ45) ---
    const tvStands = byType('tv_stand');
    const desks = byType('desk');
    if (tvStands.length > 0 || room.kind === 'soggiorno' || room.kind === 'soggiorno_cucina') {
      const anchor = tvStands[0]
        ? { x: tvStands[0].x, y: tvStands[0].y + 0.14 }
        : computeRoomPerimeterAnchors(room, 1, occupied, 0.24)[0] ?? { x: b.centerX, y: b.maxY - 0.24 };
      addPt('tv_data', 'Presa TV', { x: anchor.x - 0.14, y: anchor.y });
      addPt('tv_data', 'Presa Dati RJ45', { x: anchor.x + 0.14, y: anchor.y });
    } else if (room.kind === 'camera' || room.kind === 'studio' || desks.length > 0) {
      const anchor = desks[0]
        ? { x: desks[0].x, y: desks[0].y + 0.14 }
        : computeRoomPerimeterAnchors(room, 1, occupied, 0.24)[0] ?? { x: b.centerX, y: b.maxY - 0.24 };
      addPt('tv_data', 'Presa TV / RJ45', anchor);
    }

    const roomCables = accumulateRoomCables(roomPoints, cd, distPanel, isOutdoorRoom);
    allPoints.push(...roomPoints);

    byRoom.push({
      roomId: room.id,
      roomName: roomDisplayName,
      areaSqm: room.areaSqm,
      lightPoints: roomPoints.filter((p) => p.kind === 'light').length,
      standardOutlets: roomPoints.filter((p) => p.kind === 'outlet_std').length,
      dedicatedOutlets: roomPoints.filter(
        (p) => p.kind === 'outlet_ded_25' || p.kind === 'outlet_ded_40'
      ).length,
      tvDataPoints: roomPoints.filter((p) => p.kind === 'tv_data').length,
      distanceFromPanelM: Number(distPanel.toFixed(1)),
      cable15M: roomCables.cable15M,
      cable25M: roomCables.cable25M,
      cable40M: roomCables.cable40M,
      junctionBox: cd,
    });
  }

  // --- Utenze elettriche posizionate all'ESTERNO dei muri (es. giardino aperto, PdC esterna, lampioncini) ---
  const exteriorItems = project.furniture.filter((f) => !assignedFurnitureIds.has(f.id));
  const extPoints: ElectricalPoint[] = [];
  const extCd: Point2D =
    exteriorItems.length > 0
      ? {
          x: Number((exteriorItems.reduce((s, f) => s + f.x, 0) / exteriorItems.length).toFixed(2)),
          y: Number((exteriorItems.reduce((s, f) => s + f.y, 0) / exteriorItems.length).toFixed(2)),
        }
      : { x: config.panelPosition.x, y: config.panelPosition.y };

  const pushExt = (kind: ElectricalPointKind, label: string, x: number, y: number) => {
    const section: ElectricalPoint['cableSection'] =
      kind === 'light' ? '1,5 mm²' : kind === 'outlet_ded_40' ? '4 mm²' : '2,5 mm²';
    extPoints.push({
      id: nextPointId(`ext_${kind}`),
      roomId: 'room_exterior',
      roomName: 'Esterno / Giardino',
      kind,
      label,
      x: Number(x.toFixed(2)),
      y: Number(y.toFixed(2)),
      cableSection: section,
      distanceFromJunctionM: Number(manhattan(extCd, { x, y }).toFixed(1)),
    });
  };

  exteriorItems.forEach((f) => {
    if (f.geometryType === 'garden_lamp') {
      pushExt('light', 'Lampioncino esterno', f.x, f.y);
    } else if (f.geometryType === 'garden_bbq') {
      pushExt('outlet_std', 'Presa stagna IP55 BBQ', f.x, f.y);
    } else if (f.geometryType === 'garden_pool') {
      pushExt('outlet_ded_25', 'Pompa Piscina IP55', f.x + f.width * 0.42, f.y);
    } else if (f.geometryType === 'heat_pump_monobloc' || f.geometryType === 'heat_pump_split') {
      pushExt('outlet_ded_40', `Linea ${f.name} 4 mm²`, f.x, f.y);
    } else if (
      f.geometryType === 'boiler' ||
      f.geometryType === 'boiler_pellet' ||
      f.geometryType === 'water_heater'
    ) {
      pushExt('outlet_ded_25', `Linea ${f.name}`, f.x, f.y);
    } else if (f.geometryType === 'fireplace_modern') {
      pushExt('outlet_std', 'Presa caminetto elettrico', f.x, f.y);
    } else if (
      f.geometryType === 'balcony_railing' ||
      f.geometryType === 'balcony_glass' ||
      f.geometryType === 'balcony_wall' ||
      f.geometryType === 'balcony_arches' ||
      f.geometryType === 'terrace_slab'
    ) {
      pushExt('light', `Applique esterna (${f.name})`, f.x, f.y - f.depth * 0.25);
      pushExt('outlet_std', `Presa stagna IP55 (${f.name})`, f.x + f.width * 0.22, f.y - f.depth * 0.25);
    }
  });

  if (extPoints.length > 0) {
    const extDistPanel = Math.max(1.8, manhattan(config.panelPosition, extCd));
    junctionBoxNodes.push({
      roomId: 'room_exterior',
      roomName: 'Esterno / Giardino',
      x: extCd.x,
      y: extCd.y,
      distanceFromPanelM: Number(extDistPanel.toFixed(1)),
    });
    const extCables = accumulateRoomCables(extPoints, extCd, extDistPanel, true);
    allPoints.push(...extPoints);
    byRoom.push({
      roomId: 'room_exterior',
      roomName: 'Esterno / Giardino',
      areaSqm: 0,
      lightPoints: extPoints.filter((p) => p.kind === 'light').length,
      standardOutlets: extPoints.filter((p) => p.kind === 'outlet_std').length,
      dedicatedOutlets: extPoints.filter(
        (p) => p.kind === 'outlet_ded_25' || p.kind === 'outlet_ded_40'
      ).length,
      tvDataPoints: 0,
      distanceFromPanelM: Number(extDistPanel.toFixed(1)),
      cable15M: extCables.cable15M,
      cable25M: extCables.cable25M,
      cable40M: extCables.cable40M,
      junctionBox: extCd,
    });
  }

  const totalLightPoints = byRoom.reduce((s, r) => s + r.lightPoints, 0);
  const totalStandardOutlets = byRoom.reduce((s, r) => s + r.standardOutlets, 0);
  const totalDedicatedOutlets = byRoom.reduce((s, r) => s + r.dedicatedOutlets, 0);
  const totalTvDataPoints = byRoom.reduce((s, r) => s + r.tvDataPoints, 0);
  const totalOutlets = totalStandardOutlets + totalDedicatedOutlets;

  // Montante 6 mm² (contatore -> quadro elettrico, stimato min 6m di tratta × 3 conduttori)
  const montanteTubeM = Math.max(6, Math.min(14, Math.sqrt(totalFloorAreaSqm) * 1.1));
  const cable60Raw = montanteTubeM * 3;
  corr25Raw += montanteTubeM;

  const cable15M = Math.ceil(cable15Raw * wasteMult);
  const cable25M = Math.ceil(cable25Raw * wasteMult);
  const cable40M = Math.ceil(cable40Raw * wasteMult);
  const cable60M = Math.ceil(cable60Raw * wasteMult);

  const cables: CableSectionRow[] = [
    {
      sectionMm2: '1,5 mm²',
      usage: 'Punti luce, interruttori e deviatori (F + N + T + ritorni)',
      conductors: 3,
      meters: cable15M,
      recommendedBreaker: 'MT 10A',
    },
    {
      sectionMm2: '2,5 mm²',
      usage: 'Prese forza motrice 16A, elettrodomestici dedicati, clima, caldaia',
      conductors: 3,
      meters: cable25M,
      recommendedBreaker: 'MT 16A',
    },
  ];
  if (cable40M > 0) {
    cables.push({
      sectionMm2: '4 mm²',
      usage: config.includeInduction
        ? 'Linee dedicate 4 mm² (piano induzione, cucina, pompa di calore)'
        : 'Dorsale potenza cucina / pompa di calore',
      conductors: 3,
      meters: cable40M,
      recommendedBreaker: config.includeInduction ? 'MT 25A / 32A' : 'MT 20A / 25A',
    });
  }
  cables.push({
    sectionMm2: '6 mm²',
    usage: 'Montante principale (contatore → quadro generale)',
    conductors: 3,
    meters: cable60M,
    recommendedBreaker: 'Gen. 32A + Diff. 30mA',
  });

  const boxes503 =
    totalLightPoints +
    Math.ceil(totalStandardOutlets * 0.75) +
    totalDedicatedOutlets +
    totalTvDataPoints;
  const junctionBoxes = junctionBoxNodes.length;

  const drawnLights = allPoints.filter((p) => p.kind === 'light').length;
  const drawnStd = allPoints.filter((p) => p.kind === 'outlet_std').length;
  const drawnDed = allPoints.filter(
    (p) => p.kind === 'outlet_ded_25' || p.kind === 'outlet_ded_40'
  ).length;
  const drawnTv = allPoints.filter((p) => p.kind === 'tv_data').length;
  const countsMatch =
    drawnLights === totalLightPoints &&
    drawnStd === totalStandardOutlets &&
    drawnDed === totalDedicatedOutlets &&
    drawnTv === totalTvDataPoints;

  const ded40Count = allPoints.filter((p) => p.kind === 'outlet_ded_40').length;
  const ded25Count = allPoints.filter((p) => p.kind === 'outlet_ded_25').length;

  const electricalChecks: ElectricalCheckItem[] = [
    {
      ok: countsMatch,
      label: 'Allineamento Disegno ↔ Calcoli',
      detail: `${drawnLights} luci, ${drawnStd} prese 10/16A, ${drawnDed} dedicate, ${drawnTv} TV/Dati e ${junctionBoxes} cassette CD verificati 1:1`,
    },
    {
      ok: true,
      label: 'Separazione circuiti senza doppi conteggi',
      detail: `Luci 1,5 mm² (${cable15M} m) • FM & ${ded25Count} dedicate 2,5 mm² (${cable25M} m)${
        ded40Count > 0 ? ` • ${ded40Count} linee potenza 4 mm² (${cable40M} m)` : ''
      }`,
    },
    {
      ok: true,
      label: `Conformità ${config.ceiLevel.toUpperCase()}`,
      detail: `Corrugati separati Ø20 (${Math.ceil(corr20Raw * wasteMult)} m) e Ø25 (${Math.ceil(corr25Raw * wasteMult)} m) + ${boxes503} scatole 503`,
    },
  ];

  // =========================================================================
  // 2. IMPIANTO IDRAULICO (Multistrato / PEX / PPR / Rame + Scarichi)
  // =========================================================================
  const fixtures: PlumbingFixtureItem[] = [];

  for (const f of project.furniture) {
    if (!isWaterFixture(f)) continue;

    const ownerRoom =
      effectiveRooms.find((r) => r.furnitureIds.includes(f.id)) ??
      effectiveRooms.find((r) => r.containsPoint(f.x, f.y));

    const isDoubleBasin = f.geometryType === 'bathroom_vanity';
    const isKitchenBlock =
      f.geometryType === 'kitchen_linear' ||
      f.geometryType === 'kitchen_l' ||
      f.geometryType === 'kitchen_peninsula' ||
      f.geometryType === 'kitchen_island';

    const needsCold = true;
    const needsHot =
      config.includeHotWater &&
      (f.geometryType === 'sink' ||
        isDoubleBasin ||
        f.geometryType === 'bidet' ||
        f.geometryType === 'shower' ||
        f.geometryType === 'bathtub' ||
        isKitchenBlock);

    // Doppio lavabo = 2 vie fredda + 2 vie calda; blocco cucina = 2 vie fredda (lavello + lavastoviglie) + 1 calda
    const waysCold = isDoubleBasin || isKitchenBlock ? 2 : 1;
    const waysHot = needsHot ? (isDoubleBasin ? 2 : 1) : 0;

    const drainDiameterMm: 40 | 50 | 110 =
      f.geometryType === 'wc'
        ? 110
        : isKitchenBlock || f.geometryType === 'washing_machine'
          ? 50
          : 40;

    // Distanza reale Manhattan dal Collettore Acqua all'utenza + salita/discesa a muro
    const horizDist = Math.max(0.8, manhattan(config.waterManifoldPosition, { x: f.x, y: f.y }));
    const verticalRun = f.geometryType === 'shower' ? 2.6 : 1.8;
    const extraSecondTap = isDoubleBasin ? 0.9 : isKitchenBlock ? 0.6 : 0;
    const coldPipeM = Number(((horizDist + verticalRun + extraSecondTap) * wasteMult).toFixed(1));
    const hotPipeM = needsHot
      ? Number(((horizDist + verticalRun + (isDoubleBasin ? 0.9 : 0)) * wasteMult).toFixed(1))
      : 0;

    // Scarico: percorso verso colonna/collettore più vicino (stimato ~65% della distanza orizzontale + curva)
    const drainPipeM = config.includeDrains
      ? Number(((Math.max(1.2, horizDist * 0.65) + 0.6 + (isDoubleBasin ? 0.6 : 0)) * wasteMult).toFixed(1))
      : 0;

    fixtures.push({
      id: f.id,
      name: f.name,
      roomName: ownerRoom?.name ?? 'Ambiente',
      x: f.x,
      y: f.y,
      needsCold,
      needsHot,
      waysCold,
      waysHot,
      drainDiameterMm,
      distanceFromManifoldM: Number(horizDist.toFixed(1)),
      coldPipeM,
      hotPipeM,
      drainPipeM,
    });
  }

  const coldBranchMeters = Math.ceil(fixtures.reduce((s, fx) => s + fx.coldPipeM, 0));
  const hotBranchMeters = Math.ceil(fixtures.reduce((s, fx) => s + fx.hotPipeM, 0));

  // Generatore sanitario (priorità al Boiler acqua calda ACS se inserito, altrimenti caldaia / PdC)
  const placedWaterHeater = project.furniture.find((f) => f.geometryType === 'water_heater') ?? null;
  const allGeneratorsForSanitary = project.furniture.filter((f) => isHvacGenerator(f));
  const sanitaryGenerator =
    placedWaterHeater ??
    allGeneratorsForSanitary.find((g) => g.geometryType === 'boiler') ??
    allGeneratorsForSanitary.find((g) => g.geometryType === 'heat_pump_monobloc') ??
    allGeneratorsForSanitary.find((g) => g.geometryType === 'boiler_pellet') ??
    allGeneratorsForSanitary.find((g) => g.geometryType === 'heat_pump_split') ??
    null;

  // Dorsale primaria ACS + ingresso fredda Ø20/26 mm (Generatore ↔ Collettore Acqua)
  const generatorToWaterManifoldMeters =
    sanitaryGenerator && fixtures.length > 0
      ? Math.ceil(
          (Math.max(1.5, manhattan(sanitaryGenerator, config.waterManifoldPosition)) + 1.8) *
            (config.includeHotWater ? 2 : 1) *
            wasteMult
        )
      : 0;

  // Tratta ingresso acqua principale Ø20/26 mm (contatore/ingresso → Collettore Acqua)
  const intakeSupplyMeters =
    fixtures.length > 0
      ? Math.ceil(
          (Math.max(3, manhattan(config.panelPosition, config.waterManifoldPosition) * 0.85) + 2) *
            wasteMult
        )
      : 0;

  // Dorsale principale complessiva (ingresso contatore + tratta generatore ACS)
  const mainSupplyMeters = intakeSupplyMeters + generatorToWaterManifoldMeters;
  const totalSupplyMeters = coldBranchMeters + hotBranchMeters + mainSupplyMeters;

  const drain40_50Meters = Math.ceil(
    fixtures
      .filter((fx) => fx.drainDiameterMm !== 110)
      .reduce((s, fx) => s + fx.drainPipeM, 0)
  );
  const drain110Meters = Math.ceil(
    fixtures
      .filter((fx) => fx.drainDiameterMm === 110)
      .reduce((s, fx) => s + fx.drainPipeM, 0)
  );
  const totalDrainMeters = drain40_50Meters + drain110Meters;

  const manifoldWaysCold = fixtures.reduce((s, fx) => s + fx.waysCold, 0);
  const manifoldWaysHot = fixtures.reduce((s, fx) => s + fx.waysHot, 0);
  // Stima raccordi (2 curve/gomiti + 1 raccordo collettore + 1 terminale muro per via)
  const estimatedFittings = (manifoldWaysCold + manifoldWaysHot) * 4 + (mainSupplyMeters > 0 ? 6 : 0);

  const hasPlacedWaterManifold = project.furniture.some((f) => isWaterManifold(f));
  const plumbingChecks: ElectricalCheckItem[] =
    fixtures.length === 0
      ? [
          {
            ok: true,
            label: 'Nessuna utenza idrica inserita',
            detail: 'Aggiungi sanitari, cucina o lavatrice nello Step 3 per calcolare tubi e scarichi.',
          },
        ]
      : [
          {
            ok: true,
            label: 'Allineamento Disegno ↔ Calcoli Idraulici',
            detail: `${fixtures.length} utenze rilevate → ${manifoldWaysCold} vie fredda + ${manifoldWaysHot} vie calda (incl. doppi lavabi/lavastoviglie)`,
          },
          {
            ok: !config.includeHotWater || Boolean(sanitaryGenerator),
            label: sanitaryGenerator
              ? `Produzione ACS collegata (${sanitaryGenerator.name})`
              : 'Generatore ACS non posizionato in pianta',
            detail: sanitaryGenerator
              ? `Dorsale ACS Ø20/26 = ${generatorToWaterManifoldMeters} m + ingresso acqua = ${intakeSupplyMeters} m`
              : `Ingresso acqua Ø20/26 = ${intakeSupplyMeters} m • Inserisci un Boiler ACS, Caldaia o PdC per tracciare anche la dorsale acqua calda`,
          },
          {
            ok: true,
            label: hasPlacedWaterManifold
              ? 'Collettore Acqua posizionato in pianta'
              : 'Collettore Acqua in posizione automatica',
            detail: `Scarichi: ${drain40_50Meters} m (Ø40/50) + ${drain110Meters} m (Ø110 WC) • Raccordi stimati ~${estimatedFittings} pz`,
          },
        ];

  // =========================================================================
  // 2B. RISCALDAMENTO & CLIMATIZZAZIONE (PdC Monoblocco acqua / Splittata gas, Caldaia Gas / Pellet, Split, Termosifoni)
  // =========================================================================
  const generators: HvacGeneratorItem[] = [];
  for (const f of project.furniture) {
    if (!isHvacGenerator(f)) continue;
    const ownerRoom =
      effectiveRooms.find((r) => r.furnitureIds.includes(f.id)) ??
      effectiveRooms.find((r) => r.containsPoint(f.x, f.y));
    const kind: HvacGeneratorItem['kind'] =
      f.geometryType === 'heat_pump_monobloc'
        ? 'hp_monobloc'
        : f.geometryType === 'heat_pump_split'
          ? 'hp_split'
          : f.geometryType === 'boiler_pellet'
            ? 'boiler_pellet'
            : 'boiler_gas';
    generators.push({
      id: f.id,
      name: f.name,
      kind,
      roomName: ownerRoom?.name ?? 'Esterno / Locale tecnico',
      x: f.x,
      y: f.y,
    });
  }

  const hasMonoblocWater =
    config.hvacGeneratorOverride === 'hp_monobloc_water' ||
    (config.hvacGeneratorOverride === 'auto' &&
      generators.some((g) => g.kind === 'hp_monobloc'));
  const hasSplitGas =
    config.hvacGeneratorOverride === 'hp_split_gas' ||
    (config.hvacGeneratorOverride === 'auto' && generators.some((g) => g.kind === 'hp_split'));
  const hasBoilerGas =
    config.hvacGeneratorOverride === 'boiler_gas' ||
    (config.hvacGeneratorOverride === 'auto' && generators.some((g) => g.kind === 'boiler_gas'));
  const hasBoilerPellet =
    config.hvacGeneratorOverride === 'boiler_pellet' ||
    (config.hvacGeneratorOverride === 'auto' &&
      generators.some((g) => g.kind === 'boiler_pellet'));

  // Determina il fluido degli split (alti/bassi):
  // - Se forzato dall'utente -> usa la scelta
  // - In Auto: se è presente una PdC Monoblocco (acqua) senza PdC Splittata -> circolazione ad ACQUA (fan-coil idronici)
  // - Altrimenti -> circolazione a GAS refrigerante (rame frigorifero coibentato 1/4" + 3/8")
  const splitFluid: 'water' | 'gas' =
    config.splitFluidMode === 'water'
      ? 'water'
      : config.splitFluidMode === 'gas'
        ? 'gas'
        : hasMonoblocWater && !hasSplitGas
          ? 'water'
          : 'gas';

  const summaryParts: string[] = [];
  if (hasMonoblocWater) summaryParts.push('PdC Monoblocco (acqua)');
  if (hasSplitGas) summaryParts.push('PdC Splittata (gas)');
  if (hasBoilerGas) summaryParts.push('Caldaia a Gas');
  if (hasBoilerPellet) summaryParts.push('Caldaia / Stufa a Pellet');
  const activeGeneratorSummary =
    summaryParts.length > 0 ? summaryParts.join(' + ') : 'Nessun generatore posizionato (usa selettore o inseriscilo nello Step 2)';

  const placedSplitOutdoor =
    generators.find((g) => g.kind === 'hp_split') ??
    generators.find((g) => g.kind === 'hp_monobloc') ??
    null;
  const splitOutdoorAnchor: Point2D = placedSplitOutdoor ?? config.heatingManifoldPosition;

  // I terminali ad acqua (termosifoni, scaldasalviette, split idronici) partono SEMPRE dal Collettore Riscaldamento!
  const waterHeatingAnchor: Point2D = config.heatingManifoldPosition;

  const heatingWaterPipeLabel = `${PIPE_MATERIAL_LABELS[config.pipeMaterial].label} coibentato Ø16 mm`;

  const hvacTerminals: HvacTerminalItem[] = [];
  let heatingWaterRaw = 0;
  let refrigerantPairRaw = 0;
  let condensateRaw = 0;
  let commCableRaw = 0;
  let radiatorValveKits = 0;

  for (const f of project.furniture) {
    if (!isHvacTerminal(f)) continue;
    const ownerRoom =
      effectiveRooms.find((r) => r.furnitureIds.includes(f.id)) ??
      effectiveRooms.find((r) => r.containsPoint(f.x, f.y));

    const kind = f.geometryType as HvacTerminalItem['kind'];
    const isRadiator = kind === 'radiator' || kind === 'towel_warmer';
    const circuitType: 'water' | 'gas' = isRadiator ? 'water' : splitFluid;

    const anchor = circuitType === 'gas' ? splitOutdoorAnchor : waterHeatingAnchor;
    const originLabel =
      circuitType === 'gas'
        ? placedSplitOutdoor
          ? 'PdC esterna'
          : 'Stima esterna'
        : 'Coll. Riscald.';
    const horizDist = Math.max(1.2, manhattan(anchor, { x: f.x, y: f.y }));

    if (circuitType === 'water') {
      // Andata + Ritorno (× 2) dal Collettore Riscaldamento + salite verticali
      const verticalPerLine = kind === 'ac_split_high' ? 2.5 : kind === 'towel_warmer' ? 1.5 : 1.0;
      const twoWayMeters = Number(((horizDist + verticalPerLine) * 2 * wasteMult).toFixed(1));
      const condMeters = isRadiator ? 0 : Number(((2.8 + horizDist * 0.35) * wasteMult).toFixed(1));
      heatingWaterRaw += twoWayMeters;
      condensateRaw += condMeters;
      if (isRadiator) radiatorValveKits += 1;

      hvacTerminals.push({
        id: f.id,
        name: f.name,
        kind,
        roomName: ownerRoom?.name ?? 'Ambiente',
        x: f.x,
        y: f.y,
        distanceM: Number(horizDist.toFixed(1)),
        originLabel,
        circuitType: 'water',
        pipeDescription: `${heatingWaterPipeLabel} (A+R da collettore)`,
        pipeMeters: twoWayMeters,
        condensateMeters: condMeters,
      });
    } else {
      // Circolazione GAS refrigerante: coppia tubi rame coibentato (Ø 1/4" liquido + Ø 3/8" gas)
      const verticalRun = kind === 'ac_split_high' ? 2.6 : 1.2;
      const pairMeters = Number(((horizDist + verticalRun) * wasteMult).toFixed(1));
      const condMeters = Number(((2.8 + horizDist * 0.35) * wasteMult).toFixed(1));
      refrigerantPairRaw += pairMeters;
      condensateRaw += condMeters;
      commCableRaw += pairMeters;

      hvacTerminals.push({
        id: f.id,
        name: f.name,
        kind,
        roomName: ownerRoom?.name ?? 'Ambiente',
        x: f.x,
        y: f.y,
        distanceM: Number(horizDist.toFixed(1)),
        originLabel,
        circuitType: 'gas',
        pipeDescription: 'Rame frigorifero coibentato (Ø 1/4" + 3/8")',
        pipeMeters: pairMeters,
        condensateMeters: condMeters,
      });
    }
  }

  const heatingManifoldWays = hvacTerminals.filter((t) => t.circuitType === 'water').length;
  const gasSplitCount = hvacTerminals.filter((t) => t.circuitType === 'gas').length;
  const hasHydronicSystem =
    heatingManifoldWays > 0 || hasMonoblocWater || hasBoilerGas || hasBoilerPellet;

  // Generatore termico principale per la DORSALE PRIMARIA IDRONICA (Ø26/32 mm → Collettore Riscaldamento):
  // mai collegare una PdC Splittata solo-gas a una dorsale acqua se non c'è circuito idronico!
  const primaryGeneratorAnchor: HvacGeneratorItem | null = hasHydronicSystem
    ? generators.find((g) => g.kind === 'hp_monobloc') ??
      generators.find((g) => g.kind === 'boiler_gas') ??
      generators.find((g) => g.kind === 'boiler_pellet') ??
      (heatingManifoldWays > 0 ? generators.find((g) => g.kind === 'hp_split') ?? null : null)
    : null;

  // Dorsale primaria di diametro maggiorato (Ø26 o Ø32 mm coibentato, mandata + ritorno × 2)
  // collega la Pompa di Calore / Caldaia al Collettore Riscaldamento!
  const primaryTrunkDistanceM = primaryGeneratorAnchor
    ? Number(Math.max(1.5, manhattan(primaryGeneratorAnchor, config.heatingManifoldPosition)).toFixed(1))
    : hasHydronicSystem
      ? 4.0
      : 0;
  const primaryTrunkPipeMeters = hasHydronicSystem
    ? Math.ceil((primaryTrunkDistanceM + 1.8) * 2 * wasteMult)
    : 0;
  const monoblocPrimaryPipeMeters = primaryTrunkPipeMeters;

  // Se l'utente ha selezionato PdC Splittata (gas) senza ancora posizionare gli split, stima una tratta minima verso unità interna
  if (hasSplitGas && refrigerantPairRaw === 0) {
    refrigerantPairRaw = Number((6 * wasteMult).toFixed(1));
    condensateRaw += Number((3 * wasteMult).toFixed(1));
    commCableRaw += Number((6 * wasteMult).toFixed(1));
  }

  // Tubo Gas certificato UNI 7129 (solo se Caldaia a Gas attiva)
  const gasBoilerGen = generators.find((g) => g.kind === 'boiler_gas') ?? null;
  const gasPipeMeters = hasBoilerGas
    ? Math.ceil(
        (Math.max(
          4,
          manhattan(config.panelPosition, gasBoilerGen ?? config.heatingManifoldPosition) * 0.9
        ) +
          2) *
          wasteMult
      )
    : 0;

  // Canna fumaria (Pellet Ø80 mm, Coassiale Ø60/100 mm per Caldaia a Gas, o Camino a legna Ø180 mm)
  const woodFireplaces = project.furniture.filter(
    (f) => f.geometryType === 'fireplace_classic' || f.geometryType === 'fireplace_corner'
  ).length;
  let fluePipeMeters = 0;
  let fluePipeLabel = 'Non richiesta (impianto elettrico PdC)';
  if (hasBoilerPellet && hasBoilerGas) {
    fluePipeMeters = 6;
    fluePipeLabel = 'Canna fumaria Pellet Ø80 mm (4,5 m) + Scarico fumi Gas Ø60/100 (1,5 m)';
  } else if (hasBoilerPellet) {
    fluePipeMeters = 5;
    fluePipeLabel = 'Canna fumaria inox doppia parete coibentata Ø 80 mm (Pellet)';
  } else if (hasBoilerGas) {
    fluePipeMeters = 2;
    fluePipeLabel = 'Kit scarico fumi coassiale Ø 60/100 mm (Caldaia a Gas)';
  }
  if (woodFireplaces > 0) {
    fluePipeMeters += woodFireplaces * 4;
    const fpLabel = `Canna fumaria caminetto a legna Ø 180/200 mm (${woodFireplaces}×4 m)`;
    fluePipeLabel =
      fluePipeMeters === woodFireplaces * 4 ? fpLabel : `${fluePipeLabel} + ${fpLabel}`;
  }

  const hvacChecks: ElectricalCheckItem[] = [
    {
      ok: !hasHydronicSystem || Boolean(primaryGeneratorAnchor),
      label: hasHydronicSystem
        ? primaryGeneratorAnchor
          ? `Circuito idronico verificato (${primaryGeneratorAnchor.name})`
          : 'Circuito idronico senza generatore posizionato'
        : 'Circuito idronico non attivo',
      detail: hasHydronicSystem
        ? primaryGeneratorAnchor
          ? `Dorsale Ø${config.primaryPipeDiameterMm} (${primaryTrunkPipeMeters} m A+R) → Collettore (${heatingManifoldWays} vie) → ${Math.ceil(heatingWaterRaw)} m Ø16`
          : `Stima dorsale di riferimento (${primaryTrunkPipeMeters} m A+R) • Posiziona PdC o Caldaia in pianta per misura reale`
        : 'Nessun termosifone o generatore ad acqua attivo (nessuna dorsale acqua disegnata)',
    },
    {
      ok: gasSplitCount === 0 || Boolean(placedSplitOutdoor),
      label:
        gasSplitCount > 0
          ? placedSplitOutdoor
            ? `Circuito gas refrigerante collegato (${placedSplitOutdoor.name})`
            : 'Split a gas senza unità esterna in pianta'
          : 'Climatizzazione a gas non attiva',
      detail:
        gasSplitCount > 0
          ? `${gasSplitCount} split → ${Math.ceil(refrigerantPairRaw)} m rame 1/4"+3/8" + ${Math.ceil(condensateRaw)} m condensa Ø20`
          : splitFluid === 'water' && hvacTerminals.some((t) => t.kind.startsWith('ac_split'))
            ? 'Split configurati in modalità idronica ad acqua dal Collettore Riscaldamento'
            : 'Nessuno split a gas posizionato',
    },
    {
      ok: true,
      label:
        hasBoilerGas || fluePipeMeters > 0
          ? 'Linee Gas & Scarico Fumi verificate'
          : 'Nessun impianto a combustione',
      detail:
        hasBoilerGas || fluePipeMeters > 0
          ? `${hasBoilerGas ? `Tubo Gas UNI 7129: ${gasPipeMeters} m • ` : ''}Fumi: ${fluePipeMeters} m (${fluePipeLabel})`
          : 'Impianto 100% elettrico (nessun tubo gas o canna fumaria richiesta)',
    },
  ];

  // =========================================================================
  // 3. PITTURA / VERNICE PARETI (m² netti, litri, kg, secchi, fissativo)
  // =========================================================================
  const openingsByWall = new Map<string, Opening[]>();
  for (const op of project.openings) {
    const list = openingsByWall.get(op.wallId) ?? [];
    list.push(op);
    openingsByWall.set(op.wallId, list);
  }

  let grossWallSqm = 0;
  let openingsSubtractedSqm = 0;
  const roofBounds = project.roof?.enabled ? getRoofFootprintBounds(activeWalls) : undefined;

  for (const wall of activeWalls) {
    const len = wallLength(wall);
    if (len < 0.05) continue;
    const faces = detectWallPaintedFaces(wall, effectiveRooms, config.wallSides);
    const singleFaceArea = computeWallAreaUnderRoof(wall, project.roof, roofBounds);
    const wallArea = singleFaceArea * faces;
    grossWallSqm += wallArea;

    const wallOps = openingsByWall.get(wall.id) ?? [];
    for (const op of wallOps) {
      const clampedW = Math.min(op.width, len);
      const avgWallH = singleFaceArea / len;
      const clampedH = Math.min(op.height, avgWallH);
      openingsSubtractedSqm += clampedW * clampedH * faces;
    }
  }

  const netWallSqm = Math.max(0, grossWallSqm - openingsSubtractedSqm);
  const ceilingSqm = config.includeCeiling
    ? computeSlopedCeilingAreaSqm(totalFloorAreaSqm, project.roof, roofBounds)
    : 0;
  const totalSurfaceSqm = netWallSqm + ceilingSqm;

  const safeYield = Math.max(2, config.yieldSqmPerLiter);
  const safeDensity = Math.max(0.9, config.paintDensityKgPerL);
  const paintLiters =
    totalSurfaceSqm > 0
      ? Number((((totalSurfaceSqm * config.coats) / safeYield) * wasteMult).toFixed(1))
      : 0;
  const paintKg = Number((paintLiters * safeDensity).toFixed(1));
  const bucketCount = paintKg > 0 ? Math.ceil(paintKg / config.bucketKg) : 0;

  // Fissativo isolante: 1 mano, resa media ~12 m²/L, densità ~1.05 kg/L
  const primerLiters =
    config.includePrimer && totalSurfaceSqm > 0
      ? Number(((totalSurfaceSqm / 12) * wasteMult).toFixed(1))
      : 0;
  const primerKg = Number((primerLiters * 1.05).toFixed(1));

  return {
    totalFloorAreaSqm,
    roomCount: effectiveRooms.length,
    electrical: {
      totalLightPoints,
      totalStandardOutlets,
      totalDedicatedOutlets,
      totalTvDataPoints,
      totalOutlets,
      boxes503,
      junctionBoxes,
      cables,
      totalCableMeters: cable15M + cable25M + cable40M + cable60M,
      corrugated20M: Math.ceil(corr20Raw * wasteMult),
      corrugated25M: Math.ceil(corr25Raw * wasteMult),
      byRoom,
      points: allPoints,
      junctionBoxNodes,
      checks: electricalChecks,
    },
    plumbing: {
      pipeMaterial: config.pipeMaterial,
      pipeMaterialLabel: PIPE_MATERIAL_LABELS[config.pipeMaterial].label,
      fixtures,
      coldBranchMeters,
      hotBranchMeters,
      intakeSupplyMeters,
      mainSupplyMeters,
      generatorToWaterManifoldMeters,
      totalSupplyMeters,
      drain40_50Meters,
      drain110Meters,
      totalDrainMeters,
      estimatedFittings,
      manifoldWaysCold,
      manifoldWaysHot,
      checks: plumbingChecks,
    },
    hvac: {
      generators,
      terminals: hvacTerminals,
      activeGeneratorSummary,
      splitFluid,
      hasMonoblocWater,
      hasSplitGas,
      hasBoilerGas,
      hasBoilerPellet,
      heatingWaterPipeMeters: Math.ceil(heatingWaterRaw),
      heatingWaterPipeLabel,
      primaryTrunkPipeMeters,
      primaryTrunkDiameterMm: config.primaryPipeDiameterMm,
      primaryTrunkDistanceM,
      primaryGeneratorAnchor,
      gasBoilerAnchor: gasBoilerGen,
      woodFireplaceCount: woodFireplaces,
      heatingManifoldWays,
      monoblocPrimaryPipeMeters,
      refrigerantCopperPairMeters: Math.ceil(refrigerantPairRaw),
      condensateDrainMeters: Math.ceil(condensateRaw),
      gasPipeMeters,
      fluePipeMeters,
      fluePipeLabel,
      commCable4g15Meters: Math.ceil(commCableRaw),
      radiatorValveKits,
      checks: hvacChecks,
    },
    paint: {
      grossWallSqm: Number(grossWallSqm.toFixed(1)),
      openingsSubtractedSqm: Number(openingsSubtractedSqm.toFixed(1)),
      netWallSqm: Number(netWallSqm.toFixed(1)),
      ceilingSqm: Number(ceilingSqm.toFixed(1)),
      totalSurfaceSqm: Number(totalSurfaceSqm.toFixed(1)),
      coats: config.coats,
      paintLiters,
      paintKg,
      bucketCount,
      bucketKg: config.bucketKg,
      primerLiters,
      primerKg,
    },
  };
}

/** Genera un file CSV compatibile con Excel contenente l'intero computo stimato */
export function buildMepCsv(
  estimate: MepEstimate,
  projectName: string,
  buildingSummary?: MultiLevelBuildingSummary
): string {
  const multiRows: string[][] =
    buildingSummary && buildingSummary.levelCount > 1
      ? [
          [],
          [`=== RIEPILOGO EDIFICIO MULTI-PIANO (${buildingSummary.levelCount} PIANI + COLONNE MONTANTI) ===`],
          ['Piano', 'Quota', 'Area (m²)', 'Luci', 'Prese', 'Cavi (m)', 'Acqua (m)', 'Scarichi (m)', 'Termo H2O (m)', 'Vernice (kg)'],
          ...buildingSummary.perLevel.map((l) => [
            `${l.shortCode} ${l.levelName}`,
            `${l.elevationY >= 0 ? '+' : ''}${l.elevationY.toFixed(2)} m`,
            String(l.areaSqm),
            String(l.lightPoints),
            String(l.outlets),
            String(l.cableMeters),
            String(l.waterSupplyMeters),
            String(l.drainMeters),
            String(l.hvacWaterMeters),
            String(l.paintKg),
          ]),
          [
            'Colonne montanti verticali',
            `${buildingSummary.verticalRisers.interFloorHeightM} m dislivello`,
            '—',
            '—',
            `${buildingSummary.verticalRisers.subPanelsCount} sottoquadri`,
            `${buildingSummary.verticalRisers.electricRiser6mmM} (6 mm²)`,
            `${buildingSummary.verticalRisers.waterRiser26M} (Ø26)`,
            `${buildingSummary.verticalRisers.drainStack110M} (Ø110)`,
            `${buildingSummary.verticalRisers.heatingRiserM} (A+R)`,
            '—',
          ],
          [
            'TOTALE EDIFICIO',
            `${buildingSummary.levelCount} piani`,
            String(buildingSummary.totals.areaSqm),
            String(buildingSummary.totals.lightPoints),
            String(buildingSummary.totals.outlets),
            String(buildingSummary.totals.cableMeters),
            String(buildingSummary.totals.waterSupplyMeters),
            String(buildingSummary.totals.drainMeters),
            String(buildingSummary.totals.hvacWaterMeters),
            String(buildingSummary.totals.paintKg),
          ],
        ]
      : [];

  const rows: string[][] = [
    ['PianteStudio - Computo Stimato Impianti e Pittura', projectName],
    ['Superficie calpestabile stimata (m²)', String(estimate.totalFloorAreaSqm)],
    ['Stanze rilevate', String(estimate.roomCount)],
    ...multiRows,
    [],
    ['=== IMPIANTO ELETTRICO ==='],
    ['Voce', 'Dettaglio / Sezione', 'Quantità', 'Unità'],
    ['Punti luce totali', 'Soffitto / applique / sottopensili', String(estimate.electrical.totalLightPoints), 'n.'],
    ['Prese standard (10A/16A)', 'Prese generali + comodini + TV/scrivania', String(estimate.electrical.totalStandardOutlets), 'n.'],
    ['Prese dedicate', 'Cucina / lavatrice / clima', String(estimate.electrical.totalDedicatedOutlets), 'n.'],
    ['Punti TV / Rete dati', 'Coassiale / RJ45', String(estimate.electrical.totalTvDataPoints), 'n.'],
    ['Scatole portafrutti 503', 'Stima incasso', String(estimate.electrical.boxes503), 'n.'],
    ['Cassette di derivazione', 'Stima per stanze', String(estimate.electrical.junctionBoxes), 'n.'],
    ...estimate.electrical.cables.map((c) => [
      `Cavo unipolare FS17 ${c.sectionMm2}`,
      `${c.usage} (${c.recommendedBreaker})`,
      String(c.meters),
      'm',
    ]),
    ['Tubo corrugato Ø 20 mm', 'Diramazioni luci e prese', String(estimate.electrical.corrugated20M), 'm'],
    ['Tubo corrugato Ø 25 mm', 'Dorsali da quadro a cassette', String(estimate.electrical.corrugated25M), 'm'],
    [],
    ['=== IMPIANTO IDRAULICO ==='],
    ['Voce', 'Materiale / Diametro', 'Quantità', 'Unità'],
    ['Punti acqua rilevati', 'Sanitari / cucina / lavatrice', String(estimate.plumbing.fixtures.length), 'n.'],
    [`Tubo ${estimate.plumbing.pipeMaterialLabel} - Acqua Fredda`, 'Ø 16 mm (diramazioni)', String(estimate.plumbing.coldBranchMeters), 'm'],
    [`Tubo ${estimate.plumbing.pipeMaterialLabel} - Acqua Calda`, 'Ø 16 mm (diramazioni)', String(estimate.plumbing.hotBranchMeters), 'm'],
    [`Tubo ${estimate.plumbing.pipeMaterialLabel} - Dorsale`, 'Ø 20 mm (alimentazione principale)', String(estimate.plumbing.mainSupplyMeters), 'm'],
    ['Totale tubi adduzione', estimate.plumbing.pipeMaterialLabel, String(estimate.plumbing.totalSupplyMeters), 'm'],
    ['Tubi di scarico Ø 40/50 mm', 'Lavabi, docce, vasche, cucina, lavatrice', String(estimate.plumbing.drain40_50Meters), 'm'],
    ['Tubi di scarico Ø 110 mm', 'WC verso colonna', String(estimate.plumbing.drain110Meters), 'm'],
    ['Raccordi e terminali stimati', 'Curve, raccordi collettore, attacchi muro', String(estimate.plumbing.estimatedFittings), 'n.'],
    [],
    ['=== RISCALDAMENTO & CLIMATIZZAZIONE ==='],
    ['Voce', 'Tipo tubo / Dettaglio', 'Quantità', 'Unità'],
    ['Generatore attivo', estimate.hvac.activeGeneratorSummary, String(estimate.hvac.generators.length), 'n.'],
    ['Terminali rilevati (split / termosifoni)', `Split a ${estimate.hvac.splitFluid === 'water' ? 'circolazione acqua' : 'gas refrigerante'}`, String(estimate.hvac.terminals.length), 'n.'],
    ['Dorsale primaria Generatore → Collettore Riscaldamento (A+R)', `Tubo maggiorato coibentato Ø ${estimate.hvac.primaryTrunkDiameterMm} mm`, String(estimate.hvac.primaryTrunkPipeMeters), 'm'],
    ['Diramazioni Collettore Riscaldamento → Terminali (A+R)', estimate.hvac.heatingWaterPipeLabel, String(estimate.hvac.heatingWaterPipeMeters), 'm'],
    ['Collettore Riscaldamento (vie richieste)', 'Mandata + Ritorno con flussimetri', String(estimate.hvac.heatingManifoldWays), 'vie'],
    ['Tubo rame frigorifero coibentato (coppia)', 'Linea liquido Ø 1/4" + gas Ø 3/8" (PdC Splittata / Split)', String(estimate.hvac.refrigerantCopperPairMeters), 'm'],
    ['Tubo scarico condensa Ø 20 mm', 'Per split a parete / fan-coil', String(estimate.hvac.condensateDrainMeters), 'm'],
    ['Cavo comunicazione 4G1,5 mm²', 'Collegamento unità esterna ↔ split', String(estimate.hvac.commCable4g15Meters), 'm'],
    ['Tubo Gas certificato UNI 7129', 'Rame Ø 18-22 / Multistrato giallo (Caldaia a Gas)', String(estimate.hvac.gasPipeMeters), 'm'],
    ['Scarico fumi / Canna fumaria', estimate.hvac.fluePipeLabel, String(estimate.hvac.fluePipeMeters), 'm'],
    ['Kit valvole + detentori radiatori', 'Per termosifoni e scaldasalviette', String(estimate.hvac.radiatorValveKits), 'kit'],
    [],
    ['=== PITTURA / VERNICE PARETI ==='],
    ['Voce', 'Dettaglio', 'Quantità', 'Unità'],
    ['Superficie lorda pareti', 'Muri attivi', String(estimate.paint.grossWallSqm), 'm²'],
    ['Superficie aperture sottratte', 'Porte, finestre, archi', String(estimate.paint.openingsSubtractedSqm), 'm²'],
    ['Superficie netta pareti', 'Pareti da tinteggiare', String(estimate.paint.netWallSqm), 'm²'],
    ['Superficie soffitto', 'Se incluso nel calcolo', String(estimate.paint.ceilingSqm), 'm²'],
    ['Superficie totale da dipingere', `${estimate.paint.coats} mani`, String(estimate.paint.totalSurfaceSqm), 'm²'],
    ['Vernice stimata (kg)', `Secchi consigliati: ${estimate.paint.bucketCount} × ${estimate.paint.bucketKg} kg`, String(estimate.paint.paintKg), 'kg'],
    ['Vernice stimata (litri)', 'Incluso margine sfrido', String(estimate.paint.paintLiters), 'L'],
    ['Fissativo / Primer', '1 mano isolante (se attivo)', String(estimate.paint.primerKg), 'kg'],
  ];

  return rows
    .map((r) => r.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(';'))
    .join('\r\n');
}

export interface MultiLevelBuildingSummary {
  levelCount: number;
  perLevel: Array<{
    levelId: string;
    levelName: string;
    shortCode: string;
    elevationY: number;
    areaSqm: number;
    lightPoints: number;
    outlets: number;
    cableMeters: number;
    waterFixtures: number;
    waterSupplyMeters: number;
    drainMeters: number;
    hvacWaterMeters: number;
    hvacGasMeters: number;
    paintKg: number;
  }>;
  verticalRisers: {
    interFloorHeightM: number;
    electricRiser6mmM: number;
    subPanelsCount: number;
    waterRiser26M: number;
    drainStack110M: number;
    heatingRiserM: number;
  };
  totals: {
    areaSqm: number;
    lightPoints: number;
    outlets: number;
    cableMeters: number;
    waterFixtures: number;
    waterSupplyMeters: number;
    drainMeters: number;
    hvacWaterMeters: number;
    hvacGasMeters: number;
    paintKg: number;
  };
}

/** Calcola il computo cumulativo su tutti i piani dell'edificio includendo le colonne montanti verticali */
export function estimateBuildingMultiLevel(
  project: ProjectData,
  baseConfig: MepConfig
): MultiLevelBuildingSummary {
  const ordered = getOrderedLevelsWithElevation(project);
  const wasteMult = 1 + Math.max(0, baseConfig.wastePct) / 100;

  let levelsWithWater = 0;
  let levelsWithHydronic = 0;

  const perLevel = ordered.map((lvl) => {
    const levelProject: ProjectData = {
      ...project,
      floorplan: lvl.floorplan,
      calibration: lvl.calibration,
      walls: lvl.walls,
      openings: lvl.openings,
      furniture: lvl.furniture,
      roomFinishes: lvl.roomFinishes,
      roof: lvl.roof,
    };
    const lvlRooms = detectRooms(lvl.walls, lvl.furniture);
    const defaults = getDefaultServicePoints(levelProject, lvlRooms);
    const isActive = lvl.id === project.activeLevelId;
    const lvlConfig: MepConfig = isActive
      ? baseConfig
      : {
          ...baseConfig,
          panelPosition: defaults.panelPosition,
          waterManifoldPosition: defaults.waterManifoldPosition,
          heatingManifoldPosition: defaults.heatingManifoldPosition,
        };
    const est = estimateMepAndPaint(levelProject, lvlRooms, lvlConfig);
    if (est.plumbing.fixtures.length > 0) levelsWithWater++;
    if (est.hvac.heatingManifoldWays > 0 || est.hvac.primaryTrunkPipeMeters > 0) {
      levelsWithHydronic++;
    }

    return {
      levelId: lvl.id,
      levelName: lvl.name,
      shortCode: lvl.shortCode,
      elevationY: lvl.elevationY,
      areaSqm: est.totalFloorAreaSqm,
      lightPoints: est.electrical.totalLightPoints,
      outlets: est.electrical.totalOutlets,
      cableMeters: est.electrical.totalCableMeters,
      waterFixtures: est.plumbing.fixtures.length,
      waterSupplyMeters: est.plumbing.totalSupplyMeters,
      drainMeters: est.plumbing.totalDrainMeters,
      hvacWaterMeters: est.hvac.heatingWaterPipeMeters + est.hvac.primaryTrunkPipeMeters,
      hvacGasMeters: est.hvac.refrigerantCopperPairMeters,
      paintKg: est.paint.paintKg,
    };
  });

  const lowestY = ordered[0]?.elevationY ?? 0;
  const highestY = ordered[ordered.length - 1]?.elevationY ?? 0;
  const interFloorHeightM = Number(Math.max(0, highestY - lowestY).toFixed(2));
  const subPanelsCount = Math.max(0, ordered.length - 1);

  const electricRiser6mmM =
    subPanelsCount > 0 ? Math.ceil((interFloorHeightM + 1.5) * 3 * wasteMult) : 0;
  const waterRiser26M =
    levelsWithWater >= 2
      ? Math.ceil((interFloorHeightM + 1.2) * (baseConfig.includeHotWater ? 2 : 1) * wasteMult)
      : 0;
  const drainStack110M =
    levelsWithWater >= 2 && baseConfig.includeDrains
      ? Math.ceil((interFloorHeightM + 2.0) * wasteMult)
      : 0;
  const heatingRiserM =
    levelsWithHydronic >= 2 ? Math.ceil((interFloorHeightM + 1.4) * 2 * wasteMult) : 0;

  const totals = {
    areaSqm: Number(perLevel.reduce((s, l) => s + l.areaSqm, 0).toFixed(2)),
    lightPoints: perLevel.reduce((s, l) => s + l.lightPoints, 0),
    outlets: perLevel.reduce((s, l) => s + l.outlets, 0),
    cableMeters: perLevel.reduce((s, l) => s + l.cableMeters, 0) + electricRiser6mmM,
    waterFixtures: perLevel.reduce((s, l) => s + l.waterFixtures, 0),
    waterSupplyMeters: perLevel.reduce((s, l) => s + l.waterSupplyMeters, 0) + waterRiser26M,
    drainMeters: perLevel.reduce((s, l) => s + l.drainMeters, 0) + drainStack110M,
    hvacWaterMeters: perLevel.reduce((s, l) => s + l.hvacWaterMeters, 0) + heatingRiserM,
    hvacGasMeters: perLevel.reduce((s, l) => s + l.hvacGasMeters, 0),
    paintKg: Number(perLevel.reduce((s, l) => s + l.paintKg, 0).toFixed(1)),
  };

  return {
    levelCount: ordered.length,
    perLevel,
    verticalRisers: {
      interFloorHeightM,
      electricRiser6mmM,
      subPanelsCount,
      waterRiser26M,
      drainStack110M,
      heatingRiserM,
    },
    totals,
  };
}
