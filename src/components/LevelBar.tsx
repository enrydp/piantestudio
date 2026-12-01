/**
 * Barra compatta multi-piano (Livelli) posizionata sotto l'HeaderWizard:
 * - Permette di navigare tra i piani (Seminterrato, Piano Terra, Piano Primo, ...)
 * - Consente di aggiungere piani sopra/sotto, rinominare, eliminare e copiare muri dal piano adiacente
 * - Controlla la traccia "Ghost" (carta lucida 2D) in Step 0-2 e la modalità vista livelli 3D in Step 3
 */
import React, { useMemo, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  Copy,
  Eye,
  EyeOff,
  Home,
  Layers,
  Pencil,
  Trash2,
} from 'lucide-react';
import { useProjectStore } from '../store/useProjectStore';
import type { LevelViewMode3D, RoofViewMode3D } from '../types/project';
import { getOrderedLevelsWithElevation } from '../utils/levels';

export const LevelBar: React.FC = () => {
  const {
    step,
    project,
    showGhostLevel,
    setShowGhostLevel,
    setActiveLevel,
    addLevel,
    renameLevel,
    copyWallsFromReferenceLevel,
    deleteLevel,
    setLevelViewMode3D,
    setRoofViewMode3D,
  } = useProjectStore();

  const orderedLevels = useMemo(
    () => getOrderedLevelsWithElevation(project),
    [project]
  );

  const activeLevel =
    orderedLevels.find((l) => l.id === project.activeLevelId) ?? orderedLevels[0];

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');

  const levelViewMode: LevelViewMode3D = project.renderSettings.levelViewMode3D ?? 'all';
  const roofViewMode: RoofViewMode3D = project.renderSettings.roofViewMode3D ?? 'auto';
  const hasAnyRoof = orderedLevels.some((l) => l.roof?.enabled);

  const commitRename = () => {
    if (editingId && draftName.trim()) {
      renameLevel(editingId, draftName.trim());
    }
    setEditingId(null);
  };

  return (
    <div className="h-10 shrink-0 border-b border-slate-200 dark:border-slate-800 bg-slate-50/95 dark:bg-slate-900/95 px-3 flex items-center justify-between gap-2 overflow-x-auto select-none z-20">
      {/* Sinistra: Elenco livelli + pulsanti aggiunta piano */}
      <div className="flex items-center gap-1.5 min-w-0">
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 flex items-center gap-1 shrink-0 mr-0.5">
          <Layers className="w-3.5 h-3.5 text-indigo-500" />
          <span className="hidden sm:inline">Livelli</span>
        </span>

        {/* Tab dei piani */}
        <div className="flex items-center gap-1">
          {orderedLevels.map((lvl) => {
            const isActive = lvl.id === activeLevel?.id;
            const isEditing = editingId === lvl.id;

            return (
              <div
                key={lvl.id}
                className={`inline-flex items-center rounded-lg border text-[11px] transition-all ${
                  isActive
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                }`}
              >
                {isEditing ? (
                  <div className="flex items-center gap-1 px-1.5 py-0.5">
                    <input
                      type="text"
                      value={draftName}
                      autoFocus
                      onChange={(e) => setDraftName(e.target.value)}
                      onBlur={commitRename}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitRename();
                        if (e.key === 'Escape') setEditingId(null);
                      }}
                      className="w-28 px-1 py-0.5 text-[11px] rounded bg-white text-slate-900 focus:outline-none"
                    />
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={commitRename}
                      className="p-0.5 text-white hover:bg-white/20 rounded cursor-pointer"
                    >
                      <Check className="w-3 h-3" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setActiveLevel(lvl.id)}
                    onDoubleClick={() => {
                      setEditingId(lvl.id);
                      setDraftName(lvl.name);
                    }}
                    title={`${lvl.name} — Quota ${lvl.elevationY >= 0 ? '+' : ''}${lvl.elevationY.toFixed(2)} m • ${lvl.walls.filter((w) => !w.demolished).length} muri (doppio click per rinominare)`}
                    className="px-2 py-1 flex items-center gap-1.5 font-medium whitespace-nowrap cursor-pointer"
                  >
                    <span
                      className={`text-[9px] font-mono font-bold px-1 rounded ${
                        isActive
                          ? 'bg-white/20 text-white'
                          : 'bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-300'
                      }`}
                    >
                      {lvl.shortCode}
                    </span>
                    <span>{lvl.name}</span>
                  </button>
                )}

                {isActive && !isEditing && (
                  <div className="flex items-center pr-1 gap-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(lvl.id);
                        setDraftName(lvl.name);
                      }}
                      title="Rinomina piano"
                      className="p-0.5 rounded hover:bg-white/20 cursor-pointer"
                    >
                      <Pencil className="w-2.5 h-2.5" />
                    </button>
                    {orderedLevels.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          if (
                            lvl.walls.length === 0 ||
                            window.confirm(
                              `Eliminare "${lvl.name}" dal progetto? (Puoi annullare con Ctrl+Z)`
                            )
                          ) {
                            deleteLevel(lvl.id);
                          }
                        }}
                        title="Elimina questo piano"
                        className="p-0.5 rounded hover:bg-red-500/80 cursor-pointer"
                      >
                        <Trash2 className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Aggiungi piano sopra / sottotetto / seminterrato */}
        <button
          type="button"
          onClick={() => addLevel('above', false)}
          title="Aggiungi un nuovo piano superiore (es. Piano Primo)"
          className="px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-dashed border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap cursor-pointer"
        >
          <ArrowUpFromLine className="w-3 h-3" />
          + Piano sopra
        </button>

        <button
          type="button"
          onClick={() => addLevel('attic', true)}
          title="Aggiungi un Sottotetto / Mansarda con tetto a falde, quote altezze abitabilità e lucernari Velux (copia automaticamente i muri dal piano sottostante)"
          className="px-2 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-dashed border-amber-400 dark:border-amber-700 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/70 text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap cursor-pointer"
        >
          <Home className="w-3 h-3" />
          + Sottotetto
        </button>

        <button
          type="button"
          onClick={() => addLevel('below', false)}
          title="Aggiungi un piano inferiore (es. Seminterrato / Taverna)"
          className="px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-dashed border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 text-[11px] font-medium flex items-center gap-1 whitespace-nowrap cursor-pointer"
        >
          <ArrowDownToLine className="w-3 h-3" />
          <span className="hidden md:inline">+ Seminterrato</span>
        </button>
      </div>

      {/* Destra: Controlli contestuali multi-piano */}
      <div className="flex items-center gap-2 shrink-0 text-[11px]">
        {activeLevel && orderedLevels.length > 1 && (
          <span className="hidden lg:inline font-mono text-[10px] text-slate-500 dark:text-slate-400">
            Quota {activeLevel.elevationY >= 0 ? '+' : ''}
            {activeLevel.elevationY.toFixed(2)} m
          </span>
        )}

        {/* Controlli 2D (Step 0, 1, 2, 3) */}
        {step < 4 && orderedLevels.length > 1 && (
          <>
            <button
              type="button"
              onClick={() => setShowGhostLevel(!showGhostLevel)}
              title="Mostra/nascondi in trasparenza muri, scale e sanitari del piano adiacente per allineare perfettamente i livelli"
              className={`px-2 py-1 rounded-lg border font-medium flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors ${
                showGhostLevel
                  ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300'
                  : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500'
              }`}
            >
              {showGhostLevel ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
              <span>Ghost piano</span>
            </button>
            <button
              type="button"
              onClick={copyWallsFromReferenceLevel}
              title="Copia i muri dal piano adiacente mantenendo l'allineamento esatto"
              className="px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-indigo-400 font-medium flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Copy className="w-3 h-3 text-indigo-500" />
              <span className="hidden sm:inline">Copia muri</span>
            </button>
          </>
        )}

        {/* Controllo rapido visibilità Tetto 3D in Step 4 */}
        {step === 4 && hasAnyRoof && (
          <div className="inline-flex items-center p-0.5 rounded-lg bg-amber-100/80 dark:bg-amber-950/50 border border-amber-300/70 dark:border-amber-800">
            <span className="px-1.5 text-[9px] font-bold uppercase text-amber-700 dark:text-amber-300 flex items-center gap-0.5">
              <Home className="w-2.5 h-2.5" />
              Tetto
            </span>
            {(
              [
                { id: 'auto', label: 'Auto' },
                { id: 'solid', label: 'Chiuso' },
                { id: 'translucent', label: 'Trasluc.' },
                { id: 'hidden', label: 'Off' },
              ] as { id: RoofViewMode3D; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRoofViewMode3D(opt.id)}
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  roofViewMode === opt.id
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'text-amber-800 dark:text-amber-200 hover:bg-amber-200/60 dark:hover:bg-amber-900/50'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

        {/* Controlli 3D (Step 4) */}
        {step === 4 && orderedLevels.length > 1 && (
          <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800 border border-slate-300/60 dark:border-slate-700">
            {(
              [
                { id: 'all', label: 'Tutti i piani' },
                { id: 'active', label: `Solo ${activeLevel?.shortCode ?? 'attivo'}` },
                { id: 'exploded', label: 'Esplosa' },
              ] as { id: LevelViewMode3D; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLevelViewMode3D(opt.id)}
                className={`px-2 py-0.5 rounded-md text-[10px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  levelViewMode === opt.id
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

        {/* Badge informativo in Step 5 */}
        {step === 5 && orderedLevels.length > 1 && (
          <span className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 text-[10px] font-semibold whitespace-nowrap">
            Edificio {orderedLevels.length} piani • Piantina su {activeLevel?.name}
          </span>
        )}
      </div>
    </div>
  );
};
