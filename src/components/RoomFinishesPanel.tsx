/**
 * Pannello proprietà per lo Step 2 "Colori e Pavimenti":
 * Permette di selezionare ogni stanza rilevata (o cliccarla in pianta) e configurare:
 * - Nome stanza personalizzato
 * - Tipo di pavimento (Parquet, Piastrelle/Grès, Marmo, Cotto, Microcemento, Prato)
 * - Colore pavimento (preset + color picker personalizzato)
 * - Misure degli elementi in cm (formati rapidi + Larghezza × Lunghezza personalizzate)
 * - Tipo di posa (Dritta, Sfalsata 50%, Sfalsata 1/3, Diagonale 45°, Spina italiana, Spina ungherese) + Orientamento 0°/90°
 * - Colore dei muri della stanza (preset + color picker personalizzato)
 * - Applicazione rapida a tutte le stanze
 */
import React, { useEffect, useMemo, useRef } from 'react';
import {
  Check,
  CopyCheck,
  Grid2x2,
  PaintBucket,
  Palette,
  RotateCcw,
  RotateCw,
  Ruler,
  Sparkles,
} from 'lucide-react';
import { useProjectStore } from '../store/useProjectStore';
import type { FloorLayingPattern, FloorTextureType, RoomFinish } from '../types/project';
import { detectRooms } from '../utils/rooms';
import {
  FLOOR_TYPES,
  FLOOR_TYPE_MAP,
  LAYING_PATTERNS,
  WALL_COLOR_PRESETS,
  getRoomDisplayName,
  resolveRoomFinish,
} from '../utils/floorFinishes';
import { getFloor2DPatternSpec } from '../utils/proceduralTextures';
import { CmNumberInput } from './CmNumberInput';
import { ROOM_NAME_PRESETS } from './RoomNamesSection';

