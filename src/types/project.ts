/**
 * Tipi TypeScript principali per PianteStudio.
 * Tutte le coordinate geometriche (muri, aperture, mobili) sono espresse in METRI REALI.
 */

export type WizardStep = 0 | 1 | 2 | 3 | 4 | 5;

export type Point2D = {
  /** Coordinata X in metri reali */
  x: number;
  /** Coordinata Y in metri reali */
  y: number;
};

/** Immagine della piantina di riferimento caricata nello Step 0 */
export interface FloorplanImage {
  /** Data URL base64 (PNG/JPEG o prima pagina PDF renderizzata) */
  dataUrl: string;
  /** Nome file originale */
  fileName: string;
  /** Larghezza originale dell'immagine in pixel */
  widthPx: number;
  /** Altezza originale dell'immagine in pixel */
  heightPx: number;
  /** Opacità di visualizzazione sul canvas (0..1) */
  opacity: number;
  /** Spostamento orizzontale in metri dell'angolo in alto a sinistra della piantina */
  offsetX?: number;
  /** Spostamento verticale in metri dell'angolo in alto a sinistra della piantina */
  offsetY?: number;
  /** Rotazione della piantina in gradi (oraria in 2D) */
  rotation?: number;
  /** Correzione prospettica a trapezio verticale (-0.35..+0.35) applicata in tempo reale sul canvas */
  keystoneV?: number;
  /** Correzione prospettica a trapezio orizzontale (-0.35..+0.35) applicata in tempo reale sul canvas */
  keystoneH?: number;
}

/** Dati di calibrazione della scala */
export interface CalibrationData {
  /** Primo punto cliccato sull'immagine (in pixel immagine) */
  pointA: Point2D | null;
  /** Secondo punto cliccato sull'immagine (in pixel immagine) */
  pointB: Point2D | null;
  /** Lunghezza reale inserita dall'utente in centimetri */
  realLengthCm: number | null;
  /** Scala risultante: quanti pixel immagine corrispondono a 1 metro reale */
  pixelsPerMeter: number;
  /** Indica se l'utente ha completato la calibrazione */
  isCalibrated: boolean;
}

/** Segmento muro tracciato in pianta */
export interface Wall {
  id: string;
  /** Punto iniziale in metri */
  start: Point2D;
  /** Punto finale in metri */
  end: Point2D;
  /** Spessore muro in metri (default 0.20 = 20 cm) */
  thickness: number;
  /** Altezza muro in metri (default 2.70 = 270 cm) */
  height: number;
  /** Se true, il muro è stato abbattuto (ristrutturazione: tratteggiato in 2D, rimosso in 3D) */
  demolished?: boolean;
}

/** Tipologie di aperture disponibili nello Step 1 */
export type OpeningType =
  | 'door_internal'
  | 'door_entrance'
  | 'window'
  | 'french_window'
  | 'arch';

/** Verso di apertura per le porte */
export type DoorSwing = 'left_in' | 'right_in' | 'left_out' | 'right_out';

/** Stile costruttivo per le porte */
export type DoorStyle = 'single' | 'double' | 'sliding' | 'glass';

/** Apertura (porta, finestra, portafinestra, arco) agganciata a un muro */
export interface Opening {
  id: string;
  /** ID del muro a cui è agganciata l'apertura */
  wallId: string;
  /** Tipologia apertura */
  type: OpeningType;
  /** Posizione normalizzata lungo il muro (0 = inizio, 1 = fine), riferita al centro dell'apertura */
  position: number;
  /** Larghezza apertura in metri */
  width: number;
  /** Altezza apertura in metri */
  height: number;
  /** Altezza da terra (davanzale) in metri */
  sillHeight: number;
  /** Verso di apertura (usato per le porte a battente) */
  swing: DoorSwing;
  /** Stile porta: singola, doppia anta, scorrevole, con vetro */
  doorStyle?: DoorStyle;
  /** Colore / finitura personalizzata HEX per porta o infisso */
  color?: string;
}

export type FurnitureCategory =
  | 'Soggiorno'
  | 'Cucina'
  | 'Camera'
  | 'Bagno'
  | 'Giardino'
  | 'Balconi & Terrazze'
  | 'Impianti'
  | 'Scale'
  | 'Altro';

