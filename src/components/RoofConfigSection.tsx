/**
 * Pannello modulare di configurazione Sottotetto / Mansarda (abitabile o di servizio):
 * - Attivazione/disattivazione tetto a falde sul piano attivo
 * - Tipologia (2 falde, 1 falda, 4 falde, piano), direzione/posizione colmo, altezze gronda/colmo, sporgenza
 * - Finiture esterne (tegole, ardesia, lamiera, legno) e interne (travi a vista, legno sbiancato, intonaco)
 * - Verifica abitabilità in tempo reale per ogni stanza (H media ponderata, superficie utile >= 1.50 m)
 * - Gestione lucernari / finestre da tetto (tipo Velux) con preset misure standard
 */
import React, { useMemo } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  Home,
  Plus,
  Sun,
  Trash2,
  Eye,
} from 'lucide-react';
import { useProjectStore } from '../store/useProjectStore';
import type {
  RoofInnerFinish,
  RoofOuterMaterial,
  RoofShedHighSide,
  RoofType,
  RoofViewMode3D,
} from '../types/project';
import { cmToMeters, metersToCm } from '../utils/scale';
import {
  computeRoomAtticMetrics,
  getRoofFootprintBounds,
  ROOF_INNER_FINISH_LABELS,
  ROOF_OUTER_MATERIAL_LABELS,
  ROOF_SHED_SIDE_LABELS,
  ROOF_TYPE_LABELS,
} from '../utils/roof';
import { detectRooms } from '../utils/rooms';
import { getRoomDisplayName } from '../utils/floorFinishes';
import { CmNumberInput } from './CmNumberInput';

interface RoofConfigSectionProps {
  mode: 'structure' | 'openings' | 'furnish' | 'render3d';
}

const SKYLIGHT_PRESETS = [
  { label: '55×78 cm', w: 0.55, h: 0.78 },
  { label: '78×118 cm', w: 0.78, h: 1.18 },
  { label: '114×140 cm', w: 1.14, h: 1.4 },
];

