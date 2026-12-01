/**
 * Layer Konva 2D per i mobili:
 * - Disegno planimetrico riconoscibile per ogni categoria/tipologia
 * - Drag & drop con snap griglia e snap muri
 * - Maniglia grafica di rotazione sull'elemento selezionato
 * - Avviso visivo rosso in caso di sovrapposizione con altro mobile o blocco porta
 * - Supporto selezione multipla
 */
import React from 'react';
import { Circle, Group, Line, Rect, Text } from 'react-konva';
import type { Furniture, Point2D } from '../types/project';
import { metersToWorld, pointMetersToWorld } from '../utils/scale';

interface FurnitureLayerProps {
  furniture: Furniture[];
  selectedIds: string[];
  conflicts: Record<string, string>;
  interactive: boolean;
  isDark: boolean;
  onSelect: (id: string, multi: boolean) => void;
  onDragStart: () => void;
  onDragMove: (item: Furniture, newCenterMeters: Point2D) => void;
  onDragEnd: () => void;
  onRotateStart: () => void;
  onRotateMove: (id: string, newRotationDeg: number) => void;
  onRotateEnd: () => void;
}

const L_SHAPED_TYPES = new Set([
  'kitchen_l',
  'kitchen_peninsula',
  'sofa_l',
  'wardrobe_corner',
]);

/** Calcola i punti del poligono a L in coordinate locali (-w/2..w/2, -d/2..d/2) */
function getLShapePoints(
  w: number,
  d: number,
  topDepth: number,
  sideWidth: number,
  mirrored: boolean
): number[] {
  const hw = w / 2;
  const hd = d / 2;
  if (!mirrored) {
    // Ala verticale a SINISTRA
    return [
      -hw, -hd,
      hw, -hd,
      hw, -hd + topDepth,
      -hw + sideWidth, -hd + topDepth,
      -hw + sideWidth, hd,
      -hw, hd,
    ];
  }
  // Ala verticale a DESTRA
  return [
    -hw, -hd,
    hw, -hd,
    hw, hd,
    hw - sideWidth, hd,
    hw - sideWidth, -hd + topDepth,
    -hw, -hd + topDepth,
  ];
}

