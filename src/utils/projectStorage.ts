/**
 * Sistema di persistenza locale affidabile a doppio livello per PianteStudio:
 * 1) IndexedDB (primario, centinaia di MB): salva SEMPRE il progetto completo con tutte le piantine
 *    ad alta risoluzione, tutti i piani, i sottotetti, i lucernari e le impostazioni impianti.
 * 2) localStorage (mirror sincrono rapido): deduplica la piantina del piano attivo (dimezzando lo spazio)
 *    e, in caso di superamento della quota di 5 MB, rimuove prima la vecchia chiave così un progetto
 *    precedente NON può mai "risorgere" al riavvio al posto di un backup caricato e modificato.
 * 3) Flush garantito su chiusura scheda / ricarica (beforeunload, pagehide, visibilitychange).
 */
import type { ProjectData } from '../types/project';

export const STORAGE_KEY = 'piantestudio_project_v1';
const META_KEY = 'piantestudio_project_meta_v1';
const IDB_NAME = 'piantestudio_storage_v1';
const IDB_STORE = 'state';
const IDB_RECORD_KEY = 'current_project';

interface StoredRecord {
  project: ProjectData;
  savedAt: number;
}

interface StoredMeta {
  savedAt: number;
  projectName: string;
  strippedFloorplans?: boolean;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;
let persistTimer: number | null = null;
let pendingProject: ProjectData | null = null;
let pendingSavedAt = 0;
let lastWrittenSavedAt = 0;
let lifecycleListenersBound = false;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  return dbPromise;
}

async function writeToIndexedDb(project: ProjectData, savedAt: number): Promise<boolean> {
  const db = await openDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put({ project, savedAt } satisfies StoredRecord, IDB_RECORD_KEY);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

/**
 * Riduce lo spazio in localStorage eliminando la duplicazione della piantina tra
 * `project.floorplan` e `project.levels[active].floorplan` (in lettura viene riallineata).
 */
function deduplicateForLocalStorage(project: ProjectData): ProjectData {
  if (!Array.isArray(project.levels) || project.levels.length === 0) {
    return project;
  }
  return {
    ...project,
    // I dati completi del piano attivo sono già dentro `levels`
    floorplan: null,
  };
}

function writeToLocalStorage(project: ProjectData, savedAt: number): void {
  const writeMeta = (strippedFloorplans: boolean) => {
    try {
      const meta: StoredMeta = {
        savedAt,
        projectName: project.name,
        strippedFloorplans,
      };
      localStorage.setItem(META_KEY, JSON.stringify(meta));
    } catch {
      // ignore
    }
  };

  try {
    const compact = deduplicateForLocalStorage(project);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(compact));
    writeMeta(false);
    return;
  } catch {
    // Quota localStorage (~5 MB) superata: rimuovi PRIMA la vecchia copia per evitare che un progetto
    // precedente sopravviva come zombie al riavvio!
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }

  // Fallback leggero in localStorage (senza dataUrl immagini): la copia completa resta in IndexedDB
  try {
    const slim: ProjectData = {
      ...project,
      floorplan: null,
      levels: project.levels?.map((l) => ({ ...l, floorplan: null })),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(slim));
    writeMeta(true);
  } catch {
    // Anche il fallback non entra in localStorage: lascia comunque aggiornato il timestamp meta
    // così all'avvio IndexedDB prevale sempre sulla copia mancante/obsoleta.
    writeMeta(true);
  }
}

function executeWriteNow(project: ProjectData, savedAt: number): void {
  if (savedAt < lastWrittenSavedAt) return;
  lastWrittenSavedAt = savedAt;
  writeToLocalStorage(project, savedAt);
  void writeToIndexedDb(project, savedAt);
}

/** Forza subito il salvataggio di eventuali modifiche in coda (chiamato anche su chiusura/reload pagina) */
export function flushPendingProjectSave(): void {
  if (persistTimer !== null) {
    window.clearTimeout(persistTimer);
    persistTimer = null;
  }
  if (pendingProject) {
    const proj = pendingProject;
    const ts = pendingSavedAt || Date.now();
    pendingProject = null;
    pendingSavedAt = 0;
    executeWriteNow(proj, ts);
  }
}

function ensureLifecycleListeners(): void {
  if (lifecycleListenersBound || typeof window === 'undefined') return;
  lifecycleListenersBound = true;
  window.addEventListener('beforeunload', flushPendingProjectSave);
  window.addEventListener('pagehide', flushPendingProjectSave);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flushPendingProjectSave();
    }
  });
}

/**
 * Salva il progetto in IndexedDB + localStorage.
 * Usare `immediate = true` per operazioni discrete/importanti (import JSON, cambio piano, undo/redo, nuovo progetto).
 */
export function persistProjectToStorage(project: ProjectData, immediate = false): void {
  ensureLifecycleListeners();
  const savedAt = Math.max(Date.now(), lastWrittenSavedAt + 1);
  pendingProject = project;
  pendingSavedAt = savedAt;

  if (persistTimer !== null) {
    window.clearTimeout(persistTimer);
    persistTimer = null;
  }

  if (immediate) {
    pendingProject = null;
    pendingSavedAt = 0;
    executeWriteNow(project, savedAt);
    return;
  }

  persistTimer = window.setTimeout(() => {
    persistTimer = null;
    if (pendingProject) {
      const proj = pendingProject;
      const ts = pendingSavedAt;
      pendingProject = null;
      pendingSavedAt = 0;
      executeWriteNow(proj, ts);
    }
  }, 180);
}

/** Legge in modo sincrono lo stato iniziale da localStorage + i relativi metadati di salvataggio */
export function readInitialProjectFromLocalStorage(): {
  rawProject: Partial<ProjectData> | null;
  savedAt: number;
  strippedFloorplans: boolean;
} {
  try {
    let savedAt = 0;
    let strippedFloorplans = false;
    const rawMeta = localStorage.getItem(META_KEY);
    if (rawMeta) {
      const meta = JSON.parse(rawMeta) as Partial<StoredMeta>;
      if (typeof meta.savedAt === 'number') savedAt = meta.savedAt;
      strippedFloorplans = Boolean(meta.strippedFloorplans);
    }
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { rawProject: null, savedAt, strippedFloorplans };
    }
    const parsed = JSON.parse(raw) as Partial<ProjectData>;
    return { rawProject: parsed, savedAt, strippedFloorplans };
  } catch {
    return { rawProject: null, savedAt: 0, strippedFloorplans: false };
  }
}

/** Legge la copia completa (con tutte le piantine) salvata in IndexedDB */
export async function readProjectFromIndexedDb(): Promise<StoredRecord | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(IDB_RECORD_KEY);
      req.onsuccess = () => {
        const res = req.result as StoredRecord | undefined;
        if (res && res.project && typeof res.savedAt === 'number') {
          resolve(res);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}
