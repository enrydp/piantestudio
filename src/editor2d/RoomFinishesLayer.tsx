/**
 * Layer Konva 2D per visualizzare pavimenti, pose e colori muri di ogni stanza:
 * - In Step 2 ("Colori e Pavimenti"): renderizza il pavimento reale in scala metrica
 *   (tipo, colore, cm elementi, tipo posa e rotazione), badge informativo per stanza e click per selezionare.
 * - In Step 3 ("Arredamento"): mostra i pavimenti scelti come sfondo realistico passivo sotto i mobili.
 */
import React from 'react';
import { Circle, Group, Rect, Shape, Text } from 'react-konva';
import type { RenderSettings, RoomFinish } from '../types/project';
import type { DetectedRoom } from '../utils/rooms';
import { WORLD_PX_PER_METER, metersToWorld } from '../utils/scale';
import {
  FLOOR_TYPE_MAP,
  LAYING_PATTERN_LABELS,
  getRoomDisplayName,
  resolveRoomFinish,
} from '../utils/floorFinishes';
import { getFloor2DPatternSpec } from '../utils/proceduralTextures';

interface RoomFinishesLayerProps {
  rooms: DetectedRoom[];
  roomFinishes: Record<string, RoomFinish> | undefined;
  renderSettings: RenderSettings;
  selectedRoomId: string | null;
  interactive: boolean;
  showBadges: boolean;
  viewScale: number;
  opacity?: number;
  onSelectRoom: (roomId: string) => void;
}

