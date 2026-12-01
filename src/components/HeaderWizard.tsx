/**
 * Barra superiore del wizard PianteStudio:
 * - Logo e nome progetto editabile
 * - Navigazione libera tra i 4 step (senza perdita di dati)
 * - Undo/Redo, Import/Export JSON, Nuovo progetto, Scorciatoie, Tema chiaro/scuro
 */
import React, { useRef } from 'react';
import {
  Calculator,
  Compass,
  DoorOpen,
  FilePlus2,
  HelpCircle,
  Home,
  Moon,
  Palette,
  Pencil,
  Redo2,
  Save,
  Sofa,
  Sun,
  Undo2,
  Upload,
  Box,
} from 'lucide-react';
import { useProjectStore } from '../store/useProjectStore';
import type { WizardStep } from '../types/project';

const STEPS: { id: WizardStep; title: string; subtitle: string; icon: React.ReactNode }[] = [
  {
    id: 0,
    title: '0. Piantina e Muri',
    subtitle: 'Carica, calibra e traccia',
    icon: <Compass className="w-4 h-4" />,
  },
  {
    id: 1,
    title: '1. Aperture',
    subtitle: 'Porte, finestre, archi',
    icon: <DoorOpen className="w-4 h-4" />,
  },
  {
    id: 2,
    title: '2. Colori e Pavimenti',
    subtitle: 'Pavimenti, posa e muri',
    icon: <Palette className="w-4 h-4" />,
  },
  {
    id: 3,
    title: '3. Arredamento',
    subtitle: 'Catalogo e layout',
    icon: <Sofa className="w-4 h-4" />,
  },
  {
    id: 4,
    title: '4. Rendering 3D',
    subtitle: 'Esplora ed esporta',
    icon: <Box className="w-4 h-4" />,
  },
  {
    id: 5,
    title: '5. Impianti & Vernice',
    subtitle: 'Cavi, tubi e pittura',
    icon: <Calculator className="w-4 h-4" />,
  },
];