export type FurnitureMaterial =
  | 'wood'
  | 'fabric'
  | 'leather'
  | 'metal'
  | 'ceramic'
  | 'marble'
  | 'matte';

export type FurnitureGeometryType =
  | 'sofa_2'
  | 'sofa_3'
  | 'sofa_l'
  | 'armchair'
  | 'coffee_table'
  | 'tv_stand'
  | 'bookshelf'
  | 'sideboard'
  | 'rug'
  | 'kitchen_linear'
  | 'kitchen_l'
  | 'kitchen_peninsula'
  | 'kitchen_island'
  | 'fridge'
  | 'dining_table'
  | 'dining_table_round'
  | 'chair'
  | 'bed_single'
  | 'bed_double'
  | 'bed_bunk'
  | 'nightstand'
  | 'wardrobe'
  | 'wardrobe_corner'
  | 'dresser'
  | 'sink'
  | 'bathroom_vanity'
  | 'wc'
  | 'bidet'
  | 'shower'
  | 'bathtub'
  | 'desk'
  | 'washing_machine'
  | 'boiler'
  | 'boiler_pellet'
  | 'water_heater'
  | 'heat_pump_monobloc'
  | 'heat_pump_split'
  | 'ac_split_high'
  | 'ac_split_low'
  | 'radiator'
  | 'towel_warmer'
  | 'manifold_water'
  | 'manifold_heating'
  | 'plant'
  | 'stairs_straight'
  | 'stairs_l'
  | 'stairs_u'
  | 'stairs_retractable'
  | 'garden_lawn'
  | 'garden_deck'
  | 'garden_pool'
  | 'garden_pergola'
  | 'garden_umbrella'
  | 'garden_table'
  | 'garden_chair'
  | 'garden_sofa'
  | 'garden_sunbed'
  | 'garden_bench'
  | 'garden_bbq'
  | 'garden_tree'
  | 'garden_hedge'
  | 'garden_planter'
  | 'garden_fence'
  | 'garden_lamp'
  | 'garden_firepit'
  | 'fireplace_classic'
  | 'fireplace_modern'
  | 'fireplace_corner'
  | 'fireplace_bio'
  | 'balcony_railing'
  | 'balcony_glass'
  | 'balcony_wall'
  | 'balcony_arches'
  | 'terrace_slab'
  | 'railing_metal'
  | 'railing_glass'
  | 'parapet_wall'
  | 'arch_parapet_wall';

/** Elemento del catalogo mobili JSON (dimensioni in cm) */
export interface FurnitureCatalogItem {
  id: string;
  nome: string;
  categoria: FurnitureCategory;
  dimensioni: {
    width: number;  // cm
    depth: number;  // cm
    height: number; // cm
  };
  coloreDefault: string;
  materialeDefault: FurnitureMaterial;
  tipoGeometria: FurnitureGeometryType;
  /** Percorso opzionale a modello .glb */
  glbUrl?: string;
}

export type StairsFirstFlight = 'left' | 'right';
export type BalconySides = '3_sides' | '2_left' | '2_right' | '1_front' | '4_all' | 'none';

/** Istanza di un mobile posizionata nella piantina */
export interface Furniture {
  id: string;
  /** Riferimento all'id del catalogo */
  catalogId: string;
  /** Nome visualizzato */
  name: string;
  /** Categoria */
  category: FurnitureCategory;
  /** Tipo di geometria procedurale */
  geometryType: FurnitureGeometryType;
  /** Centro X in metri */
  x: number;
  /** Centro Y in metri */
  y: number;
  /** Larghezza in metri */
  width: number;
  /** Profondità in metri */
  depth: number;
  /** Altezza in metri */
  height: number;
  /** Rotazione in gradi (oraria in vista 2D) */
  rotation: number;
  /** Colore principale HEX */
  color: string;
  /** Tipo materiale PBR */
  material: FurnitureMaterial;
  /** Lato della prima rampa per le scale a L e a U ('left' | 'right') */
  stairsFirstFlight?: StairsFirstFlight;
  /** Specchia orizzontalmente mobili ad angolo/penisola (es. cucina ad L, divano angolare, armadio angolare) */
  mirrored?: boolean;
  /** Configurazione dei lati con parapetto per balconi e terrazze */
  balconySides?: BalconySides;
  /** Numero di archi sul lato frontale per loggiati/pareti ad archi (undefined = automatico in base alla larghezza) */
  archCount?: number;
  /** Se true, il loggiato/terrazzo ad archi ha una copertura/solaio superiore */
  balconyHasRoof?: boolean;
  /** URL / Data URL opzionale di un modello .glb personalizzato */
  customGlbUrl?: string;
  /** Nome file del modello .glb personalizzato */
  customGlbName?: string;
}