export const RoomFinishesLayer: React.FC<RoomFinishesLayerProps> = React.memo(
  ({
    rooms,
    roomFinishes,
    renderSettings,
    selectedRoomId,
    interactive,
    showBadges,
    viewScale,
    opacity = 1,
    onSelectRoom,
  }) => {
    if (rooms.length === 0) return null;

    const invScale = 1 / Math.max(viewScale, 0.25);

    return (
      <Group opacity={opacity}>
        {rooms.map((room) => {
          const { finish } = resolveRoomFinish(room, roomFinishes, renderSettings);
          const spec = getFloor2DPatternSpec(finish);
          const isSelected = interactive && selectedRoomId === room.id;
          const displayName = getRoomDisplayName(room, roomFinishes, renderSettings);
          const floorMeta = FLOOR_TYPE_MAP[finish.floorTexture] ?? FLOOR_TYPE_MAP.parquet;

          const subtitle =
            finish.floorTexture === 'prato'
              ? `${floorMeta.shortLabel} • ${room.areaSqm} m²`
              : `${floorMeta.shortLabel} ${finish.elementWidthCm}×${finish.elementLengthCm} • ${LAYING_PATTERN_LABELS[finish.layingPattern].replace('Posa ', '')}`;

          const cx = metersToWorld(room.bounds.centerX);
          const cy = metersToWorld(room.bounds.centerY);

          return (
            <Group
              key={room.id}
              onClick={
                interactive
                  ? (e) => {
                      e.cancelBubble = true;
                      onSelectRoom(room.id);
                    }
                  : undefined
              }
              onTap={
                interactive
                  ? (e) => {
                      e.cancelBubble = true;
                      onSelectRoom(room.id);
                    }
                  : undefined
              }
            >
              {/* Pavimento procedurale mappato in coordinate metriche reali su tutti gli strip della stanza */}
              <Shape
                listening={interactive}
                sceneFunc={(ctx, shape) => {
                  const raw = ctx._context;
                  raw.save();
                  raw.beginPath();
                  for (const strip of room.floorStrips) {
                    raw.rect(
                      metersToWorld(strip.x),
                      metersToWorld(strip.y),
                      metersToWorld(strip.width),
                      metersToWorld(strip.height)
                    );
                  }
                  raw.clip();

                  const pattern = raw.createPattern(spec.canvas, 'repeat');
                  if (pattern) {
                    const mat = new DOMMatrix()
                      .rotate((spec.rotationRad * 180) / Math.PI)
                      .scale(
                        (spec.tileWorldW * WORLD_PX_PER_METER) / spec.canvas.width,
                        (spec.tileWorldH * WORLD_PX_PER_METER) / spec.canvas.height
                      );
                    pattern.setTransform(mat);
                    raw.fillStyle = pattern;
                  } else {
                    raw.fillStyle = finish.floorColor;
                  }

                  raw.fillRect(
                    metersToWorld(room.bounds.minX - 0.3),
                    metersToWorld(room.bounds.minY - 0.3),
                    metersToWorld(room.bounds.width + 0.6),
                    metersToWorld(room.bounds.height + 0.6)
                  );

                  // Evidenziazione stanza selezionata nello Step Colori e Pavimenti
                  if (isSelected) {
                    raw.fillStyle = 'rgba(37, 99, 235, 0.14)';
                    raw.fillRect(
                      metersToWorld(room.bounds.minX - 0.3),
                      metersToWorld(room.bounds.minY - 0.3),
                      metersToWorld(room.bounds.width + 0.6),
                      metersToWorld(room.bounds.height + 0.6)
                    );
                  }
                  raw.restore();

                  // Bordo selezione blu
                  if (isSelected) {
                    raw.save();
                    raw.strokeStyle = '#2563eb';
                    raw.lineWidth = 3 * invScale;
                    raw.setLineDash([8 * invScale, 5 * invScale]);
                    for (const strip of room.floorStrips) {
                      raw.strokeRect(
                        metersToWorld(strip.x),
                        metersToWorld(strip.y),
                        metersToWorld(strip.width),
                        metersToWorld(strip.height)
                      );
                    }
                    raw.restore();
                  }

                  ctx.fillStrokeShape(shape);
                }}
                hitFunc={
                  interactive
                    ? (ctx, shape) => {
                        ctx.beginPath();
                        for (const strip of room.floorStrips) {
                          ctx.rect(
                            metersToWorld(strip.x),
                            metersToWorld(strip.y),
                            metersToWorld(strip.width),
                            metersToWorld(strip.height)
                          );
                        }
                        ctx.closePath();
                        ctx.fillStrokeShape(shape);
                      }
                    : undefined
                }
              />

              {/* Badge informativo centrato nella stanza (visibile nello Step 2 Colori e Pavimenti) */}
              {showBadges && (
                <Group x={cx} y={cy} scaleX={invScale} scaleY={invScale} listening={false}>
                  <Rect
                    x={-84}
                    y={-22}
                    width={168}
                    height={44}
                    cornerRadius={10}
                    fill={isSelected ? 'rgba(37, 99, 235, 0.94)' : 'rgba(255, 255, 255, 0.92)'}
                    stroke={isSelected ? '#1d4ed8' : '#cbd5e1'}
                    strokeWidth={1.5}
                    shadowColor="rgba(15, 23, 42, 0.16)"
                    shadowBlur={6}
                    shadowOffsetY={2}
                  />
                  {/* Pallino colore muri */}
                  <Circle
                    x={-68}
                    y={0}
                    radius={7}
                    fill={finish.wallColor}
                    stroke={isSelected ? '#ffffff' : '#64748b'}
                    strokeWidth={1.5}
                  />
                  <Text
                    x={-55}
                    y={-14}
                    width={132}
                    text={`${displayName} (${room.areaSqm} m²)`}
                    fontSize={11}
                    fontStyle="bold"
                    fill={isSelected ? '#ffffff' : '#0f172a'}
                    ellipsis
                    wrap="none"
                  />
                  <Text
                    x={-55}
                    y={2}
                    width={132}
                    text={subtitle}
                    fontSize={9.5}
                    fill={isSelected ? '#dbeafe' : '#475569'}
                    ellipsis
                    wrap="none"
                  />
                </Group>
              )}
            </Group>
          );
        })}
      </Group>
    );
  }
);

RoomFinishesLayer.displayName = 'RoomFinishesLayer';
