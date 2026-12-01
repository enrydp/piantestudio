/**
 * Store globale Zustand di PianteStudio.
 * Gestisce:
 * - Stato del progetto (piantina, calibrazione, muri, aperture, mobili, impostazioni 3D)
 * - Stack completo di Undo/Redo funzionante in tutti i 4 step
 * - Persistenza automatica su localStorage + Export/Import JSON
 * - Selezione (singola e multipla), clipboard (copia/incolla), strumenti 2D e tema chiaro/scuro
 */
import { create } from 'zustand';
import type {
  CalibrationData,
  CameraMode3D,
  DoorStyle,
  DoorSwing,
  EditorTool,
  FloorLevel,
  FloorplanImage,
  FloorTextureType,
  Furniture,
  FurnitureCatalogItem,
  LevelViewMode3D,
  MepSettings,
  Opening,
  OpeningType,
  Point2D,
  ProjectData,
  RenderSettings,
  RoomFinish,
  Wall,
  WizardStep,
} from '../types/project';
import rawCatalog from '../data/furnitureCatalog.json';
import { OPENING_PRESETS } from '../types/project';
import {
  autoAlignWalls,
  getWallsBounds,
  worldMetersToFloorplanPx,
} from '../utils/geometry';
import {
  cloneFloorLevel,
  defaultLevelName,
  ensureProjectLevels,
  getReferenceGhostLevel,
  getOrderedLevelsWithElevation,
} from '../utils/levels';
import { DEFAULT_FLOOR_COLORS } from '../utils/proceduralTextures';
import { FLOOR_TYPE_MAP, getDefaultRoomFinish } from '../utils/floorFinishes';
import type { AutoRoomType } from '../utils/autoFurnish';

const CHAIR_CATALOG_ITEM = (rawCatalog as FurnitureCatalogItem[]).find(
  (c) => c.tipoGeometria === 'chair'
);
const GARDEN_CHAIR_CATALOG_ITEM = (rawCatalog as FurnitureCatalogItem[]).find(
  (c) => c.tipoGeometria === 'garden_chair'
);

const STORAGE_KEY = 'piantestudio_project_v1';
const THEME_KEY = 'piantestudio_theme_v1';
const MAX_HISTORY = 120;

export function generateId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export const DEFAULT_CALIBRATION: CalibrationData = {
  pointA: null,
  pointB: null,
  realLengthCm: null,
  pixelsPerMeter: 100,
  isCalibrated: false,
};

export const DEFAULT_RENDER_SETTINGS: RenderSettings = {
  timeOfDay: 11.5,
  cameraMode: 'dollhouse',
  levelViewMode3D: 'all',
  floorTexture: 'parquet',
  floorColor: DEFAULT_FLOOR_COLORS.parquet,
  floorElementWidthCm: 15,
  floorElementLengthCm: 120,
  floorLayingPattern: 'sfalsata_33',
  floorLayingRotation: 0,
  wallColor: '#f5f2eb',
  showGrid3D: false,
  showDemolishedWalls3D: false,
  renderPreset: 'realistic',
  interiorLights: true,
  showBaseboards: true,
  enableAO: true,
  enableBloom: true,
  enableFilmGrain: true,
};

export function createEmptyProject(name = 'Nuovo Progetto'): ProjectData {
  const groundLevel: FloorLevel = {
    id: 'level_0',
    name: 'Piano Terra',
    order: 0,
    floorHeight: 2.7,
    slabThickness: 0.25,
    floorplan: null,
    calibration: { ...DEFAULT_CALIBRATION },
    walls: [],
    openings: [],
    furniture: [],
    roomFinishes: {},
  };
  return {
    name: name.trim() || 'Nuovo Progetto',
    version: '2.0',
    levels: [groundLevel],
    activeLevelId: groundLevel.id,
    floorplan: null,
    calibration: { ...DEFAULT_CALIBRATION },
    walls: [],
    openings: [],
    furniture: [],
    roomFinishes: {},
    renderSettings: { ...DEFAULT_RENDER_SETTINGS },
  };
}

function cloneProject(p: ProjectData): ProjectData {
  const normalized = ensureProjectLevels(p);
  const clonedFinishes = normalized.roomFinishes
    ? Object.fromEntries(
        Object.entries(normalized.roomFinishes).map(([k, v]) => [
          k,
          { ...v, anchor: v.anchor ? { ...v.anchor } : undefined },
        ])
      )
    : {};
  return {
    ...normalized,
    levels: (normalized.levels ?? []).map(cloneFloorLevel),
    floorplan: normalized.floorplan ? { ...normalized.floorplan } : null,
    calibration: {
      ...normalized.calibration,
      pointA: normalized.calibration.pointA ? { ...normalized.calibration.pointA } : null,
      pointB: normalized.calibration.pointB ? { ...normalized.calibration.pointB } : null,
    },
    walls: normalized.walls.map((w) => ({
      ...w,
      start: { ...w.start },
      end: { ...w.end },
    })),
    openings: normalized.openings.map((o) => ({ ...o })),
    furniture: normalized.furniture.map((f) => ({ ...f })),
    roomFinishes: clonedFinishes,
    renderSettings: { ...normalized.renderSettings },
    mepSettings: normalized.mepSettings
      ? {
          ...normalized.mepSettings,
          panelPosition: normalized.mepSettings.panelPosition
            ? { ...normalized.mepSettings.panelPosition }
            : undefined,
          waterManifoldPosition: normalized.mepSettings.waterManifoldPosition
            ? { ...normalized.mepSettings.waterManifoldPosition }
            : undefined,
          heatingManifoldPosition: normalized.mepSettings.heatingManifoldPosition
            ? { ...normalized.mepSettings.heatingManifoldPosition }
            : undefined,
        }
      : undefined,
  };
}

let persistTimer: number | null = null;

function loadFromStorage(): ProjectData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createEmptyProject();
    const parsed = JSON.parse(raw) as Partial<ProjectData>;
    const merged: ProjectData = {
      ...createEmptyProject(),
      ...parsed,
      calibration: { ...DEFAULT_CALIBRATION, ...(parsed.calibration ?? {}) },
      renderSettings: { ...DEFAULT_RENDER_SETTINGS, ...(parsed.renderSettings ?? {}) },
      walls: Array.isArray(parsed.walls) ? parsed.walls : [],
      openings: Array.isArray(parsed.openings) ? parsed.openings : [],
      furniture: Array.isArray(parsed.furniture) ? parsed.furniture : [],
      roomFinishes:
        parsed.roomFinishes && typeof parsed.roomFinishes === 'object'
          ? parsed.roomFinishes
          : {},
      levels: Array.isArray(parsed.levels) && parsed.levels.length > 0 ? parsed.levels : undefined,
      activeLevelId: typeof parsed.activeLevelId === 'string' ? parsed.activeLevelId : undefined,
    };
    const normalized = ensureProjectLevels(merged);
    const active =
      normalized.levels?.find((l) => l.id === normalized.activeLevelId) ?? normalized.levels?.[0];
    if (active) {
      return {
        ...normalized,
        floorplan: active.floorplan,
        calibration: { ...DEFAULT_CALIBRATION, ...active.calibration },
        walls: active.walls,
        openings: active.openings,
        furniture: active.furniture,
        roomFinishes: active.roomFinishes ?? {},
      };
    }
    return normalized;
  } catch {
    return createEmptyProject();
  }
}

function persistToStorage(project: ProjectData): void {
  if (persistTimer !== null) {
    window.clearTimeout(persistTimer);
  }
  persistTimer = window.setTimeout(() => {
    persistTimer = null;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(project));
    } catch {
      // Se l'immagine è molto grande per localStorage, salva almeno la geometria senza dataUrl
      try {
        const slim: ProjectData = {
          ...project,
          floorplan: null,
          levels: project.levels?.map((l) => ({ ...l, floorplan: null })),
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(slim));
      } catch {
        // Ignora errori quota localStorage
      }
    }
  }, 250);
}

function loadTheme(): 'light' | 'dark' {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // ignore
  }
  return 'light';
}

export interface ToastMessage {
  id: string;
  text: string;
  type: 'info' | 'success' | 'warning' | 'error';
}

export interface HistoryEntry {
  project: ProjectData;
  label: string;
}

interface ProjectStore {
  // Stato progetto e cronologia Undo/Redo
  project: ProjectData;
  past: HistoryEntry[];
  future: HistoryEntry[];
  /** Incrementato ad ogni Undo/Redo per ripulire eventuali anteprime temporanee nel canvas */
  historyVersion: number;

  // Navigazione Wizard e UI
  step: WizardStep;
  theme: 'light' | 'dark';
  activeTool: EditorTool;
  activeOpeningType: OpeningType;
  activeDoorStyle: DoorStyle;
  activeOpeningColor: string;
  draggingCatalogItem: FurnitureCatalogItem | null;
  autoFurnishMode: AutoRoomType | null;

