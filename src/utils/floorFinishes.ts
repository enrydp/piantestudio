/**
 * Catalogo finiture pavimenti e pareti per lo Step "Colori e Pavimenti":
 * - Tipologie di pavimento con colori predefiniti, formati standard (cm) e posa consigliata
 * - Tipi di posa (dritta, sfalsata 50%, sfalsata 1/3, diagonale 45°, spina italiana, spina ungherese)
 * - Palette colori muri architettonici
 * - Risoluzione intelligente della finitura effettiva per ogni stanza rilevata
 */
import type {
  FloorLayingPattern,
  FloorTextureType,
  RenderSettings,
  RoomFinish,
} from '../types/project';
import type { DetectedRoom } from './rooms';

export interface FloorSizePreset {
  label: string;
  widthCm: number;
  lengthCm: number;
}

export interface FloorTypeMeta {
  id: FloorTextureType;
  label: string;
  shortLabel: string;
  defaultColor: string;
  defaultWidthCm: number;
  defaultLengthCm: number;
  defaultPattern: FloorLayingPattern;
  /** Se true mostra i controlli di misura elemento e tipo di posa */
  supportsLaying: boolean;
  /** Se true mostra le misure degli elementi */
  supportsDimensions: boolean;
  colorPresets: { name: string; hex: string }[];
  sizePresets: FloorSizePreset[];
}

export const FLOOR_TYPES: FloorTypeMeta[] = [
  {
    id: 'parquet',
    label: 'Parquet / Legno',
    shortLabel: 'Parquet',
    defaultColor: '#b58352',
    defaultWidthCm: 15,
    defaultLengthCm: 120,
    defaultPattern: 'sfalsata_33',
    supportsLaying: true,
    supportsDimensions: true,
    colorPresets: [
      { name: 'Rovere miele', hex: '#b58352' },
      { name: 'Rovere chiaro', hex: '#cfa97e' },
      { name: 'Rovere sbiancato', hex: '#dfd0bc' },
      { name: 'Rovere naturale', hex: '#c29868' },
      { name: 'Teak caldo', hex: '#9c5d36' },
      { name: 'Noce scuro', hex: '#6b4730' },
      { name: 'Wengé', hex: '#433126' },
      { name: 'Rovere grigio', hex: '#9e978e' },
    ],
    sizePresets: [
      { label: '9×60 cm', widthCm: 9, lengthCm: 60 },
      { label: '12×90 cm', widthCm: 12, lengthCm: 90 },
      { label: '15×120 cm', widthCm: 15, lengthCm: 120 },
      { label: '19×190 cm', widthCm: 19, lengthCm: 190 },
      { label: '20×150 cm', widthCm: 20, lengthCm: 150 },
    ],
  },
  {
    id: 'piastrelle',
    label: 'Piastrelle / Grès',
    shortLabel: 'Grès',
    defaultColor: '#dcd3c6',
    defaultWidthCm: 60,
    defaultLengthCm: 60,
    defaultPattern: 'dritta',
    supportsLaying: true,
    supportsDimensions: true,
    colorPresets: [
      { name: 'Grès sabbia', hex: '#dcd3c6' },
      { name: 'Bianco caldo', hex: '#f0eee9' },
      { name: 'Avorio pietra', hex: '#e5ddd0' },
      { name: 'Grigio pietra', hex: '#9da3a8' },
      { name: 'Tortora', hex: '#b7ab9e' },
      { name: 'Antracite', hex: '#4b525a' },
      { name: 'Salvia', hex: '#a7b8a8' },
      { name: 'Blu ceramica', hex: '#8ca6bc' },
    ],
    sizePresets: [
      { label: '30×30 cm', widthCm: 30, lengthCm: 30 },
      { label: '45×45 cm', widthCm: 45, lengthCm: 45 },
      { label: '60×60 cm', widthCm: 60, lengthCm: 60 },
      { label: '80×80 cm', widthCm: 80, lengthCm: 80 },
      { label: '30×60 cm', widthCm: 30, lengthCm: 60 },
      { label: '60×120 cm', widthCm: 60, lengthCm: 120 },
      { label: '120×120 cm', widthCm: 120, lengthCm: 120 },
      { label: '20×120 cm', widthCm: 20, lengthCm: 120 },
    ],
  },
  {
    id: 'marmo',
    label: 'Marmo / Pietra',
    shortLabel: 'Marmo',
    defaultColor: '#f0eee9',
    defaultWidthCm: 60,
    defaultLengthCm: 120,
    defaultPattern: 'dritta',
    supportsLaying: true,
    supportsDimensions: true,
    colorPresets: [
      { name: 'Carrara bianco', hex: '#f0eee9' },
      { name: 'Calacatta caldo', hex: '#f5f0e6' },
      { name: 'Travertino beige', hex: '#dfd4c1' },
      { name: 'Botticino', hex: '#e7decb' },
      { name: 'Grigio Bardiglio', hex: '#989ea4' },
      { name: 'Verde Alpi', hex: '#4f6c5a' },
      { name: 'Nero Marquina', hex: '#2e3136' },
    ],
    sizePresets: [
      { label: '60×60 cm', widthCm: 60, lengthCm: 60 },
      { label: '80×80 cm', widthCm: 80, lengthCm: 80 },
      { label: '60×120 cm', widthCm: 60, lengthCm: 120 },
      { label: '120×120 cm', widthCm: 120, lengthCm: 120 },
      { label: '30×60 cm', widthCm: 30, lengthCm: 60 },
    ],
  },
  {
    id: 'cotto',
    label: 'Cotto / Terracotta',
    shortLabel: 'Cotto',
    defaultColor: '#b96e4f',
    defaultWidthCm: 30,
    defaultLengthCm: 30,
    defaultPattern: 'diagonale',
    supportsLaying: true,
    supportsDimensions: true,
    colorPresets: [
      { name: 'Cotto toscano', hex: '#b96e4f' },
      { name: 'Terracotta chiara', hex: '#ce8a68' },
      { name: 'Cotto rosato', hex: '#c88370' },
      { name: 'Mattone antico', hex: '#9e533c' },
      { name: 'Cotto brunito', hex: '#7f4736' },
      { name: 'Sabbia cotto', hex: '#d3ad8d' },
    ],
    sizePresets: [
      { label: '20×20 cm', widthCm: 20, lengthCm: 20 },
      { label: '25×25 cm', widthCm: 25, lengthCm: 25 },
      { label: '30×30 cm', widthCm: 30, lengthCm: 30 },
      { label: '15×30 cm', widthCm: 15, lengthCm: 30 },
      { label: '40×40 cm', widthCm: 40, lengthCm: 40 },
    ],
  },
  {
    id: 'cemento',
    label: 'Microcemento / Resina',
    shortLabel: 'Cemento',
    defaultColor: '#b4b8be',
    defaultWidthCm: 120,
    defaultLengthCm: 120,
    defaultPattern: 'dritta',
    supportsLaying: true,
    supportsDimensions: true,
    colorPresets: [
      { name: 'Cemento naturale', hex: '#b4b8be' },
      { name: 'Grigio chiaro', hex: '#d2d5d9' },
      { name: 'Tortora resina', hex: '#b8afa4' },
      { name: 'Antracite', hex: '#565c63' },
      { name: 'Bianco resina', hex: '#e6e7e9' },
      { name: 'Sabbia', hex: '#cfc5b4' },
    ],
    sizePresets: [
      { label: '80×80 cm', widthCm: 80, lengthCm: 80 },
      { label: '120×120 cm', widthCm: 120, lengthCm: 120 },
      { label: '180×180 cm', widthCm: 180, lengthCm: 180 },
      { label: '250×250 cm', widthCm: 250, lengthCm: 250 },
    ],
  },
  {
    id: 'prato',
    label: 'Prato / Giardino',
    shortLabel: 'Prato',
    defaultColor: '#5b9446',
    defaultWidthCm: 100,
    defaultLengthCm: 100,
    defaultPattern: 'dritta',
    supportsLaying: false,
    supportsDimensions: false,
    colorPresets: [
      { name: 'Prato inglese', hex: '#5b9446' },
      { name: 'Verde bosco', hex: '#3f7638' },
      { name: 'Prato luminoso', hex: '#73ab52' },
      { name: 'Verde oliva', hex: '#6c8749' },
      { name: 'Erba estiva', hex: '#88a155' },
      { name: 'Ghiaia giardino', hex: '#c8c3b8' },
    ],
    sizePresets: [],
  },
];

