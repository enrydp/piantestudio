/**
 * Sezione compatta e riutilizzabile per rinominare qualsiasi stanza rilevata sul piano attivo
 * a prescindere dai mobili inseriti (utilizzabile in Step 0, Step 3 e Step 4).
 * Il nome personalizzato viene salvato su `roomFinishes[room.id].customName` con ancoraggio spaziale
 * così resta intatto anche aggiungendo o spostando arredi e viene riflesso in 2D, 3D, Sottotetto e Impianti.
 */
import React, { useMemo, useState } from 'react';
import { Check, Pencil, RotateCcw, Tag, X } from 'lucide-react';
import { useProjectStore } from '../store/useProjectStore';
import { detectRooms } from '../utils/rooms';
import { getRoomDisplayName, resolveRoomFinish } from '../utils/floorFinishes';

export const ROOM_NAME_PRESETS = [
  'Soggiorno',
  'Cucina',
  'Camera',
  'Bagno',
  'Studio',
  'Terrazzo',
  'Balcone',
  'Mansarda',
  'Ripostiglio',
  'Corridoio',
  'Ingresso',
  'Lavanderia',
  'Giardino',
];

export const RoomNamesSection: React.FC<{ defaultOpen?: boolean }> = ({
  defaultOpen = false,
}) => {
  const { project, updateRoomFinish, selectedRoomId2D, setSelectedRoomId2D } =
    useProjectStore();

  const detectedRooms = useMemo(
    () => detectRooms(project.walls, project.furniture),
    [project.walls, project.furniture]
  );

  const [expanded, setExpanded] = useState(defaultOpen);
  const [editingRoomId, setEditingRoomId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');

  if (detectedRooms.length === 0) return null;

  const startEditing = (roomId: string, currentName: string) => {
    setEditingRoomId(roomId);
    setDraftName(currentName);
    setSelectedRoomId2D(roomId);
  };

  const commitName = (roomId: string, value: string, anchor: { x: number; y: number }) => {
    updateRoomFinish(roomId, { customName: value.trim() }, anchor, true);
    setEditingRoomId(null);
  };

  return (
    <section className="space-y-2 pb-4 border-b border-slate-200 dark:border-slate-800">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center justify-between text-left cursor-pointer group"
      >
        <h3 className="font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
          <Tag className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
          Nomi stanze ({detectedRooms.length})
        </h3>
        <span className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 group-hover:underline">
          {expanded ? 'Nascondi' : 'Rinomina'}
        </span>
      </button>

      {expanded && (
        <div className="space-y-1.5">
          <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
            Puoi assegnare un nome fisso a qualsiasi stanza (es. <strong>Terrazzo</strong>, <strong>Camera</strong>, <strong>Ripostiglio</strong>) indipendentemente dai mobili inseriti.
          </p>

          <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
            {detectedRooms.map((rm) => {
              const displayName = getRoomDisplayName(
                rm,
                project.roomFinishes,
                project.renderSettings
              );
              const { finish } = resolveRoomFinish(
                rm,
                project.roomFinishes,
                project.renderSettings
              );
              const hasCustomName = Boolean(finish.customName?.trim());
              const isEditing = editingRoomId === rm.id;
              const anchor = { x: rm.bounds.centerX, y: rm.bounds.centerY };

              if (isEditing) {
                return (
                  <div
                    key={rm.id}
                    className="p-2 rounded-xl bg-indigo-50/80 dark:bg-indigo-950/40 border border-indigo-300 dark:border-indigo-700 space-y-2"
                  >
                    <div className="flex items-center gap-1">
                      <input
                        type="text"
                        value={draftName}
                        autoFocus
                        placeholder={rm.name}
                        onChange={(e) => setDraftName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            commitName(rm.id, draftName, anchor);
                          }
                          if (e.key === 'Escape') setEditingRoomId(null);
                        }}
                        className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-700 text-[11px] font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      <button
                        type="button"
                        onClick={() => commitName(rm.id, draftName, anchor)}
                        title="Conferma nome"
                        className="p-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
                      >
                        <Check className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingRoomId(null)}
                        title="Annulla"
                        className="p-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-1">
                      {ROOM_NAME_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => commitName(rm.id, preset, anchor)}
                          className="px-1.5 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 hover:text-indigo-600 text-[10px] font-medium cursor-pointer"
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              }

              return (
                <div
                  key={rm.id}
                  className={`px-2 py-1.5 rounded-lg border flex items-center justify-between gap-1.5 text-[11px] transition-colors ${
                    selectedRoomId2D === rm.id
                      ? 'bg-indigo-50/70 dark:bg-indigo-950/35 border-indigo-300 dark:border-indigo-700'
                      : 'bg-slate-50/70 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => startEditing(rm.id, displayName)}
                    className="flex-1 min-w-0 flex items-center justify-between gap-2 text-left cursor-pointer"
                    title="Clicca per rinominare questa stanza"
                  >
                    <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                      {displayName}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400 shrink-0">
                      {rm.areaSqm} m²
                    </span>
                  </button>
                  <div className="flex items-center gap-0.5 shrink-0">
                    {hasCustomName && (
                      <button
                        type="button"
                        onClick={() => updateRoomFinish(rm.id, { customName: '' }, anchor, true)}
                        title={`Ripristina nome automatico (${rm.name})`}
                        className="p-1 rounded text-slate-400 hover:text-amber-600 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => startEditing(rm.id, displayName)}
                      title="Rinomina stanza"
                      className="p-1 rounded text-slate-500 hover:text-indigo-600 hover:bg-indigo-100/60 dark:hover:bg-indigo-900/40 cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};