/** Mini icona SVG schematica per ogni tipo di posa */
const LayingPatternIcon: React.FC<{ pattern: FloorLayingPattern; active: boolean }> = ({
  pattern,
  active,
}) => {
  const stroke = active ? '#ffffff' : 'currentColor';
  switch (pattern) {
    case 'dritta':
      return (
        <svg viewBox="0 0 28 20" className="w-7 h-5 shrink-0" fill="none" stroke={stroke} strokeWidth="1.2">
          <rect x="1" y="1" width="26" height="18" rx="1.5" />
          <line x1="9.6" y1="1" x2="9.6" y2="19" />
          <line x1="18.3" y1="1" x2="18.3" y2="19" />
          <line x1="1" y1="7" x2="27" y2="7" />
          <line x1="1" y1="13" x2="27" y2="13" />
        </svg>
      );
    case 'sfalsata_50':
      return (
        <svg viewBox="0 0 28 20" className="w-7 h-5 shrink-0" fill="none" stroke={stroke} strokeWidth="1.2">
          <rect x="1" y="1" width="26" height="18" rx="1.5" />
          <line x1="1" y1="7" x2="27" y2="7" />
          <line x1="1" y1="13" x2="27" y2="13" />
          <line x1="10" y1="1" x2="10" y2="7" />
          <line x1="20" y1="1" x2="20" y2="7" />
          <line x1="5" y1="7" x2="5" y2="13" />
          <line x1="15" y1="7" x2="15" y2="13" />
          <line x1="25" y1="7" x2="25" y2="13" />
          <line x1="10" y1="13" x2="10" y2="19" />
          <line x1="20" y1="13" x2="20" y2="19" />
        </svg>
      );
    case 'sfalsata_33':
      return (
        <svg viewBox="0 0 28 20" className="w-7 h-5 shrink-0" fill="none" stroke={stroke} strokeWidth="1.2">
          <rect x="1" y="1" width="26" height="18" rx="1.5" />
          <line x1="1" y1="7" x2="27" y2="7" />
          <line x1="1" y1="13" x2="27" y2="13" />
          <line x1="13" y1="1" x2="13" y2="7" />
          <line x1="18" y1="7" x2="18" y2="13" />
          <line x1="6" y1="7" x2="6" y2="13" />
          <line x1="10" y1="13" x2="10" y2="19" />
          <line x1="22" y1="13" x2="22" y2="19" />
        </svg>
      );
    case 'diagonale':
      return (
        <svg viewBox="0 0 28 20" className="w-7 h-5 shrink-0" fill="none" stroke={stroke} strokeWidth="1.2">
          <rect x="1" y="1" width="26" height="18" rx="1.5" />
          <line x1="1" y1="10" x2="10" y2="1" />
          <line x1="1" y1="19" x2="19" y2="1" />
          <line x1="10" y1="19" x2="27" y2="2" />
          <line x1="19" y1="19" x2="27" y2="11" />
          <line x1="1" y1="10" x2="10" y2="19" />
          <line x1="1" y1="1" x2="19" y2="19" />
          <line x1="10" y1="1" x2="27" y2="18" />
          <line x1="19" y1="1" x2="27" y2="9" />
        </svg>
      );
    case 'spina_italiana':
      return (
        <svg viewBox="0 0 28 20" className="w-7 h-5 shrink-0" fill="none" stroke={stroke} strokeWidth="1.2">
          <rect x="1" y="1" width="26" height="18" rx="1.5" />
          <polyline points="2,14 8,8 14,14 20,8 26,14" />
          <polyline points="2,9 8,3 14,9 20,3 26,9" />
          <polyline points="2,19 8,13 14,19 20,13 26,19" />
          <line x1="8" y1="3" x2="8" y2="19" strokeOpacity="0.65" />
          <line x1="14" y1="1" x2="14" y2="19" strokeOpacity="0.65" />
          <line x1="20" y1="3" x2="20" y2="19" strokeOpacity="0.65" />
        </svg>
      );
    case 'spina_ungherese':
      return (
        <svg viewBox="0 0 28 20" className="w-7 h-5 shrink-0" fill="none" stroke={stroke} strokeWidth="1.2">
          <rect x="1" y="1" width="26" height="18" rx="1.5" />
          <line x1="14" y1="1" x2="14" y2="19" />
          <polyline points="1,10 14,4 27,10" />
          <polyline points="1,15 14,9 27,15" />
          <polyline points="1,20 14,14 27,20" />
          <polyline points="1,5 14,-1 27,5" />
        </svg>
      );
  }
};

/** Anteprima dal vivo del pavimento selezionato + cornice colore muro */
const LiveFloorSwatch: React.FC<{ finish: RoomFinish }> = ({ finish }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const ctx = el.getContext('2d');
    if (!ctx) return;

    const w = el.width;
    const h = el.height;
    ctx.clearRect(0, 0, w, h);

    const spec = getFloor2DPatternSpec(finish);
    const pattern = ctx.createPattern(spec.canvas, 'repeat');
    if (pattern) {
      // Scala l'anteprima così da mostrare circa 2.6 metri di pavimento reali
      const pxPerMeter = w / 2.6;
      const mat = new DOMMatrix()
        .translate(w / 2, h / 2)
        .rotate((spec.rotationRad * 180) / Math.PI)
        .scale(
          (spec.tileWorldW * pxPerMeter) / spec.canvas.width,
          (spec.tileWorldH * pxPerMeter) / spec.canvas.height
        );
      pattern.setTransform(mat);
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, w, h);
    }
  }, [
    finish.floorTexture,
    finish.floorColor,
    finish.elementWidthCm,
    finish.elementLengthCm,
    finish.layingPattern,
    finish.layingRotation,
  ]);

  return (
    <div
      className="relative rounded-xl overflow-hidden border-4 shadow-inner"
      style={{ borderColor: finish.wallColor }}
      title="Anteprima pavimento (interno) e colore muri (bordo)"
    >
      <canvas ref={canvasRef} width={260} height={84} className="w-full h-[76px] block" />
      <div className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-slate-900/70 text-white text-[9px] font-mono backdrop-blur-xs">
        {finish.floorTexture === 'prato'
          ? 'Prato'
          : `${finish.elementWidthCm}×${finish.elementLengthCm} cm`}
      </div>
      <div className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-white/85 dark:bg-slate-900/80 text-slate-800 dark:text-slate-100 text-[9px] font-semibold flex items-center gap-1 shadow-xs">
        <span
          className="w-2.5 h-2.5 rounded-full border border-black/20 inline-block"
          style={{ backgroundColor: finish.wallColor }}
        />
        Muro
      </div>
    </div>
  );
};