export const FLOOR_TYPE_MAP: Record<FloorTextureType, FloorTypeMeta> = FLOOR_TYPES.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<FloorTextureType, FloorTypeMeta>
);

export interface LayingPatternMeta {
  id: FloorLayingPattern;
  label: string;
  shortLabel: string;
  desc: string;
}

export const LAYING_PATTERNS: LayingPatternMeta[] = [
  {
    id: 'dritta',
    label: 'Posa dritta',
    shortLabel: 'Dritta',
    desc: 'Fughe allineate a griglia regolare',
  },
  {
    id: 'sfalsata_50',
    label: 'Sfalsata 50%',
    shortLabel: 'Sfals. 50%',
    desc: 'A correre a metà (effetto mattone)',
  },
  {
    id: 'sfalsata_33',
    label: 'Sfalsata 1/3',
    shortLabel: 'Sfals. 1/3',
    desc: 'A tolda di nave (ideale per listoni)',
  },
  {
    id: 'diagonale',
    label: 'Diagonale 45°',
    shortLabel: 'Diagonale',
    desc: 'Ruotata di 45° rispetto alle pareti',
  },
  {
    id: 'spina_italiana',
    label: 'Spina italiana',
    shortLabel: 'Spina 90°',
    desc: 'Spina di pesce classica a 90°',
  },
  {
    id: 'spina_ungherese',
    label: 'Spina ungherese',
    shortLabel: 'Chevron',
    desc: 'Taglio a 45° a freccia (chevron)',
  },
];