  // Preferenze strumenti
  defaultWallThickness: number; // metri (default 0.20)
  defaultWallHeight: number;    // metri (default 2.70)
  wallOpacity: number;          // opacità muri sopra la piantina in Step 0 e 1 (0.1..1)
  snapToGrid: boolean;
  gridSize: number;             // metri (default 0.10)
  snapToWalls: boolean;
  snapAngles: boolean;

  // Selezione e Clipboard
  selectedWallId: string | null;
  selectedOpeningId: string | null;
  selectedFurnitureIds: string[];
  clipboardFurniture: Furniture[];

  // Stato modali / notifiche
  toast: ToastMessage | null;
  showShortcutsModal: boolean;
  showCropModal: boolean;
  showSaveProjectModal: boolean;
  showNewProjectModal: boolean;
  selectedRoomId2D: string | null;
  selectedRoomId3D: string | null;
  /** Mostra la traccia semi-trasparente (Ghost / carta lucida) del piano adiacente nell'editor 2D */
  showGhostLevel: boolean;

  // Azioni UI
  setStep: (step: WizardStep) => void;
  toggleTheme: () => void;
  setActiveTool: (tool: EditorTool) => void;
  setActiveOpeningType: (type: OpeningType) => void;
  setActiveDoorStyle: (style: DoorStyle) => void;
  setActiveOpeningColor: (color: string) => void;
  setDraggingCatalogItem: (item: FurnitureCatalogItem | null) => void;
  setAutoFurnishMode: (room: AutoRoomType | null) => void;
  setDefaultWallThickness: (meters: number) => void;
  setDefaultWallHeight: (meters: number) => void;
  setWallOpacity: (opacity: number) => void;
  setSnapToGrid: (v: boolean) => void;
  setSnapToWalls: (v: boolean) => void;
  setSnapAngles: (v: boolean) => void;
  setShowShortcutsModal: (v: boolean) => void;
  setShowCropModal: (v: boolean) => void;
  setShowSaveProjectModal: (v: boolean) => void;
  setShowNewProjectModal: (v: boolean) => void;
  setSelectedRoomId2D: (roomId: string | null) => void;
  setSelectedRoomId3D: (roomId: string | null) => void;
  setShowGhostLevel: (v: boolean) => void;
  showToast: (text: string, type?: ToastMessage['type']) => void;
  clearToast: () => void;

  // Gestione Multi-Piano (Livelli)
  setActiveLevel: (levelId: string) => void;
  addLevel: (position: 'above' | 'below', copyWalls?: boolean) => void;
  renameLevel: (levelId: string, name: string) => void;
  updateLevelMeta: (levelId: string, patch: { floorHeight?: number; slabThickness?: number }) => void;
  copyWallsFromReferenceLevel: () => void;
  deleteLevel: (levelId: string) => void;

  // Azioni Progetto & Cronologia
  setProjectName: (name: string, recordHistory?: boolean) => void;
  undo: () => void;
  redo: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;
  resetProject: (name?: string) => void;
  importProjectJson: (jsonText: string) => boolean;
  exportProjectJson: () => string;

  // Step 0: Piantina, Calibrazione, Muri
  setFloorplan: (floorplan: FloorplanImage | null) => void;
  applyCroppedFloorplan: (
    cropped: FloorplanImage,
    meta?: { scaleRatio: number; preserveCalibration: boolean }
  ) => void;
  applyCadImport: (floorplan: FloorplanImage, pixelsPerMeter: number, walls: Wall[]) => void;
  setFloorplanOpacity: (opacity: number, recordHistory?: boolean) => void;
  updateFloorplanTransform: (
    patch: {
      offsetX?: number;
      offsetY?: number;
      rotation?: number;
      keystoneV?: number;
      keystoneH?: number;
    },
    recordHistory?: boolean,
    label?: string
  ) => void;
  nudgeFloorplanScale: (scaleMultiplier: number) => void;
  alignFloorplanByTwoPoints: (
    src1Meters: Point2D,
    dst1Meters: Point2D,
    src2Meters: Point2D,
    dst2Meters: Point2D
  ) => void;
  resetFloorplanTransform: () => void;
  shiftActiveLevel: (dxMeters: number, dyMeters: number) => void;
  autoAlignActiveLevelToGhost: () => void;
  setCalibrationPoint: (which: 'A' | 'B', ptImagePx: Point2D) => void;
  clearCalibrationPoints: () => void;
  applyCalibration: (realLengthCm: number) => void;
  addWall: (start: Point2D, end: Point2D, thickness?: number, height?: number) => Wall;
  updateWall: (id: string, patch: Partial<Wall>, recordHistory?: boolean) => void;
  moveWallVertex: (id: string, endpoint: 'start' | 'end', pos: Point2D, recordHistory?: boolean) => void;
  toggleDemolishWall: (id: string) => void;
  splitWall: (id: string) => void;
  applyDefaultHeightToAllWalls: () => void;
  autoAlignProjectWalls: () => void;
  restoreAllDemolishedWalls: () => void;
  deleteWall: (id: string) => void;
  clearAllWalls: () => void;
  selectWall: (id: string | null) => void;
  pushHistorySnapshot: (label?: string) => void;

  // Step 1: Aperture
  addOpening: (wallId: string, type: OpeningType, position: number) => Opening;
  updateOpening: (id: string, patch: Partial<Opening>, recordHistory?: boolean) => void;
  duplicateOpening: (id: string) => void;
  deleteOpening: (id: string) => void;
  selectOpening: (id: string | null) => void;

  // Step 2: Colori e Pavimenti per stanza
  updateRoomFinish: (
    roomId: string,
    patch: Partial<RoomFinish>,
    anchor?: Point2D,
    recordHistory?: boolean
  ) => void;
  applyFinishToAllRooms: (
    patch: Partial<Omit<RoomFinish, 'customName' | 'anchor'>>,
    rooms: Array<{ id: string; anchor: Point2D }>
  ) => void;
  resetRoomFinish: (roomId: string) => void;

  // Step 3: Arredamento
  addFurnitureFromCatalog: (item: FurnitureCatalogItem, x: number, y: number) => Furniture;
  addFurnitureBatch: (items: Furniture[], roomLabel?: string) => void;
  selectAllFurniture: () => void;
  updateFurniture: (id: string, patch: Partial<Furniture>, recordHistory?: boolean) => void;
  moveFurnitureBatch: (deltas: Record<string, Point2D>, recordHistory?: boolean) => void;
  rotateSelectedFurniture: (deltaDeg: number) => void;
  deleteSelectedFurniture: () => void;
  deleteFurnitureIds: (ids: string[]) => void;
  copySelectedFurniture: () => void;
  pasteFurniture: () => void;
  selectFurniture: (ids: string[]) => void;
  toggleFurnitureSelection: (id: string) => void;
  clearSelection: () => void;

  // Step 4: Impostazioni 3D
  updateRenderSettings: (
    patch: Partial<RenderSettings>,
    recordHistory?: boolean,
    label?: string
  ) => void;
  setCameraMode: (mode: CameraMode3D) => void;
  setLevelViewMode3D: (mode: LevelViewMode3D) => void;
  setFloorTexture: (tex: FloorTextureType) => void;
  setFloorColor: (color: string) => void;
  setWallColor: (color: string) => void;
  setTimeOfDay: (hour: number, recordHistory?: boolean) => void;

  // Step 5: Impostazioni Impianti & Vernice
  updateMepSettings: (
    patch: Partial<MepSettings>,
    recordHistory?: boolean,
    label?: string
  ) => void;
}

const initialProject = loadFromStorage();

