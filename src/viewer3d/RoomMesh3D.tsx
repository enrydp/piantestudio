/**
 * Mesh 3D strutturali della casa:
 * - Pavimento con texture procedurale (parquet, piastrelle, cemento) in scala metrica reale
 * - Muri con fori reali generati tramite CSG (three-bvh-csg)
 * - Infissi 3D realistici (porte con telaio, anta semiaperta secondo il verso e maniglia;
 *   finestre e portefinestre con telaio, traverso, davanzale e vetro traslucido)
 */
import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type {
  FloorTextureType,
  Opening,
  RenderSettings,
  RoofConfig,
  RoomFinish,
  Wall,
} from '../types/project';
import { buildWallGeometryWithCSG } from '../utils/csg';
import { getWallsBounds, wallAngleRad, wallLength } from '../utils/geometry';
import {
  getFloorPbrTexturesMetric,
  getWallPlasterTextures,
} from '../utils/proceduralTextures';
import { getDefaultRoomFinish, resolveRoomFinish } from '../utils/floorFinishes';
import {
  getEffectiveWallHeightAt,
  getRoofFootprintBounds,
  type RoofFootprintBounds,
} from '../utils/roof';
import type { DetectedRoom, FloorStrip } from '../utils/rooms';
import { RoofMesh3D, type EffectiveRoofRenderMode } from './RoofMesh3D';

export interface StairCutout2D {
  x: number;
  y: number;
  width: number;
  depth: number;
  rotation: number;
}

interface RoomMesh3DProps {
  walls: Wall[];
  openings: Opening[];
  floorTexture: FloorTextureType;
  floorColor?: string;
  wallColor: string;
  renderSettings?: RenderSettings;
  rooms?: DetectedRoom[];
  roomFinishes?: Record<string, RoomFinish>;
  activeRoomFinish?: RoomFinish;
  showRoof: boolean;
  /** Configurazione sottotetto / tetto a falde per questo piano */
  roof?: RoofConfig;
  /** Modalità visibilità tetto inclinato in 3D */
  roofRenderMode?: EffectiveRoofRenderMode;
  /** Muri di riferimento del piano inferiore per calcolare l'impronta del tetto se il sottotetto non ha ancora muri propri */
  fallbackRoofWalls?: Wall[];
  showBaseboards?: boolean;
  showDemolishedWalls?: boolean;
  centerX?: number;
  centerZ?: number;
  floorStrips?: FloorStrip[];
  /** Mostra il piano terreno esterno 120×120 m (solo sul livello più basso) */
  showGroundPlane?: boolean;
  /** Spessore soletta pavimento/solaio interpiano in metri (default 0.04 al PT, 0.25 ai piani superiori) */
  slabThickness?: number;
  /** Fori rettangolari nel solaio in corrispondenza delle scale del piano inferiore */
  stairCutouts?: StairCutout2D[];
}

const EMPTY_OPENINGS: Opening[] = [];

/** Crea un BoxGeometry le cui facce superiore e inferiore hanno UV espresse in METRI REALI del mondo */
function buildWorldUvBoxGeometry(
  width: number,
  height: number,
  depth: number,
  worldCenterX: number,
  worldCenterZ: number
): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(width, height, depth);
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  if (pos && norm && uv) {
    for (let i = 0; i < pos.count; i++) {
      if (Math.abs(norm.getY(i)) > 0.5) {
        const wx = worldCenterX + pos.getX(i);
        const wz = worldCenterZ + pos.getZ(i);
        uv.setXY(i, wx, wz);
      }
    }
    uv.needsUpdate = true;
  }
  return geo;
}

/** Sottrae i rettangoli AABB dei fori scala dagli strip di pavimento di una stanza (piani superiori) */
function subtractCutoutsFromStrips(
  strips: FloorStrip[],
  cutouts?: StairCutout2D[]
): FloorStrip[] {
  if (!cutouts || cutouts.length === 0) return strips;
  let current = strips;
  for (const st of cutouts) {
    const rad = (st.rotation * Math.PI) / 180;
    const cos = Math.abs(Math.cos(rad));
    const sin = Math.abs(Math.sin(rad));
    const halfW = (st.width * cos + st.depth * sin) / 2 - 0.02;
    const halfD = (st.width * sin + st.depth * cos) / 2 - 0.02;
    if (halfW <= 0.1 || halfD <= 0.1) continue;
    const hx0 = st.x - halfW;
    const hx1 = st.x + halfW;
    const hy0 = st.y - halfD;
    const hy1 = st.y + halfD;

    const next: FloorStrip[] = [];
    for (const s of current) {
      const sx0 = s.x;
      const sx1 = s.x + s.width;
      const sy0 = s.y;
      const sy1 = s.y + s.height;
      const ox0 = Math.max(sx0, hx0);
      const ox1 = Math.min(sx1, hx1);
      const oy0 = Math.max(sy0, hy0);
      const oy1 = Math.min(sy1, hy1);
      if (ox1 <= ox0 + 0.01 || oy1 <= oy0 + 0.01) {
        next.push(s);
        continue;
      }
      if (oy0 > sy0 + 0.02) next.push({ x: sx0, y: sy0, width: sx1 - sx0, height: oy0 - sy0 });
      if (sy1 > oy1 + 0.02) next.push({ x: sx0, y: oy1, width: sx1 - sx0, height: sy1 - oy1 });
      if (ox0 > sx0 + 0.02) next.push({ x: sx0, y: oy0, width: ox0 - sx0, height: oy1 - oy0 });
      if (sx1 > ox1 + 0.02) next.push({ x: ox1, y: oy0, width: sx1 - ox1, height: oy1 - oy0 });
    }
    current = next;
  }
  return current;
}