export const LAYING_PATTERN_LABELS: Record<FloorLayingPattern, string> = LAYING_PATTERNS.reduce(
  (acc, item) => {
    acc[item.id] = item.label;
    return acc;
  },
  {} as Record<FloorLayingPattern, string>
);

export const WALL_COLOR_PRESETS: { name: string; hex: string }[] = [
  { name: 'Bianco caldo', hex: '#f5f2eb' },
  { name: 'Bianco puro', hex: '#ffffff' },
  { name: 'Avorio', hex: '#f3ece0' },
  { name: 'Sabbia', hex: '#e8dfd1' },
  { name: 'Tortora chiaro', hex: '#d8cfc4' },
  { name: 'Grigio perla', hex: '#e2e6ea' },
  { name: 'Grigio cemento', hex: '#c5cbd3' },
  { name: 'Antracite', hex: '#47505c' },
  { name: 'Salvia', hex: '#dce5dc' },
  { name: 'Verde bosco', hex: '#6f8b74' },
  { name: 'Azzurro polvere', hex: '#dce6ee' },
  { name: 'Blu petrolio', hex: '#4f6d82' },
  { name: 'Terracotta soft', hex: '#dfbeae' },
  { name: 'Rosa cipria', hex: '#ebd9d6' },
];

export function getDefaultRoomFinish(renderSettings: RenderSettings): RoomFinish {
  const tex = renderSettings.floorTexture || 'parquet';
  const meta = FLOOR_TYPE_MAP[tex] ?? FLOOR_TYPE_MAP.parquet;
  return {
    floorTexture: tex,
    floorColor: renderSettings.floorColor || meta.defaultColor,
    elementWidthCm: renderSettings.floorElementWidthCm || meta.defaultWidthCm,
    elementLengthCm: renderSettings.floorElementLengthCm || meta.defaultLengthCm,
    layingPattern: renderSettings.floorLayingPattern || meta.defaultPattern,
    layingRotation: renderSettings.floorLayingRotation ?? 0,
    wallColor: renderSettings.wallColor || '#f5f2eb',
  };
}

/**
 * Risolve la finitura attiva di una stanza rilevata:
 * 1) Match diretto per room.id
 * 2) Fallback per punto di ancoraggio (se il numero/ordine delle stanze cambia leggermente)
 * 3) Fallback sulle impostazioni predefinite del progetto
 */
export function resolveRoomFinish(
  room: Pick<DetectedRoom, 'id' | 'containsPoint'>,
  roomFinishes: Record<string, RoomFinish> | undefined,
  renderSettings: RenderSettings
): { finish: RoomFinish; isCustom: boolean; matchedKey: string } {
  const defaults = getDefaultRoomFinish(renderSettings);
  if (roomFinishes) {
    const direct = roomFinishes[room.id];
    if (direct) {
      const meta = FLOOR_TYPE_MAP[direct.floorTexture] ?? FLOOR_TYPE_MAP.parquet;
      return {
        finish: {
          ...defaults,
          ...direct,
          floorColor: direct.floorColor || meta.defaultColor,
          elementWidthCm: Math.max(5, direct.elementWidthCm || meta.defaultWidthCm),
          elementLengthCm: Math.max(5, direct.elementLengthCm || meta.defaultLengthCm),
          layingPattern: direct.layingPattern || meta.defaultPattern,
          layingRotation: direct.layingRotation ?? 0,
          wallColor: direct.wallColor || defaults.wallColor,
        },
        isCustom: true,
        matchedKey: room.id,
      };
    }

    for (const [key, entry] of Object.entries(roomFinishes)) {
      if (entry.anchor && room.containsPoint(entry.anchor.x, entry.anchor.y)) {
        const meta = FLOOR_TYPE_MAP[entry.floorTexture] ?? FLOOR_TYPE_MAP.parquet;
        return {
          finish: {
            ...defaults,
            ...entry,
            floorColor: entry.floorColor || meta.defaultColor,
            elementWidthCm: Math.max(5, entry.elementWidthCm || meta.defaultWidthCm),
            elementLengthCm: Math.max(5, entry.elementLengthCm || meta.defaultLengthCm),
            layingPattern: entry.layingPattern || meta.defaultPattern,
            layingRotation: entry.layingRotation ?? 0,
            wallColor: entry.wallColor || defaults.wallColor,
          },
          isCustom: true,
          matchedKey: key,
        };
      }
    }
  }

  return { finish: defaults, isCustom: false, matchedKey: room.id };
}

/** Restituisce il nome visualizzato della stanza (rispettando eventuale customName) */
export function getRoomDisplayName(
  room: Pick<DetectedRoom, 'id' | 'name' | 'containsPoint'>,
  roomFinishes: Record<string, RoomFinish> | undefined,
  renderSettings: RenderSettings
): string {
  const { finish } = resolveRoomFinish(room, roomFinishes, renderSettings);
  const custom = finish.customName?.trim();
  return custom || room.name;
}