export const useProjectStore = create<ProjectStore>((set, get) => {
  /** Registra lo stato corrente nello stack past e aggiorna project + localStorage (sincronizzando il piano attivo in levels) */
  const commit = (
    updater: (prev: ProjectData) => ProjectData,
    recordHistory = true,
    label = 'Modifica'
  ) => {
    set((state) => {
      const nextProject = ensureProjectLevels(updater(state.project));
      persistToStorage(nextProject);
      if (!recordHistory) {
        return { project: nextProject };
      }
      const nextPast = [
        ...state.past,
        { project: cloneProject(state.project), label },
      ].slice(-MAX_HISTORY);
      return {
        project: nextProject,
        past: nextPast,
        future: [],
      };
    });
  };

  return {
    project: initialProject,
    past: [],
    future: [],
    historyVersion: 0,

    step: 0,
    theme: loadTheme(),
    activeTool: 'select',
    activeOpeningType: 'door_internal',
    activeDoorStyle: 'single',
    activeOpeningColor: '#f4efe6',
    draggingCatalogItem: null,
    autoFurnishMode: null,

    defaultWallThickness: 0.2,
    defaultWallHeight: 2.7,
    wallOpacity: 0.35,
    snapToGrid: true,
    gridSize: 0.1,
    snapToWalls: true,
    snapAngles: true,

    selectedWallId: null,
    selectedOpeningId: null,
    selectedFurnitureIds: [],
    clipboardFurniture: [],

    toast: null,
    showShortcutsModal: false,
    showCropModal: false,
    showSaveProjectModal: false,
    showNewProjectModal: false,
    selectedRoomId2D: null,
    selectedRoomId3D: null,
    showGhostLevel: true,

    setStep: (step) => {
      set((state) => {
        // Adatta lo strumento di default allo step selezionato senza perdere dati
        let nextTool: EditorTool = 'select';
        if (step === 0 && state.project.walls.length === 0 && state.project.floorplan) {
          nextTool = state.project.calibration.isCalibrated ? 'wall' : 'calibrate';
        }
        return {
          step,
          activeTool: nextTool,
          selectedWallId: step === 0 ? state.selectedWallId : null,
          selectedOpeningId: step === 1 ? state.selectedOpeningId : null,
          selectedRoomId2D: step === 2 ? state.selectedRoomId2D : null,
          selectedFurnitureIds: step === 3 ? state.selectedFurnitureIds : [],
        };
      });
    },

    toggleTheme: () =>
      set((state) => {
        const next = state.theme === 'light' ? 'dark' : 'light';
        try {
          localStorage.setItem(THEME_KEY, next);
        } catch {
          // ignore
        }
        return { theme: next };
      }),

    setActiveTool: (activeTool) => set({ activeTool }),
    setActiveOpeningType: (activeOpeningType) =>
      set({ activeOpeningType, activeTool: 'place_opening' }),
    setActiveDoorStyle: (activeDoorStyle) => set({ activeDoorStyle }),
    setActiveOpeningColor: (activeOpeningColor) => set({ activeOpeningColor }),
    setDraggingCatalogItem: (draggingCatalogItem) => set({ draggingCatalogItem }),
    setAutoFurnishMode: (autoFurnishMode) =>
      set({ autoFurnishMode, activeTool: 'select' }),
    setDefaultWallThickness: (defaultWallThickness) => set({ defaultWallThickness }),
    setDefaultWallHeight: (defaultWallHeight) => set({ defaultWallHeight }),
    setWallOpacity: (wallOpacity) =>
      set({ wallOpacity: Math.max(0.1, Math.min(1, wallOpacity)) }),
    setSnapToGrid: (snapToGrid) => set({ snapToGrid }),
    setSnapToWalls: (snapToWalls) => set({ snapToWalls }),
    setSnapAngles: (snapAngles) => set({ snapAngles }),
    setShowShortcutsModal: (showShortcutsModal) => set({ showShortcutsModal }),
    setShowCropModal: (showCropModal) => set({ showCropModal }),
    setShowSaveProjectModal: (showSaveProjectModal) => set({ showSaveProjectModal }),
    setShowNewProjectModal: (showNewProjectModal) => set({ showNewProjectModal }),
    setSelectedRoomId2D: (selectedRoomId2D) => set({ selectedRoomId2D }),
    setSelectedRoomId3D: (selectedRoomId3D) => set({ selectedRoomId3D }),
    setShowGhostLevel: (showGhostLevel) => set({ showGhostLevel }),

    showToast: (text, type = 'info') =>
      set({ toast: { id: generateId('toast'), text, type } }),
    clearToast: () => set({ toast: null }),

    // --- GESTIONE MULTI-PIANO ---
    setActiveLevel: (levelId) => {
      const current = ensureProjectLevels(get().project);
      const target = current.levels?.find((l) => l.id === levelId);
      if (!target || levelId === current.activeLevelId) return;
      const next: ProjectData = {
        ...current,
        activeLevelId: target.id,
        floorplan: target.floorplan,
        calibration: { ...DEFAULT_CALIBRATION, ...target.calibration },
        walls: target.walls,
        openings: target.openings,
        furniture: target.furniture,
        roomFinishes: target.roomFinishes ?? {},
      };
      persistToStorage(next);
      set({
        project: next,
        selectedWallId: null,
        selectedOpeningId: null,
        selectedFurnitureIds: [],
        selectedRoomId2D: null,
        selectedRoomId3D: null,
        autoFurnishMode: null,
      });
    },

    addLevel: (position, copyWalls = false) => {
      const current = ensureProjectLevels(get().project);
      const levels = current.levels ?? [];
      const orders = levels.map((l) => l.order);
      const nextOrder =
        position === 'above' ? Math.max(...orders, 0) + 1 : Math.min(...orders, 0) - 1;
      const newId = generateId('lvl');
      const newName = defaultLevelName(nextOrder);
      const active = levels.find((l) => l.id === current.activeLevelId) ?? levels[0];
      const copiedWalls =
        copyWalls && active
          ? active.walls
              .filter((w) => !w.demolished)
              .map((w) => ({
                ...w,
                id: generateId('wall'),
                start: { ...w.start },
                end: { ...w.end },
              }))
          : [];

      const newLevel: FloorLevel = {
        id: newId,
        name: newName,
        order: nextOrder,
        floorHeight: get().defaultWallHeight,
        slabThickness: 0.25,
        floorplan: null,
        calibration: {
          ...DEFAULT_CALIBRATION,
          pixelsPerMeter: active?.calibration.pixelsPerMeter || 100,
          isCalibrated: Boolean(active?.calibration.isCalibrated),
        },
        walls: copiedWalls,
        openings: [],
        furniture: [],
        roomFinishes: {},
      };

      commit(
        (p) => {
          const synced = ensureProjectLevels(p);
          return {
            ...synced,
            levels: [...(synced.levels ?? []), newLevel],
            activeLevelId: newId,
            floorplan: newLevel.floorplan,
            calibration: newLevel.calibration,
            walls: newLevel.walls,
            openings: [],
            furniture: [],
            roomFinishes: {},
          };
        },
        true,
        `Aggiungi piano "${newName}"`
      );
      set({
        selectedWallId: null,
        selectedOpeningId: null,
        selectedFurnitureIds: [],
        selectedRoomId2D: null,
        selectedRoomId3D: null,
        showGhostLevel: true,
      });
      get().showToast(
        `Creato "${newName}"! Usa "Ghost piano" o "Copia muri" per allinearlo al piano adiacente.`,
        'success'
      );
    },

    renameLevel: (levelId, name) => {
      const clean = name.trim();
      if (!clean) return;
      commit(
        (p) => {
          const synced = ensureProjectLevels(p);
          return {
            ...synced,
            levels: (synced.levels ?? []).map((l) =>
              l.id === levelId ? { ...l, name: clean } : l
            ),
          };
        },
        true,
        `Rinomina piano in "${clean}"`
      );
    },

    updateLevelMeta: (levelId, patch) => {
      commit(
        (p) => {
          const synced = ensureProjectLevels(p);
          return {
            ...synced,
            levels: (synced.levels ?? []).map((l) =>
              l.id === levelId ? { ...l, ...patch } : l
            ),
          };
        },
        true,
        'Modifica parametri piano'
      );
    },

    copyWallsFromReferenceLevel: () => {
      const current = ensureProjectLevels(get().project);
      const ordered = getOrderedLevelsWithElevation(current);
      const idx = ordered.findIndex((l) => l.id === current.activeLevelId);
      if (idx === -1 || ordered.length <= 1) return;
      const refLevel = idx > 0 ? ordered[idx - 1] : ordered[1];
      if (!refLevel) return;
      const sourceWalls = refLevel.walls.filter((w) => !w.demolished);
      if (sourceWalls.length === 0) {
        get().showToast(`"${refLevel.name}" non ha muri attivi da copiare.`, 'info');
        return;
      }
      const clonedWalls = sourceWalls.map((w) => ({
        ...w,
        id: generateId('wall'),
        start: { ...w.start },
        end: { ...w.end },
      }));
      commit(
        (p) => ({
          ...p,
          walls: [...p.walls, ...clonedWalls],
        }),
        true,
        `Copia muri da "${refLevel.name}"`
      );
      get().showToast(
        `Copiati ${clonedWalls.length} muri da "${refLevel.name}" sul piano attivo!`,
        'success'
      );
    },

    deleteLevel: (levelId) => {
      const current = ensureProjectLevels(get().project);
      const levels = current.levels ?? [];
      if (levels.length <= 1) return;
      const target = levels.find((l) => l.id === levelId);
      const remaining = levels.filter((l) => l.id !== levelId);
      const nextActive =
        remaining.find((l) => l.order === 0) ?? remaining[0];
      commit(
        (p) => {
          const synced = ensureProjectLevels(p);
          const kept = (synced.levels ?? []).filter((l) => l.id !== levelId);
          const fallback = kept.find((l) => l.id === nextActive.id) ?? kept[0];
          return {
            ...synced,
            levels: kept,
            activeLevelId: fallback.id,
            floorplan: fallback.floorplan,
            calibration: fallback.calibration,
            walls: fallback.walls,
            openings: fallback.openings,
            furniture: fallback.furniture,
            roomFinishes: fallback.roomFinishes ?? {},
          };
        },
        true,
        target ? `Elimina piano "${target.name}"` : 'Elimina piano'
      );
      set({
        selectedWallId: null,
        selectedOpeningId: null,
        selectedFurnitureIds: [],
        selectedRoomId2D: null,
        selectedRoomId3D: null,
      });
      if (target) {
        get().showToast(`Piano "${target.name}" eliminato (Ctrl+Z per ripristinare)`, 'info');
      }
    },

    setProjectName: (name, recordHistory = true) =>
      commit((p) => ({ ...p, name }), recordHistory, 'Rinomina progetto'),

    pushHistorySnapshot: (label = 'Modifica') => {
      set((state) => ({
        past: [...state.past, { project: cloneProject(state.project), label }].slice(-MAX_HISTORY),
        future: [],
      }));
    },

    undo: () => {
      const state = get();
      if (state.past.length === 0) return;
      const entry = state.past[state.past.length - 1];
      const nextPast = state.past.slice(0, -1);
      const nextFuture = [
        { project: cloneProject(state.project), label: entry.label },
        ...state.future,
      ].slice(0, MAX_HISTORY);
      persistToStorage(entry.project);
      set({
        project: entry.project,
        past: nextPast,
        future: nextFuture,
        historyVersion: state.historyVersion + 1,
        selectedWallId: null,
        selectedOpeningId: null,
        selectedFurnitureIds: [],
        selectedRoomId2D: null,
        selectedRoomId3D: null,
      });
      get().showToast(`Annullato: ${entry.label}`, 'info');
    },

    redo: () => {
      const state = get();
      if (state.future.length === 0) return;
      const entry = state.future[0];
      const nextFuture = state.future.slice(1);
      const nextPast = [
        ...state.past,
        { project: cloneProject(state.project), label: entry.label },
      ].slice(-MAX_HISTORY);
      persistToStorage(entry.project);
      set({
        project: entry.project,
        past: nextPast,
        future: nextFuture,
        historyVersion: state.historyVersion + 1,
        selectedWallId: null,
        selectedOpeningId: null,
        selectedFurnitureIds: [],
        selectedRoomId2D: null,
        selectedRoomId3D: null,
      });
      get().showToast(`Ripristinato: ${entry.label}`, 'info');
    },

    canUndo: () => get().past.length > 0,
    canRedo: () => get().future.length > 0,

    resetProject: (name) => {
      const empty = createEmptyProject(name);
      commit(() => empty, true, 'Nuovo progetto');
      set({
        step: 0,
        activeTool: 'select',
        selectedWallId: null,
        selectedOpeningId: null,
        selectedFurnitureIds: [],
        selectedRoomId2D: null,
        selectedRoomId3D: null,
      });
      get().showToast(`Nuovo progetto "${empty.name}" inizializzato`, 'info');
    },

    exportProjectJson: () => JSON.stringify(get().project, null, 2),

    importProjectJson: (jsonText) => {
      try {
        const parsed = JSON.parse(jsonText) as Partial<ProjectData>;
        if (!parsed || (!Array.isArray(parsed.walls) && !Array.isArray(parsed.levels))) {
          throw new Error('Formato file progetto non valido.');
        }
        const rawMerged: ProjectData = {
          ...createEmptyProject(),
          ...parsed,
          calibration: { ...DEFAULT_CALIBRATION, ...(parsed.calibration ?? {}) },
          renderSettings: { ...DEFAULT_RENDER_SETTINGS, ...(parsed.renderSettings ?? {}) },
          walls: Array.isArray(parsed.walls) ? parsed.walls : [],
          openings: Array.isArray(parsed.openings) ? parsed.openings : [],
          furniture: Array.isArray(parsed.furniture) ? parsed.furniture : [],
          roomFinishes:
            parsed.roomFinishes && typeof parsed.roomFinishes === 'object'
              ? parsed.roomFinishes
              : {},
          levels: Array.isArray(parsed.levels) && parsed.levels.length > 0 ? parsed.levels : undefined,
          activeLevelId: typeof parsed.activeLevelId === 'string' ? parsed.activeLevelId : undefined,
        };
        const normalized = ensureProjectLevels(rawMerged);
        const active =
          normalized.levels?.find((l) => l.id === normalized.activeLevelId) ?? normalized.levels?.[0];
        const merged: ProjectData = active
          ? {
              ...normalized,
              floorplan: active.floorplan,
              calibration: { ...DEFAULT_CALIBRATION, ...active.calibration },
              walls: active.walls,
              openings: active.openings,
              furniture: active.furniture,
              roomFinishes: active.roomFinishes ?? {},
            }
          : normalized;
        commit(() => merged, true, `Importa progetto "${merged.name}"`);
        set({
          selectedWallId: null,
          selectedOpeningId: null,
          selectedFurnitureIds: [],
          selectedRoomId2D: null,
          selectedRoomId3D: null,
        });
        const lvlCount = merged.levels?.length ?? 1;
        get().showToast(
          `Progetto "${merged.name}" importato (${lvlCount} ${lvlCount === 1 ? 'piano' : 'piani'})`,
          'success'
        );
        return true;
      } catch {
        get().showToast('Impossibile importare il file JSON selezionato', 'error');
        return false;
      }
    },

    // --- STEP 0 ---
    setFloorplan: (floorplan) => {
      commit(
        (p) => ({
          ...p,
          floorplan,
          calibration: { ...DEFAULT_CALIBRATION },
        }),
        true,
        floorplan ? 'Carica piantina' : 'Cancella piantina'
      );
      if (floorplan) {
        set({ activeTool: 'calibrate' });
        get().showToast('Piantina caricata! Clicca due punti noti per calibrare la scala.', 'success');
      } else {
        set((s) => ({
          activeTool: s.activeTool === 'calibrate' ? 'select' : s.activeTool,
        }));
        get().showToast('Piantina cancellata', 'info');
      }
    },

    applyCroppedFloorplan: (cropped, meta) => {
      const currentCal = get().project.calibration;
      const keepScale =
        Boolean(meta?.preserveCalibration) &&
        currentCal.isCalibrated &&
        currentCal.pixelsPerMeter > 0 &&
        (meta?.scaleRatio ?? 1) > 0;

      commit(
        (p) => ({
          ...p,
          floorplan: cropped,
          calibration: keepScale
            ? {
                pointA: null,
                pointB: null,
                realLengthCm: null,
                pixelsPerMeter: Number((p.calibration.pixelsPerMeter * (meta?.scaleRatio ?? 1)).toFixed(4)),
                isCalibrated: true,
              }
            : { ...DEFAULT_CALIBRATION },
        }),
        true,
        'Ritaglia / Raddrizza piantina'
      );
      set({ showCropModal: false, activeTool: keepScale ? 'wall' : 'calibrate' });
      get().showToast(
        keepScale
          ? `Piano ritagliato (${cropped.widthPx}×${cropped.heightPx} px) mantenendo la scala 1:1!`
          : `Piantina ritagliata (${cropped.widthPx}×${cropped.heightPx} px)! Clicca due punti noti per calibrare.`,
        'success'
      );
    },

    applyCadImport: (floorplan, pixelsPerMeter, walls) => {
      commit(
        (p) => ({
          ...p,
          floorplan,
          calibration: {
            pointA: null,
            pointB: null,
            realLengthCm: null,
            pixelsPerMeter,
            isCalibrated: true,
          },
          walls: walls.length > 0 ? walls : p.walls,
          openings: walls.length > 0 ? [] : p.openings,
        }),
        true,
        'Importa file CAD'
      );
      set({
        activeTool: walls.length > 0 ? 'select' : 'wall',
        selectedWallId: null,
        selectedOpeningId: null,
      });
      get().showToast(
        walls.length > 0
          ? `File CAD importato in scala 1:1 con ${walls.length} muri automatici!`
          : 'Piantina CAD importata in scala reale 1:1! Ora puoi tracciare i muri.',
        'success'
      );
    },

    setFloorplanOpacity: (opacity, recordHistory = true) => {
      commit(
        (p) =>
          p.floorplan
            ? { ...p, floorplan: { ...p.floorplan, opacity } }
            : p,
        recordHistory,
        'Opacità piantina'
      );
    },

    updateFloorplanTransform: (patch, recordHistory = true, label) => {
      const inferredLabel =
        label ??
        (patch.keystoneV !== undefined || patch.keystoneH !== undefined
          ? 'Trapezio piantina'
          : patch.rotation !== undefined
            ? 'Ruota piantina'
            : 'Sposta piantina');
      commit((p) => {
        if (!p.floorplan) return p;
        const fp = p.floorplan;
        const ppm = p.calibration.pixelsPerMeter || 100;
        const oldOffX = fp.offsetX ?? 0;
        const oldOffY = fp.offsetY ?? 0;
        const oldRot = fp.rotation ?? 0;
        const oldKeystoneV = fp.keystoneV ?? 0;
        const oldKeystoneH = fp.keystoneH ?? 0;

        let nextOffX = patch.offsetX ?? oldOffX;
        let nextOffY = patch.offsetY ?? oldOffY;
        const nextRot =
          patch.rotation !== undefined
            ? ((((patch.rotation + 180) % 360) + 360) % 360) - 180
            : oldRot;
        const nextKeystoneV =
          patch.keystoneV !== undefined
            ? Math.max(-0.35, Math.min(0.35, patch.keystoneV))
            : oldKeystoneV;
        const nextKeystoneH =
          patch.keystoneH !== undefined
            ? Math.max(-0.35, Math.min(0.35, patch.keystoneH))
            : oldKeystoneH;

        // Se cambia solo la rotazione, ruota attorno al centro della piantina per non farla uscire dallo schermo
        if (
          patch.rotation !== undefined &&
          patch.offsetX === undefined &&
          patch.offsetY === undefined
        ) {
          const hw = fp.widthPx / ppm / 2;
          const hh = fp.heightPx / ppm / 2;
          const rOld = (oldRot * Math.PI) / 180;
          const rNew = (nextRot * Math.PI) / 180;
          const cx = oldOffX + hw * Math.cos(rOld) - hh * Math.sin(rOld);
          const cy = oldOffY + hw * Math.sin(rOld) + hh * Math.cos(rOld);
          nextOffX = cx - (hw * Math.cos(rNew) - hh * Math.sin(rNew));
          nextOffY = cy - (hw * Math.sin(rNew) + hh * Math.cos(rNew));
        }

        return {
          ...p,
          floorplan: {
            ...fp,
            offsetX: Number(nextOffX.toFixed(4)),
            offsetY: Number(nextOffY.toFixed(4)),
            rotation: Number(nextRot.toFixed(2)),
            keystoneV: Number(nextKeystoneV.toFixed(4)),
            keystoneH: Number(nextKeystoneH.toFixed(4)),
          },
        };
      }, recordHistory, inferredLabel);
    },

    nudgeFloorplanScale: (scaleMultiplier) => {
      if (scaleMultiplier <= 0.1 || scaleMultiplier >= 10) return;
      commit((p) => {
        if (!p.floorplan) return p;
        const fp = p.floorplan;
        const oldPpm = p.calibration.pixelsPerMeter || 100;
        const newPpm = Math.max(5, Math.min(20000, oldPpm / scaleMultiplier));
        const oldOffX = fp.offsetX ?? 0;
        const oldOffY = fp.offsetY ?? 0;
        const rotRad = ((fp.rotation ?? 0) * Math.PI) / 180;
        const cos = Math.cos(rotRad);
        const sin = Math.sin(rotRad);

        // Mantiene fisso il centro della piantina durante il ridimensionamento fine
        const oldHw = fp.widthPx / oldPpm / 2;
        const oldHh = fp.heightPx / oldPpm / 2;
        const newHw = fp.widthPx / newPpm / 2;
        const newHh = fp.heightPx / newPpm / 2;
        const cx = oldOffX + oldHw * cos - oldHh * sin;
        const cy = oldOffY + oldHw * sin + oldHh * cos;
        const nextOffX = cx - (newHw * cos - newHh * sin);
        const nextOffY = cy - (newHw * sin + newHh * cos);

        return {
          ...p,
          floorplan: {
            ...fp,
            offsetX: Number(nextOffX.toFixed(4)),
            offsetY: Number(nextOffY.toFixed(4)),
          },
          calibration: {
            ...p.calibration,
            pixelsPerMeter: Number(newPpm.toFixed(4)),
            isCalibrated: true,
          },
        };
      }, true, 'Scala fine piantina');
    },

    alignFloorplanByTwoPoints: (src1Meters, dst1Meters, src2Meters, dst2Meters) => {
      const current = get().project;
      if (!current.floorplan) return;
      const fp = current.floorplan;
      const oldPpm = current.calibration.pixelsPerMeter || 100;

      const px1 = worldMetersToFloorplanPx(src1Meters, fp, oldPpm);
      const px2 = worldMetersToFloorplanPx(src2Meters, fp, oldPpm);

      const distPx = Math.hypot(px2.x - px1.x, px2.y - px1.y);
      const distDst = Math.hypot(dst2Meters.x - dst1Meters.x, dst2Meters.y - dst1Meters.y);

      if (distPx < 4 || distDst < 0.08) {
        get().showToast(
          'I due punti sono troppo vicini: scegli due spigoli ben distanti tra loro.',
          'warning'
        );
        return;
      }

      const newPpm = Math.max(5, Math.min(20000, distPx / distDst));
      const anglePx = Math.atan2(px2.y - px1.y, px2.x - px1.x);
      const angleDst = Math.atan2(dst2Meters.y - dst1Meters.y, dst2Meters.x - dst1Meters.x);
      let newRotDeg = ((angleDst - anglePx) * 180) / Math.PI;
      newRotDeg = ((((newRotDeg + 180) % 360) + 360) % 360) - 180;

      const rad = (newRotDeg * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const u1 = px1.x / newPpm;
      const v1 = px1.y / newPpm;
      const newOffX = dst1Meters.x - (u1 * cos - v1 * sin);
      const newOffY = dst1Meters.y - (u1 * sin + v1 * cos);

      commit((p) => {
        if (!p.floorplan) return p;
        return {
          ...p,
          floorplan: {
            ...p.floorplan,
            offsetX: Number(newOffX.toFixed(4)),
            offsetY: Number(newOffY.toFixed(4)),
            rotation: Number(newRotDeg.toFixed(2)),
          },
          calibration: {
            ...p.calibration,
            pointA: null,
            pointB: null,
            pixelsPerMeter: Number(newPpm.toFixed(4)),
            isCalibrated: true,
          },
        };
      }, true, 'Allinea piantina (2 punti)');

      set({ activeTool: 'wall' });
      get().showToast(
        `Piantina allineata al piano di riferimento (rotazione ${newRotDeg.toFixed(1)}°, scala calibrata)!`,
        'success'
      );
    },

    resetFloorplanTransform: () => {
      commit((p) =>
        p.floorplan
          ? {
              ...p,
              floorplan: {
                ...p.floorplan,
                offsetX: 0,
                offsetY: 0,
                rotation: 0,
                keystoneV: 0,
                keystoneH: 0,
              },
            }
          : p,
        true,
        'Ripristina trasformazione piantina'
      );
      get().showToast('Posizione, rotazione e trapezio della piantina ripristinati', 'info');
    },

    shiftActiveLevel: (dxMeters, dyMeters) => {
      if (Math.abs(dxMeters) < 1e-5 && Math.abs(dyMeters) < 1e-5) return;
      commit((p) => ({
        ...p,
        floorplan: p.floorplan
          ? {
              ...p.floorplan,
              offsetX: Number(((p.floorplan.offsetX ?? 0) + dxMeters).toFixed(4)),
              offsetY: Number(((p.floorplan.offsetY ?? 0) + dyMeters).toFixed(4)),
            }
          : null,
        walls: p.walls.map((w) => ({
          ...w,
          start: {
            x: Number((w.start.x + dxMeters).toFixed(4)),
            y: Number((w.start.y + dyMeters).toFixed(4)),
          },
          end: {
            x: Number((w.end.x + dxMeters).toFixed(4)),
            y: Number((w.end.y + dyMeters).toFixed(4)),
          },
        })),
        furniture: p.furniture.map((f) => ({
          ...f,
          x: Number((f.x + dxMeters).toFixed(4)),
          y: Number((f.y + dyMeters).toFixed(4)),
        })),
        roomFinishes: p.roomFinishes
          ? Object.fromEntries(
              Object.entries(p.roomFinishes).map(([k, v]) => [
                k,
                v.anchor
                  ? {
                      ...v,
                      anchor: {
                        x: Number((v.anchor.x + dxMeters).toFixed(4)),
                        y: Number((v.anchor.y + dyMeters).toFixed(4)),
                      },
                    }
                  : v,
              ])
            )
          : undefined,
      }));
    },

    autoAlignActiveLevelToGhost: () => {
      const current = ensureProjectLevels(get().project);
      const refLevel = getReferenceGhostLevel(current);
      if (!refLevel) {
        get().showToast('Aggiungi almeno due piani per allineare al piano di riferimento.', 'warning');
        return;
      }
      const refWalls = refLevel.walls.filter((w) => !w.demolished);
      const curWalls = current.walls.filter((w) => !w.demolished);
      if (refWalls.length === 0 || curWalls.length === 0) {
        get().showToast(
          'Servono muri tracciati sia sul piano di riferimento sia su questo piano.',
          'warning'
        );
        return;
      }
      const refB = getWallsBounds(refWalls);
      const curB = getWallsBounds(curWalls);
      const refCx = (refB.minX + refB.maxX) / 2;
      const refCy = (refB.minY + refB.maxY) / 2;
      const curCx = (curB.minX + curB.maxX) / 2;
      const curCy = (curB.minY + curB.maxY) / 2;
      const dx = Number((refCx - curCx).toFixed(4));
      const dy = Number((refCy - curCy).toFixed(4));

      get().shiftActiveLevel(dx, dy);
      get().showToast(
        `Piano allineato a "${refLevel.name}" (ΔX ${Math.round(dx * 100)} cm, ΔY ${Math.round(dy * 100)} cm)`,
        'success'
      );
    },

    setCalibrationPoint: (which, ptImagePx) => {
      commit(
        (p) => ({
          ...p,
          calibration: {
            ...p.calibration,
            pointA: which === 'A' ? ptImagePx : p.calibration.pointA,
            pointB: which === 'B' ? ptImagePx : p.calibration.pointB,
          },
        }),
        true,
        `Punto calibrazione ${which}`
      );
    },

    clearCalibrationPoints: () => {
      commit(
        (p) => ({
          ...p,
          calibration: {
            ...p.calibration,
            pointA: null,
            pointB: null,
          },
        }),
        true,
        'Azzera punti calibrazione'
      );
    },

    applyCalibration: (realLengthCm) => {
      const { calibration } = get().project;
      if (!calibration.pointA || !calibration.pointB || realLengthCm <= 0) return;

      const distPx = Math.hypot(
        calibration.pointB.x - calibration.pointA.x,
        calibration.pointB.y - calibration.pointA.y
      );
      if (distPx < 2) {
        get().showToast('I punti A e B sono troppo vicini: clicca due punti più distanti.', 'warning');
        return;
      }

      const newPixelsPerMeter = distPx / (realLengthCm / 100);
      const oldPixelsPerMeter = calibration.pixelsPerMeter || 100;
      const scaleFactor = oldPixelsPerMeter / newPixelsPerMeter;

      commit((p) => ({
        ...p,
        calibration: {
          ...p.calibration,
          realLengthCm,
          pixelsPerMeter: newPixelsPerMeter,
          isCalibrated: true,
        },
        // Mantiene allineati eventuali muri e mobili già disegnati
        walls: p.walls.map((w) => ({
          ...w,
          start: { x: w.start.x * scaleFactor, y: w.start.y * scaleFactor },
          end: { x: w.end.x * scaleFactor, y: w.end.y * scaleFactor },
        })),
        furniture: p.furniture.map((f) => ({
          ...f,
          x: f.x * scaleFactor,
          y: f.y * scaleFactor,
        })),
        roomFinishes: p.roomFinishes
          ? Object.fromEntries(
              Object.entries(p.roomFinishes).map(([k, v]) => [
                k,
                v.anchor
                  ? {
                      ...v,
                      anchor: {
                        x: v.anchor.x * scaleFactor,
                        y: v.anchor.y * scaleFactor,
                      },
                    }
                  : v,
              ])
            )
          : undefined,
      }));

      set({ activeTool: 'wall' });
      get().showToast(
        `Scala calibrata (${realLengthCm} cm). Ora puoi tracciare i muri!`,
        'success'
      );
    },

    addWall: (start, end, thickness, height) => {
      const state = get();
      const wall: Wall = {
        id: generateId('wall'),
        start: { x: Number(start.x.toFixed(4)), y: Number(start.y.toFixed(4)) },
        end: { x: Number(end.x.toFixed(4)), y: Number(end.y.toFixed(4)) },
        thickness: thickness ?? state.defaultWallThickness,
        height: height ?? state.defaultWallHeight,
      };
      commit((p) => ({ ...p, walls: [...p.walls, wall] }), true, 'Traccia muro');
      return wall;
    },

    updateWall: (id, patch, recordHistory = true) => {
      commit(
        (p) => ({
          ...p,
          walls: p.walls.map((w) => (w.id === id ? { ...w, ...patch } : w)),
        }),
        recordHistory,
        'Modifica muro'
      );
    },

    moveWallVertex: (id, endpoint, pos, recordHistory = false) => {
      commit(
        (p) => ({
          ...p,
          walls: p.walls.map((w) =>
            w.id === id ? { ...w, [endpoint]: { x: pos.x, y: pos.y } } : w
          ),
        }),
        recordHistory,
        'Sposta vertice muro'
      );
    },

    toggleDemolishWall: (id) => {
      const target = get().project.walls.find((w) => w.id === id);
      if (!target) return;
      const nextDemolished = !target.demolished;
      commit(
        (p) => ({
          ...p,
          walls: p.walls.map((w) =>
            w.id === id ? { ...w, demolished: nextDemolished } : w
          ),
        }),
        true,
        nextDemolished ? 'Abbatti muro' : 'Ripristina muro'
      );
      get().showToast(
        nextDemolished
          ? 'Muro abbattuto! Rimane tratteggiato in 2D e rimosso nel 3D.'
          : 'Muro ripristinato!',
        nextDemolished ? 'warning' : 'success'
      );
    },

    splitWall: (id) => {
      const target = get().project.walls.find((w) => w.id === id);
      if (!target) return;
      const mid: Point2D = {
        x: Number(((target.start.x + target.end.x) / 2).toFixed(4)),
        y: Number(((target.start.y + target.end.y) / 2).toFixed(4)),
      };
      const firstId = target.id;
      const secondId = generateId('wall');

      const firstHalf: Wall = { ...target, id: firstId, end: mid };
      const secondHalf: Wall = { ...target, id: secondId, start: mid };

      commit((p) => ({
        ...p,
        walls: p.walls.flatMap((w) => (w.id === id ? [firstHalf, secondHalf] : [w])),
        // Riassegna le eventuali aperture alla metà corretta
        openings: p.openings.map((op) => {
          if (op.wallId !== id) return op;
          if (op.position <= 0.5) {
            return { ...op, wallId: firstId, position: Math.min(0.9, Math.max(0.1, op.position * 2)) };
          }
          return {
            ...op,
            wallId: secondId,
            position: Math.min(0.9, Math.max(0.1, (op.position - 0.5) * 2)),
          };
        }),
      }));
      set({ selectedWallId: firstId });
      get().showToast('Muro diviso in 2 tratti: ora puoi abbatterne anche solo una parte!', 'info');
    },

    applyDefaultHeightToAllWalls: () => {
      const state = get();
      if (state.project.walls.length === 0) return;
      const h = state.defaultWallHeight;
      commit((p) => ({
        ...p,
        walls: p.walls.map((w) => ({ ...w, height: h })),
      }));
      get().showToast(
        `Altezza di tutti i muri aggiornata a ${Math.round(h * 100)} cm`,
        'success'
      );
    },

    autoAlignProjectWalls: () => {
      const state = get();
      if (state.project.walls.length < 2) {
        get().showToast('Servono almeno 2 muri per eseguire l’allineamento automatico', 'info');
        return;
      }
      const { walls: aligned, adjustedCount } = autoAlignWalls(state.project.walls);
      if (adjustedCount === 0) {
        get().showToast('I muri risultano già allineati correttamente!', 'info');
        return;
      }
      commit((p) => ({ ...p, walls: aligned }));
      get().showToast(
        `Corretti e allineati automaticamente ${adjustedCount} ${adjustedCount === 1 ? 'muro' : 'muri'}! (Ctrl+Z per annullare)`,
        'success'
      );
    },

    restoreAllDemolishedWalls: () => {
      const hasDemolished = get().project.walls.some((w) => w.demolished);
      if (!hasDemolished) return;
      commit((p) => ({
        ...p,
        walls: p.walls.map((w) => (w.demolished ? { ...w, demolished: false } : w)),
      }));
      get().showToast('Tutti i muri abbattuti sono stati ripristinati', 'success');
    },

    deleteWall: (id) => {
      commit(
        (p) => ({
          ...p,
          walls: p.walls.filter((w) => w.id !== id),
          // Rimuove anche le aperture agganciate al muro eliminato
          openings: p.openings.filter((o) => o.wallId !== id),
        }),
        true,
        'Elimina muro'
      );
      set((s) => ({
        selectedWallId: s.selectedWallId === id ? null : s.selectedWallId,
      }));
    },

    clearAllWalls: () => {
      if (get().project.walls.length === 0) return;
      commit(
        (p) => ({
          ...p,
          walls: [],
          openings: [],
        }),
        true,
        'Cancella tutti i muri'
      );
      set({ selectedWallId: null, selectedOpeningId: null });
      get().showToast('Tutti i muri sono stati cancellati (piantina mantenuta)', 'info');
    },

    selectWall: (selectedWallId) =>
      set({ selectedWallId, selectedOpeningId: null, selectedFurnitureIds: [] }),

    // --- STEP 1 ---
    addOpening: (wallId, type, position) => {
      const state = get();
      const preset = OPENING_PRESETS[type];
      const isDoor = type === 'door_internal' || type === 'door_entrance';
      const doorStyle = isDoor ? state.activeDoorStyle : undefined;
      // Per porta a doppia anta imposta di default 140 cm se stiamo usando lo stile double
      const width = isDoor && doorStyle === 'double' ? Math.max(1.4, preset.width) : preset.width;
      const defaultColor =
        type === 'door_entrance'
          ? '#4f3524'
          : type === 'door_internal'
            ? state.activeOpeningColor
            : '#f1f5f9';

      const opening: Opening = {
        id: generateId('open'),
        wallId,
        type,
        position,
        width,
        height: preset.height,
        sillHeight: preset.sillHeight,
        swing: 'left_in' as DoorSwing,
        doorStyle,
        color: defaultColor,
      };
      commit((p) => ({ ...p, openings: [...p.openings, opening] }), true, 'Aggiungi apertura');
      set({ selectedOpeningId: opening.id });
      return opening;
    },

    updateOpening: (id, patch, recordHistory = true) => {
      commit(
        (p) => ({
          ...p,
          openings: p.openings.map((o) => (o.id === id ? { ...o, ...patch } : o)),
        }),
        recordHistory,
        'Modifica apertura'
      );
    },

    duplicateOpening: (id) => {
      const target = get().project.openings.find((o) => o.id === id);
      if (!target) return;
      const nextPos = target.position + 0.15 <= 0.88 ? target.position + 0.15 : Math.max(0.12, target.position - 0.15);
      const copy: Opening = {
        ...target,
        id: generateId('open'),
        position: nextPos,
      };
      commit((p) => ({ ...p, openings: [...p.openings, copy] }), true, 'Duplica apertura');
      set({ selectedOpeningId: copy.id });
      get().showToast('Apertura duplicata', 'info');
    },

    deleteOpening: (id) => {
      commit(
        (p) => ({
          ...p,
          openings: p.openings.filter((o) => o.id !== id),
        }),
        true,
        'Elimina apertura'
      );
      set((s) => ({
        selectedOpeningId: s.selectedOpeningId === id ? null : s.selectedOpeningId,
      }));
    },

    selectOpening: (selectedOpeningId) =>
      set({ selectedOpeningId, selectedWallId: null, selectedFurnitureIds: [] }),

    // --- STEP 2: Colori e Pavimenti per stanza ---
    updateRoomFinish: (roomId, patch, anchor, recordHistory = true) => {
      commit((p) => {
        const currentMap = p.roomFinishes ?? {};
        const base = currentMap[roomId] ?? getDefaultRoomFinish(p.renderSettings);
        const nextTexture = patch.floorTexture ?? base.floorTexture;
        const meta = FLOOR_TYPE_MAP[nextTexture] ?? FLOOR_TYPE_MAP.parquet;
        const nextEntry: RoomFinish = {
          ...base,
          ...patch,
          floorTexture: nextTexture,
          floorColor: patch.floorColor ?? base.floorColor ?? meta.defaultColor,
          elementWidthCm: Math.max(5, patch.elementWidthCm ?? base.elementWidthCm ?? meta.defaultWidthCm),
          elementLengthCm: Math.max(5, patch.elementLengthCm ?? base.elementLengthCm ?? meta.defaultLengthCm),
          layingPattern: patch.layingPattern ?? base.layingPattern ?? meta.defaultPattern,
          layingRotation: patch.layingRotation ?? base.layingRotation ?? 0,
          wallColor: patch.wallColor ?? base.wallColor ?? p.renderSettings.wallColor,
          anchor: anchor ?? base.anchor,
        };
        return {
          ...p,
          roomFinishes: {
            ...currentMap,
            [roomId]: nextEntry,
          },
        };
      }, recordHistory, 'Finiture stanza');
    },

    applyFinishToAllRooms: (patch, rooms) => {
      commit((p) => {
        const currentMap = { ...(p.roomFinishes ?? {}) };
        const defaults = getDefaultRoomFinish(p.renderSettings);
        const nextRenderSettings = {
          ...p.renderSettings,
          ...(patch.floorTexture !== undefined ? { floorTexture: patch.floorTexture } : {}),
          ...(patch.floorColor !== undefined ? { floorColor: patch.floorColor } : {}),
          ...(patch.elementWidthCm !== undefined ? { floorElementWidthCm: patch.elementWidthCm } : {}),
          ...(patch.elementLengthCm !== undefined ? { floorElementLengthCm: patch.elementLengthCm } : {}),
          ...(patch.layingPattern !== undefined ? { floorLayingPattern: patch.layingPattern } : {}),
          ...(patch.layingRotation !== undefined ? { floorLayingRotation: patch.layingRotation } : {}),
          ...(patch.wallColor !== undefined ? { wallColor: patch.wallColor } : {}),
        };
        for (const r of rooms) {
          const prev = currentMap[r.id] ?? defaults;
          currentMap[r.id] = {
            ...prev,
            ...patch,
            anchor: r.anchor,
          };
        }
        return {
          ...p,
          roomFinishes: currentMap,
          renderSettings: nextRenderSettings,
        };
      }, true);
      get().showToast(
        rooms.length > 0
          ? `Finitura applicata a tutte le ${rooms.length} stanze!`
          : 'Finitura predefinita aggiornata!',
        'success'
      );
    },

    resetRoomFinish: (roomId) => {
      commit((p) => {
        const currentMap = { ...(p.roomFinishes ?? {}) };
        delete currentMap[roomId];
        return {
          ...p,
          roomFinishes: currentMap,
        };
      }, true);
    },

    // --- STEP 3: Arredamento ---
    addFurnitureFromCatalog: (item, x, y) => {
      const furn: Furniture = {
        id: generateId('furn'),
        catalogId: item.id,
        name: item.nome,
        category: item.categoria,
        geometryType: item.tipoGeometria,
        x,
        y,
        width: item.dimensioni.width / 100,
        depth: item.dimensioni.depth / 100,
        height: item.dimensioni.height / 100,
        rotation: 0,
        color: item.coloreDefault,
        material: item.materialeDefault,
        stairsFirstFlight:
          item.tipoGeometria === 'stairs_l' || item.tipoGeometria === 'stairs_u'
            ? 'left'
            : undefined,
        balconySides:
          item.tipoGeometria === 'balcony_railing' ||
          item.tipoGeometria === 'balcony_glass' ||
          item.tipoGeometria === 'balcony_wall' ||
          item.tipoGeometria === 'balcony_arches' ||
          item.tipoGeometria === 'terrace_slab'
            ? '3_sides'
            : undefined,
        balconyHasRoof: item.tipoGeometria === 'balcony_arches' ? true : undefined,
        customGlbUrl: item.glbUrl,
      };

      const added: Furniture[] = [furn];

      // Quando si aggiunge un tavolo da pranzo o da esterno, inserisci automaticamente le 4 sedie attorno
      const autoChairItem =
        item.tipoGeometria === 'garden_table'
          ? GARDEN_CHAIR_CATALOG_ITEM
          : item.tipoGeometria === 'dining_table' ||
              item.tipoGeometria === 'dining_table_round'
            ? CHAIR_CATALOG_ITEM
            : undefined;

      if (autoChairItem) {
        const cw = autoChairItem.dimensioni.width / 100;
        const cd = autoChairItem.dimensioni.depth / 100;
        const ch = autoChairItem.dimensioni.height / 100;
        const gap = 0.04; // 4 cm di luce per evitare falsi avvisi di sovrapposizione

        const chairPlacements: Array<{ cx: number; cy: number; rot: number }> =
          item.tipoGeometria === 'dining_table_round'
            ? (() => {
                const dist = Math.max(furn.width, furn.depth) / 2 + cd / 2 + gap;
                return [
                  { cx: x, cy: y - dist, rot: 0 },
                  { cx: x, cy: y + dist, rot: 180 },
                  { cx: x - dist, cy: y, rot: 270 },
                  { cx: x + dist, cy: y, rot: 90 },
                ];
              })()
            : (() => {
                const offsetX = Math.max(cw * 0.65, Math.min(0.46, furn.width * 0.26));
                const offsetY = furn.depth / 2 + cd / 2 + gap;
                return [
                  { cx: x - offsetX, cy: y - offsetY, rot: 0 },
                  { cx: x + offsetX, cy: y - offsetY, rot: 0 },
                  { cx: x - offsetX, cy: y + offsetY, rot: 180 },
                  { cx: x + offsetX, cy: y + offsetY, rot: 180 },
                ];
              })();

        for (const p of chairPlacements) {
          added.push({
            id: generateId('furn'),
            catalogId: autoChairItem.id,
            name: autoChairItem.nome,
            category: autoChairItem.categoria,
            geometryType: autoChairItem.tipoGeometria,
            x: Number(p.cx.toFixed(3)),
            y: Number(p.cy.toFixed(3)),
            width: cw,
            depth: cd,
            height: ch,
            rotation: p.rot,
            color: autoChairItem.coloreDefault,
            material: autoChairItem.materialeDefault,
            customGlbUrl: autoChairItem.glbUrl,
          });
        }
      }

      commit((p) => ({ ...p, furniture: [...p.furniture, ...added] }), true, `Aggiungi "${furn.name}"`);
      set({ selectedFurnitureIds: added.map((f) => f.id) });
      if (added.length > 1) {
        get().showToast(
          `Inserito "${furn.name}" con ${added.length - 1} sedie: trascina o ruota (R) per muoverli insieme!`,
          'success'
        );
      }
      return furn;
    },

    addFurnitureBatch: (items, roomLabel) => {
      if (items.length === 0) return;
      commit((p) => ({ ...p, furniture: [...p.furniture, ...items] }), true, 'Auto-arredamento stanza');
      set({
        selectedFurnitureIds: items.map((f) => f.id),
        autoFurnishMode: null,
        selectedWallId: null,
        selectedOpeningId: null,
      });
      get().showToast(
        `Auto-arredamento${roomLabel ? ` (${roomLabel})` : ''}: inseriti ${items.length} mobili! Puoi spostarli tutti insieme trascinandone uno, oppure cliccarli singolarmente.`,
        'success'
      );
    },

    selectAllFurniture: () => {
      const allIds = get().project.furniture.map((f) => f.id);
      set({
        selectedFurnitureIds: allIds,
        selectedWallId: null,
        selectedOpeningId: null,
      });
      if (allIds.length > 0) {
        get().showToast(
          `Selezionati tutti i ${allIds.length} mobili: trascinane uno per spostarli insieme!`,
          'info'
        );
      }
    },

    updateFurniture: (id, patch, recordHistory = true) => {
      commit(
        (p) => ({
          ...p,
          furniture: p.furniture.map((f) => (f.id === id ? { ...f, ...patch } : f)),
        }),
        recordHistory,
        'Modifica arredo'
      );
    },

    moveFurnitureBatch: (deltas, recordHistory = false) => {
      commit(
        (p) => ({
          ...p,
          furniture: p.furniture.map((f) => {
            const target = deltas[f.id];
            return target ? { ...f, x: target.x, y: target.y } : f;
          }),
        }),
        recordHistory,
        'Sposta arredi'
      );
    },

    rotateSelectedFurniture: (deltaDeg) => {
      const ids = get().selectedFurnitureIds;
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      commit((p) => {
        const selected = p.furniture.filter((f) => idSet.has(f.id));
        if (selected.length <= 1) {
          return {
            ...p,
            furniture: p.furniture.map((f) =>
              idSet.has(f.id)
                ? { ...f, rotation: (((f.rotation + deltaDeg) % 360) + 360) % 360 }
                : f
            ),
          };
        }
        // Con selezione multipla (es. tavolo + sedie) ruota il gruppo intero attorno al baricentro comune
        const cx = selected.reduce((s, f) => s + f.x, 0) / selected.length;
        const cy = selected.reduce((s, f) => s + f.y, 0) / selected.length;
        const rad = (deltaDeg * Math.PI) / 180;
        const cosA = Math.cos(rad);
        const sinA = Math.sin(rad);
        return {
          ...p,
          furniture: p.furniture.map((f) => {
            if (!idSet.has(f.id)) return f;
            const dx = f.x - cx;
            const dy = f.y - cy;
            return {
              ...f,
              x: Number((cx + dx * cosA - dy * sinA).toFixed(3)),
              y: Number((cy + dx * sinA + dy * cosA).toFixed(3)),
              rotation: (((f.rotation + deltaDeg) % 360) + 360) % 360,
            };
          }),
        };
      });
    },

    deleteSelectedFurniture: () => {
      const ids = get().selectedFurnitureIds;
      if (ids.length === 0) return;
      get().deleteFurnitureIds(ids);
    },

    deleteFurnitureIds: (ids) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      commit(
        (p) => ({
          ...p,
          furniture: p.furniture.filter((f) => !idSet.has(f.id)),
        }),
        true,
        ids.length === 1 ? 'Elimina arredo' : `Elimina ${ids.length} arredi`
      );
      set((s) => ({
        selectedFurnitureIds: s.selectedFurnitureIds.filter((id) => !idSet.has(id)),
      }));
    },

    copySelectedFurniture: () => {
      const { selectedFurnitureIds, project } = get();
      if (selectedFurnitureIds.length === 0) return;
      const idSet = new Set(selectedFurnitureIds);
      const copied = project.furniture
        .filter((f) => idSet.has(f.id))
        .map((f) => ({ ...f }));
      set({ clipboardFurniture: copied });
      get().showToast(
        copied.length === 1
          ? `Copiato "${copied[0].name}"`
          : `Copiati ${copied.length} mobili`,
        'info'
      );
    },

    pasteFurniture: () => {
      const { clipboardFurniture } = get();
      if (clipboardFurniture.length === 0) return;
      const pasted = clipboardFurniture.map((f) => ({
        ...f,
        id: generateId('furn'),
        x: f.x + 0.35,
        y: f.y + 0.35,
      }));
      commit((p) => ({ ...p, furniture: [...p.furniture, ...pasted] }), true, 'Incolla arredo');
      set({ selectedFurnitureIds: pasted.map((f) => f.id) });
      get().showToast(
        pasted.length === 1
          ? `Incollato "${pasted[0].name}"`
          : `Incollati ${pasted.length} mobili`,
        'success'
      );
    },

    selectFurniture: (selectedFurnitureIds) =>
      set({ selectedFurnitureIds, selectedWallId: null, selectedOpeningId: null }),

    toggleFurnitureSelection: (id) =>
      set((state) => {
        const exists = state.selectedFurnitureIds.includes(id);
        return {
          selectedFurnitureIds: exists
            ? state.selectedFurnitureIds.filter((x) => x !== id)
            : [...state.selectedFurnitureIds, id],
          selectedWallId: null,
          selectedOpeningId: null,
        };
      }),

    clearSelection: () =>
      set({
        selectedWallId: null,
        selectedOpeningId: null,
        selectedFurnitureIds: [],
        selectedRoomId2D: null,
      }),

    // --- STEP 4: Impostazioni 3D ---
    updateRenderSettings: (patch, recordHistory = true, label = 'Impostazioni 3D') => {
      commit(
        (p) => ({
          ...p,
          renderSettings: { ...p.renderSettings, ...patch },
        }),
        recordHistory,
        label
      );
    },

    setCameraMode: (cameraMode) =>
      get().updateRenderSettings({ cameraMode }, true, 'Vista camera 3D'),
    setLevelViewMode3D: (levelViewMode3D) =>
      get().updateRenderSettings({ levelViewMode3D }, true, 'Modalità livelli 3D'),
    setFloorTexture: (floorTexture) =>
      get().updateRenderSettings(
        {
          floorTexture,
          floorColor: DEFAULT_FLOOR_COLORS[floorTexture],
        },
        true,
        'Materiale pavimento 3D'
      ),
    setFloorColor: (floorColor) =>
      get().updateRenderSettings({ floorColor }, true, 'Colore pavimento 3D'),
    setWallColor: (wallColor) =>
      get().updateRenderSettings({ wallColor }, true, 'Colore pareti 3D'),
    setTimeOfDay: (timeOfDay, recordHistory = true) =>
      get().updateRenderSettings({ timeOfDay }, recordHistory, 'Ora del sole 3D'),

    // --- STEP 5: Impostazioni Impianti & Vernice ---
    updateMepSettings: (patch, recordHistory = true, label = 'Modifica impianti / vernice') => {
      commit(
        (p) => ({
          ...p,
          mepSettings: {
            ...(p.mepSettings ?? {}),
            ...patch,
          },
        }),
        recordHistory,
        label
      );
    },
  };
});