export const HeaderWizard: React.FC = () => {
  const {
    step,
    setStep,
    project,
    setProjectName,
    pushHistorySnapshot,
    past,
    future,
    undo,
    redo,
    theme,
    toggleTheme,
    importProjectJson,
    setShowSaveProjectModal,
    setShowNewProjectModal,
    setShowShortcutsModal,
  } = useProjectStore();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const nameEditCapturedRef = useRef(false);
  const lastUndoLabel = past.length > 0 ? past[past.length - 1].label : null;
  const nextRedoLabel = future.length > 0 ? future[0].label : null;

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      importProjectJson(String(reader.result));
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <header className="h-14 shrink-0 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 flex items-center justify-between gap-2 z-30 select-none">
      {/* Brand + nome progetto */}
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-sm shrink-0">
          <Home className="w-4 h-4" />
        </div>
        <div className="flex flex-col min-w-0">
          <span className="text-xs font-bold tracking-tight text-slate-900 dark:text-slate-100 leading-none">
            PianteStudio
          </span>
          <label
            className="group/name flex items-center gap-1 mt-0.5 px-1.5 py-0.5 -ml-1.5 rounded-md border border-transparent hover:border-slate-200 dark:hover:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/70 focus-within:border-blue-500 focus-within:bg-white dark:focus-within:bg-slate-950 transition-colors cursor-text max-w-[165px]"
            title="Clicca per scegliere o modificare il nome del progetto"
          >
            <input
              type="text"
              value={project.name}
              onFocus={() => {
                nameEditCapturedRef.current = false;
              }}
              onChange={(e) => {
                if (!nameEditCapturedRef.current) {
                  pushHistorySnapshot('Rinomina progetto');
                  nameEditCapturedRef.current = true;
                }
                setProjectName(e.target.value, false);
              }}
              onBlur={() => {
                nameEditCapturedRef.current = false;
              }}
              placeholder="Nome progetto..."
              maxLength={80}
              aria-label="Nome progetto"
              className="text-[11px] font-medium text-slate-700 dark:text-slate-200 placeholder:text-slate-400 bg-transparent border-0 focus:outline-none truncate w-full min-w-[75px]"
            />
            <Pencil className="w-2.5 h-2.5 text-slate-400 group-hover/name:text-blue-500 shrink-0" />
          </label>
        </div>
      </div>

      {/* Barra di avanzamento Wizard a 4 Step */}
      <nav aria-label="Fasi del progetto" className="flex items-center gap-1 overflow-x-auto py-1">
        {STEPS.map((s, idx) => {
          const isActive = step === s.id;
          const allLevels = project.levels && project.levels.length > 0 ? project.levels : [project];
          const isDone =
            (s.id === 0 && allLevels.some((l) => l.walls.length > 0)) ||
            (s.id === 1 && allLevels.some((l) => l.openings.length > 0)) ||
            (s.id === 2 &&
              allLevels.some((l) => Object.keys(l.roomFinishes ?? {}).length > 0)) ||
            (s.id === 3 && allLevels.some((l) => l.furniture.length > 0));

          return (
            <React.Fragment key={s.id}>
              <button
                type="button"
                onClick={() => setStep(s.id)}
                title={`${s.title} — ${s.subtitle}`}
                className={`group flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all whitespace-nowrap cursor-pointer ${
                  isActive
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span
                  className={`flex items-center justify-center ${
                    isActive
                      ? 'text-white'
                      : isDone
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {s.icon}
                </span>
                <span>{s.title}</span>
                {isDone && !isActive && (
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                )}
              </button>
              {idx < STEPS.length - 1 && (
                <div className="hidden lg:block w-4 h-px bg-slate-200 dark:bg-slate-700 shrink-0" />
              )}
            </React.Fragment>
          );
        })}
      </nav>

      {/* Azioni globali */}
      <div className="flex items-center gap-1 shrink-0">
        <div className="flex items-center border-r border-slate-200 dark:border-slate-800 pr-1.5 mr-0.5 gap-1">
          <button
            type="button"
            onClick={undo}
            disabled={past.length === 0}
            title={
              lastUndoLabel
                ? `Annulla: ${lastUndoLabel} (Ctrl+Z)`
                : 'Nessuna azione da annullare (Ctrl+Z)'
            }
            aria-label="Annulla ultima azione"
            className="flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100/80 dark:bg-slate-800/80 hover:bg-blue-50 dark:hover:bg-blue-950/60 hover:text-blue-700 dark:hover:text-blue-300 border border-slate-200/80 dark:border-slate-700/80 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden md:inline">Annulla</span>
            {past.length > 0 && (
              <span className="hidden xl:inline text-[10px] font-mono px-1 rounded bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                {past.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={future.length === 0}
            title={
              nextRedoLabel
                ? `Ripeti: ${nextRedoLabel} (Ctrl+Y / Ctrl+Shift+Z)`
                : 'Nessuna azione da ripetere (Ctrl+Y)'
            }
            aria-label="Ripeti azione"
            className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          >
            <Redo2 className="w-4 h-4" />
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          onChange={handleImportFile}
          className="hidden"
        />

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          title="Importa progetto JSON"
          aria-label="Importa JSON"
          className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
        >
          <Upload className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => setShowSaveProjectModal(true)}
          title="Salva progetto JSON con nome, data e ora (Ctrl+S)"
          aria-label="Salva progetto"
          className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
        >
          <Save className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => setShowNewProjectModal(true)}
          title="Nuovo progetto"
          aria-label="Nuovo progetto"
          className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
        >
          <FilePlus2 className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => setShowShortcutsModal(true)}
          title="Scorciatoie da tastiera (?)"
          aria-label="Scorciatoie da tastiera"
          className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
        >
          <HelpCircle className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={toggleTheme}
          title={theme === 'light' ? 'Attiva tema scuro' : 'Attiva tema chiaro'}
          aria-label="Cambia tema"
          className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
        >
          {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
        </button>
      </div>
    </header>
  );
};