export type FloorTextureType =
  | 'parquet'
  | 'piastrelle'
  | 'marmo'
  | 'cotto'
  | 'cemento'
  | 'prato';

export type FloorLayingPattern =
  | 'dritta'
  | 'sfalsata_50'
  | 'sfalsata_33'
  | 'diagonale'
  | 'spina_italiana'
  | 'spina_ungherese';

/** Finitura personalizzata (pavimento + colore muri) per una singola stanza */
export interface RoomFinish {
  /** Nome personalizzato della stanza (opzionale) */
  customName?: string;
  /** Tipo di pavimento */
  floorTexture: FloorTextureType;
  /** Colore principale del pavimento HEX */
  floorColor: string;
  /** Larghezza singolo elemento (piastrella / listone) in cm */
  elementWidthCm: number;
  /** Lunghezza singolo elemento (piastrella / listone) in cm */
  elementLengthCm: number;
  /** Tipo di posa */
  layingPattern: FloorLayingPattern;
  /** Orientamento della posa (0 = orizzontale, 90 = verticale) */
  layingRotation?: 0 | 90;
  /** Colore pareti interne della stanza HEX */
  wallColor: string;
  /** Punto interno di ancoraggio in metri per mantenere l'associazione con la stanza */
  anchor?: Point2D;
}

export type CameraMode3D = 'orbit' | 'top' | 'dollhouse' | 'first_person';
export type RenderStylePreset = 'realistic' | 'studio' | 'evening' | 'cartoon' | 'sketch';
export type LevelViewMode3D = 'all' | 'active' | 'exploded';
export type RoofType = 'gable' | 'shed' | 'hip' | 'flat';
export type RoofRidgeDirection = 'x' | 'y';
export type RoofShedHighSide = 'north' | 'south' | 'west' | 'east';
export type RoofOuterMaterial = 'terracotta' | 'slate' | 'metal' | 'wood';
export type RoofInnerFinish = 'plaster' | 'wood_beams' | 'wood_white';
export type RoofViewMode3D = 'auto' | 'solid' | 'translucent' | 'hidden';

/** Finestra da tetto (lucernario / tipo Velux) appoggiata sulla falda del sottotetto */
export interface RoofSkylight {
  id: string;
  /** Centro X in metri reali */
  x: number;
  /** Centro Y in metri reali */
  y: number;
  /** Larghezza (parallela al colmo) in metri (default 0.78 m) */
  width: number;
  /** Lunghezza lungo la falda in metri (default 1.18 m) */
  height: number;
  /** Colore telaio HEX opzionale */
  color?: string;
}

