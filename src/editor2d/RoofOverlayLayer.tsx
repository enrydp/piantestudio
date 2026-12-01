/**
 * Layer 2D (Konva) per la progettazione di Sottotetti / Mansarde abitabili:
 * - Fascia a bassa altezza (h < 1.50 m) evidenziata in trasparenza per posizionare ripostigli/armadi bassi
 * - Linee di iso-altezza (1.50 m, 2.00 m, 2.40 m) con etichette leggibili a qualunque zoom
 * - Linea di colmo, displuvi (4 falde) e frecce direzione pendenza in gradi
 * - Lucernari / finestre da tetto (tipo Velux) interattivi (selezionabili e trascinabili in pianta)
 * - Badge di abitabilità per stanza (altezza media ponderata + superficie utile >= 1.50 m)
 */
import React, { useMemo } from 'react';
import { Arrow, Group, Line, Rect, Text } from 'react-konva';
import type { RoofConfig, RoofSkylight, Wall } from '../types/project';
import { metersToWorld, worldToMeters } from '../utils/scale';
import {
  computeRoofOverlay2D,
  computeRoomAtticMetrics,
  getRoofFootprintBounds,
  getRoofSlopeInfoAt,
} from '../utils/roof';
import type { DetectedRoom } from '../utils/rooms';

interface RoofOverlayLayerProps {
  roof?: RoofConfig;
  walls: Wall[];
  fallbackWalls?: Wall[];
  rooms: DetectedRoom[];
  scale: number;
  isDark: boolean;
  selectedSkylightId: string | null;
  interactiveSkylights: boolean;
  onSelectSkylight: (id: string) => void;
  onSkylightDragStart: () => void;
  onSkylightDragMove: (id: string, xMeters: number, yMeters: number) => void;
  onSkylightDragEnd: () => void;
}