export const RoofConfigSection: React.FC<RoofConfigSectionProps> = ({ mode }) => {
  const {
    project,
    activeTool,
    setActiveTool,
    setActiveLevel,
    updateLevelMeta,
    toggleActiveLevelRoof,
    updateRoofConfig,
    copyWallsFromReferenceLevel,
    selectedSkylightId,
    selectSkylight,
    updateSkylight,
    deleteSkylight,
    setRoofViewMode3D,
    pushHistorySnapshot,
  } = useProjectStore();

  const roof = project.roof;
  const isEnabled = Boolean(roof?.enabled);
  const activeLevelObj = useMemo(
    () =>
      (project.levels ?? []).find((l) => l.id === project.activeLevelId) ??
      project.levels?.[0] ??
      null,
    [project.levels, project.activeLevelId]
  );
  const firstRoofLevel = useMemo(
    () => (project.levels ?? []).find((l) => l.roof?.enabled) ?? null,
    [project.levels]
  );
  const activeWallsCount = useMemo(
    () => project.walls.filter((w) => !w.demolished).length,
    [project.walls]
  );
  const otherLevelHasWalls = useMemo(
    () =>
      (project.levels ?? []).some(
        (l) => l.id !== project.activeLevelId && l.walls.some((w) => !w.demolished)
      ),
    [project.levels, project.activeLevelId]
  );

  const roofBounds = useMemo(
    () => (isEnabled ? getRoofFootprintBounds(project.walls) : undefined),
    [isEnabled, project.walls]
  );

  const detectedRooms = useMemo(
    () => (isEnabled ? detectRooms(project.walls, project.furniture) : []),
    [isEnabled, project.walls, project.furniture]
  );

  const roomMetrics = useMemo(() => {
    if (!isEnabled || !roof || !roofBounds) return [];
    return detectedRooms
      .filter((r) => r.kind !== 'giardino' && r.kind !== 'terrazzo')
      .map((rm) => {
        const label = getRoomDisplayName(rm, project.roomFinishes, project.renderSettings);
        return {
          room: rm,
          label,
          metrics: computeRoomAtticMetrics(rm, roof, roofBounds, label),
        };
      });
  }, [isEnabled, roof, roofBounds, detectedRooms, project.roomFinishes, project.renderSettings]);

  const skylights = roof?.skylights ?? [];
  const selectedSkylight = useMemo(
    () => skylights.find((s) => s.id === selectedSkylightId) ?? null,
    [skylights, selectedSkylightId]
  );

  const roofViewMode: RoofViewMode3D = project.renderSettings.roofViewMode3D ?? 'auto';
  const anyLevelHasRoof = Boolean(
    project.roof?.enabled || project.levels?.some((l) => l.roof?.enabled)
  );
  const isGable = roof?.type === 'gable';
  const eave1Label = isGable
    ? roof?.ridgeDirection === 'x'
      ? 'Gronda sopra'
      : 'Gronda sx'
    : 'Gronda (cm)';
  const eave2Label =
    roof?.ridgeDirection === 'x' ? 'Gronda sotto' : 'Gronda dx';
  const eaveSecondVal = roof?.eaveHeightSecond ?? roof?.eaveHeight ?? 1.35;

  // In Step 3 (Arredamento): controlli rapidi quote sottotetto mentre si dispongono i mobili
  if (mode === 'furnish') {
    if (!isEnabled || !roof) return null;
    return (
      <section className="space-y-2 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
            <Home className="w-4 h-4 text-amber-600" />
            Quote Sottotetto
          </h3>
          <label className="inline-flex items-center gap-1 text-[10px] text-slate-500 cursor-pointer">
            <input
              type="checkbox"
              checked={roof.showOverlay2D !== false}
              onChange={(e) => updateRoofConfig({ showOverlay2D: e.target.checked })}
              className="accent-indigo-600 rounded"
            />
            Linee 2D
          </label>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          <label className="space-y-0.5">
            <span className="text-[10px] text-slate-500">{eave1Label}</span>
            <CmNumberInput
              min={0}
              max={450}
              value={metersToCm(roof.eaveHeight)}
              onChangeValue={(cm) => updateRoofConfig({ eaveHeight: cmToMeters(cm) })}
              className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
            />
          </label>
          <label className="space-y-0.5">
            <span className="text-[10px] text-slate-500">Colmo (cm)</span>
            <CmNumberInput
              min={50}
              max={650}
              value={metersToCm(roof.ridgeHeight)}
              onChangeValue={(cm) => updateRoofConfig({ ridgeHeight: cmToMeters(cm) })}
              className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
            />
          </label>
          {isGable ? (
            <label className="space-y-0.5" title="Altezza della falda opposta oltre il colmo (anche 0 cm)">
              <span className="text-[10px] text-slate-500">{eave2Label}</span>
              <CmNumberInput
                min={0}
                max={450}
                value={metersToCm(eaveSecondVal)}
                onChangeValue={(cm) => updateRoofConfig({ eaveHeightSecond: cmToMeters(cm) })}
                className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
              />
            </label>
          ) : (
            <label className="space-y-0.5">
              <span className="text-[10px] text-slate-500">Soglia (cm)</span>
              <CmNumberInput
                min={80}
                max={220}
                value={metersToCm(roof.habitableMinHeight ?? 1.5)}
                onChangeValue={(cm) => updateRoofConfig({ habitableMinHeight: cmToMeters(cm) })}
                className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
              />
            </label>
          )}
        </div>
      </section>
    );
  }

  // In Step 4 (3D): controllo visibilità tetto + modifica live quote e materiali in 3D
  if (mode === 'render3d') {
    if (!anyLevelHasRoof) return null;
    return (
      <section className="space-y-2.5 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
            <Home className="w-4 h-4 text-amber-600" />
            Tetto / Sottotetto 3D
          </h3>
          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300">
            Mansarda
          </span>
        </div>

        <div className="grid grid-cols-4 gap-1">
          {(
            [
              { id: 'auto', label: 'Auto' },
              { id: 'solid', label: 'Chiuso' },
              { id: 'translucent', label: 'Trasluc.' },
              { id: 'hidden', label: 'Nascosto' },
            ] as { id: RoofViewMode3D; label: string }[]
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setRoofViewMode3D(opt.id)}
              className={`py-1.5 px-1 rounded-lg border text-[10px] font-semibold transition-all cursor-pointer ${
                roofViewMode === opt.id
                  ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                  : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {isEnabled && roof ? (
          <div className="space-y-2 pt-1">
            {/* Quote live del tetto in 3D */}
            <div className="grid grid-cols-3 gap-1.5">
              <label className="space-y-0.5">
                <span className="text-[10px] text-slate-500">{eave1Label}</span>
                <CmNumberInput
                  min={0}
                  max={450}
                  value={metersToCm(roof.eaveHeight)}
                  onChangeValue={(cm) => updateRoofConfig({ eaveHeight: cmToMeters(cm) })}
                  className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
                />
              </label>
              <label className="space-y-0.5">
                <span className="text-[10px] text-slate-500">Colmo (cm)</span>
                <CmNumberInput
                  min={50}
                  max={650}
                  value={metersToCm(roof.ridgeHeight)}
                  onChangeValue={(cm) => updateRoofConfig({ ridgeHeight: cmToMeters(cm) })}
                  className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
                />
              </label>
              {isGable ? (
                <label className="space-y-0.5" title="Altezza della falda opposta oltre il colmo (anche 0 cm)">
                  <span className="text-[10px] text-slate-500">{eave2Label}</span>
                  <CmNumberInput
                    min={0}
                    max={450}
                    value={metersToCm(eaveSecondVal)}
                    onChangeValue={(cm) => updateRoofConfig({ eaveHeightSecond: cmToMeters(cm) })}
                    className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
                  />
                </label>
              ) : (
                <label className="space-y-0.5">
                  <span className="text-[10px] text-slate-500">Sporg. (cm)</span>
                  <CmNumberInput
                    min={0}
                    max={150}
                    value={metersToCm(roof.overhang)}
                    onChangeValue={(cm) => updateRoofConfig({ overhang: cmToMeters(cm) })}
                    className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
                  />
                </label>
              )}
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <label className="space-y-1">
                <span className="text-[10px] text-slate-500">Manto esterno</span>
                <select
                  value={roof.outerMaterial}
                  onChange={(e) =>
                    updateRoofConfig({ outerMaterial: e.target.value as RoofOuterMaterial })
                  }
                  className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px]"
                >
                  {(Object.keys(ROOF_OUTER_MATERIAL_LABELS) as RoofOuterMaterial[]).map((k) => (
                    <option key={k} value={k}>
                      {ROOF_OUTER_MATERIAL_LABELS[k]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[10px] text-slate-500">Interno soffitto</span>
                <select
                  value={roof.innerFinish}
                  onChange={(e) =>
                    updateRoofConfig({ innerFinish: e.target.value as RoofInnerFinish })
                  }
                  className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px]"
                >
                  {(Object.keys(ROOF_INNER_FINISH_LABELS) as RoofInnerFinish[]).map((k) => (
                    <option key={k} value={k}>
                      {ROOF_INNER_FINISH_LABELS[k]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
        ) : firstRoofLevel ? (
          <button
            type="button"
            onClick={() => setActiveLevel(firstRoofLevel.id)}
            className="w-full py-1.5 px-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 hover:bg-amber-100 text-[11px] font-semibold cursor-pointer"
          >
            Seleziona &ldquo;{firstRoofLevel.name}&rdquo; per modificare le quote del tetto
          </button>
        ) : null}
      </section>
    );
  }

  // In Step 1 (Aperture): sezione dedicata ai Lucernari / Finestre da tetto (Velux)
  if (mode === 'openings') {
    return (
      <section className="space-y-2.5 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
            <Sun className="w-4 h-4 text-sky-500" />
            Lucernari da tetto (Velux)
          </h3>
          {isEnabled && (
            <span className="text-[10px] font-mono text-sky-600 dark:text-sky-400 font-semibold">
              {skylights.length}
            </span>
          )}
        </div>

        {!isEnabled ? (
          <div className="p-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 space-y-2">
            <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
              Attiva la modalità <strong>Sottotetto / Mansarda</strong> su questo piano per inserire finestre da tetto Velux sulle falde.
            </p>
            <button
              type="button"
              onClick={() => toggleActiveLevelRoof(true)}
              className="w-full py-1.5 px-2.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Home className="w-3.5 h-3.5" />
              Attiva Sottotetto su questo piano
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <button
              type="button"
              onClick={() =>
                setActiveTool(activeTool === 'place_skylight' ? 'select' : 'place_skylight')
              }
              className={`w-full py-2 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                activeTool === 'place_skylight'
                  ? 'bg-sky-600 text-white border-sky-600 shadow-xs'
                  : 'bg-sky-50 dark:bg-sky-950/40 border-sky-300 dark:border-sky-700 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-950/70'
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
              {activeTool === 'place_skylight'
                ? 'Clicca sulla piantina per posizionare...'
                : 'Inserisci Lucernario (Velux)'}
            </button>

            {selectedSkylight && (
              <div className="p-2.5 rounded-xl bg-sky-50/80 dark:bg-sky-950/35 border border-sky-200 dark:border-sky-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-sky-800 dark:text-sky-200">
                    Lucernario selezionato
                  </span>
                  <button
                    type="button"
                    onClick={() => deleteSkylight(selectedSkylight.id)}
                    className="p-1 rounded-md text-red-600 hover:bg-red-100 dark:hover:bg-red-950/60 cursor-pointer"
                    title="Elimina lucernario"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Preset misure Velux */}
                <div className="grid grid-cols-3 gap-1">
                  {SKYLIGHT_PRESETS.map((pr) => (
                    <button
                      key={pr.label}
                      type="button"
                      onClick={() =>
                        updateSkylight(selectedSkylight.id, { width: pr.w, height: pr.h })
                      }
                      className="py-1 px-1 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-sky-400 text-[10px] font-mono cursor-pointer"
                    >
                      {pr.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[10px] text-slate-500">Larghezza (cm)</span>
                    <CmNumberInput
                      min={40}
                      max={220}
                      value={metersToCm(selectedSkylight.width)}
                      onChangeValue={(cm) =>
                        updateSkylight(selectedSkylight.id, { width: cmToMeters(cm) })
                      }
                      className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-slate-500">Lunghezza falda (cm)</span>
                    <CmNumberInput
                      min={50}
                      max={240}
                      value={metersToCm(selectedSkylight.height)}
                      onChangeValue={(cm) =>
                        updateSkylight(selectedSkylight.id, { height: cmToMeters(cm) })
                      }
                      className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
                    />
                  </label>
                </div>
              </div>
            )}

            {skylights.length > 0 && (
              <div className="space-y-1 max-h-28 overflow-y-auto">
                {skylights.map((sk, idx) => (
                  <div
                    key={sk.id}
                    onClick={() => selectSkylight(sk.id)}
                    className={`px-2 py-1 rounded-lg border flex items-center justify-between text-[11px] cursor-pointer ${
                      sk.id === selectedSkylightId
                        ? 'bg-sky-100 dark:bg-sky-900/50 border-sky-400 font-semibold'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:border-sky-300'
                    }`}
                  >
                    <span>
                      Velux #{idx + 1} ({Math.round(sk.width * 100)}×{Math.round(sk.height * 100)} cm)
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteSkylight(sk.id);
                      }}
                      className="text-slate-400 hover:text-red-500 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    );
  }

  // Step 0 (Struttura): pannello completo Sottotetto / Mansarda + verifica abitabilità
  return (
    <section className="space-y-2.5 pb-4 border-b border-slate-200 dark:border-slate-800">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
          <Home className="w-4 h-4 text-amber-600" />
          Sottotetto / Mansarda
        </h3>
        <label className="inline-flex items-center gap-1.5 cursor-pointer">
          <span className="text-[10px] font-semibold text-slate-500">
            {isEnabled ? 'Attivo' : 'Disattivo'}
          </span>
          <input
            type="checkbox"
            checked={isEnabled}
            onChange={(e) => toggleActiveLevelRoof(e.target.checked)}
            className="accent-amber-600 rounded"
          />
        </label>
      </div>

      {!isEnabled ? (
        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
          Attiva per trasformare questo piano in un <strong>sottotetto abitabile</strong> con tetto a falde, taglio automatico muri in 3D, quote altezze (1.50 / 2.00 / 2.40 m) e lucernari Velux.
        </p>
      ) : roof ? (
        <div className="space-y-2.5">
          {/* Guida rapida se sul piano sottotetto non ci sono ancora muri tracciati */}
          {activeWallsCount === 0 && (
            <div className="p-2.5 rounded-xl bg-amber-50/90 dark:bg-amber-950/40 border border-amber-300/80 dark:border-amber-800 space-y-2">
              <p className="text-[11px] text-amber-900 dark:text-amber-200 leading-snug">
                {otherLevelHasWalls ? (
                  <>
                    Questo piano non ha ancora muri propri: in 3D il tetto poggerà sul perimetro del piano sotto. Per un <strong>sottotetto abitabile</strong> con stanze e mobili, copia i muri o tracciali qui.
                  </>
                ) : (
                  <>
                    Traccia prima i muri perimetrali nello <strong>Step 0</strong>: il tetto a falde si adatterà automaticamente al perimetro disegnato.
                  </>
                )}
              </p>
              {otherLevelHasWalls && (
                <button
                  type="button"
                  onClick={copyWallsFromReferenceLevel}
                  className="w-full py-1.5 px-2.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold cursor-pointer"
                >
                  Copia muri dal piano sotto
                </button>
              )}
            </div>
          )}
          {/* Tipologia tetto */}
          <div className="grid grid-cols-2 gap-1.5">
            {(Object.keys(ROOF_TYPE_LABELS) as RoofType[]).map((rt) => (
              <button
                key={rt}
                type="button"
                onClick={() => updateRoofConfig({ type: rt })}
                className={`py-1.5 px-2 rounded-lg border text-[11px] font-medium transition-all cursor-pointer ${
                  roof.type === rt
                    ? 'bg-amber-600 text-white border-amber-600 shadow-xs font-semibold'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:border-amber-400'
                }`}
              >
                {ROOF_TYPE_LABELS[rt]}
              </button>
            ))}
          </div>

          {/* Direzione e posizione colmo (2 falde) */}
          {roof.type === 'gable' && (
            <div className="space-y-2 p-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => updateRoofConfig({ ridgeDirection: 'x' })}
                  className={`py-1 px-2 rounded-lg text-[10px] font-semibold border cursor-pointer ${
                    roof.ridgeDirection === 'x'
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  Colmo orizzontale (—)
                </button>
                <button
                  type="button"
                  onClick={() => updateRoofConfig({ ridgeDirection: 'y' })}
                  className={`py-1 px-2 rounded-lg text-[10px] font-semibold border cursor-pointer ${
                    roof.ridgeDirection === 'y'
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  Colmo verticale (|)
                </button>
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[10px] text-slate-500">
                  <span>Posizione colmo (asimmetria)</span>
                  <span className="font-mono font-semibold">
                    {Math.round((roof.ridgePosition ?? 0.5) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={0.8}
                  step={0.05}
                  value={roof.ridgePosition ?? 0.5}
                  onPointerDown={() => pushHistorySnapshot('Posizione colmo')}
                  onChange={(e) =>
                    updateRoofConfig({ ridgePosition: Number(e.target.value) }, false)
                  }
                  className="w-full accent-indigo-600"
                />
              </div>
            </div>
          )}

          {/* Lato alto (1 falda) */}
          {roof.type === 'shed' && (
            <label className="block space-y-1">
              <span className="text-[10px] text-slate-500">Orientamento falda unica</span>
              <select
                value={roof.shedHighSide ?? 'north'}
                onChange={(e) =>
                  updateRoofConfig({ shedHighSide: e.target.value as RoofShedHighSide })
                }
                className="w-full px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px]"
              >
                {(Object.keys(ROOF_SHED_SIDE_LABELS) as RoofShedHighSide[]).map((s) => (
                  <option key={s} value={s}>
                    {ROOF_SHED_SIDE_LABELS[s]}
                  </option>
                ))}
              </select>
            </label>
          )}

          {/* Altezze gronda (1ª e 2ª falda oltre il colmo) e colmo */}
          <div className="grid grid-cols-3 gap-1.5">
            <label className="space-y-1">
              <span className="text-[10px] text-slate-500">{eave1Label}</span>
              <CmNumberInput
                min={0}
                max={450}
                value={metersToCm(roof.eaveHeight)}
                onChangeValue={(cm) => updateRoofConfig({ eaveHeight: cmToMeters(cm) })}
                className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-slate-500">Colmo (cm)</span>
              <CmNumberInput
                min={50}
                max={650}
                value={metersToCm(roof.ridgeHeight)}
                onChangeValue={(cm) => updateRoofConfig({ ridgeHeight: cmToMeters(cm) })}
                className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
              />
            </label>
            {isGable ? (
              <label
                className="space-y-1"
                title="Altezza della falda opposta oltre il colmo (può arrivare fino a 0 cm o essere diversa dall'altra falda)"
              >
                <span className="text-[10px] text-slate-500">{eave2Label}</span>
                <CmNumberInput
                  min={0}
                  max={450}
                  value={metersToCm(eaveSecondVal)}
                  onChangeValue={(cm) => updateRoofConfig({ eaveHeightSecond: cmToMeters(cm) })}
                  className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
                />
              </label>
            ) : (
              <label className="space-y-1">
                <span className="text-[10px] text-slate-500">Sporg. (cm)</span>
                <CmNumberInput
                  min={0}
                  max={150}
                  value={metersToCm(roof.overhang)}
                  onChangeValue={(cm) => updateRoofConfig({ overhang: cmToMeters(cm) })}
                  className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
                />
              </label>
            )}
          </div>

          {/* Soglia abitabilità, sporgenza / spessore tetto e spessore solaio */}
          <div className={`grid ${isGable ? 'grid-cols-4' : 'grid-cols-3'} gap-1.5`}>
            {isGable && (
              <label className="space-y-1" title="Sporgenza esterna della gronda">
                <span className="text-[10px] text-slate-500">Sporg.</span>
                <CmNumberInput
                  min={0}
                  max={150}
                  value={metersToCm(roof.overhang)}
                  onChangeValue={(cm) => updateRoofConfig({ overhang: cmToMeters(cm) })}
                  className="w-full px-1.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
                />
              </label>
            )}
            <label className="space-y-1" title="Altezza minima oltre la quale la superficie è considerata utile (default 150 cm)">
              <span className="text-[10px] text-slate-500">Soglia</span>
              <CmNumberInput
                min={80}
                max={220}
                value={metersToCm(roof.habitableMinHeight ?? 1.5)}
                onChangeValue={(cm) => updateRoofConfig({ habitableMinHeight: cmToMeters(cm) })}
                className="w-full px-1.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
              />
            </label>
            <label className="space-y-1" title="Spessore pacchetto copertura del tetto">
              <span className="text-[10px] text-slate-500">Tetto</span>
              <CmNumberInput
                min={10}
                max={60}
                value={metersToCm(roof.thickness || 0.24)}
                onChangeValue={(cm) => updateRoofConfig({ thickness: cmToMeters(cm) })}
                className="w-full px-1.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
              />
            </label>
            <label className="space-y-1" title="Spessore solaio del piano (incide sulla quota altimetrica)">
              <span className="text-[10px] text-slate-500">Solaio</span>
              <CmNumberInput
                min={10}
                max={60}
                value={metersToCm(activeLevelObj?.slabThickness || 0.25)}
                onChangeValue={(cm) => {
                  if (activeLevelObj) {
                    updateLevelMeta(activeLevelObj.id, { slabThickness: cmToMeters(cm) });
                  }
                }}
                className="w-full px-1.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
              />
            </label>
          </div>

          {/* Finiture esterne ed interne */}
          <div className="grid grid-cols-2 gap-1.5">
            <label className="space-y-1">
              <span className="text-[10px] text-slate-500">Copertura esterna</span>
              <select
                value={roof.outerMaterial}
                onChange={(e) =>
                  updateRoofConfig({ outerMaterial: e.target.value as RoofOuterMaterial })
                }
                className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px]"
              >
                {(Object.keys(ROOF_OUTER_MATERIAL_LABELS) as RoofOuterMaterial[]).map((k) => (
                  <option key={k} value={k}>
                    {ROOF_OUTER_MATERIAL_LABELS[k]}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-slate-500">Soffitto interno</span>
              <select
                value={roof.innerFinish}
                onChange={(e) =>
                  updateRoofConfig({ innerFinish: e.target.value as RoofInnerFinish })
                }
                className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px]"
              >
                {(Object.keys(ROOF_INNER_FINISH_LABELS) as RoofInnerFinish[]).map((k) => (
                  <option key={k} value={k}>
                    {ROOF_INNER_FINISH_LABELS[k]}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Toggle overlay 2D & pulsante rapido Velux */}
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={roof.showOverlay2D !== false}
                onChange={(e) => updateRoofConfig({ showOverlay2D: e.target.checked })}
                className="accent-indigo-600 rounded"
              />
              <Eye className="w-3 h-3 text-indigo-500" />
              Quote {(roof.habitableMinHeight ?? 1.5).toFixed(2)} / 2.00 / 2.40 m
            </label>
            <button
              type="button"
              onClick={() =>
                setActiveTool(activeTool === 'place_skylight' ? 'select' : 'place_skylight')
              }
              className={`px-2 py-1 rounded-lg text-[10px] font-semibold flex items-center gap-1 cursor-pointer ${
                activeTool === 'place_skylight'
                  ? 'bg-sky-600 text-white'
                  : 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 hover:bg-sky-100'
              }`}
              title="Clicca in pianta per aggiungere una finestra da tetto tipo Velux"
            >
              <Sun className="w-3 h-3" />
              + Velux
            </button>
          </div>

          {/* Verifica abitabilità per singola stanza */}
          {roomMetrics.length > 0 && (
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Verifica Abitabilità Sottotetto
                </span>
                <span className="text-[9px] text-slate-400">soglia ≥ {(roof.habitableMinHeight ?? 1.5).toFixed(2)} m</span>
              </div>
              <div className="space-y-1 max-h-36 overflow-y-auto">
                {roomMetrics.map(({ room, label, metrics }) => (
                  <div
                    key={room.id}
                    className="px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/80 text-[10px]"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-semibold text-slate-700 dark:text-slate-200 truncate">
                        {label}
                      </span>
                      <span
                        className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full font-semibold ${
                          metrics.isHabitable
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                            : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {metrics.isHabitable ? (
                          <CheckCircle2 className="w-2.5 h-2.5" />
                        ) : (
                          <AlertCircle className="w-2.5 h-2.5" />
                        )}
                        {metrics.isHabitable ? 'Abitabile' : `Hm < ${metrics.requiredAvgM.toFixed(2)}m`}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between text-slate-500 dark:text-slate-400 font-mono">
                      <span>
                        Hm utile: <strong>{metrics.usableAvgHeightM.toFixed(2)} m</strong>
                      </span>
                      <span>
                        Utile {metrics.usableAreaSqm} / {metrics.totalAreaSqm} m²
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
};