/** Configurazione del tetto / sottotetto (mansarda abitabile o di servizio) per un livello */
export interface RoofConfig {
  /** Se true, il livello ha copertura a falde/mansardata */
  enabled: boolean;
  /** Tipologia copertura: 2 falde (capanna), 1 falda, 4 falde (padiglione), piano */
  type: RoofType;
  /** Orientamento colmo per 2 falde ('x' = orizzontale, 'y' = verticale) */
  ridgeDirection: RoofRidgeDirection;
  /** Posizione normalizzata del colmo (0.15..0.85, default 0.50 = simmetrico) per 2 falde */
  ridgePosition: number;
  /** Lato più alto per tetto a 1 falda */
  shedHighSide?: RoofShedHighSide;
  /** Altezza interna in gronda (1ª falda: Nord/sopra o Ovest/sinistra) in metri (0..4.5 m) */
  eaveHeight: number;
  /** Altezza interna in gronda opposta oltre il colmo (2ª falda: Sud/sotto o Est/destra) per tetti a 2 falde; se omessa coincide con eaveHeight */
  eaveHeightSecond?: number;
  /** Altezza interna al colmo (punto più alto) in metri (es. 3.10 m) */
  ridgeHeight: number;
  /** Sporgenza gronda esterna oltre il perimetro muri in metri (default 0.45 m) */
  overhang: number;
  /** Spessore strutturale del pacchetto tetto in metri (default 0.24 m) */
  thickness: number;
  /** Manto di copertura esterno */
  outerMaterial: RoofOuterMaterial;
  /** Finitura interna (intradosso) */
  innerFinish: RoofInnerFinish;
  /** Mostra linee di colmo, iso-altezze e fascia bassa (< 1.50 m) in 2D */
  showOverlay2D?: boolean;
  /** Soglia altezza minima utile abitabile in metri (default 1.50 m) */
  habitableMinHeight?: number;
  /** Lucernari / finestre da tetto (tipo Velux) */
  skylights: RoofSkylight[];
}

/** Singolo piano / livello dell'edificio all'interno dello stesso progetto */
export interface FloorLevel {
  id: string;
  /** Nome visualizzato (es. "Piano Terra", "Piano Primo", "Sottotetto", "Seminterrato") */
  name: string;
  /** Ordine verticale: -1 = Seminterrato, 0 = Piano Terra, 1 = Piano Primo, ecc. */
  order: number;
  /** Altezza netta del piano in metri (default 2.70) */
  floorHeight: number;
  /** Spessore del solaio strutturale in metri (default 0.25) */
  slabThickness: number;
  /** Configurazione opzionale sottotetto / mansarda con tetto a falde */
  roof?: RoofConfig;
  floorplan: FloorplanImage | null;
  calibration: CalibrationData;
  walls: Wall[];
  openings: Opening[];
  furniture: Furniture[];
  /** Finiture (pavimento e colore pareti) per singola stanza su questo piano */
  roomFinishes?: Record<string, RoomFinish>;
}

/** Impostazioni di rendering 3D (Step 4) */
export interface RenderSettings {
  /** Ora del giorno (6..21) per direzione e colore del sole */
  timeOfDay: number;
  /** Modalità di vista 3D */
  cameraMode: CameraMode3D;
  /** Modalità visualizzazione livelli 3D (tutti impilati, solo attivo, vista esplosa) */
  levelViewMode3D?: LevelViewMode3D;
  /** Modalità visualizzazione tetto 3D per livelli mansardati (auto, chiuso, traslucido, nascosto) */
  roofViewMode3D?: RoofViewMode3D;
  /** Texture del pavimento predefinita */
  floorTexture: FloorTextureType;
  /** Colore principale del pavimento HEX predefinito */
  floorColor?: string;
  /** Larghezza elemento pavimento predefinita (cm) */
  floorElementWidthCm?: number;
  /** Lunghezza elemento pavimento predefinita (cm) */
  floorElementLengthCm?: number;
  /** Tipo di posa predefinito */
  floorLayingPattern?: FloorLayingPattern;
  /** Orientamento posa predefinito */
  floorLayingRotation?: 0 | 90;
  /** Colore pareti HEX predefinito */
  wallColor: string;
  /** Mostra griglia di riferimento */
  showGrid3D: boolean;
  /** Mostra sagoma traslucida dei muri abbattuti in 3D (confronto prima/dopo) */
  showDemolishedWalls3D?: boolean;
  /** Preset grafico/atmosferico del rendering 3D */
  renderPreset?: RenderStylePreset;
  /** Luci interne calde automatiche nelle stanze */
  interiorLights?: boolean;
  /** Battiscopa architettonico lungo le pareti */
  showBaseboards?: boolean;
  /** Ambient Occlusion in tempo reale (GTAO negli angoli e sotto i mobili) */
  enableAO?: boolean;
  /** Bloom / aloni luce HDR su finestre, riflessi e plafoniere */
  enableBloom?: boolean;
  /** Grana fotografica sottile e finitura filmica */
  enableFilmGrain?: boolean;
}