export const RoofOverlayLayer: React.FC<RoofOverlayLayerProps> = React.memo(
  ({
    roof,
    walls,
    fallbackWalls,
    rooms,
    scale,
    isDark,
    selectedSkylightId,
    interactiveSkylights,
    onSelectSkylight,
    onSkylightDragStart,
    onSkylightDragMove,
    onSkylightDragEnd,
  }) => {
    const activeWalls = useMemo(() => walls.filter((w) => !w.demolished), [walls]);
    const effectiveRoofWalls =
      activeWalls.length > 0 ? activeWalls : fallbackWalls ?? [];
    const bounds = useMemo(
      () => getRoofFootprintBounds(effectiveRoofWalls),
      [effectiveRoofWalls]
    );

    const overlay = useMemo(() => {
      if (!roof?.enabled || roof.showOverlay2D === false) return null;
      return computeRoofOverlay2D(roof, bounds);
    }, [roof, bounds]);

    const roomMetrics = useMemo(() => {
      if (!roof?.enabled || roof.showOverlay2D === false || rooms.length === 0) return [];
      return rooms
        .filter((rm) => rm.kind !== 'giardino' && rm.kind !== 'terrazzo')
        .map((rm) => ({
          room: rm,
          metrics: computeRoomAtticMetrics(rm, roof, bounds),
        }));
    }, [roof, rooms, bounds]);

    if (!roof?.enabled) return null;

    const inv = 1 / Math.max(0.2, scale);
    const skylights: RoofSkylight[] = roof.skylights ?? [];
    const lowThreshold = roof.habitableMinHeight ?? 1.5;

    return (
      <Group>
        {/* 1. Overlay geometrico non interattivo (fasce basse, iso-altezze, colmo, frecce pendenza) */}
        {overlay && (
          <Group listening={false}>
            {/* Fascia bassa h < 1.50 m (zona non abitabile / ideale per armadi su misura) */}
            {overlay.lowZones.map((poly, idx) => (
              <Line
                key={`low_${idx}`}
                points={poly.flatMap((p) => [metersToWorld(p.x), metersToWorld(p.y)])}
                closed
                fill={isDark ? 'rgba(245, 158, 11, 0.14)' : 'rgba(245, 158, 11, 0.13)'}
                stroke={isDark ? 'rgba(251, 191, 36, 0.35)' : 'rgba(217, 119, 6, 0.35)'}
                strokeWidth={1 * inv}
              />
            ))}

            {/* Linee di iso-altezza (1.50 m, 2.00 m, 2.40 m) */}
            {overlay.isoSegments.map((seg, idx) => {
              const ax = metersToWorld(seg.a.x);
              const ay = metersToWorld(seg.a.y);
              const bx = metersToWorld(seg.b.x);
              const by = metersToWorld(seg.b.y);
              const mx = (ax + bx) / 2;
              const my = (ay + by) / 2;
              const isLow = Math.abs(seg.heightM - lowThreshold) < 0.02;
              const isHab = Math.abs(seg.heightM - 2.4) < 0.02;
              const color = isLow
                ? '#d97706'
                : isHab
                  ? '#059669'
                  : '#0284c7';

              return (
                <Group key={`iso_${idx}`}>
                  <Line
                    points={[ax, ay, bx, by]}
                    stroke={color}
                    strokeWidth={(isLow ? 1.8 : 1.35) * inv}
                    dash={[7 * inv, 5 * inv]}
                    opacity={0.85}
                  />
                  {/* Mostra l'etichetta solo su segmenti abbastanza lunghi */}
                  {Math.hypot(bx - ax, by - ay) > 45 * inv && (
                    <Group x={mx} y={my}>
                      <Rect
                        x={-28 * inv}
                        y={-8 * inv}
                        width={56 * inv}
                        height={16 * inv}
                        cornerRadius={4 * inv}
                        fill={isDark ? 'rgba(15, 23, 42, 0.88)' : 'rgba(255, 255, 255, 0.92)'}
                        stroke={color}
                        strokeWidth={1 * inv}
                      />
                      <Text
                        x={-28 * inv}
                        y={-6 * inv}
                        width={56 * inv}
                        align="center"
                        text={`h ${seg.heightM.toFixed(2)}m`}
                        fontSize={9.5 * inv}
                        fontStyle="bold"
                        fill={color}
                      />
                    </Group>
                  )}
                </Group>
              );
            })}

            {/* Displuvi (4 falde / padiglione) */}
            {overlay.hipSegments.map((seg, idx) => (
              <Line
                key={`hip_${idx}`}
                points={[
                  metersToWorld(seg.a.x),
                  metersToWorld(seg.a.y),
                  metersToWorld(seg.b.x),
                  metersToWorld(seg.b.y),
                ]}
                stroke={isDark ? '#818cf8' : '#4f46e5'}
                strokeWidth={1.6 * inv}
                dash={[6 * inv, 4 * inv]}
                opacity={0.75}
              />
            ))}

            {/* Linea di colmo principale */}
            {overlay.ridgeSegments.map((seg, idx) => {
              const ax = metersToWorld(seg.a.x);
              const ay = metersToWorld(seg.a.y);
              const bx = metersToWorld(seg.b.x);
              const by = metersToWorld(seg.b.y);
              const mx = (ax + bx) / 2;
              const my = (ay + by) / 2;
              return (
                <Group key={`ridge_${idx}`}>
                  <Line
                    points={[ax, ay, bx, by]}
                    stroke={isDark ? '#a5b4fc' : '#4338ca'}
                    strokeWidth={2.4 * inv}
                    dash={[12 * inv, 5 * inv, 3 * inv, 5 * inv]}
                    opacity={0.92}
                  />
                  <Group x={mx} y={my}>
                    <Rect
                      x={-44 * inv}
                      y={-9 * inv}
                      width={88 * inv}
                      height={18 * inv}
                      cornerRadius={5 * inv}
                      fill={isDark ? '#312e81' : '#4338ca'}
                    />
                    <Text
                      x={-44 * inv}
                      y={-6.5 * inv}
                      width={88 * inv}
                      align="center"
                      text={`COLMO ${roof.ridgeHeight.toFixed(2)}m`}
                      fontSize={9.5 * inv}
                      fontStyle="bold"
                      fill="#ffffff"
                    />
                  </Group>
                </Group>
              );
            })}

            {/* Frecce direzione pendenza falde */}
            {overlay.slopeArrows.map((arr, idx) => {
              const x1 = metersToWorld(arr.from.x);
              const y1 = metersToWorld(arr.from.y);
              const x2 = metersToWorld(arr.to.x);
              const y2 = metersToWorld(arr.to.y);
              const mx = (x1 + x2) / 2;
              const my = (y1 + y2) / 2;
              return (
                <Group key={`arrow_${idx}`}>
                  <Arrow
                    points={[x1, y1, x2, y2]}
                    stroke={isDark ? '#94a3b8' : '#64748b'}
                    fill={isDark ? '#94a3b8' : '#64748b'}
                    strokeWidth={1.6 * inv}
                    pointerLength={7 * inv}
                    pointerWidth={6 * inv}
                    opacity={0.65}
                  />
                  <Text
                    x={mx + 6 * inv}
                    y={my - 6 * inv}
                    text={`${arr.pitchDeg}°`}
                    fontSize={10 * inv}
                    fontStyle="bold"
                    fill={isDark ? '#cbd5e1' : '#475569'}
                    opacity={0.8}
                  />
                </Group>
              );
            })}

            {/* Badge sintetico abitabilità per stanza (H media ponderata + superficie utile) */}
            {roomMetrics.map(({ room, metrics }) => {
              const cx = metersToWorld(room.bounds.centerX);
              const cy = metersToWorld(room.bounds.centerY) + 18 * inv;
              const badgeColor = metrics.isHabitable ? '#059669' : '#d97706';
              const badgeBg = metrics.isHabitable
                ? isDark
                  ? 'rgba(6, 78, 59, 0.88)'
                  : 'rgba(236, 253, 245, 0.94)'
                : isDark
                  ? 'rgba(120, 53, 15, 0.88)'
                  : 'rgba(255, 251, 235, 0.94)';
              const label = `Hm ${metrics.usableAvgHeightM.toFixed(2)}m • Utile ${metrics.usableAreaSqm} m²`;
              return (
                <Group key={`attic_rm_${room.id}`} x={cx} y={cy}>
                  <Rect
                    x={-68 * inv}
                    y={-9 * inv}
                    width={136 * inv}
                    height={18 * inv}
                    cornerRadius={5 * inv}
                    fill={badgeBg}
                    stroke={badgeColor}
                    strokeWidth={1 * inv}
                  />
                  <Text
                    x={-68 * inv}
                    y={-6 * inv}
                    width={136 * inv}
                    align="center"
                    text={label}
                    fontSize={9.2 * inv}
                    fontStyle="bold"
                    fill={isDark ? '#f8fafc' : badgeColor}
                  />
                </Group>
              );
            })}
          </Group>
        )}

        {/* 2. Lucernari / Finestre da tetto (tipo Velux) interattivi */}
        {skylights.map((sk) => {
          const info = getRoofSlopeInfoAt(sk.x, sk.y, roof, bounds);
          const isHorizontalSlope =
            Math.abs(info.downSlopeDir2D.x) > Math.abs(info.downSlopeDir2D.y);
          // Larghezza lungo il colmo, altezza proiettata orizzontalmente lungo la falda
          const projAlongSlope = sk.height * Math.max(0.45, Math.cos(info.slopeAngleRad));
          const drawW = metersToWorld(isHorizontalSlope ? projAlongSlope : sk.width);
          const drawH = metersToWorld(isHorizontalSlope ? sk.width : projAlongSlope);
          const wx = metersToWorld(sk.x);
          const wy = metersToWorld(sk.y);
          const isSelected = sk.id === selectedSkylightId;
          const frameColor = sk.color || '#334155';

          return (
            <Group
              key={sk.id}
              x={wx}
              y={wy}
              draggable={interactiveSkylights}
              onMouseDown={(e) => {
                if (!interactiveSkylights) return;
                e.cancelBubble = true;
                onSelectSkylight(sk.id);
              }}
              onClick={(e) => {
                if (!interactiveSkylights) return;
                e.cancelBubble = true;
                onSelectSkylight(sk.id);
              }}
              onDragStart={(e) => {
                e.cancelBubble = true;
                onSelectSkylight(sk.id);
                onSkylightDragStart();
              }}
              onDragMove={(e) => {
                e.cancelBubble = true;
                const nx = worldToMeters(e.target.x());
                const ny = worldToMeters(e.target.y());
                onSkylightDragMove(sk.id, nx, ny);
              }}
              onDragEnd={(e) => {
                e.cancelBubble = true;
                onSkylightDragEnd();
              }}
            >
              {/* Telaio esterno */}
              <Rect
                x={-drawW / 2}
                y={-drawH / 2}
                width={drawW}
                height={drawH}
                fill="rgba(56, 189, 248, 0.28)"
                stroke={isSelected ? '#2563eb' : frameColor}
                strokeWidth={(isSelected ? 3 : 2) * inv}
                cornerRadius={2 * inv}
              />
              {/* Telaio interno vetro */}
              <Rect
                x={-drawW / 2 + 4 * inv}
                y={-drawH / 2 + 4 * inv}
                width={Math.max(4, drawW - 8 * inv)}
                height={Math.max(4, drawH - 8 * inv)}
                stroke="#0284c7"
                strokeWidth={1 * inv}
                dash={[4 * inv, 3 * inv]}
                listening={false}
              />
              {/* Linee diagonali simbolo lucernario architettonico */}
              <Line
                points={[-drawW / 2 + 4 * inv, -drawH / 2 + 4 * inv, drawW / 2 - 4 * inv, drawH / 2 - 4 * inv]}
                stroke="#0284c7"
                strokeWidth={1 * inv}
                opacity={0.55}
                listening={false}
              />
              <Line
                points={[drawW / 2 - 4 * inv, -drawH / 2 + 4 * inv, -drawW / 2 + 4 * inv, drawH / 2 - 4 * inv]}
                stroke="#0284c7"
                strokeWidth={1 * inv}
                opacity={0.55}
                listening={false}
              />
              {/* Etichetta compatta Velux */}
              <Text
                x={-drawW / 2}
                y={drawH / 2 + 3 * inv}
                width={drawW}
                align="center"
                text={`VELUX ${Math.round(sk.width * 100)}×${Math.round(sk.height * 100)}`}
                fontSize={8.5 * inv}
                fontStyle="bold"
                fill={isSelected ? '#2563eb' : isDark ? '#7dd3fc' : '#0369a1'}
                listening={false}
              />
            </Group>
          );
        })}
      </Group>
    );
  }
);

RoofOverlayLayer.displayName = 'RoofOverlayLayer';