/** Disegna dettagli planimetrici 2D specifici per ciascun tipo di mobile */
const FurniturePlanDetail: React.FC<{
  item: Furniture;
  w: number;
  d: number;
  stroke: string;
}> = ({ item, w, d, stroke }) => {
  const hw = w / 2;
  const hd = d / 2;
  const t = item.geometryType;
  const mirrored = Boolean(item.mirrored);

  if (t === 'sofa_l') {
    const topD = Math.min(d * 0.52, Math.max(40, d * 0.5));
    const sideW = Math.min(w * 0.4, Math.max(40, w * 0.36));
    const backD = Math.min(topD * 0.24, 18);
    const armW = 12;
    return (
      <Group scaleX={mirrored ? -1 : 1}>
        {/* Schienale lungo in alto */}
        <Rect x={-hw} y={-hd} width={w} height={backD} fill="rgba(0,0,0,0.16)" stroke={stroke} strokeWidth={1} />
        {/* Bracciolo sinistro + destro */}
        <Rect x={-hw} y={-hd + backD} width={armW} height={d - backD} fill="rgba(0,0,0,0.12)" stroke={stroke} strokeWidth={1} />
        <Rect x={hw - armW} y={-hd + backD} width={armW} height={topD - backD} fill="rgba(0,0,0,0.12)" stroke={stroke} strokeWidth={1} />
        {/* Divisioni cuscini */}
        <Line points={[-hw + sideW, -hd + backD, -hw + sideW, -hd + topD]} stroke={stroke} strokeWidth={1} opacity={0.65} />
        <Line points={[-hw + sideW + (w - sideW - armW) / 2, -hd + backD, -hw + sideW + (w - sideW - armW) / 2, -hd + topD]} stroke={stroke} strokeWidth={1} opacity={0.65} />
        <Line points={[-hw + armW, -hd + topD, -hw + sideW, -hd + topD]} stroke={stroke} strokeWidth={1} opacity={0.55} />
      </Group>
    );
  }

  if (t === 'kitchen_l' || t === 'kitchen_peninsula') {
    const topD = Math.min(d * 0.42, 68);
    const sideW = t === 'kitchen_peninsula' ? Math.min(w * 0.34, 72) : Math.min(w * 0.36, 68);
    const sinkW = Math.min(w * 0.24, 52);
    const hobW = Math.min(sideW - 14, 44);
    const hobH = Math.min((d - topD) * 0.42, 48);
    return (
      <Group scaleX={mirrored ? -1 : 1}>
        {/* Lavello sul lato superiore */}
        <Rect
          x={hw - sinkW - 18}
          y={-hd + 8}
          width={sinkW}
          height={Math.max(18, topD - 16)}
          cornerRadius={3}
          stroke={stroke}
          strokeWidth={1.2}
          fill="rgba(255,255,255,0.5)"
        />
        {/* Piano cottura con 4 fuochi sul lato ad angolo / penisola */}
        <Rect
          x={-hw + (sideW - hobW) / 2}
          y={-hd + topD + 14}
          width={Math.max(16, hobW)}
          height={Math.max(18, hobH)}
          cornerRadius={2}
          stroke={stroke}
          strokeWidth={1.2}
          fill="rgba(15,23,42,0.18)"
        />
        {[0.32, 0.68].map((fx, i) =>
          [0.32, 0.68].map((fy, j) => (
            <Circle
              key={`${i}_${j}`}
              x={-hw + (sideW - hobW) / 2 + Math.max(16, hobW) * fx}
              y={-hd + topD + 14 + Math.max(18, hobH) * fy}
              radius={4.5}
              stroke={stroke}
              strokeWidth={1}
            />
          ))
        )}
        {/* Linea giunzione angolo */}
        <Line points={[-hw + sideW, -hd, -hw + sideW, -hd + topD]} stroke={stroke} strokeWidth={0.9} dash={[4, 3]} opacity={0.5} />
        {/* Sgabelli indicativi sul bordo esterno per cucina con penisola */}
        {t === 'kitchen_peninsula' &&
          [0.35, 0.72].map((r, idx) => (
            <Circle
              key={`st_${idx}`}
              x={-hw + sideW + 10}
              y={-hd + topD + (d - topD) * r}
              radius={8}
              stroke={stroke}
              strokeWidth={1.1}
              fill="rgba(255,255,255,0.45)"
            />
          ))}
      </Group>
    );
  }

  if (t === 'wardrobe_corner') {
    const topD = Math.min(d * 0.45, 62);
    const sideW = Math.min(w * 0.35, 62);
    return (
      <Group scaleX={mirrored ? -1 : 1}>
        <Line points={[-hw + sideW, -hd + topD - 4, hw - 4, -hd + topD - 4]} stroke={stroke} strokeWidth={1.2} dash={[6, 4]} opacity={0.7} />
        <Line points={[-hw + sideW - 4, -hd + topD, -hw + sideW - 4, hd - 4]} stroke={stroke} strokeWidth={1.2} dash={[6, 4]} opacity={0.7} />
        <Line points={[-hw, -hd, -hw + sideW, -hd + topD]} stroke={stroke} strokeWidth={1} opacity={0.5} />
      </Group>
    );
  }

  if (t === 'fridge') {
    return (
      <>
        <Line points={[-hw + 4, hd - 6, hw - 4, hd - 6]} stroke={stroke} strokeWidth={2} />
        <Line points={[-hw + 10, -hd + 10, hw - 10, hd - 14]} stroke={stroke} strokeWidth={1} opacity={0.35} />
        <Line points={[hw - 10, -hd + 10, -hw + 10, hd - 14]} stroke={stroke} strokeWidth={1} opacity={0.35} />
      </>
    );
  }

  if (t === 'sideboard') {
    return (
      <>
        <Line points={[-w / 6, -hd, -w / 6, hd]} stroke={stroke} strokeWidth={1} opacity={0.55} />
        <Line points={[w / 6, -hd, w / 6, hd]} stroke={stroke} strokeWidth={1} opacity={0.55} />
        <Line points={[-hw + 6, hd - 4, hw - 6, hd - 4]} stroke={stroke} strokeWidth={1.4} opacity={0.6} />
      </>
    );
  }

  if (t === 'rug') {
    return (
      <Rect
        x={-hw + 8}
        y={-hd + 8}
        width={Math.max(10, w - 16)}
        height={Math.max(10, d - 16)}
        cornerRadius={2}
        stroke={stroke}
        strokeWidth={1}
        dash={[6, 4]}
        opacity={0.55}
      />
    );
  }

  if (t === 'dining_table_round') {
    return (
      <Circle
        x={0}
        y={0}
        radius={Math.max(6, Math.min(hw, hd) * 0.72)}
        stroke={stroke}
        strokeWidth={1}
        opacity={0.45}
      />
    );
  }

  if (t === 'bed_bunk') {
    const pillowH = Math.min(d * 0.18, 30);
    return (
      <>
        <Rect x={-hw} y={-hd} width={w} height={8} fill="rgba(0,0,0,0.22)" />
        <Rect x={-hw + 8} y={-hd + 12} width={Math.max(10, w - 16)} height={pillowH} cornerRadius={4} fill="#ffffff" opacity={0.85} stroke={stroke} strokeWidth={1} />
        <Line points={[-hw, -hd + pillowH + 22, hw, -hd + pillowH + 22]} stroke={stroke} strokeWidth={1.2} />
        {/* Scaletta laterale */}
        <Rect x={hw - 10} y={0} width={10} height={Math.min(46, d * 0.25)} fill="rgba(0,0,0,0.22)" stroke={stroke} strokeWidth={1} />
      </>
    );
  }

  if (t === 'bidet') {
    return (
      <>
        <Circle x={0} y={4} radius={Math.min(w, d) * 0.34} stroke={stroke} strokeWidth={1.2} fill="#ffffff" />
        <Circle x={0} y={-d * 0.26} radius={3.5} fill={stroke} />
      </>
    );
  }

  if (t === 'bathroom_vanity') {
    const basinW = Math.max(12, w * 0.34);
    const basinH = Math.max(10, d - 16);
    return (
      <>
        <Rect x={-hw + w * 0.09} y={-hd + 8} width={basinW} height={basinH} cornerRadius={8} stroke={stroke} strokeWidth={1.2} fill="rgba(255,255,255,0.65)" />
        <Rect x={hw - w * 0.09 - basinW} y={-hd + 8} width={basinW} height={basinH} cornerRadius={8} stroke={stroke} strokeWidth={1.2} fill="rgba(255,255,255,0.65)" />
      </>
    );
  }

  if (t === 'boiler') {
    return (
      <>
        <Circle x={0} y={0} radius={Math.min(hw, hd) * 0.45} stroke="#f59e0b" strokeWidth={1.5} fill="rgba(245,158,11,0.14)" />
        <Line points={[-6, hd - 5, 6, hd - 5]} stroke="#ef4444" strokeWidth={2} />
      </>
    );
  }

  if (t === 'boiler_pellet') {
    return (
      <>
        {/* Camera combustione */}
        <Circle x={0} y={2} radius={Math.min(hw, hd) * 0.42} stroke="#ea580c" strokeWidth={1.6} fill="rgba(234,88,12,0.18)" />
        {/* Canna fumaria posteriore Ø80 */}
        <Circle x={0} y={-hd + 7} radius={5} stroke="#475569" strokeWidth={1.4} fill="#94a3b8" />
        {/* Vetro frontale */}
        <Line points={[-hw * 0.45, hd - 3, hw * 0.45, hd - 3]} stroke="#fb923c" strokeWidth={2.5} />
      </>
    );
  }

  if (t === 'water_heater') {
    const r = Math.min(hw, hd) * 0.72;
    return (
      <>
        {/* Serbatoio cilindrico bollitore ACS */}
        <Circle x={0} y={0} radius={r} stroke="#0284c7" strokeWidth={1.4} fill="rgba(241,245,249,0.75)" />
        <Circle x={0} y={0} radius={r * 0.48} stroke="#ef4444" strokeWidth={1.3} fill="rgba(239,68,68,0.12)" />
        {/* Attacchi acqua fredda (blu) e calda (rosso) */}
        <Circle x={-r * 0.45} y={r * 0.55} radius={3.2} fill="#0284c7" />
        <Circle x={r * 0.45} y={r * 0.55} radius={3.2} fill="#ef4444" />
      </>
    );
  }

  if (t === 'heat_pump_monobloc' || t === 'heat_pump_split') {
    const isMono = t === 'heat_pump_monobloc';
    const accent = isMono ? '#0284c7' : '#0891b2';
    const fanR = Math.min(hw * 0.34, hd * 0.65);
    return (
      <>
        {/* Ventola frontale/centrale */}
        <Circle x={-hw * 0.22} y={0} radius={fanR} stroke={accent} strokeWidth={1.4} fill="rgba(14,165,233,0.1)" />
        <Line points={[-hw * 0.22 - fanR * 0.65, 0, -hw * 0.22 + fanR * 0.65, 0]} stroke={accent} strokeWidth={1.2} />
        <Line points={[-hw * 0.22, -fanR * 0.65, -hw * 0.22, fanR * 0.65]} stroke={accent} strokeWidth={1.2} />
        {/* Griglia scambiatore posteriore */}
        <Line points={[-hw + 4, -hd + 4, hw - 4, -hd + 4]} stroke={stroke} strokeWidth={1.3} dash={[4, 3]} />
        {/* Attacchi acqua (blu+rosso) per monoblocco o gas (ciano) per splittata */}
        {isMono ? (
          <>
            <Circle x={hw - 10} y={-4} radius={3.5} fill="#0284c7" />
            <Circle x={hw - 10} y={5} radius={3.5} fill="#ef4444" />
          </>
        ) : (
          <>
            <Circle x={hw - 10} y={-4} radius={3} fill="#06b6d4" />
            <Circle x={hw - 10} y={5} radius={3} fill="#f59e0b" />
          </>
        )}
      </>
    );
  }

  if (t === 'ac_split_high' || t === 'ac_split_low') {
    const isHigh = t === 'ac_split_high';
    const accent = isHigh ? '#0284c7' : '#0d9488';
    return (
      <>
        {/* Deflettore aria */}
        <Line
          points={[-hw + 6, hd - 4, hw - 6, hd - 4]}
          stroke={accent}
          strokeWidth={2}
        />
        {/* Frecce flusso aria */}
        {[-hw * 0.45, 0, hw * 0.45].map((fx, idx) => (
          <Line
            key={idx}
            points={[fx, hd, fx, hd + 6]}
            stroke={accent}
            strokeWidth={1.2}
            dash={isHigh ? [2, 2] : undefined}
            listening={false}
          />
        ))}
      </>
    );
  }

  if (t === 'radiator' || t === 'towel_warmer') {
    const fins = Math.max(4, Math.min(12, Math.floor(w / 9)));
    const accent = '#dc2626';
    return (
      <>
        {Array.from({ length: fins }).map((_, idx) => {
          const rx = -hw + 5 + (idx / Math.max(1, fins - 1)) * (w - 10);
          return (
            <Line
              key={idx}
              points={[rx, -hd + 2, rx, hd - 2]}
              stroke={accent}
              strokeWidth={1.3}
              opacity={0.75}
            />
          );
        })}
        <Line points={[-hw + 3, 0, hw - 3, 0]} stroke={stroke} strokeWidth={1} opacity={0.5} />
      </>
    );
  }

  if (t === 'manifold_water' || t === 'manifold_heating') {
    const isHeat = t === 'manifold_heating';
    const ports = isHeat ? 6 : 5;
    return (
      <>
        {/* Barre collettore mandata/calda (rosso) e ritorno/fredda (blu) */}
        <Line
          points={[-hw + 5, -hd * 0.35, hw - 5, -hd * 0.35]}
          stroke={isHeat ? '#dc2626' : '#ef4444'}
          strokeWidth={2.4}
        />
        <Line
          points={[-hw + 5, hd * 0.35, hw - 5, hd * 0.35]}
          stroke={isHeat ? '#2563eb' : '#0284c7'}
          strokeWidth={2.4}
        />
        {/* Valvoline / vie del collettore */}
        {Array.from({ length: ports }).map((_, idx) => {
          const px = -hw + 7 + (idx / Math.max(1, ports - 1)) * (w - 14);
          return (
            <React.Fragment key={idx}>
              <Circle x={px} y={-hd * 0.35} radius={2.2} fill={isHeat ? '#b91c1c' : '#dc2626'} />
              <Circle x={px} y={hd * 0.35} radius={2.2} fill={isHeat ? '#1d4ed8' : '#0369a1'} />
            </React.Fragment>
          );
        })}
      </>
    );
  }

  if (t === 'sofa_2' || t === 'sofa_3' || t === 'armchair') {
    const backD = Math.min(d * 0.25, 22);
    const armW = Math.min(w * 0.14, 16);
    const cushions = t === 'sofa_3' ? 3 : t === 'sofa_2' ? 2 : 1;
    const seatW = (w - armW * 2) / cushions;
    return (
      <>
        {/* Schienale */}
        <Rect x={-hw} y={-hd} width={w} height={backD} fill="rgba(0,0,0,0.14)" stroke={stroke} strokeWidth={1} />
        {/* Braccioli */}
        <Rect x={-hw} y={-hd + backD} width={armW} height={d - backD} fill="rgba(0,0,0,0.10)" stroke={stroke} strokeWidth={1} />
        <Rect x={hw - armW} y={-hd + backD} width={armW} height={d - backD} fill="rgba(0,0,0,0.10)" stroke={stroke} strokeWidth={1} />
        {/* Divisione cuscini */}
        {Array.from({ length: cushions - 1 }).map((_, idx) => {
          const lx = -hw + armW + seatW * (idx + 1);
          return (
            <Line
              key={idx}
              points={[lx, -hd + backD, lx, hd]}
              stroke={stroke}
              strokeWidth={1}
              opacity={0.65}
            />
          );
        })}
      </>
    );
  }

  if (t === 'bed_single' || t === 'bed_double') {
    const pillows = t === 'bed_double' ? 2 : 1;
    const pillowW = (w - 14) / pillows - 4;
    const pillowH = Math.min(d * 0.2, 34);
    return (
      <>
        {/* Testata */}
        <Rect x={-hw} y={-hd} width={w} height={8} fill="rgba(0,0,0,0.22)" />
        {/* Cuscini */}
        {Array.from({ length: pillows }).map((_, i) => (
          <Rect
            key={i}
            x={-hw + 7 + i * (pillowW + 6)}
            y={-hd + 12}
            width={Math.max(8, pillowW)}
            height={pillowH}
            cornerRadius={4}
            fill="#ffffff"
            opacity={0.85}
            stroke={stroke}
            strokeWidth={1}
          />
        ))}
        {/* Piumone */}
        <Line points={[-hw, -hd + pillowH + 22, hw, -hd + pillowH + 22]} stroke={stroke} strokeWidth={1.2} />
      </>
    );
  }

  if (t === 'kitchen_linear') {
    const sinkW = Math.min(w * 0.24, 52);
    const hobW = Math.min(w * 0.24, 52);
    return (
      <>
        {/* Lavello */}
        <Rect x={-hw + 12} y={-hd + 8} width={sinkW} height={d - 16} cornerRadius={3} stroke={stroke} strokeWidth={1.2} fill="rgba(255,255,255,0.45)" />
        {/* Piano cottura con 4 fuochi */}
        <Rect x={hw - hobW - 14} y={-hd + 8} width={hobW} height={d - 16} cornerRadius={2} stroke={stroke} strokeWidth={1.2} fill="rgba(15,23,42,0.18)" />
        {[0.3, 0.7].map((fx, i) =>
          [0.32, 0.68].map((fy, j) => (
            <Circle
              key={`${i}_${j}`}
              x={hw - hobW - 14 + hobW * fx}
              y={-hd + 8 + (d - 16) * fy}
              radius={5}
              stroke={stroke}
              strokeWidth={1}
            />
          ))
        )}
      </>
    );
  }

  if (t === 'wc') {
    return (
      <>
        <Rect x={-hw + 2} y={-hd + 2} width={w - 4} height={d * 0.3} cornerRadius={2} stroke={stroke} strokeWidth={1} fill="rgba(0,0,0,0.06)" />
        <Circle x={0} y={d * 0.14} radius={Math.min(w, d) * 0.34} stroke={stroke} strokeWidth={1.2} fill="#ffffff" />
      </>
    );
  }

  if (t === 'sink') {
    return (
      <Rect
        x={-hw + 8}
        y={-hd + 8}
        width={Math.max(8, w - 16)}
        height={Math.max(8, d - 16)}
        cornerRadius={8}
        stroke={stroke}
        strokeWidth={1.2}
        fill="rgba(255,255,255,0.6)"
      />
    );
  }

  if (t === 'shower') {
    return (
      <>
        <Line points={[-hw + 4, -hd + 4, hw - 4, hd - 4]} stroke={stroke} strokeWidth={1} opacity={0.5} />
        <Line points={[hw - 4, -hd + 4, -hw + 4, hd - 4]} stroke={stroke} strokeWidth={1} opacity={0.5} />
        <Circle x={0} y={0} radius={5} stroke={stroke} strokeWidth={1.2} />
      </>
    );
  }

  if (t === 'bathtub') {
    return (
      <Rect
        x={-hw + 8}
        y={-hd + 8}
        width={Math.max(10, w - 16)}
        height={Math.max(10, d - 16)}
        cornerRadius={16}
        stroke={stroke}
        strokeWidth={1.3}
        fill="rgba(255,255,255,0.5)"
      />
    );
  }

  if (t === 'plant') {
    return (
      <Circle
        x={0}
        y={0}
        radius={Math.min(hw, hd) * 0.85}
        fill="#3f7d52"
        stroke="#22543d"
        strokeWidth={1.5}
      />
    );
  }

  if (t === 'tv_stand') {
    return (
      <Rect
        x={-hw + 14}
        y={-4}
        width={Math.max(12, w - 28)}
        height={8}
        cornerRadius={2}
        fill="#0f172a"
      />
    );
  }

  if (t === 'stairs_straight') {
    const steps = 11;
    return (
      <>
        {Array.from({ length: steps }).map((_, i) => {
          const sy = -hd + ((i + 1) / (steps + 1)) * d;
          return (
            <Line
              key={i}
              points={[-hw, sy, hw, sy]}
              stroke={stroke}
              strokeWidth={1}
              opacity={0.7}
            />
          );
        })}
        {/* Freccia direzione salita */}
        <Line points={[0, hd - 10, 0, -hd + 10]} stroke={stroke} strokeWidth={1.6} />
        <Line points={[-6, -hd + 18, 0, -hd + 10, 6, -hd + 18]} stroke={stroke} strokeWidth={1.6} />
      </>
    );
  }

  if (t === 'stairs_l') {
    const landingW = w * 0.48;
    const landingH = d * 0.42;
    const firstIsRight = item.stairsFirstFlight === 'right';
    const landingX = firstIsRight ? hw - landingW : -hw;
    const upperStartX = firstIsRight ? -hw : -hw + landingW;
    const firstCenterX = landingX + landingW / 2;
    const midLandingY = -hd + landingH / 2;
    const endX = firstIsRight ? -hw + 8 : hw - 8;
    return (
      <>
        {/* Pianerottolo in alto (sinistra o destra in base alla 1ª rampa) */}
        <Rect
          x={landingX}
          y={-hd}
          width={landingW}
          height={landingH}
          fill="rgba(255,255,255,0.28)"
          stroke={stroke}
          strokeWidth={1.2}
        />
        {/* Gradini 1ª rampa verticale */}
        {Array.from({ length: 6 }).map((_, i) => {
          const sy = -hd + landingH + ((i + 1) / 7) * (d - landingH);
          return (
            <Line
              key={`v_${i}`}
              points={[landingX, sy, landingX + landingW, sy]}
              stroke={stroke}
              strokeWidth={1}
              opacity={0.75}
            />
          );
        })}
        {/* Gradini 2ª rampa orizzontale */}
        {Array.from({ length: 5 }).map((_, i) => {
          const sx = upperStartX + ((i + 1) / 6) * (w - landingW);
          return (
            <Line
              key={`h_${i}`}
              points={[sx, -hd, sx, -hd + landingH]}
              stroke={stroke}
              strokeWidth={1}
              opacity={0.75}
            />
          );
        })}
        {/* Freccia ad L con pallino inizio (1ª rampa) e punta salita */}
        <Circle x={firstCenterX} y={hd - 8} radius={3.2} fill={stroke} listening={false} />
        <Line
          points={[firstCenterX, hd - 8, firstCenterX, midLandingY, endX, midLandingY]}
          stroke={stroke}
          strokeWidth={1.6}
          listening={false}
        />
        <Line
          points={
            firstIsRight
              ? [endX + 6, midLandingY - 5, endX, midLandingY, endX + 6, midLandingY + 5]
              : [endX - 6, midLandingY - 5, endX, midLandingY, endX - 6, midLandingY + 5]
          }
          stroke={stroke}
          strokeWidth={1.6}
          listening={false}
        />
      </>
    );
  }

  if (t === 'stairs_u') {
    const landingH = d * 0.34;
    const flightW = w * 0.46;
    const firstIsRight = item.stairsFirstFlight === 'right';
    const firstCenterX = firstIsRight ? hw - flightW / 2 : -hw + flightW / 2;
    const secondCenterX = firstIsRight ? -hw + flightW / 2 : hw - flightW / 2;
    return (
      <>
        {/* Pianerottolo superiore */}
        <Rect
          x={-hw}
          y={-hd}
          width={w}
          height={landingH}
          fill="rgba(255,255,255,0.28)"
          stroke={stroke}
          strokeWidth={1.2}
        />
        {/* Evidenziazione leggera della 1ª rampa */}
        <Rect
          x={firstIsRight ? hw - flightW : -hw}
          y={-hd + landingH}
          width={flightW}
          height={d - landingH}
          fill="rgba(255,255,255,0.16)"
          listening={false}
        />
        {/* Divisorio centrale / tromba scale */}
        <Rect
          x={-w * 0.04}
          y={-hd + landingH}
          width={w * 0.08}
          height={d - landingH}
          fill="rgba(0,0,0,0.16)"
          stroke={stroke}
          strokeWidth={1}
        />
        {/* Gradini rampa sinistra e destra */}
        {Array.from({ length: 7 }).map((_, i) => {
          const sy = -hd + landingH + ((i + 1) / 8) * (d - landingH);
          return (
            <React.Fragment key={i}>
              <Line points={[-hw, sy, -hw + flightW, sy]} stroke={stroke} strokeWidth={1} opacity={0.75} />
              <Line points={[hw - flightW, sy, hw, sy]} stroke={stroke} strokeWidth={1} opacity={0.75} />
            </React.Fragment>
          );
        })}
        {/* Freccia a U con pallino di partenza sulla 1ª rampa e punta in uscita sulla 2ª */}
        <Circle x={firstCenterX} y={hd - 8} radius={3.2} fill={stroke} listening={false} />
        <Line
          points={[
            firstCenterX,
            hd - 8,
            firstCenterX,
            -hd + landingH / 2,
            secondCenterX,
            -hd + landingH / 2,
            secondCenterX,
            hd - 8,
          ]}
          stroke={stroke}
          strokeWidth={1.6}
          listening={false}
        />
        <Line
          points={[secondCenterX - 5, hd - 14, secondCenterX, hd - 8, secondCenterX + 5, hd - 14]}
          stroke={stroke}
          strokeWidth={1.6}
          listening={false}
        />
      </>
    );
  }

  if (t === 'stairs_retractable') {
    const stepCount = 9;
    return (
      <>
        {/* Telaio botola a soffitto (tratteggiato) */}
        <Rect
          x={-hw + 3}
          y={-hd + 3}
          width={Math.max(4, w - 6)}
          height={Math.max(4, d - 6)}
          stroke={stroke}
          strokeWidth={1.4}
          dash={[5, 3]}
          fill="rgba(255,255,255,0.22)"
        />
        {/* Montanti scala retrattile */}
        <Line points={[-hw * 0.62, -hd + 6, -hw * 0.62, hd - 6]} stroke={stroke} strokeWidth={2} />
        <Line points={[hw * 0.62, -hd + 6, hw * 0.62, hd - 6]} stroke={stroke} strokeWidth={2} />
        {/* Pioli / gradini */}
        {Array.from({ length: stepCount }).map((_, i) => {
          const sy = -hd + 8 + ((i + 0.5) / stepCount) * (d - 16);
          return (
            <Line
              key={i}
              points={[-hw * 0.62, sy, hw * 0.62, sy]}
              stroke={stroke}
              strokeWidth={1.2}
              opacity={0.85}
            />
          );
        })}
        {/* Freccia salita verso la botola */}
        <Line points={[0, hd - 9, 0, -hd + 9]} stroke={stroke} strokeWidth={1.5} listening={false} />
        <Line points={[-5, -hd + 15, 0, -hd + 9, 5, -hd + 15]} stroke={stroke} strokeWidth={1.5} listening={false} />
      </>
    );
  }

  if (t === 'garden_lawn') {
    const cols = Math.max(3, Math.min(8, Math.floor(w / 55)));
    const rows = Math.max(2, Math.min(6, Math.floor(d / 55)));
    return (
      <>
        <Rect
          x={-hw + 6}
          y={-hd + 6}
          width={Math.max(10, w - 12)}
          height={Math.max(10, d - 12)}
          cornerRadius={3}
          stroke="#2f6b3a"
          strokeWidth={1}
          dash={[6, 5]}
          opacity={0.55}
        />
        {Array.from({ length: cols }).map((_, i) =>
          Array.from({ length: rows }).map((__, j) => {
            const gx = -hw + ((i + 0.5) / cols) * w;
            const gy = -hd + ((j + 0.5) / rows) * d;
            return (
              <Line
                key={`g_${i}_${j}`}
                points={[gx - 4, gy + 3, gx - 2, gy - 3, gx, gy + 3, gx + 2, gy - 4, gx + 4, gy + 3]}
                stroke="#1e5628"
                strokeWidth={1}
                opacity={0.4}
              />
            );
          })
        )}
      </>
    );
  }

  if (t === 'garden_deck') {
    const planks = Math.max(4, Math.min(14, Math.floor(d / 18)));
    return (
      <>
        {Array.from({ length: planks - 1 }).map((_, i) => {
          const py = -hd + ((i + 1) / planks) * d;
          return (
            <Line
              key={`dk_${i}`}
              points={[-hw + 2, py, hw - 2, py]}
              stroke={stroke}
              strokeWidth={0.9}
              opacity={0.45}
            />
          );
        })}
        <Rect
          x={-hw + 3}
          y={-hd + 3}
          width={Math.max(8, w - 6)}
          height={Math.max(8, d - 6)}
          stroke={stroke}
          strokeWidth={1}
          opacity={0.35}
        />
      </>
    );
  }

  if (t === 'garden_pool') {
    const rim = Math.max(8, Math.min(18, Math.min(w, d) * 0.08));
    const iw = Math.max(16, w - rim * 2);
    const id = Math.max(16, d - rim * 2);
    return (
      <>
        {/* Bordo pavimentato piscina */}
        <Rect
          x={-hw}
          y={-hd}
          width={w}
          height={d}
          cornerRadius={6}
          fill="#e2ddd3"
          stroke={stroke}
          strokeWidth={1.2}
        />
        {/* Vasca acqua azzurra */}
        <Rect
          x={-iw / 2}
          y={-id / 2}
          width={iw}
          height={id}
          cornerRadius={4}
          fill={item.color}
          opacity={0.88}
          stroke="#0284c7"
          strokeWidth={1.3}
        />
        {/* Riflessi/onde acqua */}
        {[-0.25, 0, 0.25].map((ry, idx) => (
          <Line
            key={`wv_${idx}`}
            points={[
              -iw * 0.34,
              id * ry,
              -iw * 0.14,
              id * ry - 4,
              iw * 0.08,
              id * ry + 4,
              iw * 0.32,
              id * ry - 2,
            ]}
            stroke="#e0f2fe"
            strokeWidth={1.5}
            opacity={0.75}
            tension={0.4}
          />
        ))}
        {/* Scaletta piscina sul lato destro */}
        <Line points={[iw / 2 - 12, -10, iw / 2 + 2, -10]} stroke="#475569" strokeWidth={2} />
        <Line points={[iw / 2 - 12, 10, iw / 2 + 2, 10]} stroke="#475569" strokeWidth={2} />
        <Line points={[iw / 2 - 8, -10, iw / 2 - 8, 10]} stroke="#64748b" strokeWidth={1.4} />
        <Line points={[iw / 2 - 3, -10, iw / 2 - 3, 10]} stroke="#64748b" strokeWidth={1.4} />
      </>
    );
  }

  if (t === 'garden_pergola') {
    const slats = Math.max(5, Math.min(12, Math.floor(d / 28)));
    const post = 9;
    return (
      <>
        {/* Listelli copertura pergola */}
        {Array.from({ length: slats }).map((_, i) => {
          const sy = -hd + ((i + 0.5) / slats) * d;
          return (
            <Line
              key={`pg_${i}`}
              points={[-hw + 4, sy, hw - 4, sy]}
              stroke={stroke}
              strokeWidth={1.2}
              dash={[6, 4]}
              opacity={0.55}
            />
          );
        })}
        {/* 4 pilastri angolari */}
        {[
          [-hw, -hd],
          [hw - post, -hd],
          [-hw, hd - post],
          [hw - post, hd - post],
        ].map(([px, py], idx) => (
          <Rect
            key={`pp_${idx}`}
            x={px}
            y={py}
            width={post}
            height={post}
            fill={item.color}
            stroke={stroke}
            strokeWidth={1.2}
          />
        ))}
      </>
    );
  }

  if (t === 'garden_umbrella') {
    const r = Math.min(hw, hd) * 0.96;
    const spokes = 8;
    return (
      <>
        {Array.from({ length: spokes }).map((_, i) => {
          const a = (i / spokes) * Math.PI * 2;
          return (
            <Line
              key={`um_${i}`}
              points={[0, 0, Math.cos(a) * r, Math.sin(a) * r]}
              stroke={stroke}
              strokeWidth={1}
              opacity={0.55}
            />
          );
        })}
        <Circle x={0} y={0} radius={5} fill="#475569" stroke={stroke} strokeWidth={1} />
      </>
    );
  }

  if (t === 'garden_table') {
    const slats = 5;
    return (
      <>
        {Array.from({ length: slats - 1 }).map((_, i) => {
          const sy = -hd + ((i + 1) / slats) * d;
          return (
            <Line
              key={`gt_${i}`}
              points={[-hw + 4, sy, hw - 4, sy]}
              stroke={stroke}
              strokeWidth={0.9}
              opacity={0.5}
            />
          );
        })}
        <Rect
          x={-hw + 4}
          y={-hd + 4}
          width={Math.max(8, w - 8)}
          height={Math.max(8, d - 8)}
          stroke={stroke}
          strokeWidth={1}
          opacity={0.4}
        />
      </>
    );
  }

  if (t === 'garden_chair') {
    const backD = Math.min(d * 0.24, 12);
    const armW = Math.min(w * 0.16, 8);
    return (
      <>
        <Rect x={-hw} y={-hd} width={w} height={backD} fill="rgba(0,0,0,0.18)" stroke={stroke} strokeWidth={1} />
        <Rect x={-hw} y={-hd + backD} width={armW} height={d - backD} fill="rgba(0,0,0,0.12)" stroke={stroke} strokeWidth={1} />
        <Rect x={hw - armW} y={-hd + backD} width={armW} height={d - backD} fill="rgba(0,0,0,0.12)" stroke={stroke} strokeWidth={1} />
      </>
    );
  }

  if (t === 'garden_sofa') {
    const backD = Math.min(d * 0.25, 20);
    const armW = Math.min(w * 0.12, 14);
    const seatW = (w - armW * 2) / 3;
    return (
      <>
        <Rect x={-hw} y={-hd} width={w} height={backD} fill="rgba(120,82,48,0.28)" stroke={stroke} strokeWidth={1} />
        <Rect x={-hw} y={-hd + backD} width={armW} height={d - backD} fill="rgba(120,82,48,0.22)" stroke={stroke} strokeWidth={1} />
        <Rect x={hw - armW} y={-hd + backD} width={armW} height={d - backD} fill="rgba(120,82,48,0.22)" stroke={stroke} strokeWidth={1} />
        <Line points={[-hw + armW + seatW, -hd + backD, -hw + armW + seatW, hd]} stroke={stroke} strokeWidth={1} opacity={0.65} />
        <Line points={[-hw + armW + seatW * 2, -hd + backD, -hw + armW + seatW * 2, hd]} stroke={stroke} strokeWidth={1} opacity={0.65} />
      </>
    );
  }

  if (t === 'garden_sunbed') {
    const backH = d * 0.34;
    return (
      <>
        {/* Schienale reclinabile */}
        <Rect
          x={-hw + 4}
          y={-hd + 4}
          width={Math.max(8, w - 8)}
          height={Math.max(10, backH - 4)}
          cornerRadius={3}
          fill="rgba(255,255,255,0.45)"
          stroke={stroke}
          strokeWidth={1}
        />
        {/* Cuscino poggiatesta */}
        <Rect
          x={-hw + 10}
          y={-hd + 10}
          width={Math.max(8, w - 20)}
          height={Math.min(18, d * 0.1)}
          cornerRadius={4}
          fill="#ffffff"
          opacity={0.85}
          stroke={stroke}
          strokeWidth={1}
        />
        {/* Giunzione reclinabile */}
        <Line points={[-hw + 2, -hd + backH + 4, hw - 2, -hd + backH + 4]} stroke={stroke} strokeWidth={1.3} />
      </>
    );
  }

  if (t === 'garden_bench') {
    return (
      <>
        <Rect x={-hw} y={-hd} width={w} height={Math.max(8, d * 0.24)} fill="rgba(0,0,0,0.18)" stroke={stroke} strokeWidth={1} />
        {[-0.08, 0.18].map((ry, idx) => (
          <Line
            key={`bn_${idx}`}
            points={[-hw + 6, d * ry, hw - 6, d * ry]}
            stroke={stroke}
            strokeWidth={1}
            opacity={0.55}
          />
        ))}
        <Rect x={-hw} y={-hd} width={7} height={d} fill="#334155" opacity={0.65} />
        <Rect x={hw - 7} y={-hd} width={7} height={d} fill="#334155" opacity={0.65} />
      </>
    );
  }

  if (t === 'garden_bbq') {
    const grillW = w * 0.5;
    const grillH = d * 0.72;
    return (
      <>
        {/* Griglia centrale */}
        <Rect
          x={-grillW / 2}
          y={-grillH / 2}
          width={grillW}
          height={grillH}
          cornerRadius={3}
          fill="#1e293b"
          stroke={stroke}
          strokeWidth={1.2}
        />
        {[-0.3, -0.1, 0.1, 0.3].map((rx, idx) => (
          <Line
            key={`bq_${idx}`}
            points={[grillW * rx, -grillH / 2 + 3, grillW * rx, grillH / 2 - 3]}
            stroke="#94a3b8"
            strokeWidth={1.2}
          />
        ))}
        {/* Manopole frontali */}
        {[-10, 0, 10].map((kx, idx) => (
          <Circle key={`kn_${idx}`} x={kx} y={hd - 5} radius={2.5} fill="#ef4444" />
        ))}
      </>
    );
  }

  if (t === 'garden_tree') {
    const r = Math.min(hw, hd) * 0.88;
    const lobes = 7;
    return (
      <>
        {Array.from({ length: lobes }).map((_, i) => {
          const a = (i / lobes) * Math.PI * 2;
          return (
            <Circle
              key={`tr_${i}`}
              x={Math.cos(a) * r * 0.42}
              y={Math.sin(a) * r * 0.42}
              radius={r * 0.48}
              fill={i % 2 === 0 ? '#3d7a42' : '#4d8f52'}
              opacity={0.72}
              stroke="#1e4620"
              strokeWidth={0.9}
            />
          );
        })}
        <Circle x={0} y={0} radius={Math.max(4, r * 0.14)} fill="#6b4423" stroke="#3f2713" strokeWidth={1} />
      </>
    );
  }

  if (t === 'garden_hedge') {
    const count = Math.max(3, Math.min(9, Math.round(w / Math.max(20, d * 0.85))));
    const r = Math.min(hd * 0.92, (w / count) * 0.62);
    return (
      <>
        {Array.from({ length: count }).map((_, i) => {
          const cx = -hw + ((i + 0.5) / count) * w;
          return (
            <Circle
              key={`hg_${i}`}
              x={cx}
              y={i % 2 === 0 ? -2 : 2}
              radius={r}
              fill={i % 2 === 0 ? '#2f6b3a' : '#3a7d44'}
              stroke="#1b4322"
              strokeWidth={1}
              opacity={0.85}
            />
          );
        })}
      </>
    );
  }

  if (t === 'garden_planter') {
    const count = Math.max(2, Math.min(5, Math.round(w / 32)));
    const r = Math.min(hd * 0.62, 14);
    return (
      <>
        <Rect
          x={-hw + 4}
          y={-hd + 4}
          width={Math.max(8, w - 8)}
          height={Math.max(8, d - 8)}
          cornerRadius={2}
          fill="#5c4033"
          opacity={0.65}
        />
        {Array.from({ length: count }).map((_, i) => {
          const px = -hw + ((i + 0.5) / count) * w;
          return (
            <React.Fragment key={`pl_${i}`}>
              <Circle x={px} y={0} radius={r} fill="#3f7d4c" stroke="#1e4d2b" strokeWidth={1} />
              <Circle x={px + 2} y={-2} radius={2.6} fill={i % 2 === 0 ? '#f472b6' : '#fbbf24'} />
            </React.Fragment>
          );
        })}
      </>
    );
  }

  if (t === 'garden_fence') {
    const posts = Math.max(3, Math.min(10, Math.round(w / 45)));
    return (
      <>
        <Line points={[-hw, 0, hw, 0]} stroke={stroke} strokeWidth={2} />
        {Array.from({ length: posts }).map((_, i) => {
          const px = -hw + (i / Math.max(1, posts - 1)) * w;
          return (
            <Rect
              key={`fn_${i}`}
              x={px - 3.5}
              y={-Math.max(4, hd)}
              width={7}
              height={Math.max(8, d)}
              fill={item.color}
              stroke={stroke}
              strokeWidth={1}
            />
          );
        })}
      </>
    );
  }

  if (t === 'garden_lamp') {
    const r = Math.min(hw, hd) * 0.78;
    return (
      <>
        <Circle x={0} y={0} radius={r} fill="#fef08a" stroke="#ca8a04" strokeWidth={1.4} opacity={0.9} />
        <Circle x={0} y={0} radius={r * 0.4} fill="#ffffff" />
      </>
    );
  }

  if (t === 'garden_firepit') {
    const r = Math.min(hw, hd) * 0.85;
    return (
      <>
        <Circle x={0} y={0} radius={r * 0.66} fill="#1e293b" stroke="#475569" strokeWidth={1.3} />
        <Line points={[-r * 0.35, -r * 0.25, r * 0.35, r * 0.25]} stroke="#78350f" strokeWidth={3} />
        <Line points={[r * 0.35, -r * 0.25, -r * 0.35, r * 0.25]} stroke="#92400e" strokeWidth={3} />
        <Circle x={0} y={0} radius={r * 0.32} fill="#f97316" opacity={0.9} />
        <Circle x={0} y={0} radius={r * 0.16} fill="#fde047" />
      </>
    );
  }

  if (t === 'fireplace_classic' || t === 'fireplace_modern' || t === 'fireplace_bio') {
    const boxW = t === 'fireplace_modern' ? w * 0.76 : w * 0.62;
    const boxD = Math.max(10, d * 0.56);
    return (
      <>
        {/* Basamento / mensola focolare */}
        <Rect
          x={-hw + 3}
          y={-hd + 3}
          width={Math.max(10, w - 6)}
          height={Math.max(8, d - 6)}
          cornerRadius={2}
          stroke={stroke}
          strokeWidth={1}
          opacity={0.5}
        />
        {/* Camera di combustione / bruciatore */}
        <Rect
          x={-boxW / 2}
          y={-boxD / 2 + 2}
          width={boxW}
          height={boxD}
          cornerRadius={2}
          fill="#1e293b"
          stroke={stroke}
          strokeWidth={1.2}
        />
        {/* Fiamma stilizzata arancio-oro */}
        <Line
          points={[-boxW * 0.36, 2, boxW * 0.36, 2]}
          stroke="#f97316"
          strokeWidth={t === 'fireplace_modern' ? 3.5 : 4.5}
          lineCap="round"
        />
        <Line
          points={[-boxW * 0.22, 2, boxW * 0.22, 2]}
          stroke="#fde047"
          strokeWidth={2}
          lineCap="round"
        />
      </>
    );
  }

  if (t === 'fireplace_corner') {
    return (
      <>
        {/* Corpo angolare smussato */}
        <Line
          points={[-hw, -hd, hw, -hd, hw, -hd + d * 0.3, -hw + w * 0.3, hd, -hw, hd]}
          closed
          fill="rgba(0,0,0,0.08)"
          stroke={stroke}
          strokeWidth={1.4}
        />
        {/* Bocca focolare diagonale */}
        <Line
          points={[hw * 0.55, -hd + d * 0.28, -hw + w * 0.28, hd * 0.55]}
          stroke="#1e293b"
          strokeWidth={4}
          lineCap="round"
        />
        {/* Bagliore fiamma */}
        <Circle x={-hw * 0.12} y={-hd * 0.12} radius={Math.min(hw, hd) * 0.28} fill="#f97316" opacity={0.85} />
        <Circle x={-hw * 0.12} y={-hd * 0.12} radius={Math.min(hw, hd) * 0.13} fill="#fde047" />
      </>
    );
  }

  if (
    t === 'balcony_railing' ||
    t === 'balcony_glass' ||
    t === 'balcony_wall' ||
    t === 'balcony_arches' ||
    t === 'terrace_slab'
  ) {
    const sides = item.balconySides ?? '3_sides';
    const hasFront = sides !== 'none';
    const hasLeft = sides === '3_sides' || sides === '2_left' || sides === '4_all';
    const hasRight = sides === '3_sides' || sides === '2_right' || sides === '4_all';
    const hasBack = sides === '4_all';

    const tileCols = Math.max(3, Math.min(12, Math.floor(w / 42)));
    const tileRows = Math.max(2, Math.min(8, Math.floor(d / 42)));
    const railColor =
      t === 'balcony_glass' || t === 'terrace_slab'
        ? '#0284c7'
        : t === 'balcony_wall' || t === 'balcony_arches'
          ? '#475569'
          : '#1e293b';
    const railThick = t === 'balcony_arches' ? 9 : t === 'balcony_wall' ? 7 : 4.5;

    const frontArches =
      t === 'balcony_arches'
        ? Math.max(1, item.archCount ?? Math.max(1, Math.round(item.width / 1.85)))
        : 0;
    const sideArches =
      t === 'balcony_arches' ? Math.max(1, Math.round(item.depth / 1.85)) : 0;

    return (
      <>
        {/* Griglia piastrelle da esterno */}
        {Array.from({ length: tileCols - 1 }).map((_, i) => {
          const tx = -hw + ((i + 1) / tileCols) * w;
          return (
            <Line
              key={`btc_${i}`}
              points={[tx, -hd + 2, tx, hd - 2]}
              stroke={stroke}
              strokeWidth={0.6}
              opacity={0.28}
            />
          );
        })}
        {Array.from({ length: tileRows - 1 }).map((_, i) => {
          const ty = -hd + ((i + 1) / tileRows) * d;
          return (
            <Line
              key={`btr_${i}`}
              points={[-hw + 2, ty, hw - 2, ty]}
              stroke={stroke}
              strokeWidth={0.6}
              opacity={0.28}
            />
          );
        })}

        {/* Parapetti / muretti sui lati attivi (front = +Y in Konva, back = -Y lato muro) */}
        {hasFront && (
          <Rect
            x={-hw}
            y={hd - railThick}
            width={w}
            height={railThick}
            fill={railColor}
            opacity={t === 'balcony_glass' || t === 'terrace_slab' ? 0.65 : 0.78}
          />
        )}
        {hasLeft && (
          <Rect
            x={-hw}
            y={-hd}
            width={railThick}
            height={d}
            fill={railColor}
            opacity={t === 'balcony_glass' || t === 'terrace_slab' ? 0.65 : 0.78}
          />
        )}
        {hasRight && (
          <Rect
            x={hw - railThick}
            y={-hd}
            width={railThick}
            height={d}
            fill={railColor}
            opacity={t === 'balcony_glass' || t === 'terrace_slab' ? 0.65 : 0.78}
          />
        )}
        {hasBack && (
          <Rect
            x={-hw}
            y={-hd}
            width={w}
            height={railThick}
            fill={railColor}
            opacity={t === 'balcony_glass' || t === 'terrace_slab' ? 0.65 : 0.78}
          />
        )}

        {/* Pilastri e proiezione archi in pianta per il loggiato ad archi */}
        {t === 'balcony_arches' && (
          <>
            {hasFront && (
              <>
                <Line
                  points={[-hw + railThick, hd - railThick / 2, hw - railThick, hd - railThick / 2]}
                  stroke="#f8fafc"
                  strokeWidth={1.3}
                  dash={[5, 4]}
                />
                {Array.from({ length: frontArches + 1 }).map((_, i) => {
                  const px = -hw + (i / frontArches) * (w - railThick);
                  return (
                    <Rect
                      key={`baf_${i}`}
                      x={px}
                      y={hd - railThick - 1}
                      width={railThick + 1}
                      height={railThick + 2}
                      fill="#1e293b"
                    />
                  );
                })}
              </>
            )}
            {hasBack && (
              <>
                <Line
                  points={[-hw + railThick, -hd + railThick / 2, hw - railThick, -hd + railThick / 2]}
                  stroke="#f8fafc"
                  strokeWidth={1.3}
                  dash={[5, 4]}
                />
                {Array.from({ length: frontArches + 1 }).map((_, i) => {
                  const px = -hw + (i / frontArches) * (w - railThick);
                  return (
                    <Rect
                      key={`bab_${i}`}
                      x={px}
                      y={-hd - 1}
                      width={railThick + 1}
                      height={railThick + 2}
                      fill="#1e293b"
                    />
                  );
                })}
              </>
            )}
            {hasLeft && (
              <>
                <Line
                  points={[-hw + railThick / 2, -hd + railThick, -hw + railThick / 2, hd - railThick]}
                  stroke="#f8fafc"
                  strokeWidth={1.3}
                  dash={[5, 4]}
                />
                {Array.from({ length: sideArches + 1 }).map((_, i) => {
                  const py = -hd + (i / sideArches) * (d - railThick);
                  return (
                    <Rect
                      key={`bal_${i}`}
                      x={-hw - 1}
                      y={py}
                      width={railThick + 2}
                      height={railThick + 1}
                      fill="#1e293b"
                    />
                  );
                })}
              </>
            )}
            {hasRight && (
              <>
                <Line
                  points={[hw - railThick / 2, -hd + railThick, hw - railThick / 2, hd - railThick]}
                  stroke="#f8fafc"
                  strokeWidth={1.3}
                  dash={[5, 4]}
                />
                {Array.from({ length: sideArches + 1 }).map((_, i) => {
                  const py = -hd + (i / sideArches) * (d - railThick);
                  return (
                    <Rect
                      key={`bar_${i}`}
                      x={hw - railThick - 1}
                      y={py}
                      width={railThick + 2}
                      height={railThick + 1}
                      fill="#1e293b"
                    />
                  );
                })}
              </>
            )}
            {/* Diagonali leggere se il loggiato è coperto */}
            {item.balconyHasRoof !== false && (
              <>
                <Line points={[-hw + 6, -hd + 6, hw - 6, hd - 6]} stroke={stroke} strokeWidth={0.7} dash={[6, 6]} opacity={0.26} />
                <Line points={[hw - 6, -hd + 6, -hw + 6, hd - 6]} stroke={stroke} strokeWidth={0.7} dash={[6, 6]} opacity={0.26} />
              </>
            )}
          </>
        )}

        {/* Piletta scarico pioggia simbolica */}
        <Circle x={hw - 16} y={hd - 16} radius={3.2} stroke={stroke} strokeWidth={1} opacity={0.5} />
      </>
    );
  }

  if (t === 'arch_parapet_wall') {
    const count = Math.max(1, item.archCount ?? Math.max(1, Math.round(item.width / 1.85)));
    const pierPx = Math.max(8, Math.min(18, d * 0.95));
    return (
      <>
        {/* Proiezione superiore degli archi (tratteggio architettonico) */}
        <Line points={[-hw + 2, -hd * 0.45, hw - 2, -hd * 0.45]} stroke={stroke} strokeWidth={1.1} dash={[5, 4]} opacity={0.7} />
        <Line points={[-hw + 2, hd * 0.45, hw - 2, hd * 0.45]} stroke={stroke} strokeWidth={1.1} dash={[5, 4]} opacity={0.7} />
        {/* Pilastri strutturali pieni agli estremi e tra le arcate */}
        {Array.from({ length: count + 1 }).map((_, i) => {
          const px = -hw + (i / count) * (w - pierPx);
          return (
            <Rect
              key={`apw_${i}`}
              x={px}
              y={-hd}
              width={pierPx}
              height={d}
              fill="#334155"
              stroke={stroke}
              strokeWidth={1}
            />
          );
        })}
      </>
    );
  }

  if (t === 'railing_metal' || t === 'railing_glass' || t === 'parapet_wall') {
    const posts = Math.max(2, Math.min(10, Math.round(w / 45)));
    const accent = t === 'railing_glass' ? '#0284c7' : t === 'parapet_wall' ? '#64748b' : '#1e293b';
    return (
      <>
        <Line points={[-hw, 0, hw, 0]} stroke={accent} strokeWidth={t === 'parapet_wall' ? 4 : 2.2} />
        {t !== 'parapet_wall' &&
          Array.from({ length: posts }).map((_, i) => {
            const px = -hw + (i / Math.max(1, posts - 1)) * w;
            return <Circle key={`rlp_${i}`} x={px} y={0} radius={2.6} fill={accent} />;
          })}
      </>
    );
  }

  return null;
};