/** Calcola i segmenti liberi lungo un muro (escludendo porte/portefinestre/archi a filo pavimento) per il battiscopa */
function computeBaseboardSegments(len: number, openings: Opening[]): Array<[number, number]> {
  const gaps: Array<[number, number]> = [];
  for (const op of openings) {
    if (op.sillHeight > 0.14) continue; // Finestre alte non interrompono il battiscopa
    const halfW = Math.min(op.width, len) / 2 + 0.03;
    const center = op.position * len;
    const a = Math.max(0, center - halfW);
    const b = Math.min(len, center + halfW);
    if (b > a) gaps.push([a, b]);
  }
  gaps.sort((x, y) => x[0] - y[0]);

  const segments: Array<[number, number]> = [];
  let cursor = 0;
  for (const [ga, gb] of gaps) {
    if (ga - cursor > 0.08) {
      segments.push([cursor, ga]);
    }
    cursor = Math.max(cursor, gb);
  }
  if (len - cursor > 0.08) {
    segments.push([cursor, len]);
  }
  return segments;
}

/** Singolo muro con fori CSG, intonaco PBR, colori interni per stanza, battiscopa e infissi realistici */
const WallWithOpenings3D: React.FC<{
  wall: Wall;
  openings: Opening[];
  wallColor: string;
  roomWallPalette?: Array<{ room: DetectedRoom; wallColor: string }>;
  showBaseboards: boolean;
  centerX: number;
  centerZ: number;
  roof?: RoofConfig;
  roofBounds?: RoofFootprintBounds;
}> = React.memo(({ wall, openings, wallColor, roomWallPalette, showBaseboards, centerX, centerZ, roof, roofBounds }) => {
  const len = wallLength(wall);
  const angle = wallAngleRad(wall);
  const midWorldX = (wall.start.x + wall.end.x) / 2;
  const midWorldY = (wall.start.y + wall.end.y) / 2;
  const midX = midWorldX - centerX;
  const midZ = midWorldY - centerZ;

  // Genera la geometria CSG e applica vertexColors per faccia quando almeno una stanza adiacente ha colore personalizzato
  const { geometry, useVertexColors } = useMemo(() => {
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const defaultNorm = wallColor.toLowerCase();

    const findSideColor = (localX: number, sideSign: 1 | -1): string => {
      if (!roomWallPalette || roomWallPalette.length === 0) return wallColor;
      for (const extra of [0.2, 0.36]) {
        const lz = sideSign * (wall.thickness / 2 + extra);
        const wx = midWorldX + localX * cosA - lz * sinA;
        const wy = midWorldY + localX * sinA + lz * cosA;
        for (const entry of roomWallPalette) {
          if (entry.room.containsPoint(wx, wy)) {
            return entry.wallColor;
          }
        }
      }
      return wallColor;
    };

    let hasCustomSideColor = false;
    let needsSubdivision = false;

    if (roomWallPalette && roomWallPalette.length > 0) {
      const posSet = new Set<string>();
      const negSet = new Set<string>();
      const samples = Math.max(4, Math.min(24, Math.ceil(len / 0.35)));
      for (let s = 0; s <= samples; s++) {
        const lx = ((s / samples) - 0.5) * len * 0.92;
        const cPos = findSideColor(lx, 1).toLowerCase();
        const cNeg = findSideColor(lx, -1).toLowerCase();
        posSet.add(cPos);
        negSet.add(cNeg);
        if (cPos !== defaultNorm || cNeg !== defaultNorm) {
          hasCustomSideColor = true;
        }
      }
      if (posSet.size > 1 || negSet.size > 1) {
        needsSubdivision = true;
      }
    }

    const segs = needsSubdivision ? Math.min(28, Math.max(4, Math.ceil(len / 0.25))) : 1;
    const rawGeo = buildWallGeometryWithCSG(wall, openings, segs, roof, roofBounds);

    if (!hasCustomSideColor) {
      return { geometry: rawGeo, useVertexColors: false };
    }

    const geo = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo;
    if (geo !== rawGeo) {
      rawGeo.dispose();
    }

    const posAttr = geo.attributes.position;
    const vertCount = posAttr.count;
    const colors = new Float32Array(vertCount * 3);
    const colorCache = new Map<string, THREE.Color>();
    const getColorObj = (hex: string): THREE.Color => {
      const k = hex.toLowerCase();
      let c = colorCache.get(k);
      if (!c) {
        c = new THREE.Color(hex);
        colorCache.set(k, c);
      }
      return c;
    };

    const v0 = new THREE.Vector3();
    const v1 = new THREE.Vector3();
    const v2 = new THREE.Vector3();
    const e1 = new THREE.Vector3();
    const e2 = new THREE.Vector3();
    const triN = new THREE.Vector3();

    for (let i = 0; i < vertCount; i += 3) {
      v0.fromBufferAttribute(posAttr, i);
      v1.fromBufferAttribute(posAttr, i + 1);
      v2.fromBufferAttribute(posAttr, i + 2);
      e1.subVectors(v1, v0);
      e2.subVectors(v2, v0);
      triN.crossVectors(e1, e2);
      const nLen = triN.length();

      let hex = wallColor;
      if (nLen > 1e-8 && Math.abs(triN.z) > 0.55 * nLen) {
        const sideSign: 1 | -1 = triN.z > 0 ? 1 : -1;
        const cx = (v0.x + v1.x + v2.x) / 3;
        hex = findSideColor(cx, sideSign);
      }

      const col = getColorObj(hex);
      for (let k = 0; k < 3; k++) {
        const idx = (i + k) * 3;
        colors[idx] = col.r;
        colors[idx + 1] = col.g;
        colors[idx + 2] = col.b;
      }
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return { geometry: geo, useVertexColors: true };
  }, [wall, openings, wallColor, roomWallPalette, angle, len, midWorldX, midWorldY, roof, roofBounds]);

  const plasterMaps = useMemo(
    () => getWallPlasterTextures(Math.max(1, len / 2.2), Math.max(1, wall.height / 2.2)),
    [len, wall.height]
  );

  const baseboardSegments = useMemo(
    () => (showBaseboards ? computeBaseboardSegments(len, openings) : []),
    [showBaseboards, len, openings]
  );

  useEffect(() => {
    return () => {
      geometry.dispose();
    };
  }, [geometry]);

  useEffect(() => {
    return () => {
      plasterMaps.bumpMap.dispose();
      plasterMaps.roughnessMap?.dispose();
    };
  }, [plasterMaps]);

  return (
    <group position={[midX, 0, midZ]} rotation={[0, -angle, 0]}>
      {/* Muro intonacato PBR con fori CSG e colori pareti per singola stanza */}
      <mesh geometry={geometry} castShadow receiveShadow>
        <meshStandardMaterial
          key={useVertexColors ? 'vc' : 'flat'}
          color={useVertexColors ? '#ffffff' : wallColor}
          vertexColors={useVertexColors}
          bumpMap={plasterMaps.bumpMap}
          bumpScale={0.0055}
          roughnessMap={plasterMaps.roughnessMap ?? null}
          roughness={0.94}
          metalness={0.01}
          envMapIntensity={0.65}
        />
      </mesh>

      {/* Battiscopa architettonico (su entrambi i lati del muro, interrotto solo in corrispondenza delle porte) */}
      {baseboardSegments.map(([segA, segB], idx) => {
        const segLen = segB - segA;
        const localX = (segA + segB) / 2 - len / 2;
        const bbH = 0.088;
        const bbT = 0.015;
        const zOff = wall.thickness / 2 + bbT / 2;
        return (
          <React.Fragment key={`bb_${idx}`}>
            <mesh position={[localX, bbH / 2, zOff]} castShadow receiveShadow>
              <boxGeometry args={[segLen, bbH, bbT]} />
              <meshStandardMaterial color="#f6f4ef" roughness={0.44} metalness={0.03} />
            </mesh>
            <mesh position={[localX, bbH / 2, -zOff]} castShadow receiveShadow>
              <boxGeometry args={[segLen, bbH, bbT]} />
              <meshStandardMaterial color="#f6f4ef" roughness={0.44} metalness={0.03} />
            </mesh>
          </React.Fragment>
        );
      })}

      {/* Infissi per ciascuna apertura */}
      {openings.map((op) => {
        const clampedW = Math.min(op.width, Math.max(0.2, len - 0.08));
        const localX = (op.position - 0.5) * len;
        let availH = wall.height;
        if (roof?.enabled && roofBounds) {
          const cosA = Math.cos(angle);
          const sinA = Math.sin(angle);
          const xA = midWorldX + (localX - clampedW / 2) * cosA;
          const yA = midWorldY + (localX - clampedW / 2) * sinA;
          const xB = midWorldX + (localX + clampedW / 2) * cosA;
          const yB = midWorldY + (localX + clampedW / 2) * sinA;
          availH = Math.min(
            getEffectiveWallHeightAt(wall, xA, yA, roof, roofBounds),
            getEffectiveWallHeightAt(wall, xB, yB, roof, roofBounds)
          );
        }
        if (availH < 0.35) return null;
        const clampedSill = Math.max(0, Math.min(op.sillHeight, availH - 0.25));
        const clampedH = Math.min(op.height, availH - clampedSill - 0.04);
        if (clampedH <= 0.05) return null;

        if (op.type === 'arch') {
          // Se l'arco poggia su un muretto parapetto (sillHeight > 10 cm), aggiunge copertina in pietra e cornici d'imposta
          if (clampedSill <= 0.1) {
            return null;
          }
          const archRadius = Math.min(clampedW / 2, Math.max(0.05, clampedH - 0.05));
          const springY = clampedSill + Math.max(0.05, clampedH - archRadius);
          const copingH = 0.055;
          const copingDepth = wall.thickness + 0.07;
          const copingColor = op.color && op.color !== '#f1f5f9' ? op.color : '#ddd5c7';
          return (
            <group key={op.id} position={[localX, 0, 0]}>
              {/* Copertina / davanzale in pietra sopra il muretto dell'arco */}
              <mesh
                position={[0, clampedSill + copingH / 2 - 0.005, 0]}
                castShadow
                receiveShadow
              >
                <boxGeometry args={[clampedW + 0.04, copingH, copingDepth]} />
                <meshStandardMaterial color={copingColor} roughness={0.62} metalness={0.04} />
              </mesh>
              {/* Sottocornice / gocciolatoio */}
              <mesh position={[0, clampedSill - 0.015, 0]} receiveShadow>
                <boxGeometry args={[clampedW + 0.01, 0.025, wall.thickness + 0.03]} />
                <meshStandardMaterial color="#cfc6b6" roughness={0.7} />
              </mesh>
              {/* Cornici d'imposta ai lati dell'arco */}
              {[-1, 1].map((side) => (
                <mesh
                  key={`impost_${side}`}
                  position={[side * (clampedW / 2 + 0.02), springY, 0]}
                  castShadow
                  receiveShadow
                >
                  <boxGeometry args={[0.07, 0.055, wall.thickness + 0.045]} />
                  <meshStandardMaterial color={copingColor} roughness={0.65} />
                </mesh>
              ))}
            </group>
          );
        }

        const frameThick = 0.055;
        const frameDepth = wall.thickness + 0.025;
        const isDoor = op.type === 'door_internal' || op.type === 'door_entrance';
        const isEntrance = op.type === 'door_entrance';
        const isWindow = op.type === 'window' || op.type === 'french_window';

        if (isDoor) {
          const style = op.doorStyle ?? 'single';
          const leafColor = op.color ?? (isEntrance ? '#4f3524' : '#f4efe6');
          const frameColor = op.color ?? (isEntrance ? '#3e2b1f' : '#e8e2d8');
          const leafW = Math.max(0.2, clampedW - frameThick * 2);
          const leafH = Math.max(0.4, clampedH - frameThick);
          const leafT = 0.042;

          const sideSign = op.swing === 'left_in' || op.swing === 'right_in' ? 1 : -1;
          const hingeLeft = op.swing === 'left_in' || op.swing === 'left_out';
          const hingeX = hingeLeft ? -leafW / 2 : leafW / 2;
          const hingeZ = sideSign * (wall.thickness / 2 - 0.02);

          const openAngle = 0.48 * (hingeLeft ? -sideSign : sideSign);
          const leafOffsetX = hingeLeft ? leafW / 2 : -leafW / 2;
          const handleOffsetX = hingeLeft ? leafW - 0.08 : -(leafW - 0.08);

          return (
            <group key={op.id} position={[localX, clampedSill, 0]}>
              {/* Stipite sinistro */}
              <mesh
                position={[-clampedW / 2 + frameThick / 2, clampedH / 2, 0]}
                castShadow
                receiveShadow
              >
                <boxGeometry args={[frameThick, clampedH, frameDepth]} />
                <meshStandardMaterial color={frameColor} roughness={0.6} />
              </mesh>
              {/* Stipite destro */}
              <mesh
                position={[clampedW / 2 - frameThick / 2, clampedH / 2, 0]}
                castShadow
                receiveShadow
              >
                <boxGeometry args={[frameThick, clampedH, frameDepth]} />
                <meshStandardMaterial color={frameColor} roughness={0.6} />
              </mesh>
              {/* Architrave */}
              <mesh
                position={[0, clampedH - frameThick / 2, 0]}
                castShadow
                receiveShadow
              >
                <boxGeometry args={[clampedW, frameThick, frameDepth]} />
                <meshStandardMaterial color={frameColor} roughness={0.6} />
              </mesh>

              {/* Porta scorrevole con binario superiore */}
              {style === 'sliding' && (
                <group position={[0, 0, sideSign * (wall.thickness / 2 + 0.035)]}>
                  <mesh position={[clampedW * 0.25, clampedH + 0.04, 0]} castShadow>
                    <boxGeometry args={[clampedW * 1.8, 0.045, 0.035]} />
                    <meshStandardMaterial color="#64748b" metalness={0.7} roughness={0.3} />
                  </mesh>
                  <mesh position={[clampedW * 0.35, leafH / 2, 0]} castShadow receiveShadow>
                    <boxGeometry args={[leafW + 0.06, leafH, leafT]} />
                    <meshStandardMaterial color={leafColor} roughness={0.55} />
                  </mesh>
                  <mesh position={[clampedW * 0.35 - leafW * 0.38, 1.0, sideSign * (leafT / 2 + 0.015)]}>
                    <boxGeometry args={[0.025, 0.22, 0.025]} />
                    <meshStandardMaterial color="#b8bec7" metalness={0.8} roughness={0.25} />
                  </mesh>
                </group>
              )}

              {/* Porta a doppia anta */}
              {style === 'double' && (() => {
                const singleW = leafW / 2 - 0.005;
                return (
                  <>
                    <group position={[-leafW / 2, 0, hingeZ]} rotation={[0, -0.45 * sideSign, 0]}>
                      <mesh position={[singleW / 2, leafH / 2, 0]} castShadow receiveShadow>
                        <boxGeometry args={[singleW, leafH, leafT]} />
                        <meshStandardMaterial color={leafColor} roughness={0.55} />
                      </mesh>
                      <mesh position={[singleW - 0.07, 1.0, leafT / 2 + 0.025]} castShadow>
                        <boxGeometry args={[0.1, 0.022, 0.04]} />
                        <meshStandardMaterial color="#b8bec7" metalness={0.8} roughness={0.25} />
                      </mesh>
                    </group>
                    <group position={[leafW / 2, 0, hingeZ]} rotation={[0, 0.45 * sideSign, 0]}>
                      <mesh position={[-singleW / 2, leafH / 2, 0]} castShadow receiveShadow>
                        <boxGeometry args={[singleW, leafH, leafT]} />
                        <meshStandardMaterial color={leafColor} roughness={0.55} />
                      </mesh>
                      <mesh position={[-(singleW - 0.07), 1.0, leafT / 2 + 0.025]} castShadow>
                        <boxGeometry args={[0.1, 0.022, 0.04]} />
                        <meshStandardMaterial color="#b8bec7" metalness={0.8} roughness={0.25} />
                      </mesh>
                    </group>
                  </>
                );
              })()}

              {/* Porta singola (piena o con pannello vetro) */}
              {(style === 'single' || style === 'glass') && (
                <group position={[hingeX, 0, hingeZ]} rotation={[0, openAngle, 0]}>
                  {style === 'glass' ? (
                    <>
                      {/* Cornice porta a vetro */}
                      <mesh position={[leafOffsetX, 0.25, 0]} castShadow receiveShadow>
                        <boxGeometry args={[leafW, 0.5, leafT]} />
                        <meshStandardMaterial color={leafColor} roughness={0.55} />
                      </mesh>
                      <mesh position={[leafOffsetX, leafH - 0.1, 0]} castShadow receiveShadow>
                        <boxGeometry args={[leafW, 0.2, leafT]} />
                        <meshStandardMaterial color={leafColor} roughness={0.55} />
                      </mesh>
                      <mesh position={[leafOffsetX - leafW / 2 + 0.06, leafH / 2, 0]} castShadow>
                        <boxGeometry args={[0.12, leafH, leafT]} />
                        <meshStandardMaterial color={leafColor} roughness={0.55} />
                      </mesh>
                      <mesh position={[leafOffsetX + leafW / 2 - 0.06, leafH / 2, 0]} castShadow>
                        <boxGeometry args={[0.12, leafH, leafT]} />
                        <meshStandardMaterial color={leafColor} roughness={0.55} />
                      </mesh>
                      {/* Vetro satinato centrale */}
                      <mesh position={[leafOffsetX, 0.5 + (leafH - 0.7) / 2, 0]}>
                        <boxGeometry args={[Math.max(0.15, leafW - 0.24), Math.max(0.3, leafH - 0.7), 0.014]} />
                        <meshPhysicalMaterial
                          color="#d9eef8"
                          transparent
                          opacity={0.42}
                          roughness={0.18}
                        />
                      </mesh>
                    </>
                  ) : (
                    <mesh position={[leafOffsetX, leafH / 2, 0]} castShadow receiveShadow>
                      <boxGeometry args={[leafW, leafH, leafT]} />
                      <meshStandardMaterial color={leafColor} roughness={0.55} />
                    </mesh>
                  )}
                  {/* Maniglia su entrambi i lati */}
                  <mesh position={[handleOffsetX, 1.0, leafT / 2 + 0.025]} castShadow>
                    <boxGeometry args={[0.11, 0.022, 0.04]} />
                    <meshStandardMaterial color="#b8bec7" metalness={0.8} roughness={0.25} />
                  </mesh>
                  <mesh position={[handleOffsetX, 1.0, -(leafT / 2 + 0.025)]} castShadow>
                    <boxGeometry args={[0.11, 0.022, 0.04]} />
                    <meshStandardMaterial color="#b8bec7" metalness={0.8} roughness={0.25} />
                  </mesh>
                </group>
              )}
            </group>
          );
        }

        if (isWindow) {
          const frameColor = op.color ?? '#f1f5f9';
          const innerW = Math.max(0.15, clampedW - frameThick * 2);
          const innerH = Math.max(0.15, clampedH - frameThick * 2);
          const hasCenterMullion = clampedW >= 1.0;

          return (
            <group key={op.id} position={[localX, clampedSill, 0]}>
              {/* Telaio perimetrale */}
              <mesh position={[-clampedW / 2 + frameThick / 2, clampedH / 2, 0]} castShadow>
                <boxGeometry args={[frameThick, clampedH, wall.thickness * 0.65]} />
                <meshStandardMaterial color={frameColor} roughness={0.4} />
              </mesh>
              <mesh position={[clampedW / 2 - frameThick / 2, clampedH / 2, 0]} castShadow>
                <boxGeometry args={[frameThick, clampedH, wall.thickness * 0.65]} />
                <meshStandardMaterial color={frameColor} roughness={0.4} />
              </mesh>
              <mesh position={[0, clampedH - frameThick / 2, 0]} castShadow>
                <boxGeometry args={[clampedW, frameThick, wall.thickness * 0.65]} />
                <meshStandardMaterial color={frameColor} roughness={0.4} />
              </mesh>
              <mesh position={[0, frameThick / 2, 0]} castShadow>
                <boxGeometry args={[clampedW, frameThick, wall.thickness * 0.65]} />
                <meshStandardMaterial color={frameColor} roughness={0.4} />
              </mesh>

              {/* Montante centrale per finestre a doppia anta */}
              {hasCenterMullion && (
                <mesh position={[0, clampedH / 2, 0]} castShadow>
                  <boxGeometry args={[0.042, innerH, wall.thickness * 0.5]} />
                  <meshStandardMaterial color={frameColor} roughness={0.4} />
                </mesh>
              )}

              {/* Davanzale in pietra per le finestre */}
              {op.type === 'window' && (
                <mesh position={[0, 0.015, 0]} castShadow receiveShadow>
                  <boxGeometry args={[clampedW + 0.06, 0.035, wall.thickness + 0.07]} />
                  <meshStandardMaterial color="#e5e0d8" roughness={0.7} />
                </mesh>
              )}

              {/* Vetro trasparente fisico con riflessi realistici */}
              <mesh position={[0, clampedH / 2, 0]}>
                <boxGeometry args={[innerW, innerH, 0.014]} />
                <meshPhysicalMaterial
                  color="#d9eef9"
                  transparent
                  opacity={0.3}
                  roughness={0.04}
                  metalness={0.08}
                  clearcoat={1}
                  clearcoatRoughness={0.04}
                  ior={1.5}
                  reflectivity={0.95}
                  envMapIntensity={1.5}
                />
              </mesh>
              {/* Maniglia finestra cromata */}
              <mesh
                position={[hasCenterMullion ? 0.03 : clampedW / 2 - 0.05, clampedH * 0.45, wall.thickness * 0.34]}
                castShadow
              >
                <boxGeometry args={[0.018, 0.11, 0.03]} />
                <meshStandardMaterial color="#d4dae2" metalness={0.92} roughness={0.16} />
              </mesh>
            </group>
          );
        }

        return null;
      })}
    </group>
  );
});

WallWithOpenings3D.displayName = 'WallWithOpenings3D';

function getFloorMaterialParams(floorTexture: FloorTextureType) {
  const bumpScale =
    floorTexture === 'prato'
      ? 0.022
      : floorTexture === 'parquet'
        ? 0.014
        : floorTexture === 'cotto'
          ? 0.016
          : floorTexture === 'piastrelle'
            ? 0.013
            : floorTexture === 'marmo'
              ? 0.006
              : 0.008;
  const metalness =
    floorTexture === 'marmo'
      ? 0.06
      : floorTexture === 'piastrelle'
        ? 0.04
        : floorTexture === 'prato'
          ? 0
          : 0.02;
  const envMapIntensity =
    floorTexture === 'marmo'
      ? 1.35
      : floorTexture === 'piastrelle'
        ? 1.15
        : floorTexture === 'prato'
          ? 0.45
          : 0.9;
  return { bumpScale, metalness, envMapIntensity };
}

/** Pavimento PBR di una singola stanza con UV in metri reali (misure cm e posa esatte senza giunture tra strip) */
const RoomFloorStrips3D: React.FC<{
  strips: FloorStrip[];
  finish: RoomFinish;
  thickness: number;
  topY: number;
  centerX: number;
  centerZ: number;
}> = React.memo(({ strips, finish, thickness, topY, centerX, centerZ }) => {
  const floorPbr = useMemo(
    () => getFloorPbrTexturesMetric(finish),
    [
      finish.floorTexture,
      finish.floorColor,
      finish.elementWidthCm,
      finish.elementLengthCm,
      finish.layingPattern,
      finish.layingRotation,
    ]
  );

  useEffect(() => {
    return () => {
      floorPbr.map.dispose();
      floorPbr.bumpMap.dispose();
      floorPbr.roughnessMap.dispose();
    };
  }, [floorPbr]);

  const stripGeometries = useMemo(
    () =>
      strips.map((strip) =>
        buildWorldUvBoxGeometry(
          strip.width,
          thickness,
          strip.height,
          strip.x + strip.width / 2,
          strip.y + strip.height / 2
        )
      ),
    [strips, thickness]
  );

  useEffect(() => {
    return () => {
      stripGeometries.forEach((g) => g.dispose());
    };
  }, [stripGeometries]);

  const { bumpScale, metalness, envMapIntensity } = getFloorMaterialParams(finish.floorTexture);
  const matKey = `${finish.floorTexture}_${finish.floorColor}_${finish.elementWidthCm}x${finish.elementLengthCm}_${finish.layingPattern}_${finish.layingRotation ?? 0}`;

  return (
    <group>
      {strips.map((strip, idx) => (
        <mesh
          key={idx}
          geometry={stripGeometries[idx]}
          position={[
            strip.x + strip.width / 2 - centerX,
            topY - thickness / 2,
            strip.y + strip.height / 2 - centerZ,
          ]}
          receiveShadow
        >
          <meshStandardMaterial
            key={matKey}
            color="#ffffff"
            map={floorPbr.map}
            bumpMap={floorPbr.bumpMap}
            bumpScale={bumpScale}
            roughnessMap={floorPbr.roughnessMap}
            roughness={1}
            metalness={metalness}
            envMapIntensity={envMapIntensity}
          />
        </mesh>
      ))}
    </group>
  );
});

RoomFloorStrips3D.displayName = 'RoomFloorStrips3D';

/** Soletta pavimento PBR isolata dai muri con supporto solai interpiano, pavimenti per stanza e fori scale */
const FloorSlab3D: React.FC<{
  floorW: number;
  floorD: number;
  defaultFinish: RoomFinish;
  centerX: number;
  centerZ: number;
  slabCenterX: number;
  slabCenterZ: number;
  slabThickness: number;
  showPlinth: boolean;
  floorStrips?: FloorStrip[];
  stairCutouts?: StairCutout2D[];
  hasPerRoomFloors: boolean;
}> = React.memo(
  ({
    floorW,
    floorD,
    defaultFinish,
    centerX,
    centerZ,
    slabCenterX,
    slabCenterZ,
    slabThickness,
    showPlinth,
    floorStrips,
    stairCutouts,
    hasPerRoomFloors,
  }) => {
    const floorPbr = useMemo(
      () => getFloorPbrTexturesMetric(defaultFinish),
      [
        defaultFinish.floorTexture,
        defaultFinish.floorColor,
        defaultFinish.elementWidthCm,
        defaultFinish.elementLengthCm,
        defaultFinish.layingPattern,
        defaultFinish.layingRotation,
      ]
    );

    useEffect(() => {
      return () => {
        floorPbr.map.dispose();
        floorPbr.bumpMap.dispose();
        floorPbr.roughnessMap.dispose();
      };
    }, [floorPbr]);

    // Geometria solaio intero con UV metriche reali
    const fullBoxGeometry = useMemo(() => {
      if ((stairCutouts && stairCutouts.length > 0) || (floorStrips && floorStrips.length > 0)) {
        return null;
      }
      return buildWorldUvBoxGeometry(floorW, slabThickness, floorD, slabCenterX, slabCenterZ);
    }, [stairCutouts, floorStrips, floorW, slabThickness, floorD, slabCenterX, slabCenterZ]);

    useEffect(() => {
      return () => {
        fullBoxGeometry?.dispose();
      };
    }, [fullBoxGeometry]);

    // Geometria solaio forato (Shape + Path holes) quando il piano inferiore ha una scala
    const cutoutGeometry = useMemo(() => {
      if (!stairCutouts || stairCutouts.length === 0 || (floorStrips && floorStrips.length > 0)) {
        return null;
      }
      const hw = floorW / 2;
      const hd = floorD / 2;
      const shape = new THREE.Shape();
      // Coordinate Shape (sx, sy): dopo rotateX(-PI/2) -> world X = sx, world Z = -sy
      shape.moveTo(-hw, -hd);
      shape.lineTo(hw, -hd);
      shape.lineTo(hw, hd);
      shape.lineTo(-hw, hd);
      shape.closePath();

      let hasValidHole = false;
      for (const st of stairCutouts) {
        const lx = st.x - slabCenterX;
        const lz = st.y - slabCenterZ;
        const shw = Math.max(0.25, st.width / 2 - 0.02);
        const shd = Math.max(0.25, st.depth / 2 - 0.02);
        const rad = (st.rotation * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        const corners = [
          { x: -shw, y: -shd },
          { x: shw, y: -shd },
          { x: shw, y: shd },
          { x: -shw, y: shd },
        ].map((c) => {
          const wx = lx + c.x * cos - c.y * sin;
          const wz = lz + c.x * sin + c.y * cos;
          return {
            sx: Math.max(-hw + 0.08, Math.min(hw - 0.08, wx)),
            sy: Math.max(-hd + 0.08, Math.min(hd - 0.08, -wz)),
          };
        });
        const minSx = Math.min(...corners.map((c) => c.sx));
        const maxSx = Math.max(...corners.map((c) => c.sx));
        const minSy = Math.min(...corners.map((c) => c.sy));
        const maxSy = Math.max(...corners.map((c) => c.sy));
        if (maxSx - minSx < 0.25 || maxSy - minSy < 0.25) continue;

        const hole = new THREE.Path();
        hole.moveTo(corners[0].sx, corners[0].sy);
        hole.lineTo(corners[1].sx, corners[1].sy);
        hole.lineTo(corners[2].sx, corners[2].sy);
        hole.lineTo(corners[3].sx, corners[3].sy);
        hole.closePath();
        shape.holes.push(hole);
        hasValidHole = true;
      }

      if (!hasValidHole) return null;

      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: slabThickness,
        bevelEnabled: false,
      });
      // UV in metri reali del mondo per coerenza con getFloorPbrTexturesMetric
      const pos = geo.attributes.position;
      const uv = geo.attributes.uv;
      if (pos && uv) {
        for (let i = 0; i < uv.count; i++) {
          uv.setXY(i, slabCenterX + pos.getX(i), slabCenterZ - pos.getY(i));
        }
        uv.needsUpdate = true;
      }
      geo.rotateX(-Math.PI / 2);
      geo.computeVertexNormals();
      return geo;
    }, [stairCutouts, floorStrips, floorW, floorD, slabCenterX, slabCenterZ, slabThickness]);

    useEffect(() => {
      return () => {
        cutoutGeometry?.dispose();
      };
    }, [cutoutGeometry]);

    if (floorStrips && floorStrips.length > 0) {
      return (
        <RoomFloorStrips3D
          strips={floorStrips}
          finish={defaultFinish}
          thickness={slabThickness}
          topY={0}
          centerX={centerX}
          centerZ={centerZ}
        />
      );
    }

    const { bumpScale, metalness, envMapIntensity } = getFloorMaterialParams(
      defaultFinish.floorTexture
    );
    const matKey = `${defaultFinish.floorTexture}_${defaultFinish.floorColor}_${defaultFinish.elementWidthCm}x${defaultFinish.elementLengthCm}_${defaultFinish.layingPattern}_${defaultFinish.layingRotation ?? 0}`;

    const material = (
      <meshStandardMaterial
        key={matKey}
        color="#ffffff"
        map={floorPbr.map}
        bumpMap={floorPbr.bumpMap}
        bumpScale={bumpScale}
        roughnessMap={floorPbr.roughnessMap}
        roughness={1}
        metalness={metalness}
        envMapIntensity={envMapIntensity}
      />
    );

    const offX = slabCenterX - centerX;
    const offZ = slabCenterZ - centerZ;
    // Se ogni stanza ha il proprio rivestimento pavimento sopra, abbassa la soletta strutturale di 6mm per evitare Z-fighting
    const baseTopY = hasPerRoomFloors ? -0.006 : 0;

    return (
      <group>
        {cutoutGeometry ? (
          <mesh
            geometry={cutoutGeometry}
            position={[offX, baseTopY - slabThickness, offZ]}
            castShadow
            receiveShadow
          >
            {material}
          </mesh>
        ) : fullBoxGeometry ? (
          <mesh
            geometry={fullBoxGeometry}
            position={[offX, baseTopY - slabThickness / 2, offZ]}
            castShadow
            receiveShadow
          >
            {material}
          </mesh>
        ) : null}
        {/* Basamento architettonico elegante sotto la soletta del piano terra */}
        {showPlinth && (
          <mesh position={[offX, baseTopY - slabThickness - 0.035, offZ]} receiveShadow>
            <boxGeometry args={[floorW + 0.14, 0.07, floorD + 0.14]} />
            <meshStandardMaterial color="#3b4252" roughness={0.85} metalness={0.05} />
          </mesh>
        )}
      </group>
    );
  }
);

