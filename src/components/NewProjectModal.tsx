/**
 * Modale "Nuovo progetto":
 * - Permette di scegliere subito il nome del nuovo progetto
 * - Avvisa se il progetto corrente contiene già dati (ripristinabile con Ctrl+Z)
 */
import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, FilePlus2, X } from 'lucide-react';
import { useProjectStore } from '../store/useProjectStore';

export const NewProjectModal: React.FC = () => {
  const {
    showNewProjectModal,
    setShowNewProjectModal,
    project,
    resetProject,
  } = useProjectStore();

  const [nameDraft, setNameDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!showNewProjectModal) return;
    setNameDraft('');

    const focusTimer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 10);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowNewProjectModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [showNewProjectModal, setShowNewProjectModal]);

  if (!showNewProjectModal) return null;

  const allLevels = project.levels && project.levels.length > 0 ? project.levels : [project];
  const hasExistingContent = allLevels.some(
    (lvl) => lvl.walls.length > 0 || lvl.furniture.length > 0 || Boolean(lvl.floorplan)
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    resetProject(nameDraft.trim() || 'Nuovo Progetto');
    setShowNewProjectModal(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={() => setShowNewProjectModal(false)}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-blue-600/10 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <FilePlus2 className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white leading-tight">
                Nuovo progetto
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Assegna un nome al nuovo progetto prima di iniziare.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowNewProjectModal(false)}
            aria-label="Chiudi"
            className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="new-project-name-input"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              Nome del progetto
            </label>
            <input
              ref={inputRef}
              id="new-project-name-input"
              type="text"
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              placeholder="es. Casa Via Roma, Villa al Mare..."
              maxLength={80}
              className="w-full px-3 py-2 rounded-xl text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
            />
          </div>

          {hasExistingContent && (
            <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 p-3 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-200">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <span>
                Il progetto corrente (<strong>{project.name}</strong>) verrà sostituito da un
                progetto vuoto. Puoi comunque tornare indietro con <kbd className="font-mono font-semibold">Ctrl+Z</kbd>.
              </span>
            </div>
          )}
        </div>

        <div className="px-5 py-3 bg-slate-50 dark:bg-slate-900/80 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setShowNewProjectModal(false)}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
          >
            Annulla
          </button>
          <button
            type="submit"
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white shadow-sm flex items-center gap-1.5 cursor-pointer"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            Crea progetto
          </button>
        </div>
      </form>
    </div>
  );
};