/** Strumenti attivi nell'editor 2D */
export type EditorTool =
  | 'select'
  | 'pan'
  | 'calibrate'
  | 'align_floorplan'
  | 'move_floorplan'
  | 'wall'
  | 'demolish'
  | 'place_opening'
  | 'place_skylight';

/** Impostazioni salvate della sezione Step 5 (Impianti & Vernice), incluse in Undo/Redo e JSON */
export interface MepSettings {
  ceiLevel?: 'livello1' | 'livello2' | 'livello3';
  panelPosition?: Point2D;
  hasCustomPanel?: boolean;
  includeInduction?: boolean;
  includeAcLine?: boolean;
  pipeMaterial?: 'multistrato' | 'pex' | 'ppr' | 'rame';
  waterManifoldPosition?: Point2D;
  hasCustomWaterManifold?: boolean;
  waterManifoldRemoved?: boolean;
  includeHotWater?: boolean;
  includeDrains?: boolean;
  heatingManifoldPosition?: Point2D;
  hasCustomHeatingManifold?: boolean;
  heatingManifoldRemoved?: boolean;
  primaryPipeDiameterMm?: 26 | 32;
  hvacGeneratorOverride?:
    | 'auto'
    | 'hp_monobloc_water'
    | 'hp_split_gas'
    | 'boiler_gas'
    | 'boiler_pellet';
  splitFluidMode?: 'auto' | 'water' | 'gas';
  paintType?: 'lavabile' | 'traspirante' | 'smalto_murale';
  wallSides?: 'auto' | 'single' | 'both';
  coats?: 1 | 2 | 3;
  includeCeiling?: boolean;
  includePrimer?: boolean;
  yieldSqmPerLiter?: number;
  paintDensityKgPerL?: number;
  bucketKg?: 5 | 14 | 20 | 25;
  wastePct?: number;
}

/** Snapshot modificabile del progetto (salvato in Undo/Redo e JSON) */
export interface ProjectData {
  name: string;
  version: string;
  /** Elenco dei piani/livelli dell'edificio (sempre almeno 1 livello) */
  levels?: FloorLevel[];
  /** ID del piano attualmente attivo nell'editor */
  activeLevelId?: string;
  floorplan: FloorplanImage | null;
  calibration: CalibrationData;
  walls: Wall[];
  openings: Opening[];
  furniture: Furniture[];
  /** Finiture per singola stanza del piano attivo */
  roomFinishes?: Record<string, RoomFinish>;
  /** Configurazione tetto / sottotetto del piano attivo */
  roof?: RoofConfig;
  renderSettings: RenderSettings;
  /** Configurazione impianti & vernice (Step 5) */
  mepSettings?: MepSettings;
}

/** Configurazione di default per ogni tipo di apertura (misure in metri) */
export interface OpeningPreset {
  type: OpeningType;
  label: string;
  shortLabel: string;
  width: number;
  height: number;
  sillHeight: number;
  hasSwing: boolean;
}

export const OPENING_PRESETS: Record<OpeningType, OpeningPreset> = {
  door_internal: {
    type: 'door_internal',
    label: 'Porta interna',
    shortLabel: 'Porta int.',
    width: 0.8,
    height: 2.1,
    sillHeight: 0,
    hasSwing: true,
  },
  door_entrance: {
    type: 'door_entrance',
    label: "Porta d'ingresso",
    shortLabel: 'Ingresso',
    width: 0.9,
    height: 2.15,
    sillHeight: 0,
    hasSwing: true,
  },
  window: {
    type: 'window',
    label: 'Finestra',
    shortLabel: 'Finestra',
    width: 1.2,
    height: 1.4,
    sillHeight: 0.9,
    hasSwing: false,
  },
  french_window: {
    type: 'french_window',
    label: 'Portafinestra',
    shortLabel: 'Portafin.',
    width: 1.4,
    height: 2.2,
    sillHeight: 0,
    hasSwing: false,
  },
  arch: {
    type: 'arch',
    label: 'Arco / Apertura libera',
    shortLabel: 'Arco',
    width: 1.2,
    height: 2.2,
    sillHeight: 0,
    hasSwing: false,
  },
};