FloorSlab3D.displayName = 'FloorSlab3D';

export const RoomMesh3D: React.FC<RoomMesh3DProps> = ({
  walls,
  openings,
  floorTexture,
  floorColor,
  wallColor,
  renderSettings,
  rooms,
  roomFinishes,
  activeRoomFinish,
  showRoof,
  roof,
  roofRenderMode = 'hidden',
  fallbackRoofWalls,
  showBaseboards = true,
  showDemolishedWalls = false,
  centerX,
  centerZ,
  floorStrips,
  showGroundPlane = true,
  slabThickness = 0.04,
  stairCutouts,
}) => {
  const activeWalls = useMemo(() => walls.filter((w) => !w.demolished), [walls]);
  const demolishedWalls = useMemo(() => walls.filter((w) => w.demolished), [walls]);
  const roofSourceWalls = useMemo(
    () => (activeWalls.length > 0 ? activeWalls : fallbackRoofWalls ?? []),
    [activeWalls, fallbackRoofWalls]
  );
  const roofBounds = useMemo(
    () => (roof?.enabled && roofSourceWalls.length > 0 ? getRoofFootprintBounds(roofSourceWalls) : undefined),
    [roof?.enabled, roofSourceWalls]
  );
  const bounds = useMemo(() => getWallsBounds(walls.length > 0 ? walls : roofSourceWalls), [walls, roofSourceWalls]);
  const effectiveCenterX = centerX ?? bounds.centerX;
  const effectiveCenterZ = centerZ ?? bounds.centerY;
  const floorW = Math.max(2, bounds.width);
  const floorD = Math.max(2, bounds.height);

  const fallbackRenderSettings: RenderSettings = useMemo(
    () =>
      renderSettings ?? {
        timeOfDay: 11.5,
        cameraMode: 'dollhouse',
        floorTexture,
        floorColor,
        wallColor,
        showGrid3D: false,
      },
    [renderSettings, floorTexture, floorColor, wallColor]
  );

  const defaultFinish: RoomFinish = useMemo(
    () => activeRoomFinish ?? getDefaultRoomFinish(fallbackRenderSettings),
    [activeRoomFinish, fallbackRenderSettings]
  );

  // Risolvi la finitura effettiva di ogni stanza del piano
  const resolvedRooms = useMemo(() => {
    if (!rooms || rooms.length === 0) return [];
    return rooms.map((rm) => ({
      room: rm,
      finish: resolveRoomFinish(rm, roomFinishes, fallbackRenderSettings).finish,
      clippedStrips: subtractCutoutsFromStrips(rm.floorStrips, stairCutouts),
    }));
  }, [rooms, roomFinishes, fallbackRenderSettings, stairCutouts]);

  const roomWallPalette = useMemo(
    () =>
      resolvedRooms.map((r) => ({
        room: r.room,
        wallColor: r.finish.wallColor,
      })),
    [resolvedRooms]
  );

  // Usa i pavimenti per singola stanza quando siamo in vista edificio/piano intero e ci sono stanze rilevate
  const renderPerRoomFloors =
    !(floorStrips && floorStrips.length > 0) && resolvedRooms.length > 0;

  // Raggruppa le aperture per muro
  const openingsByWall = useMemo(() => {
    const map = new Map<string, Opening[]>();
    for (const op of openings) {
      const list = map.get(op.wallId) ?? [];
      list.push(op);
      map.set(op.wallId, list);
    }
    return map;
  }, [openings]);

  const maxWallH = useMemo(
    () => walls.reduce((acc, w) => Math.max(acc, w.height), 2.7),
    [walls]
  );

  return (
    <group name="Casa_Struttura">
      {/* Piano terreno esterno di contesto (solo al livello più basso) */}
      {showGroundPlane && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.115, 0]} receiveShadow>
          <planeGeometry args={[120, 120]} />
          <meshStandardMaterial color="#d8d4cb" roughness={0.95} metalness={0} />
        </mesh>
      )}

      {/* Soletta strutturale o pavimento singola stanza isolata */}
      {(walls.length > 0 || (roof?.enabled && Boolean(roofBounds))) && (
        <FloorSlab3D
          floorW={floorW}
          floorD={floorD}
          defaultFinish={defaultFinish}
          centerX={effectiveCenterX}
          centerZ={effectiveCenterZ}
          slabCenterX={bounds.centerX}
          slabCenterZ={bounds.centerY}
          slabThickness={slabThickness}
          showPlinth={showGroundPlane}
          floorStrips={floorStrips}
          stairCutouts={stairCutouts}
          hasPerRoomFloors={renderPerRoomFloors}
        />
      )}

      {/* Rivestimento pavimento personalizzato per ogni singola stanza (tipo, colore, cm, tipo di posa) */}
      {renderPerRoomFloors &&
        resolvedRooms.map(({ room, finish, clippedStrips }) =>
          clippedStrips.length > 0 ? (
            <RoomFloorStrips3D
              key={`floor_${room.id}`}
              strips={clippedStrips}
              finish={finish}
              thickness={0.008}
              topY={0.001}
              centerX={effectiveCenterX}
              centerZ={effectiveCenterZ}
            />
          ) : null
        )}

      {/* Muri attivi con fori CSG, colori interni per stanza, taglio falda sottotetto e battiscopa */}
      {activeWalls.map((wall) => (
        <WallWithOpenings3D
          key={wall.id}
          wall={wall}
          openings={openingsByWall.get(wall.id) ?? EMPTY_OPENINGS}
          wallColor={wallColor}
          roomWallPalette={roomWallPalette}
          showBaseboards={showBaseboards}
          centerX={effectiveCenterX}
          centerZ={effectiveCenterZ}
          roof={roof}
          roofBounds={roofBounds}
        />
      ))}

      {/* Traccia opzionale dei muri abbattuti per confronto ristrutturazione */}
      {showDemolishedWalls &&
        demolishedWalls.map((wall) => {
          const len = wallLength(wall);
          const angle = wallAngleRad(wall);
          const midX = (wall.start.x + wall.end.x) / 2 - effectiveCenterX;
          const midZ = (wall.start.y + wall.end.y) / 2 - effectiveCenterZ;
          return (
            <mesh
              key={`ghost_${wall.id}`}
              position={[midX, wall.height / 2, midZ]}
              rotation={[0, -angle, 0]}
            >
              <boxGeometry args={[len, wall.height, wall.thickness]} />
              <meshStandardMaterial
                color="#ef4444"
                transparent
                opacity={0.18}
                depthWrite={false}
              />
            </mesh>
          );
        })}

      {/* Tetto a falde per sottotetto / mansarda (con travi a vista e lucernari Velux) */}
      {roof?.enabled && roofBounds && (
        <RoofMesh3D
          roof={roof}
          bounds={roofBounds}
          centerX={effectiveCenterX}
          centerZ={effectiveCenterZ}
          mode={roofRenderMode}
        />
      )}

      {/* Soffitto piano opzionale (solo per piani non mansardati in prima persona) */}
      {!roof?.enabled && showRoof && walls.length > 0 && (
        floorStrips && floorStrips.length > 0 ? (
          <group>
            {floorStrips.map((strip, idx) => (
              <mesh
                key={`roof_${idx}`}
                position={[
                  strip.x + strip.width / 2 - effectiveCenterX,
                  maxWallH + 0.04,
                  strip.y + strip.height / 2 - effectiveCenterZ,
                ]}
                receiveShadow
              >
                <boxGeometry args={[strip.width, 0.08, strip.height]} />
                <meshStandardMaterial color="#f8fafc" roughness={0.9} />
              </mesh>
            ))}
          </group>
        ) : (
          <mesh position={[0, maxWallH + 0.04, 0]} receiveShadow>
            <boxGeometry args={[floorW, 0.08, floorD]} />
            <meshStandardMaterial color="#f8fafc" roughness={0.9} />
          </mesh>
        )
      )}
    </group>
  );
};
