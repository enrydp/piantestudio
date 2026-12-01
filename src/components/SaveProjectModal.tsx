/**
 * Modale "Salva progetto":
 * - Permette di scegliere o confermare il nome del progetto prima del salvataggio
 * - Mostra l'anteprima del nome file con data e ora locale (YYYY-MM-DD_HH-MM)
 * - Aggiorna project.name nello store e scarica il file .piantestudio.json
 */
import React, { useEffect, useRef, useState } from 'react';
import { CalendarClock, FileJson, Save, X } from 'lucide-react';
import { useProjectStore } from '../store/useProjectStore';
import { buildProjectFileName, downloadTextFile } from '../utils/projectFile';

export const SaveProjectModal: React.FC = () => {
  const {
    showSaveProjectModal,
    setShowSaveProjectModal,
    project,
    setProjectName,
    exportProjectJson,
    showToast,
  } = useProjectStore();

  const [nameDraft, setNameDraft] = useState(project.name);
  const [now, setNow] = useState<Date>(() => new Date());
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!showSaveProjectModal) return;
    setNameDraft(project.name);
    setNow(new Date());

    const focusTimer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 10);

    const clockTimer = window.setInterval(() => {
      setNow(new Date());
    }, 15000);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowSaveProjectModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.clearTimeout(focusTimer);
      window.clearInterval(clockTimer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [showSaveProjectModal, project.name, setShowSaveProjectModal]);

  if (!showSaveProjectModal) return null;

  const trimmedName = nameDraft.trim() || 'Progetto';
  const previewFileName = buildProjectFileName(trimmedName, 'piantestudio.json', undefined, now);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const finalName = nameDraft.trim() || 'Progetto';
    if (finalName !== project.name) {
      setProjectName(finalName, true);
    }
    const data = exportProjectJson();
    const fileName = buildProjectFileName(finalName, 'piantestudio.json', undefined, new Date());
    downloadTextFile(data, fileName, 'application/json');
    setShowSaveProjectModal(false);
    showToast(`Progetto salvato: ${fileName}`, 'success');
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={() => setShowSaveProjectModal(false)}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-emerald-600/10 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <Save className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white leading-tight">
                Salva progetto
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Scegli il nome del progetto: data e ora vengono aggiunte in automatico.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowSaveProjectModal(false)}
            aria-label="Chiudi"
            className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="save-project-name-input"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              Nome del progetto
            </label>
            <input
              ref={inputRef}
              id="save-project-name-input"
              type="text"
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              placeholder="es. Casa Via Roma, Appartamento Mare..."
              maxLength={80}
              className="w-full px-3 py-2 rounded-xl text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
            />
          </div>

          <div className="rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 p-3 space-y-1.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              <CalendarClock className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span>File che verrà salvato (nome + data e ora)</span>
            </div>
            <div className="flex items-center gap-2 text-xs font-mono text-slate-800 dark:text-slate-200 break-all bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5">
              <FileJson className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>{previewFileName}</span>
            </div>
          </div>
        </div>

        <div className="px-5 py-3 bg-slate-50 dark:bg-slate-900/80 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setShowSaveProjectModal(false)}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
          >
            Annulla
          </button>
          <button
            type="submit"
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm flex items-center gap-1.5 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            Salva progetto (.json)
          </button>
        </div>
      </form>
    </div>
  );
};