export const FurnitureLayer: React.FC<FurnitureLayerProps> = ({
  furniture,
  selectedIds,
  conflicts,
  interactive,
  isDark,
  onSelect,
  onDragStart,
  onDragMove,
  onDragEnd,
  onRotateStart,
  onRotateMove,
  onRotateEnd,
}) => {
  const selectedSet = new Set(selectedIds);

  // Disegna prima superfici a terra (tappeti, prato, pedane, balconi/terrazze), poi pergole, poi gli arredi sopra
  const getLayerOrder = (gt: Furniture['geometryType']) => {
    if (
      gt === 'rug' ||
      gt === 'garden_lawn' ||
      gt === 'garden_deck' ||
      gt === 'balcony_railing' ||
      gt === 'balcony_glass' ||
      gt === 'balcony_wall' ||
      gt === 'balcony_arches' ||
      gt === 'terrace_slab'
    ) {
      return 0;
    }
    if (gt === 'garden_pergola') return 1;
    return 2;
  };
  const orderedFurniture = [...furniture].sort(
    (a, b) => getLayerOrder(a.geometryType) - getLayerOrder(b.geometryType)
  );

  return (
    <Group>
      {orderedFurniture.map((item) => {
        const pos = pointMetersToWorld({ x: item.x, y: item.y });
        const w = Math.max(16, metersToWorld(item.width));
        const d = Math.max(16, metersToWorld(item.depth));
        const isSelected = selectedSet.has(item.id);
        const conflictReason = conflicts[item.id];
        const hasConflict = Boolean(conflictReason);
        const isLShaped = L_SHAPED_TYPES.has(item.geometryType);
        const isRound =
          item.geometryType === 'plant' ||
          item.geometryType === 'dining_table_round' ||
          item.geometryType === 'water_heater' ||
          item.geometryType === 'garden_umbrella' ||
          item.geometryType === 'garden_tree' ||
          item.geometryType === 'garden_lamp' ||
          item.geometryType === 'garden_firepit';
        const isRug =
          item.geometryType === 'rug' ||
          item.geometryType === 'garden_lawn' ||
          item.geometryType === 'garden_deck' ||
          item.geometryType === 'balcony_railing' ||
          item.geometryType === 'balcony_glass' ||
          item.geometryType === 'balcony_wall' ||
          item.geometryType === 'balcony_arches' ||
          item.geometryType === 'terrace_slab';
        const isCanopy = item.geometryType === 'garden_pergola';

        const lShapePts = isLShaped
          ? getLShapePoints(
              w,
              d,
              item.geometryType === 'sofa_l'
                ? Math.min(d * 0.52, Math.max(40, d * 0.5))
                : item.geometryType === 'wardrobe_corner'
                  ? Math.min(d * 0.45, 62)
                  : Math.min(d * 0.42, 68),
              item.geometryType === 'sofa_l'
                ? Math.min(w * 0.4, Math.max(40, w * 0.36))
                : item.geometryType === 'wardrobe_corner'
                  ? Math.min(w * 0.35, 62)
                  : item.geometryType === 'kitchen_peninsula'
                    ? Math.min(w * 0.34, 72)
                    : Math.min(w * 0.36, 68),
              Boolean(item.mirrored)
            )
          : null;

        const strokeColor = hasConflict
          ? '#dc2626'
          : isSelected
            ? '#2563eb'
            : isDark
              ? '#475569'
              : '#334155';

        const handleOffsetY = -d / 2 - 24;

        return (
          <Group
            key={item.id}
            x={pos.x}
            y={pos.y}
            rotation={item.rotation}
            draggable={interactive}
            listening={interactive}
            onClick={(e) => {
              if (!interactive) return;
              e.cancelBubble = true;
              onSelect(item.id, Boolean(e.evt.shiftKey));
            }}
            onTap={(e) => {
              if (!interactive) return;
              e.cancelBubble = true;
              onSelect(item.id, false);
            }}
            onDragStart={(e) => {
              e.cancelBubble = true;
              if (!isSelected) {
                onSelect(item.id, false);
              }
              onDragStart();
            }}
            onDragMove={(e) => {
              e.cancelBubble = true;
              const node = e.target;
              onDragMove(item, { x: node.x() / 100, y: node.y() / 100 });
            }}
            onDragEnd={(e) => {
              e.cancelBubble = true;
              onDragEnd();
            }}
          >
            {/* Ombra morbida sotto il mobile */}
            {!isRug && (
              isLShaped && lShapePts ? (
                <Line
                  points={lShapePts}
                  x={2}
                  y={3}
                  closed
                  fill="rgba(15, 23, 42, 0.14)"
                  listening={false}
                />
              ) : (
                <Rect
                  x={-w / 2 + 2}
                  y={-d / 2 + 3}
                  width={w}
                  height={d}
                  cornerRadius={isRound ? Math.min(w, d) / 2 : 4}
                  fill="rgba(15, 23, 42, 0.14)"
                  listening={false}
                />
              )
            )}

            {/* Sagoma base */}
            {isLShaped && lShapePts ? (
              <Line
                points={lShapePts}
                closed
                fill={hasConflict ? 'rgba(239, 68, 68, 0.28)' : item.color}
                opacity={hasConflict ? 1 : 0.9}
                stroke={strokeColor}
                strokeWidth={hasConflict || isSelected ? 2.5 : 1.3}
              />
            ) : (
              <Rect
                x={-w / 2}
                y={-d / 2}
                width={w}
                height={d}
                cornerRadius={isRound ? Math.min(w, d) / 2 : 4}
                fill={hasConflict ? 'rgba(239, 68, 68, 0.28)' : item.color}
                opacity={hasConflict ? 1 : isCanopy ? 0.24 : isRug ? 0.58 : 0.88}
                stroke={strokeColor}
                strokeWidth={hasConflict || isSelected ? 2.5 : isRug ? 1 : 1.3}
              />
            )}

            {/* Dettaglio architettonico */}
            <FurniturePlanDetail item={item} w={w} d={d} stroke={strokeColor} />

            {/* Indicatore lato frontale */}
            <Line
              points={[-Math.min(10, w * 0.2), d / 2 - 3, Math.min(10, w * 0.2), d / 2 - 3]}
              stroke={strokeColor}
              strokeWidth={1.5}
              opacity={0.5}
              listening={false}
            />

            {/* Etichetta nome mobile */}
            <Text
              x={-w / 2 + 2}
              y={-7}
              width={Math.max(12, w - 4)}
              align="center"
              text={item.name}
              fontSize={Math.max(9, Math.min(11, w / 9))}
              fontStyle="600"
              fill={hasConflict ? '#991b1b' : '#0f172a'}
              listening={false}
              ellipsis
            />

            {/* Maniglia di rotazione quando è selezionato singolarmente */}
            {interactive && isSelected && selectedIds.length === 1 && (
              <Group>
                <Line
                  points={[0, -d / 2, 0, handleOffsetY + 6]}
                  stroke="#2563eb"
                  strokeWidth={1.5}
                  listening={false}
                />
                <Circle
                  x={0}
                  y={handleOffsetY}
                  radius={7}
                  fill="#ffffff"
                  stroke="#2563eb"
                  strokeWidth={2.5}
                  draggable
                  onDragStart={(e) => {
                    e.cancelBubble = true;
                    onRotateStart();
                  }}
                  onDragMove={(e) => {
                    e.cancelBubble = true;
                    const stage = e.target.getStage();
                    const layer = e.target.getLayer();
                    if (!stage || !layer) return;
                    const transform = layer.getAbsoluteTransform().copy().invert();
                    const pointer = stage.getPointerPosition();
                    if (!pointer) return;
                    const worldPt = transform.point(pointer);
                    const angleRad = Math.atan2(worldPt.y - pos.y, worldPt.x - pos.x);
                    // La maniglia si trova a -90° rispetto a +X
                    let deg = (angleRad * 180) / Math.PI + 90;
                    if (!e.evt.shiftKey) {
                      deg = Math.round(deg / 5) * 5;
                    }
                    deg = ((deg % 360) + 360) % 360;
                    // Mantieni la maniglia ancorata localmente
                    e.target.position({ x: 0, y: handleOffsetY });
                    onRotateMove(item.id, deg);
                  }}
                  onDragEnd={(e) => {
                    e.cancelBubble = true;
                    e.target.position({ x: 0, y: handleOffsetY });
                    onRotateEnd();
                  }}
                />
              </Group>
            )}
          </Group>
        );
      })}
    </Group>
  );
};