export const RoomFinishesPanel: React.FC = () => {
  const {
    project,
    selectedRoomId2D,
    setSelectedRoomId2D,
    updateRoomFinish,
    applyFinishToAllRooms,
    resetRoomFinish,
    pushHistorySnapshot,
    setStep,
  } = useProjectStore();

  const roomNameEditCapturedRef = useRef(false);

  const detectedRooms = useMemo(
    () => detectRooms(project.walls, project.furniture),
    [project.walls, project.furniture]
  );

  // Seleziona automaticamente la prima stanza se nessuna è selezionata o non esiste più
  const activeRoom = useMemo(() => {
    if (detectedRooms.length === 0) return null;
    return detectedRooms.find((r) => r.id === selectedRoomId2D) ?? detectedRooms[0];
  }, [detectedRooms, selectedRoomId2D]);

  useEffect(() => {
    if (activeRoom && selectedRoomId2D !== activeRoom.id) {
      setSelectedRoomId2D(activeRoom.id);
    }
  }, [activeRoom, selectedRoomId2D, setSelectedRoomId2D]);

  if (detectedRooms.length === 0) {
    return (
      <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-2.5 text-center">
        <Palette className="w-7 h-7 text-amber-500 mx-auto" />
        <div className="font-semibold text-slate-800 dark:text-slate-100">
          Nessuna stanza rilevata
        </div>
        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
          Traccia prima i muri delle stanze nello <strong>Step 0</strong> per poter scegliere pavimenti, formati, pose e colori dei muri per ciascun ambiente.
        </p>
        <button
          type="button"
          onClick={() => setStep(0)}
          className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold cursor-pointer"
        >
          Vai a Piantina e Muri
        </button>
      </div>
    );
  }

  const roomAnchor = activeRoom
    ? { x: activeRoom.bounds.centerX, y: activeRoom.bounds.centerY }
    : undefined;

  const { finish, isCustom } = activeRoom
    ? resolveRoomFinish(activeRoom, project.roomFinishes, project.renderSettings)
    : {
        finish: resolveRoomFinish(
          { id: 'room_1', containsPoint: () => false },
          project.roomFinishes,
          project.renderSettings
        ).finish,
        isCustom: false,
      };

  const floorMeta = FLOOR_TYPE_MAP[finish.floorTexture] ?? FLOOR_TYPE_MAP.parquet;

  const patchRoom = (patch: Partial<RoomFinish>, recordHistory = true) => {
    if (!activeRoom) return;
    updateRoomFinish(activeRoom.id, patch, roomAnchor, recordHistory);
  };

  const handleSelectFloorType = (nextType: FloorTextureType) => {
    const meta = FLOOR_TYPE_MAP[nextType];
    patchRoom({
      floorTexture: nextType,
      floorColor: meta.defaultColor,
      elementWidthCm: meta.defaultWidthCm,
      elementLengthCm: meta.defaultLengthCm,
      layingPattern: meta.defaultPattern,
    });
  };

  const allRoomTargets = detectedRooms.map((r) => ({
    id: r.id,
    anchor: { x: r.bounds.centerX, y: r.bounds.centerY },
  }));

  return (
    <div className="space-y-4">
      {/* 1. SELETTORE STANZE */}
      <section className="space-y-2 pb-3.5 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
            <Grid2x2 className="w-3.5 h-3.5 text-blue-600" />
            1. Seleziona stanza
          </h3>
          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500">
            {detectedRooms.length} {detectedRooms.length === 1 ? 'stanza' : 'stanze'}
          </span>
        </div>
        <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
          Clicca una stanza qui sotto oppure direttamente sulla piantina per personalizzarla.
        </p>

        <div className="grid grid-cols-2 gap-1.5 max-h-40 overflow-y-auto pr-0.5">
          {detectedRooms.map((rm) => {
            const isSelected = activeRoom?.id === rm.id;
            const resolved = resolveRoomFinish(rm, project.roomFinishes, project.renderSettings);
            const displayName = getRoomDisplayName(rm, project.roomFinishes, project.renderSettings);
            const meta = FLOOR_TYPE_MAP[resolved.finish.floorTexture] ?? FLOOR_TYPE_MAP.parquet;
            return (
              <button
                key={rm.id}
                type="button"
                onClick={() => setSelectedRoomId2D(rm.id)}
                className={`p-2 rounded-xl border text-left transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                    : 'bg-slate-50/70 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 hover:border-blue-400'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] font-semibold truncate">{displayName}</span>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <span
                      className="w-3 h-3 rounded-xs border border-black/20"
                      style={{ backgroundColor: resolved.finish.floorColor }}
                      title={`Pavimento: ${meta.shortLabel}`}
                    />
                    <span
                      className="w-3 h-3 rounded-full border border-black/20"
                      style={{ backgroundColor: resolved.finish.wallColor }}
                      title="Colore muri"
                    />
                  </div>
                </div>
                <div
                  className={`text-[9px] mt-0.5 flex items-center justify-between ${
                    isSelected ? 'text-blue-100' : 'text-slate-400'
                  }`}
                >
                  <span className="truncate">{meta.shortLabel}</span>
                  <span className="font-mono shrink-0">{rm.areaSqm} m²</span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Nome personalizzato della stanza attiva (indipendente dai mobili inseriti) */}
        {activeRoom && (
          <div className="pt-1.5 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                Nome stanza (fisso, indipendente dai mobili)
              </span>
              {finish.customName?.trim() && (
                <button
                  type="button"
                  onClick={() => patchRoom({ customName: '' }, true)}
                  className="text-[10px] text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                >
                  Auto ({activeRoom.name})
                </button>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={finish.customName ?? ''}
                placeholder={activeRoom.name}
                onFocus={() => {
                  roomNameEditCapturedRef.current = false;
                }}
                onChange={(e) => {
                  if (!roomNameEditCapturedRef.current) {
                    pushHistorySnapshot('Rinomina stanza');
                    roomNameEditCapturedRef.current = true;
                  }
                  patchRoom({ customName: e.target.value }, false);
                }}
                onBlur={() => {
                  roomNameEditCapturedRef.current = false;
                }}
                aria-label="Nome stanza"
                title="Rinomina questa stanza (es. Terrazzo, Soggiorno, Cucina, Bagno)"
                className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              {isCustom && (
                <button
                  type="button"
                  onClick={() => resetRoomFinish(activeRoom.id)}
                  title="Ripristina finitura predefinita per questa stanza"
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1">
              {ROOM_NAME_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => patchRoom({ customName: preset }, true)}
                  className={`px-1.5 py-0.5 rounded-md border text-[10px] font-medium transition-colors cursor-pointer ${
                    (finish.customName ?? '').trim().toLowerCase() === preset.toLowerCase()
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-blue-400'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* ANTEPRIMA LIVE PAVIMENTO + MURO */}
      <LiveFloorSwatch finish={finish} />

      {/* 2. TIPO DI PAVIMENTO E COLORE */}
      <section className="space-y-3 pb-3.5 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
            2. Pavimento stanza
          </h3>
          {detectedRooms.length > 1 && (
            <button
              type="button"
              onClick={() =>
                applyFinishToAllRooms(
                  {
                    floorTexture: finish.floorTexture,
                    floorColor: finish.floorColor,
                    elementWidthCm: finish.elementWidthCm,
                    elementLengthCm: finish.elementLengthCm,
                    layingPattern: finish.layingPattern,
                    layingRotation: finish.layingRotation,
                  },
                  allRoomTargets
                )
              }
              title="Copia tipo pavimento, colore, misure e posa su tutte le stanze"
              className="text-[10px] font-semibold text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-0.5 cursor-pointer"
            >
              <CopyCheck className="w-3 h-3" />
              Su tutte
            </button>
          )}
        </div>

        {/* Griglia Tipo di pavimento */}
        <div className="grid grid-cols-3 gap-1.5">
          {FLOOR_TYPES.map((ft) => {
            const active = finish.floorTexture === ft.id;
            return (
              <button
                key={ft.id}
                type="button"
                onClick={() => handleSelectFloorType(ft.id)}
                className={`p-1.5 rounded-xl border text-center transition-all cursor-pointer ${
                  active
                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 font-semibold text-blue-700 dark:text-blue-300 shadow-xs'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <div
                  className="w-full h-4 rounded-md mb-1 border border-black/10"
                  style={{
                    backgroundColor: active ? finish.floorColor : ft.defaultColor,
                  }}
                />
                <span className="text-[10px] leading-tight block truncate">{ft.shortLabel}</span>
              </button>
            );
          })}
        </div>

        {/* Colore pavimento */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
              Colore {floorMeta.shortLabel.toLowerCase()}
            </span>
            <span className="text-[10px] font-mono text-slate-400 uppercase">
              {finish.floorColor}
            </span>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <input
              type="color"
              value={finish.floorColor}
              onChange={(e) => patchRoom({ floorColor: e.target.value })}
              className="w-7 h-7 rounded cursor-pointer border-0 bg-transparent"
              title="Scegli colore pavimento personalizzato"
            />
            {floorMeta.colorPresets.map((c) => {
              const isSelected = finish.floorColor.toLowerCase() === c.hex.toLowerCase();
              return (
                <button
                  key={c.hex}
                  type="button"
                  title={c.name}
                  onClick={() => patchRoom({ floorColor: c.hex })}
                  style={{ backgroundColor: c.hex }}
                  className={`w-6 h-6 rounded-md border flex items-center justify-center cursor-pointer transition-transform hover:scale-105 ${
                    isSelected
                      ? 'ring-2 ring-blue-500 border-white'
                      : 'border-slate-300 dark:border-slate-600'
                  }`}
                >
                  {isSelected && <Check className="w-3 h-3 text-white drop-shadow" />}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. MISURE ELEMENTI (cm) */}
      {floorMeta.supportsDimensions && (
        <section className="space-y-2.5 pb-3.5 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
            <Ruler className="w-3.5 h-3.5 text-indigo-500" />
            3. Misure elementi (cm)
          </h3>

          {/* Formati rapidi */}
          {floorMeta.sizePresets.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {floorMeta.sizePresets.map((sp) => {
                const active =
                  finish.elementWidthCm === sp.widthCm &&
                  finish.elementLengthCm === sp.lengthCm;
                return (
                  <button
                    key={sp.label}
                    type="button"
                    onClick={() =>
                      patchRoom({
                        elementWidthCm: sp.widthCm,
                        elementLengthCm: sp.lengthCm,
                      })
                    }
                    className={`px-2 py-1 rounded-lg text-[10px] font-mono font-semibold border transition-colors cursor-pointer ${
                      active
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-indigo-400'
                    }`}
                  >
                    {sp.label}
                  </button>
                );
              })}
            </div>
          )}

          {/* Misure personalizzate Larghezza × Lunghezza */}
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-[10px] text-slate-500">Larghezza (cm)</span>
              <CmNumberInput
                min={5}
                max={300}
                value={finish.elementWidthCm}
                onChangeValue={(cm) => patchRoom({ elementWidthCm: cm })}
                className="w-full px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[11px] text-slate-900 dark:text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-slate-500">Lunghezza (cm)</span>
              <CmNumberInput
                min={5}
                max={300}
                value={finish.elementLengthCm}
                onChangeValue={(cm) => patchRoom({ elementLengthCm: cm })}
                className="w-full px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[11px] text-slate-900 dark:text-white"
              />
            </label>
          </div>
        </section>
      )}

      {/* 4. TIPO DI POSA E ORIENTAMENTO */}
      {floorMeta.supportsLaying && (
        <section className="space-y-2.5 pb-3.5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
              <Grid2x2 className="w-3.5 h-3.5 text-emerald-600" />
              4. Tipo di posa
            </h3>
            <button
              type="button"
              onClick={() =>
                patchRoom({
                  layingRotation: finish.layingRotation === 90 ? 0 : 90,
                })
              }
              title="Ruota la direzione della posa di 90°"
              className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[10px] font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1 cursor-pointer"
            >
              <RotateCw className="w-3 h-3" />
              {finish.layingRotation === 90 ? 'Verticale 90°' : 'Orizzontale 0°'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {LAYING_PATTERNS.map((lp) => {
              const active = finish.layingPattern === lp.id;
              return (
                <button
                  key={lp.id}
                  type="button"
                  title={lp.desc}
                  onClick={() => patchRoom({ layingPattern: lp.id })}
                  className={`p-2 rounded-xl border text-left flex items-center gap-2 transition-all cursor-pointer ${
                    active
                      ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <LayingPatternIcon pattern={lp.id} active={active} />
                  <div className="min-w-0">
                    <div className="text-[10px] font-semibold leading-tight truncate">
                      {lp.shortLabel}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
          <p className="text-[10px] text-slate-400 leading-snug">
            {LAYING_PATTERNS.find((p) => p.id === finish.layingPattern)?.desc}
          </p>
        </section>
      )}

      {/* 5. COLORI DEI MURI */}
      <section className="space-y-2.5 pb-3.5 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
            <PaintBucket className="w-3.5 h-3.5 text-rose-500" />
            5. Colore muri stanza
          </h3>
          {detectedRooms.length > 1 && (
            <button
              type="button"
              onClick={() =>
                applyFinishToAllRooms({ wallColor: finish.wallColor }, allRoomTargets)
              }
              title="Applica questo colore muri a tutte le stanze"
              className="text-[10px] font-semibold text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-0.5 cursor-pointer"
            >
              <CopyCheck className="w-3 h-3" />
              Su tutte
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <input
            type="color"
            value={finish.wallColor}
            onChange={(e) => patchRoom({ wallColor: e.target.value })}
            className="w-7 h-7 rounded cursor-pointer border-0 bg-transparent"
            title="Scegli colore pareti personalizzato"
          />
          {WALL_COLOR_PRESETS.map((c) => {
            const isSelected = finish.wallColor.toLowerCase() === c.hex.toLowerCase();
            return (
              <button
                key={c.hex}
                type="button"
                title={c.name}
                onClick={() => patchRoom({ wallColor: c.hex })}
                style={{ backgroundColor: c.hex }}
                className={`w-6 h-6 rounded-md border cursor-pointer transition-transform hover:scale-105 ${
                  isSelected
                    ? 'ring-2 ring-blue-500 border-blue-500'
                    : 'border-slate-300 dark:border-slate-600'
                }`}
              />
            );
          })}
        </div>
        <div className="flex items-center justify-between text-[10px] text-slate-400">
          <span>
            {WALL_COLOR_PRESETS.find(
              (c) => c.hex.toLowerCase() === finish.wallColor.toLowerCase()
            )?.name ?? 'Colore personalizzato'}
          </span>
          <span className="font-mono uppercase">{finish.wallColor}</span>
        </div>
      </section>

      {/* Applica tutto a tutte le stanze */}
      {detectedRooms.length > 1 && (
        <button
          type="button"
          onClick={() =>
            applyFinishToAllRooms(
              {
                floorTexture: finish.floorTexture,
                floorColor: finish.floorColor,
                elementWidthCm: finish.elementWidthCm,
                elementLengthCm: finish.elementLengthCm,
                layingPattern: finish.layingPattern,
                layingRotation: finish.layingRotation,
                wallColor: finish.wallColor,
              },
              allRoomTargets
            )
          }
          className="w-full py-2 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <CopyCheck className="w-3.5 h-3.5 text-blue-600" />
          Applica pavimento e muri a tutte le stanze
        </button>
      )}
    </div>
  );
};
