/**
 * Generatore procedurale di mobili 3D in Three.js con proporzioni credibili
 * + supporto opzionale per il caricamento di modelli .glb personalizzati.
 */
import React, { Suspense, useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { RoundedBox, useGLTF } from '@react-three/drei';
import type { Furniture, FurnitureMaterial, Opening, Wall } from '../types/project';
import { getOpeningCenter, wallLength } from '../utils/geometry';
import { getFloorPbrTextures, getFurnitureMaterialMaps } from '../utils/proceduralTextures';

const EMPTY_WALLS: Wall[] = [];
const EMPTY_OPENINGS: Opening[] = [];

/** Ritaglia un segmento 2D (a = asse pensile, p = asse perpendicolare) sulla fascia [pMin, pMax] */
function clipSegmentToBand(
  a1: number,
  p1: number,
  a2: number,
  p2: number,
  pMin: number,
  pMax: number
): [number, number] | null {
  const dp = p2 - p1;
  let t0 = 0;
  let t1 = 1;
  if (Math.abs(dp) < 1e-6) {
    if (p1 < pMin || p1 > pMax) return null;
  } else {
    let ta = (pMin - p1) / dp;
    let tb = (pMax - p1) / dp;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
    if (t0 > t1) return null;
  }
  const ca = a1 + t0 * (a2 - a1);
  const cb = a1 + t1 * (a2 - a1);
  return [Math.min(ca, cb), Math.max(ca, cb)];
}

/**
 * Calcola i tratti validi dei pensili cucina [start, end] lungo un asse locale ('x' o 'z'),
 * interrompendoli automaticamente vicino a finestre, portefinestre, porte o archi
 * anche quando le basi inferiori della cucina proseguono sotto la finestra.
 */
function computeKitchenWallUnitSegments(
  item: Furniture,
  walls: Wall[],
  openings: Opening[],
  axis: 'x' | 'z',
  runStart: number,
  runEnd: number,
  backCoord: number,
  outwardSign: -1 | 1,
  cabMinY: number,
  cabMaxY: number
): Array<[number, number]> {
  if (openings.length === 0 || walls.length === 0) {
    return [[runStart, runEnd]];
  }

  const wallMap = new Map(walls.filter((w) => !w.demolished).map((w) => [w.id, w]));
  const theta = (item.rotation * Math.PI) / 180;
  const cosT = Math.cos(theta);
  const sinT = Math.sin(theta);

  const toLocal = (wx: number, wy: number): { lx: number; lz: number } => {
    const dx = wx - item.x;
    const dy = wy - item.y;
    return {
      lx: dx * cosT + dy * sinT,
      lz: -dx * sinT + dy * cosT,
    };
  };

  const blocked: Array<[number, number]> = [];
  const windowClearance = 0.1; // 10 cm di luce libera vicino allo stipite della finestra

  for (const op of openings) {
    const wall = wallMap.get(op.wallId);
    if (!wall) continue;

    // Verifica sovrapposizione in altezza con i pensili (es. [1.46m .. 2.18m])
    const opBottom = op.sillHeight;
    const opTop = op.sillHeight + op.height;
    if (opTop <= cabMinY - 0.04 || opBottom >= cabMaxY + 0.04) continue;

    const len = wallLength(wall);
    if (len < 0.05) continue;

    const ux = (wall.end.x - wall.start.x) / len;
    const uy = (wall.end.y - wall.start.y) / len;
    const center = getOpeningCenter(op, wall);
    const halfW = op.width / 2 + windowClearance;

    const pA = toLocal(center.x - ux * halfW, center.y - uy * halfW);
    const pB = toLocal(center.x + ux * halfW, center.y + uy * halfW);

    const a1 = axis === 'x' ? pA.lx : pA.lz;
    const p1 = axis === 'x' ? pA.lz : pA.lx;
    const a2 = axis === 'x' ? pB.lx : pB.lz;
    const p2 = axis === 'x' ? pB.lz : pB.lx;

    // Fascia di prossimità rispetto al retro del pensile (copre spessore muro + leggero distacco + profondità pensile 34 cm)
    const bandMin =
      outwardSign === -1
        ? backCoord - wall.thickness / 2 - 0.45
        : backCoord - 0.38;
    const bandMax =
      outwardSign === -1
        ? backCoord + 0.38
        : backCoord + wall.thickness / 2 + 0.45;

    const hit = clipSegmentToBand(a1, p1, a2, p2, bandMin, bandMax);
    if (!hit) continue;

    // Se l'apertura è su un muro perpendicolare vicino al fianco del pensile, aggiungi il semispessore muro
    const isPerpendicular = Math.abs(p2 - p1) > Math.abs(a2 - a1) * 1.4;
    const extraPad = isPerpendicular ? wall.thickness / 2 + windowClearance : 0;
    const ga = Math.max(runStart, hit[0] - extraPad);
    const gb = Math.min(runEnd, hit[1] + extraPad);
    if (gb > ga) {
      blocked.push([ga, gb]);
    }
  }

  if (blocked.length === 0) {
    return [[runStart, runEnd]];
  }

  // Unisci intervalli bloccati sovrapposti
  blocked.sort((u, v) => u[0] - v[0]);
  const merged: Array<[number, number]> = [];
  for (const [ga, gb] of blocked) {
    if (merged.length === 0 || ga > merged[merged.length - 1][1]) {
      merged.push([ga, gb]);
    } else {
      merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], gb);
    }
  }

  // Sottrai le finestre dal tratto completo del pensile e scarta ritagli troppo stretti (< 24 cm)
  const segments: Array<[number, number]> = [];
  let cursor = runStart;
  for (const [ga, gb] of merged) {
    if (ga - cursor >= 0.24) {
      segments.push([cursor, ga]);
    }
    cursor = Math.max(cursor, gb);
  }
  if (runEnd - cursor >= 0.24) {
    segments.push([cursor, runEnd]);
  }
  return segments;
}

function materialProps(mat: FurnitureMaterial): {
  roughness: number;
  metalness: number;
  bumpScale: number;
  envMapIntensity: number;
} {
  switch (mat) {
    case 'wood':
      return { roughness: 0.52, metalness: 0.04, bumpScale: 0.008, envMapIntensity: 0.85 };
    case 'marble':
      return { roughness: 0.14, metalness: 0.05, bumpScale: 0.003, envMapIntensity: 1.25 };
    case 'fabric':
      return { roughness: 0.92, metalness: 0.0, bumpScale: 0.012, envMapIntensity: 0.45 };
    case 'leather':
      return { roughness: 0.42, metalness: 0.06, bumpScale: 0.006, envMapIntensity: 0.95 };
    case 'metal':
      return { roughness: 0.22, metalness: 0.84, bumpScale: 0.004, envMapIntensity: 1.3 };
    case 'ceramic':
      return { roughness: 0.14, metalness: 0.06, bumpScale: 0.002, envMapIntensity: 1.25 };
    case 'matte':
    default:
      return { roughness: 0.72, metalness: 0.02, bumpScale: 0.004, envMapIntensity: 0.65 };
  }
}

/** Caricatore opzionale di modello .glb scalato automaticamente alle dimensioni del mobile */
const CustomGlbModel: React.FC<{
  url: string;
  width: number;
  depth: number;
  height: number;
}> = ({ url, width, depth, height }) => {
  const gltf = useGLTF(url);
  const cloned = useMemo(() => {
    const root = gltf.scene.clone(true);
    const box = new THREE.Box3().setFromObject(root);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const sx = size.x > 1e-4 ? width / size.x : 1;
    const sy = size.y > 1e-4 ? height / size.y : 1;
    const sz = size.z > 1e-4 ? depth / size.z : 1;
    root.scale.set(sx, sy, sz);
    root.position.set(-center.x * sx, -box.min.y * sy, -center.z * sz);
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
    return root;
  }, [gltf.scene, width, depth, height]);

  return <primitive object={cloned} />;
};

/** Geometria procedurale dettagliata per ciascun tipo di mobile */
const ProceduralFurniture: React.FC<{
  item: Furniture;
  walls: Wall[];
  openings: Opening[];
}> = ({ item, walls, openings }) => {
  const { width: w, depth: d, height: h, color, material, geometryType } = item;
  const mp = materialProps(material);

  const pbrMaps = useMemo(
    () => getFurnitureMaterialMaps(material, color),
    [material, color]
  );

  useEffect(() => {
    return () => {
      pbrMaps?.map?.dispose();
      pbrMaps?.bumpMap?.dispose();
    };
  }, [pbrMaps]);

  const mainMat =
    material === 'marble' || material === 'ceramic' ? (
      <meshPhysicalMaterial
        key={`phys_${material}_${color}`}
        color={pbrMaps?.map ? '#ffffff' : color}
        map={pbrMaps?.map ?? null}
        roughness={mp.roughness}
        metalness={mp.metalness}
        clearcoat={material === 'marble' ? 0.68 : 0.75}
        clearcoatRoughness={0.1}
        envMapIntensity={mp.envMapIntensity}
      />
    ) : pbrMaps ? (
      <meshStandardMaterial
        key={`pbr_${material}_${color}`}
        color={pbrMaps.map ? '#ffffff' : color}
        map={pbrMaps.map ?? null}
        bumpMap={pbrMaps.bumpMap ?? null}
        bumpScale={mp.bumpScale}
        roughness={mp.roughness}
        metalness={mp.metalness}
        envMapIntensity={mp.envMapIntensity}
      />
    ) : (
      <meshStandardMaterial
        color={color}
        roughness={mp.roughness}
        metalness={mp.metalness}
        envMapIntensity={mp.envMapIntensity}
      />
    );
  const legMat = (
    <meshStandardMaterial color="#3c2f25" roughness={0.55} metalness={0.18} envMapIntensity={0.85} />
  );
  const chromeMat = (
    <meshStandardMaterial color="#e2e8f0" roughness={0.14} metalness={0.94} envMapIntensity={1.45} />
  );

  switch (geometryType) {
    case 'sofa_l': {
      const legH = 0.08;
      const baseH = h * 0.3;
      const seatH = h * 0.16;
      const backH = h - legH - baseH * 0.5;
      const topD = Math.min(d * 0.54, 0.95);
      const sideW = Math.min(w * 0.38, 0.95);
      const backD = topD * 0.24;
      const armW = 0.15;
      const mx = item.mirrored ? -1 : 1;
      const sideCenterX = mx * (-w / 2 + sideW / 2);
      const chaiseLen = d - topD;

      return (
        <group>
          {/* Base tratto principale lungo in alto (-Z) */}
          <mesh position={[0, legH + baseH / 2, -d / 2 + topD / 2]} castShadow receiveShadow>
            <boxGeometry args={[w, baseH, topD]} />
            {mainMat}
          </mesh>
          {/* Base penisola / chaise longue */}
          <mesh
            position={[sideCenterX, legH + baseH / 2, -d / 2 + topD + chaiseLen / 2]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[sideW, baseH, chaiseLen]} />
            {mainMat}
          </mesh>
          {/* Schienale lungo */}
          <mesh
            position={[0, legH + baseH * 0.5 + backH / 2, -d / 2 + backD / 2]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[w, backH, backD]} />
            {mainMat}
          </mesh>
          {/* Bracciolo lato penisola */}
          <mesh
            position={[mx * (-w / 2 + armW / 2), legH + baseH + h * 0.14, backD * 0.35]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[armW, h * 0.32, d - backD * 0.7]} />
            {mainMat}
          </mesh>
          {/* Bracciolo lato opposto */}
          <mesh
            position={[mx * (w / 2 - armW / 2), legH + baseH + h * 0.14, -d / 2 + topD / 2 + backD * 0.25]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[armW, h * 0.32, topD - backD * 0.6]} />
            {mainMat}
          </mesh>
          {/* Cuscino seduta tratto principale */}
          <mesh
            position={[0, legH + baseH + seatH / 2, -d / 2 + backD + (topD - backD) / 2]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[w - armW * 2 - 0.02, seatH, topD - backD - 0.04]} />
            <meshStandardMaterial color={color} roughness={0.95} />
          </mesh>
          {/* Cuscino penisola */}
          <mesh
            position={[sideCenterX + mx * (armW / 2), legH + baseH + seatH / 2, -d / 2 + topD + chaiseLen / 2 - 0.02]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[sideW - armW - 0.02, seatH, chaiseLen]} />
            <meshStandardMaterial color={color} roughness={0.95} />
          </mesh>
          {/* Piedini */}
          {[
            [-w / 2 + 0.08, -d / 2 + 0.08],
            [w / 2 - 0.08, -d / 2 + 0.08],
            [mx * (w / 2 - 0.08), -d / 2 + topD - 0.08],
            [mx * (-w / 2 + 0.08), d / 2 - 0.08],
            [mx * (-w / 2 + sideW - 0.08), d / 2 - 0.08],
          ].map(([lx, lz], idx) => (
            <mesh key={idx} position={[lx, legH / 2, lz]} castShadow>
              <cylinderGeometry args={[0.022, 0.018, legH, 8]} />
              {legMat}
            </mesh>
          ))}
        </group>
      );
    }

    case 'sideboard': {
      const legH = 0.16;
      const bodyH = Math.max(0.3, h - legH);
      return (
        <group>
          <mesh position={[0, legH + bodyH / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[w, bodyH, d]} />
            {mainMat}
          </mesh>
          {/* 3 maniglie ante */}
          {[-w * 0.3, 0, w * 0.3].map((hx, i) => (
            <mesh key={i} position={[hx, legH + bodyH * 0.65, d / 2 + 0.015]} castShadow>
              <boxGeometry args={[0.02, 0.16, 0.022]} />
              {chromeMat}
            </mesh>
          ))}
          {[-w / 2 + 0.09, w / 2 - 0.09].map((lx, i) =>
            [-d / 2 + 0.07, d / 2 - 0.07].map((lz, j) => (
              <mesh key={`${i}_${j}`} position={[lx, legH / 2, lz]} castShadow>
                <cylinderGeometry args={[0.018, 0.014, legH, 8]} />
                {legMat}
              </mesh>
            ))
          )}
        </group>
      );
    }

    case 'rug': {
      const rugH = Math.max(0.012, Math.min(0.03, h));
      return (
        <mesh position={[0, rugH / 2, 0]} receiveShadow>
          <boxGeometry args={[w, rugH, d]} />
          <meshStandardMaterial color={color} roughness={0.96} metalness={0} />
        </mesh>
      );
    }

    case 'dining_table_round': {
      const topT = 0.045;
      const radius = Math.min(w, d) / 2;
      const legH = h - topT;
      return (
        <group>
          <mesh position={[0, h - topT / 2, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[radius, radius, topT, 32]} />
            {mainMat}
          </mesh>
          {/* Basamento centrale + piede */}
          <mesh position={[0, legH / 2, 0]} castShadow>
            <cylinderGeometry args={[0.06, 0.08, legH, 16]} />
            {legMat}
          </mesh>
          <mesh position={[0, 0.02, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[radius * 0.45, radius * 0.48, 0.04, 24]} />
            {legMat}
          </mesh>
        </group>
      );
    }

    case 'kitchen_l':
    case 'kitchen_peninsula': {
      const topT = 0.045;
      const bodyH = h - topT;
      const topD = Math.min(d * 0.42, 0.65);
      const sideW = geometryType === 'kitchen_peninsula' ? Math.min(w * 0.34, 0.72) : Math.min(w * 0.36, 0.65);
      const sideLen = d - topD;
      const mx = item.mirrored ? -1 : 1;
      const sideCenterX = mx * (-w / 2 + sideW / 2);
      const worktopMat = <meshStandardMaterial color="#474c52" roughness={0.35} metalness={0.1} />;

      const cabY = h + 0.92;
      const cabH = 0.72;
      const cabD = 0.34;
      const cabMinY = cabY - cabH / 2;
      const cabMaxY = cabY + cabH / 2;

      const mainUpperSegments = computeKitchenWallUnitSegments(
        item,
        walls,
        openings,
        'x',
        -w / 2,
        w / 2,
        -d / 2,
        -1,
        cabMinY,
        cabMaxY
      );
      const sideUpperSegments =
        geometryType === 'kitchen_l'
          ? computeKitchenWallUnitSegments(
              item,
              walls,
              openings,
              'z',
              -d / 2 + cabD,
              d / 2,
              mx * (-w / 2),
              mx === 1 ? -1 : 1,
              cabMinY,
              cabMaxY
            )
          : [];

      return (
        <group>
          {/* Base lunga superiore (-Z) */}
          <mesh position={[0, bodyH / 2, -d / 2 + topD / 2]} castShadow receiveShadow>
            <boxGeometry args={[w, bodyH, topD - 0.02]} />
            {mainMat}
          </mesh>
          {/* Top lungo superiore */}
          <mesh position={[0, h - topT / 2, -d / 2 + topD / 2]} castShadow receiveShadow>
            <boxGeometry args={[w + 0.02, topT, topD]} />
            {worktopMat}
          </mesh>

          {/* Base ala laterale / penisola */}
          <mesh
            position={[sideCenterX, bodyH / 2, -d / 2 + topD + sideLen / 2]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[sideW - 0.02, bodyH, sideLen]} />
            {mainMat}
          </mesh>
          {/* Top ala laterale / penisola */}
          <mesh
            position={[sideCenterX, h - topT / 2, -d / 2 + topD + sideLen / 2]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[sideW + (geometryType === 'kitchen_peninsula' ? 0.14 : 0.02), topT, sideLen + 0.02]} />
            {worktopMat}
          </mesh>

          {/* Lavello + rubinetto sul lato lungo */}
          <mesh position={[mx * (w * 0.22), h + 0.005, -d / 2 + topD / 2]}>
            <boxGeometry args={[Math.min(0.65, w * 0.25), 0.015, topD * 0.68]} />
            {chromeMat}
          </mesh>
          <mesh position={[mx * (w * 0.22), h + 0.14, -d / 2 + 0.12]} castShadow>
            <cylinderGeometry args={[0.015, 0.018, 0.28, 10]} />
            {chromeMat}
          </mesh>

          {/* Piano cottura sull'ala laterale */}
          <mesh position={[sideCenterX, h + 0.006, -d / 2 + topD + sideLen * 0.45]}>
            <boxGeometry args={[sideW * 0.72, 0.012, Math.min(0.62, sideLen * 0.5)]} />
            <meshStandardMaterial color="#181b20" roughness={0.2} metalness={0.5} />
          </mesh>

          {/* Pensili superiori lungo il lato principale (si fermano automaticamente vicino alle finestre) */}
          {mainUpperSegments.map(([sx, ex], idx) => (
            <mesh
              key={`kl_u_main_${idx}`}
              position={[(sx + ex) / 2, cabY, -d / 2 + cabD / 2 + 0.01]}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[ex - sx, cabH, cabD]} />
              {mainMat}
            </mesh>
          ))}
          {/* Pensili laterali solo per cucina ad angolo (interrotti automaticamente vicino alle finestre) */}
          {sideUpperSegments.map(([sz, ez], idx) => (
            <mesh
              key={`kl_u_side_${idx}`}
              position={[mx * (-w / 2 + cabD / 2 + 0.01), cabY, (sz + ez) / 2]}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[cabD, cabH, ez - sz]} />
              {mainMat}
            </mesh>
          ))}
        </group>
      );
    }

    case 'fridge': {
      return (
        <group>
          <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[w, h, d]} />
            {mainMat}
          </mesh>
          {/* Fessura divisoria frigo / congelatore */}
          <mesh position={[0, h * 0.34, d / 2 + 0.005]}>
            <boxGeometry args={[w * 0.96, 0.012, 0.01]} />
            <meshStandardMaterial color="#334155" roughness={0.4} />
          </mesh>
          {/* Maniglie */}
          <mesh position={[-w * 0.36, h * 0.56, d / 2 + 0.022]} castShadow>
            <boxGeometry args={[0.022, 0.42, 0.032]} />
            {chromeMat}
          </mesh>
          <mesh position={[-w * 0.36, h * 0.22, d / 2 + 0.022]} castShadow>
            <boxGeometry args={[0.022, 0.26, 0.032]} />
            {chromeMat}
          </mesh>
        </group>
      );
    }

    case 'bed_bunk': {
      const postR = 0.035;
      const lowY = 0.32;
      const highY = h - 0.45;
      return (
        <group>
          {/* 4 montanti verticali */}
          {[-w / 2 + postR, w / 2 - postR].map((px, i) =>
            [-d / 2 + postR, d / 2 - postR].map((pz, j) => (
              <mesh key={`${i}_${j}`} position={[px, h / 2, pz]} castShadow receiveShadow>
                <boxGeometry args={[postR * 2, h, postR * 2]} />
                {mainMat}
              </mesh>
            ))
          )}
          {/* Letto inferiore + materasso */}
          <mesh position={[0, lowY, 0]} castShadow receiveShadow>
            <boxGeometry args={[w - 0.06, 0.18, d - 0.08]} />
            <meshStandardMaterial color="#dce4ec" roughness={0.92} />
          </mesh>
          {/* Letto superiore + materasso */}
          <mesh position={[0, highY, 0]} castShadow receiveShadow>
            <boxGeometry args={[w - 0.06, 0.18, d - 0.08]} />
            <meshStandardMaterial color="#dce4ec" roughness={0.92} />
          </mesh>
          {/* Sponda di protezione letto superiore */}
          <mesh position={[-w / 2 + 0.02, highY + 0.24, 0]} castShadow>
            <boxGeometry args={[0.03, 0.22, d - 0.1]} />
            {mainMat}
          </mesh>
          <mesh position={[w / 2 - 0.02, highY + 0.24, -d * 0.15]} castShadow>
            <boxGeometry args={[0.03, 0.22, d * 0.65]} />
            {mainMat}
          </mesh>
          {/* Scaletta laterale */}
          {[0.3, 0.6, 0.9, 1.2].map((ry, idx) => (
            <mesh key={idx} position={[w / 2 + 0.02, ry, d * 0.24]} castShadow>
              <boxGeometry args={[0.04, 0.03, 0.34]} />
              {legMat}
            </mesh>
          ))}
        </group>
      );
    }

    case 'wardrobe_corner': {
      const topD = Math.min(d * 0.45, 0.6);
      const sideW = Math.min(w * 0.35, 0.6);
      const sideLen = d - topD;
      const mx = item.mirrored ? -1 : 1;
      const sideCenterX = mx * (-w / 2 + sideW / 2);
      return (
        <group>
          <mesh position={[0, h / 2, -d / 2 + topD / 2]} castShadow receiveShadow>
            <boxGeometry args={[w, h, topD]} />
            {mainMat}
          </mesh>
          <mesh
            position={[sideCenterX, h / 2, -d / 2 + topD + sideLen / 2]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[sideW, h, sideLen]} />
            {mainMat}
          </mesh>
          {/* Maniglie */}
          <mesh position={[mx * (w * 0.18), h * 0.5, -d / 2 + topD + 0.015]} castShadow>
            <boxGeometry args={[0.02, 0.42, 0.025]} />
            {chromeMat}
          </mesh>
          <mesh
            position={[mx * (-w / 2 + sideW + 0.015), h * 0.5, -d / 2 + topD + sideLen * 0.5]}
            castShadow
          >
            <boxGeometry args={[0.025, 0.42, 0.02]} />
            {chromeMat}
          </mesh>
        </group>
      );
    }

    case 'bidet': {
      return (
        <group>
          <mesh position={[0, h * 0.48, 0.03]} castShadow receiveShadow>
            <cylinderGeometry args={[w * 0.46, w * 0.34, h * 0.96, 16]} />
            {mainMat}
          </mesh>
          <mesh position={[0, h + 0.06, -d * 0.28]} castShadow>
            <cylinderGeometry args={[0.014, 0.018, 0.12, 10]} />
            {chromeMat}
          </mesh>
        </group>
      );
    }

    case 'bathroom_vanity': {
      return (
        <group>
          {/* Mobile base */}
          <mesh position={[0, h * 0.42, 0]} castShadow receiveShadow>
            <boxGeometry args={[w * 0.96, h * 0.78, d * 0.92]} />
            {mainMat}
          </mesh>
          {/* Top doppio lavabo in ceramica */}
          <mesh position={[0, h * 0.88, 0]} castShadow receiveShadow>
            <boxGeometry args={[w, h * 0.14, d]} />
            <meshStandardMaterial color="#f8fafc" roughness={0.18} metalness={0.05} />
          </mesh>
          {/* Due rubinetti */}
          {[-w * 0.27, w * 0.27].map((rx, i) => (
            <mesh key={i} position={[rx, h + 0.07, -d * 0.32]} castShadow>
              <cylinderGeometry args={[0.014, 0.018, 0.15, 10]} />
              {chromeMat}
            </mesh>
          ))}
          {/* Specchio sopra il mobile bagno */}
          <mesh position={[0, h + 0.62, -d / 2 + 0.02]} castShadow>
            <boxGeometry args={[w * 0.92, 0.78, 0.025]} />
            <meshStandardMaterial color="#dbeafe" roughness={0.08} metalness={0.85} />
          </mesh>
        </group>
      );
    }

    case 'boiler': {
      return (
        <group>
          {/* Caldaia a gas murale montata in alto */}
          <mesh position={[0, 1.35 + h / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[w, h, d]} />
            {mainMat}
          </mesh>
          {/* Display frontale */}
          <mesh position={[0, 1.35 + h * 0.28, d / 2 + 0.006]}>
            <boxGeometry args={[w * 0.45, 0.09, 0.01]} />
            <meshStandardMaterial color="#0f172a" roughness={0.2} />
          </mesh>
          {/* Tubo scarico fumi coassiale superiore */}
          <mesh position={[0, 1.35 + h + 0.2, 0]} castShadow>
            <cylinderGeometry args={[0.05, 0.05, 0.4, 12]} />
            <meshStandardMaterial color="#e2e8f0" roughness={0.4} metalness={0.3} />
          </mesh>
          {/* Tubi inferiori (acqua + gas) */}
          {[-0.1, -0.04, 0.04, 0.1].map((tx, i) => (
            <mesh key={i} position={[tx, 1.2, 0]} castShadow>
              <cylinderGeometry args={[0.01, 0.01, 0.32, 8]} />
              {i === 2 ? (
                <meshStandardMaterial color="#eab308" roughness={0.35} metalness={0.6} />
              ) : (
                chromeMat
              )}
            </mesh>
          ))}
        </group>
      );
    }

    case 'boiler_pellet': {
      return (
        <group>
          {/* Corpo stufa / caldaia a pellet a terra */}
          <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[w, h, d]} />
            {mainMat}
          </mesh>
          {/* Top nero in ghisa */}
          <mesh position={[0, h + 0.015, 0]} castShadow>
            <boxGeometry args={[w + 0.02, 0.03, d + 0.02]} />
            <meshStandardMaterial color="#1e293b" roughness={0.5} metalness={0.4} />
          </mesh>
          {/* Sportello vetro fuoco */}
          <mesh position={[0, h * 0.56, d / 2 + 0.008]}>
            <boxGeometry args={[w * 0.56, h * 0.36, 0.015]} />
            <meshStandardMaterial
              color="#7c2d12"
              emissive="#ea580c"
              emissiveIntensity={0.45}
              roughness={0.2}
            />
          </mesh>
          {/* Canna fumaria posteriore Ø80 mm */}
          <mesh position={[0, h + 0.55, -d / 2 + 0.09]} castShadow>
            <cylinderGeometry args={[0.042, 0.042, 1.1, 14]} />
            <meshStandardMaterial color="#334155" roughness={0.45} metalness={0.6} />
          </mesh>
        </group>
      );
    }

    case 'water_heater': {
      const radius = Math.min(w, d) / 2;
      const baseFootH = 0.06;
      const tankH = Math.max(0.5, h - baseFootH - 0.08);
      return (
        <group>
          {/* Basamento nero antivibrante */}
          <mesh position={[0, baseFootH / 2, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[radius * 0.96, radius, baseFootH, 24]} />
            <meshStandardMaterial color="#1e293b" roughness={0.65} metalness={0.25} />
          </mesh>
          {/* Serbatoio cilindrico coibentato */}
          <mesh position={[0, baseFootH + tankH / 2, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[radius, radius, tankH, 28]} />
            {mainMat}
          </mesh>
          {/* Calotta superiore stondata */}
          <mesh
            position={[0, baseFootH + tankH, 0]}
            scale={[1, 0.28, 1]}
            castShadow
            receiveShadow
          >
            <sphereGeometry args={[radius, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2]} />
            <meshStandardMaterial color="#cbd5e1" roughness={0.35} metalness={0.45} />
          </mesh>
          {/* Pannello display temperatura frontale */}
          <mesh position={[0, baseFootH + tankH * 0.72, radius + 0.006]}>
            <boxGeometry args={[Math.min(0.18, radius * 0.7), 0.09, 0.014]} />
            <meshStandardMaterial color="#0f172a" roughness={0.25} metalness={0.3} />
          </mesh>
          {/* LED display arancio/rosso ACS */}
          <mesh position={[0, baseFootH + tankH * 0.72, radius + 0.015]}>
            <boxGeometry args={[0.08, 0.025, 0.004]} />
            <meshStandardMaterial color="#f97316" emissive="#f97316" emissiveIntensity={0.9} />
          </mesh>
          {/* Attacchi tubi ACS superiore/frontale: Fredda (blu) e Calda (rosso) */}
          <mesh position={[-radius * 0.32, baseFootH + tankH + 0.1, 0]} castShadow>
            <cylinderGeometry args={[0.016, 0.016, 0.16, 12]} />
            <meshStandardMaterial color="#0284c7" roughness={0.3} metalness={0.6} />
          </mesh>
          <mesh position={[radius * 0.32, baseFootH + tankH + 0.1, 0]} castShadow>
            <cylinderGeometry args={[0.016, 0.016, 0.16, 12]} />
            <meshStandardMaterial color="#dc2626" roughness={0.3} metalness={0.6} />
          </mesh>
        </group>
      );
    }

    case 'heat_pump_monobloc':
    case 'heat_pump_split': {
      const isMono = geometryType === 'heat_pump_monobloc';
      const footH = 0.06;
      const bodyH = Math.max(0.45, h - footH);
      const fanR = Math.min(bodyH * 0.34, w * 0.25);
      return (
        <group>
          {/* Piedini antivibranti */}
          {[-w / 2 + 0.14, w / 2 - 0.14].map((fx, i) => (
            <mesh key={i} position={[fx, footH / 2, 0]} castShadow>
              <boxGeometry args={[0.08, footH, d * 0.88]} />
              <meshStandardMaterial color="#1e293b" roughness={0.7} />
            </mesh>
          ))}
          {/* Scocca unità pompa di calore */}
          <mesh position={[0, footH + bodyH / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[w, bodyH, d]} />
            {mainMat}
          </mesh>
          {/* Griglia ventilatore frontale */}
          <mesh
            position={[-w * 0.14, footH + bodyH * 0.52, d / 2 + 0.008]}
            rotation={[Math.PI / 2, 0, 0]}
          >
            <cylinderGeometry args={[fanR, fanR, 0.015, 22]} />
            <meshStandardMaterial color="#334155" roughness={0.5} metalness={0.4} />
          </mesh>
          {/* Pannello laterale attacchi idraulici (monoblocco) o frigoriferi (splittata) */}
          <mesh position={[w * 0.36, footH + bodyH * 0.42, d / 2 + 0.006]}>
            <boxGeometry args={[w * 0.18, bodyH * 0.55, 0.012]} />
            <meshStandardMaterial
              color={isMono ? '#0284c7' : '#0891b2'}
              roughness={0.4}
              metalness={0.2}
            />
          </mesh>
        </group>
      );
    }

    case 'ac_split_high': {
      const mountY = 2.2;
      return (
        <group position={[0, mountY, 0]}>
          {/* Unità interna split alta */}
          <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[w, h, d]} />
            {mainMat}
          </mesh>
          {/* Deflettore inferiore */}
          <mesh position={[0, 0.04, d / 2 + 0.004]} rotation={[0.25, 0, 0]}>
            <boxGeometry args={[w * 0.9, 0.045, 0.012]} />
            <meshStandardMaterial color="#cbd5e1" roughness={0.35} />
          </mesh>
          {/* LED stato */}
          <mesh position={[w * 0.36, h * 0.52, d / 2 + 0.005]}>
            <boxGeometry args={[0.04, 0.012, 0.008]} />
            <meshStandardMaterial color="#0ea5e9" emissive="#0ea5e9" emissiveIntensity={0.8} />
          </mesh>
        </group>
      );
    }

    case 'ac_split_low': {
      const mountY = 0.08;
      return (
        <group position={[0, mountY, 0]}>
          {/* Unità console bassa / fan-coil */}
          <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[w, h, d]} />
            {mainMat}
          </mesh>
          {/* Griglia uscita aria superiore */}
          <mesh position={[0, h + 0.005, 0]}>
            <boxGeometry args={[w * 0.84, 0.012, d * 0.45]} />
            <meshStandardMaterial color="#475569" roughness={0.5} />
          </mesh>
          {/* Fessura ripresa aria inferiore */}
          <mesh position={[0, 0.07, d / 2 + 0.005]}>
            <boxGeometry args={[w * 0.82, 0.05, 0.01]} />
            <meshStandardMaterial color="#64748b" roughness={0.5} />
          </mesh>
        </group>
      );
    }

    case 'radiator': {
      const mountY = 0.14;
      const finCount = Math.max(5, Math.min(14, Math.round(w / 0.075)));
      const finW = 0.036;
      return (
        <group position={[0, mountY, 0]}>
          {/* Elementi verticali del termosifone */}
          {Array.from({ length: finCount }).map((_, idx) => {
            const rx = -w / 2 + 0.04 + (idx / Math.max(1, finCount - 1)) * (w - 0.08);
            return (
              <mesh key={idx} position={[rx, h / 2, 0]} castShadow receiveShadow>
                <boxGeometry args={[finW, h, d]} />
                {mainMat}
              </mesh>
            );
          })}
          {/* Collettori orizzontali superiore e inferiore */}
          <mesh position={[0, h - 0.06, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[0.022, 0.022, w - 0.04, 10]} />
            {mainMat}
          </mesh>
          <mesh position={[0, 0.06, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[0.022, 0.022, w - 0.04, 10]} />
            {mainMat}
          </mesh>
          {/* Valvola termostatica laterale */}
          <mesh position={[w / 2 + 0.03, h - 0.06, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[0.02, 0.02, 0.06, 10]} />
            {chromeMat}
          </mesh>
        </group>
      );
    }

    case 'towel_warmer': {
      const mountY = 0.9;
      const bars = 10;
      return (
        <group position={[0, mountY, 0]}>
          {/* Due montanti verticali */}
          {[-w / 2 + 0.03, w / 2 - 0.03].map((px, i) => (
            <mesh key={i} position={[px, h / 2, 0]} castShadow>
              <cylinderGeometry args={[0.018, 0.018, h, 10]} />
              {mainMat}
            </mesh>
          ))}
          {/* Tubi orizzontali scaldasalviette */}
          {Array.from({ length: bars }).map((_, idx) => {
            const by = 0.08 + (idx / (bars - 1)) * (h - 0.16);
            return (
              <mesh key={idx} position={[0, by, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
                <cylinderGeometry args={[0.011, 0.011, w - 0.06, 8]} />
                {mainMat}
              </mesh>
            );
          })}
        </group>
      );
    }

    case 'manifold_water':
    case 'manifold_heating': {
      const isHeat = geometryType === 'manifold_heating';
      const mountY = 0.45;
      const ports = isHeat ? 6 : 5;
      return (
        <group position={[0, mountY, 0]}>
          {/* Cassetta da incasso / sportello collettore */}
          <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[w, h, d]} />
            <meshStandardMaterial color="#f1f5f9" roughness={0.4} metalness={0.35} />
          </mesh>
          {/* Cornice sportello */}
          <mesh position={[0, h / 2, d / 2 + 0.005]}>
            <boxGeometry args={[w * 0.92, h * 0.88, 0.012]} />
            <meshStandardMaterial color={isHeat ? '#fef2f2' : '#f0f9ff'} roughness={0.5} metalness={0.1} />
          </mesh>
          {/* Barra superiore (Mandata / Calda - rossa) */}
          <mesh position={[0, h * 0.68, d / 2 + 0.018]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.016, 0.016, w * 0.78, 12]} />
            <meshStandardMaterial color={isHeat ? '#dc2626' : '#ef4444'} roughness={0.3} metalness={0.6} />
          </mesh>
          {/* Barra inferiore (Ritorno / Fredda - blu) */}
          <mesh position={[0, h * 0.34, d / 2 + 0.018]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.016, 0.016, w * 0.78, 12]} />
            <meshStandardMaterial color={isHeat ? '#2563eb' : '#0284c7'} roughness={0.3} metalness={0.6} />
          </mesh>
          {/* Valvoline / attacchi vie */}
          {Array.from({ length: ports }).map((_, idx) => {
            const px = -w * 0.34 + (idx / Math.max(1, ports - 1)) * (w * 0.68);
            return (
              <group key={idx}>
                <mesh position={[px, h * 0.68, d / 2 + 0.032]} rotation={[Math.PI / 2, 0, 0]}>
                  <cylinderGeometry args={[0.012, 0.012, 0.02, 8]} />
                  <meshStandardMaterial color="#b91c1c" roughness={0.35} />
                </mesh>
                <mesh position={[px, h * 0.34, d / 2 + 0.032]} rotation={[Math.PI / 2, 0, 0]}>
                  <cylinderGeometry args={[0.012, 0.012, 0.02, 8]} />
                  <meshStandardMaterial color="#0369a1" roughness={0.35} />
                </mesh>
              </group>
            );
          })}
        </group>
      );
    }

    case 'sofa_2':
    case 'sofa_3':
    case 'armchair': {
      const legH = 0.09;
      const baseH = h * 0.28;
      const seatH = h * 0.17;
      const backH = h - legH - baseH * 0.45;
      const backD = d * 0.24;
      const armW = Math.min(0.18, w * 0.14);
      const cushions = geometryType === 'sofa_3' ? 3 : geometryType === 'sofa_2' ? 2 : 1;
      const cushionW = (w - armW * 2 - 0.025 * (cushions + 1)) / cushions;

      return (
        <group>
          {/* Struttura base smussata */}
          <RoundedBox
            args={[w, baseH, d]}
            radius={0.035}
            smoothness={3}
            position={[0, legH + baseH / 2, 0]}
            castShadow
            receiveShadow
          >
            {mainMat}
          </RoundedBox>
          {/* Schienale imbottito */}
          <RoundedBox
            args={[w - 0.02, backH, backD]}
            radius={0.045}
            smoothness={3}
            position={[0, legH + baseH * 0.5 + backH / 2, -d / 2 + backD / 2]}
            castShadow
            receiveShadow
          >
            {mainMat}
          </RoundedBox>
          {/* Braccioli arrotondati */}
          <RoundedBox
            args={[armW, h * 0.34, d - backD * 0.6]}
            radius={0.04}
            smoothness={3}
            position={[-w / 2 + armW / 2, legH + baseH + h * 0.14, backD * 0.3]}
            castShadow
            receiveShadow
          >
            {mainMat}
          </RoundedBox>
          <RoundedBox
            args={[armW, h * 0.34, d - backD * 0.6]}
            radius={0.04}
            smoothness={3}
            position={[w / 2 - armW / 2, legH + baseH + h * 0.14, backD * 0.3]}
            castShadow
            receiveShadow
          >
            {mainMat}
          </RoundedBox>
          {/* Cuscini seduta e schienale morbidi */}
          {Array.from({ length: cushions }).map((_, idx) => {
            const cx = -w / 2 + armW + 0.025 + cushionW / 2 + idx * (cushionW + 0.025);
            return (
              <React.Fragment key={idx}>
                <RoundedBox
                  args={[cushionW, seatH, d - backD - 0.03]}
                  radius={0.045}
                  smoothness={3}
                  position={[cx, legH + baseH + seatH / 2 - 0.01, backD * 0.45]}
                  castShadow
                  receiveShadow
                >
                  {mainMat}
                </RoundedBox>
                <RoundedBox
                  args={[cushionW - 0.02, backH * 0.62, 0.16]}
                  radius={0.05}
                  smoothness={3}
                  position={[cx, legH + baseH + seatH + backH * 0.24, -d / 2 + backD + 0.06]}
                  rotation={[-0.14, 0, 0]}
                  castShadow
                  receiveShadow
                >
                  {mainMat}
                </RoundedBox>
              </React.Fragment>
            );
          })}
          {/* Cuscini decorativi a contrasto sui divani */}
          {cushions >= 2 && (
            <>
              <RoundedBox
                args={[0.28, 0.28, 0.11]}
                radius={0.045}
                smoothness={3}
                position={[-w / 2 + armW + 0.15, legH + baseH + seatH + 0.12, -d / 2 + backD + 0.16]}
                rotation={[-0.22, 0.42, 0.08]}
                castShadow
              >
                <meshStandardMaterial color="#e8dfd2" roughness={0.92} />
              </RoundedBox>
              <RoundedBox
                args={[0.28, 0.28, 0.11]}
                radius={0.045}
                smoothness={3}
                position={[w / 2 - armW - 0.15, legH + baseH + seatH + 0.12, -d / 2 + backD + 0.16]}
                rotation={[-0.22, -0.42, -0.08]}
                castShadow
              >
                <meshStandardMaterial color="#c9a986" roughness={0.92} />
              </RoundedBox>
            </>
          )}
          {/* Piedini affusolati */}
          {[-w / 2 + 0.09, w / 2 - 0.09].map((lx, i) =>
            [-d / 2 + 0.09, d / 2 - 0.09].map((lz, j) => (
              <mesh key={`${i}_${j}`} position={[lx, legH / 2, lz]} castShadow>
                <cylinderGeometry args={[0.022, 0.015, legH, 10]} />
                {legMat}
              </mesh>
            ))
          )}
        </group>
      );
    }

    case 'coffee_table':
    case 'dining_table':
    case 'desk': {
      const topT = 0.046;
      const legH = h - topT;
      const legR = geometryType === 'coffee_table' ? 0.02 : 0.026;
      return (
        <group>
          <RoundedBox
            args={[w, topT, d]}
            radius={0.014}
            smoothness={2}
            position={[0, h - topT / 2, 0]}
            castShadow
            receiveShadow
          >
            {mainMat}
          </RoundedBox>
          {[-w / 2 + 0.08, w / 2 - 0.08].map((lx, i) =>
            [-d / 2 + 0.08, d / 2 - 0.08].map((lz, j) => (
              <mesh key={`${i}_${j}`} position={[lx, legH / 2, lz]} castShadow>
                <cylinderGeometry args={[legR, legR * 0.8, legH, 10]} />
                {legMat}
              </mesh>
            ))
          )}
          {geometryType === 'desk' && (
            <group position={[w / 2 - 0.22, legH / 2, 0]}>
              <RoundedBox args={[0.38, legH - 0.04, d - 0.08]} radius={0.01} smoothness={2} castShadow receiveShadow>
                {mainMat}
              </RoundedBox>
              {[0.18, 0, -0.18].map((dy, idx) => (
                <mesh key={idx} position={[0, dy, (d - 0.08) / 2 + 0.01]} castShadow>
                  <boxGeometry args={[0.14, 0.016, 0.018]} />
                  {chromeMat}
                </mesh>
              ))}
            </group>
          )}
        </group>
      );
    }

    case 'chair': {
      const seatY = h * 0.5;
      const seatT = 0.048;
      const backH = h - seatY;
      return (
        <group>
          {/* Seduta arrotondata */}
          <RoundedBox
            args={[w, seatT, d * 0.94]}
            radius={0.018}
            smoothness={2}
            position={[0, seatY, 0.01]}
            castShadow
            receiveShadow
          >
            {mainMat}
          </RoundedBox>
          {/* Schienale ergonomico leggermente inclinato */}
          <RoundedBox
            args={[w * 0.94, backH * 0.72, 0.038]}
            radius={0.016}
            smoothness={2}
            position={[0, seatY + backH * 0.62, -d / 2 + 0.035]}
            rotation={[-0.1, 0, 0]}
            castShadow
            receiveShadow
          >
            {mainMat}
          </RoundedBox>
          {/* Montanti schienale */}
          {[-w * 0.36, w * 0.36].map((mx, idx) => (
            <mesh key={idx} position={[mx, seatY + backH * 0.3, -d / 2 + 0.04]} rotation={[-0.1, 0, 0]} castShadow>
              <cylinderGeometry args={[0.014, 0.016, backH * 0.62, 8]} />
              {legMat}
            </mesh>
          ))}
          {/* 4 gambe affusolate */}
          {[-w / 2 + 0.045, w / 2 - 0.045].map((lx, i) =>
            [-d / 2 + 0.045, d / 2 - 0.045].map((lz, j) => (
              <mesh key={`${i}_${j}`} position={[lx, seatY / 2, lz]} castShadow>
                <cylinderGeometry args={[0.018, 0.013, seatY, 8]} />
                {legMat}
              </mesh>
            ))
          )}
        </group>
      );
    }

    case 'tv_stand': {
      const tvW = Math.min(w * 0.78, 1.42);
      const tvH = tvW * 0.56;
      const legH = 0.1;
      const bodyH = Math.max(0.24, h - legH);
      return (
        <group>
          {/* Mobile basso smussato con piedini */}
          <RoundedBox
            args={[w, bodyH, d]}
            radius={0.014}
            smoothness={2}
            position={[0, legH + bodyH / 2, 0]}
            castShadow
            receiveShadow
          >
            {mainMat}
          </RoundedBox>
          {/* Maniglie frontali */}
          {[-w * 0.28, w * 0.28].map((hx, idx) => (
            <mesh key={idx} position={[hx, legH + bodyH * 0.65, d / 2 + 0.012]} castShadow>
              <boxGeometry args={[0.14, 0.016, 0.018]} />
              {chromeMat}
            </mesh>
          ))}
          {[-w / 2 + 0.09, w / 2 - 0.09].map((lx, i) =>
            [-d / 2 + 0.06, d / 2 - 0.06].map((lz, j) => (
              <mesh key={`${i}_${j}`} position={[lx, legH / 2, lz]} castShadow>
                <cylinderGeometry args={[0.016, 0.012, legH, 8]} />
                {legMat}
              </mesh>
            ))
          )}
          {/* Piedistallo TV */}
          <mesh position={[0, h + 0.05, -d * 0.08]} castShadow>
            <boxGeometry args={[0.36, 0.018, 0.16]} />
            <meshStandardMaterial color="#1e293b" roughness={0.3} metalness={0.65} />
          </mesh>
          <mesh position={[0, h + 0.11, -d * 0.1]} castShadow>
            <boxGeometry args={[0.12, 0.12, 0.035]} />
            <meshStandardMaterial color="#1e293b" roughness={0.3} metalness={0.65} />
          </mesh>
          {/* Cornice TV sottile */}
          <RoundedBox
            args={[tvW, tvH, 0.032]}
            radius={0.008}
            smoothness={2}
            position={[0, h + 0.12 + tvH / 2, -d * 0.1]}
            castShadow
          >
            <meshStandardMaterial color="#0f172a" roughness={0.28} metalness={0.5} />
          </RoundedBox>
          {/* Pannello vetro schermo lucido */}
          <mesh position={[0, h + 0.12 + tvH / 2, -d * 0.1 + 0.017]}>
            <planeGeometry args={[tvW - 0.03, tvH - 0.03]} />
            <meshPhysicalMaterial
              color="#0b1120"
              roughness={0.08}
              metalness={0.18}
              clearcoat={1}
              clearcoatRoughness={0.06}
              envMapIntensity={1.5}
            />
          </mesh>
        </group>
      );
    }

    case 'bookshelf': {
      const shelves = 5;
      const sideT = 0.03;
      return (
        <group>
          {/* Fianchi + schienale */}
          <mesh position={[-w / 2 + sideT / 2, h / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[sideT, h, d]} />
            {mainMat}
          </mesh>
          <mesh position={[w / 2 - sideT / 2, h / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[sideT, h, d]} />
            {mainMat}
          </mesh>
          <mesh position={[0, h / 2, -d / 2 + 0.012]} castShadow receiveShadow>
            <boxGeometry args={[w, h, 0.024]} />
            {mainMat}
          </mesh>
          {/* Ripiani */}
          {Array.from({ length: shelves + 1 }).map((_, idx) => {
            const sy = (idx / shelves) * (h - sideT) + sideT / 2;
            return (
              <mesh key={idx} position={[0, sy, 0]} castShadow receiveShadow>
                <boxGeometry args={[w - sideT * 2, sideT, d - 0.02]} />
                {mainMat}
              </mesh>
            );
          })}
          {/* Libri decorativi */}
          {[0.28, 0.5, 0.72].map((ratio, i) => (
            <mesh key={i} position={[-w * 0.15 + i * w * 0.14, h * ratio, 0.02]} castShadow>
              <boxGeometry args={[w * 0.22, 0.24, d * 0.65]} />
              <meshStandardMaterial
                color={['#3b5998', '#9b4d3f', '#4a7c59'][i % 3]}
                roughness={0.8}
              />
            </mesh>
          ))}
        </group>
      );
    }

    case 'kitchen_linear':
    case 'kitchen_island': {
      const topT = 0.045;
      const plinthH = 0.1;
      const bodyH = h - topT - plinthH;
      const cabY = h + 0.92;
      const cabH = 0.72;
      const cabD = 0.34;
      const doorCount = Math.max(2, Math.round(w / 0.6));
      const linearUpperSegments =
        geometryType === 'kitchen_linear'
          ? computeKitchenWallUnitSegments(
              item,
              walls,
              openings,
              'x',
              -w / 2,
              w / 2,
              -d / 2,
              -1,
              cabY - cabH / 2,
              cabY + cabH / 2
            )
          : [];
      return (
        <group>
          {/* Zoccolo rientrante scuro moderno */}
          <mesh position={[0, plinthH / 2, -0.02]} receiveShadow>
            <boxGeometry args={[w - 0.02, plinthH, d - 0.08]} />
            <meshStandardMaterial color="#272d36" roughness={0.6} metalness={0.25} />
          </mesh>
          {/* Basi */}
          <mesh position={[0, plinthH + bodyH / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[w, bodyH, d - 0.03]} />
            {mainMat}
          </mesh>
          {/* Maniglie frontali ante basi */}
          {Array.from({ length: doorCount }).map((_, idx) => {
            const dx = -w / 2 + ((idx + 0.5) / doorCount) * w;
            return (
              <mesh key={`kd_${idx}`} position={[dx, h - topT - 0.09, d / 2 - 0.005]} castShadow>
                <boxGeometry args={[Math.min(0.16, (w / doorCount) * 0.4), 0.016, 0.02]} />
                {chromeMat}
              </mesh>
            );
          })}
          {/* Piano di lavoro quarzo/pietra smussato */}
          <RoundedBox
            args={[w + 0.02, topT, d]}
            radius={0.008}
            smoothness={2}
            position={[0, h - topT / 2, 0]}
            castShadow
            receiveShadow
          >
            <meshStandardMaterial color="#474c52" roughness={0.28} metalness={0.12} envMapIntensity={1.1} />
          </RoundedBox>
          {/* Lavello, miscelatore curvo, piano induzione e pensili per cucina lineare */}
          {geometryType === 'kitchen_linear' && (
            <>
              <mesh position={[-w * 0.28, h + 0.006, 0]}>
                <boxGeometry args={[Math.min(0.65, w * 0.25), 0.014, d * 0.66]} />
                {chromeMat}
              </mesh>
              {/* Miscelatore a collo d'oca */}
              <mesh position={[-w * 0.28, h + 0.14, -d * 0.3]} castShadow>
                <cylinderGeometry args={[0.014, 0.018, 0.28, 10]} />
                {chromeMat}
              </mesh>
              <mesh position={[-w * 0.28, h + 0.27, -d * 0.22]} rotation={[Math.PI / 2, 0, 0]} castShadow>
                <cylinderGeometry args={[0.012, 0.012, 0.16, 10]} />
                {chromeMat}
              </mesh>
              {/* Piano cottura vetroceramica */}
              <mesh position={[w * 0.26, h + 0.006, 0]}>
                <boxGeometry args={[Math.min(0.64, w * 0.25), 0.012, d * 0.72]} />
                <meshPhysicalMaterial color="#111622" roughness={0.1} metalness={0.35} clearcoat={1} />
              </mesh>
              {/* 4 zone induzione */}
              {[-0.14, 0.14].map((ox, i) =>
                [-0.12, 0.12].map((oz, j) => (
                  <mesh
                    key={`hz_${i}_${j}`}
                    position={[w * 0.26 + ox, h + 0.014, oz]}
                    rotation={[-Math.PI / 2, 0, 0]}
                  >
                    <ringGeometry args={[0.06, 0.072, 20]} />
                    <meshStandardMaterial color="#475569" roughness={0.4} />
                  </mesh>
                ))
              )}
              {/* Pensili superiori: si fermano automaticamente vicino alle finestre anche se le basi continuano sotto */}
              {linearUpperSegments.map(([sx, ex], idx) => {
                const segW = ex - sx;
                const segCenterX = (sx + ex) / 2;
                const segDoors = Math.max(1, Math.round(segW / 0.55));
                return (
                  <group key={`klin_u_${idx}`}>
                    <mesh
                      position={[segCenterX, cabY, -d / 2 + cabD / 2 + 0.01]}
                      castShadow
                      receiveShadow
                    >
                      <boxGeometry args={[segW, cabH, cabD]} />
                      {mainMat}
                    </mesh>
                    {Array.from({ length: segDoors }).map((_, di) => {
                      const hx = sx + ((di + 0.5) / segDoors) * segW;
                      return (
                        <mesh
                          key={`kh_${di}`}
                          position={[hx, cabY - cabH / 2 + 0.07, -d / 2 + cabD + 0.016]}
                        >
                          <boxGeometry args={[Math.min(0.14, (segW / segDoors) * 0.42), 0.014, 0.016]} />
                          {chromeMat}
                        </mesh>
                      );
                    })}
                  </group>
                );
              })}
            </>
          )}
        </group>
      );
    }

    case 'bed_single':
    case 'bed_double': {
      const frameH = 0.25;
      const mattressH = 0.22;
      const pillows = geometryType === 'bed_double' ? 2 : 1;
      const pillowW = (w - 0.24) / pillows - 0.05;
      return (
        <group>
          {/* Piedini letto */}
          {[-w / 2 + 0.08, w / 2 - 0.08].map((lx, i) =>
            [-d / 2 + 0.08, d / 2 - 0.08].map((lz, j) => (
              <mesh key={`bl_${i}_${j}`} position={[lx, 0.04, lz]} castShadow>
                <cylinderGeometry args={[0.022, 0.016, 0.08, 8]} />
                {legMat}
              </mesh>
            ))
          )}
          {/* Giroletto smussato */}
          <RoundedBox
            args={[w, frameH, d]}
            radius={0.03}
            smoothness={2}
            position={[0, frameH / 2 + 0.07, 0]}
            castShadow
            receiveShadow
          >
            <meshStandardMaterial color="#7d6046" roughness={0.62} />
          </RoundedBox>
          {/* Testata imbottita arrotondata */}
          <RoundedBox
            args={[w + 0.06, h, 0.11]}
            radius={0.04}
            smoothness={3}
            position={[0, h / 2, -d / 2 + 0.055]}
            castShadow
            receiveShadow
          >
            <meshStandardMaterial color="#6e543d" roughness={0.72} />
          </RoundedBox>
          {/* Materasso con lenzuolo bianco fresco */}
          <RoundedBox
            args={[w - 0.07, mattressH, d - 0.14]}
            radius={0.045}
            smoothness={3}
            position={[0, frameH + 0.07 + mattressH / 2, 0.04]}
            castShadow
            receiveShadow
          >
            <meshStandardMaterial color="#f8fafc" roughness={0.92} />
          </RoundedBox>
          {/* Piumone / copriletto soffice smussato */}
          <RoundedBox
            args={[w - 0.02, mattressH * 0.98, d * 0.64]}
            radius={0.055}
            smoothness={3}
            position={[0, frameH + 0.085 + mattressH / 2, d * 0.14]}
            castShadow
            receiveShadow
          >
            {mainMat}
          </RoundedBox>
          {/* Risvolto decorativo superiore del copriletto */}
          <RoundedBox
            args={[w - 0.01, 0.06, 0.2]}
            radius={0.025}
            smoothness={2}
            position={[0, frameH + 0.095 + mattressH, -d * 0.15]}
            castShadow
          >
            <meshStandardMaterial color="#f1f5f9" roughness={0.92} />
          </RoundedBox>
          {/* Cuscini soffici arrotondati */}
          {Array.from({ length: pillows }).map((_, i) => (
            <RoundedBox
              key={i}
              args={[pillowW, 0.14, 0.4]}
              radius={0.05}
              smoothness={3}
              position={[
                -w / 2 + 0.14 + pillowW / 2 + i * (pillowW + 0.08),
                frameH + 0.08 + mattressH + 0.065,
                -d / 2 + 0.34,
              ]}
              rotation={[0.14, 0, 0]}
              castShadow
            >
              <meshStandardMaterial color="#ffffff" roughness={0.9} />
            </RoundedBox>
          ))}
        </group>
      );
    }

    case 'nightstand':
    case 'dresser':
    case 'wardrobe': {
      const drawers = geometryType === 'wardrobe' ? 0 : geometryType === 'dresser' ? 4 : 2;
      return (
        <group>
          <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[w, h, d]} />
            {mainMat}
          </mesh>
          {geometryType === 'wardrobe' ? (
            <>
              {/* Maniglie ante armadio */}
              <mesh position={[-0.08, h * 0.5, d / 2 + 0.015]} castShadow>
                <boxGeometry args={[0.02, 0.36, 0.025]} />
                {chromeMat}
              </mesh>
              <mesh position={[0.08, h * 0.5, d / 2 + 0.015]} castShadow>
                <boxGeometry args={[0.02, 0.36, 0.025]} />
                {chromeMat}
              </mesh>
            </>
          ) : (
            Array.from({ length: drawers }).map((_, i) => (
              <mesh
                key={i}
                position={[0, ((i + 0.5) / drawers) * (h - 0.08) + 0.04, d / 2 + 0.014]}
                castShadow
              >
                <boxGeometry args={[Math.min(0.18, w * 0.3), 0.02, 0.022]} />
                {chromeMat}
              </mesh>
            ))
          )}
        </group>
      );
    }

    case 'sink': {
      return (
        <group>
          {/* Mobile sospeso / base lavabo smussato */}
          <RoundedBox
            args={[w * 0.94, h * 0.72, d * 0.9]}
            radius={0.014}
            smoothness={2}
            position={[0, h * 0.48, 0]}
            castShadow
            receiveShadow
          >
            <meshStandardMaterial color="#dfd8ce" roughness={0.55} />
          </RoundedBox>
          {/* Maniglia cassetto */}
          <mesh position={[0, h * 0.68, d * 0.45 + 0.012]} castShadow>
            <boxGeometry args={[w * 0.32, 0.016, 0.018]} />
            {chromeMat}
          </mesh>
          {/* Top lavabo ceramica arrotondato */}
          <RoundedBox
            args={[w, h * 0.14, d]}
            radius={0.018}
            smoothness={2}
            position={[0, h * 0.91, 0]}
            castShadow
            receiveShadow
          >
            {mainMat}
          </RoundedBox>
          {/* Miscelatore */}
          <mesh position={[0, h + 0.08, -d * 0.34]} castShadow>
            <cylinderGeometry args={[0.015, 0.018, 0.16, 10]} />
            {chromeMat}
          </mesh>
          <mesh position={[0, h + 0.14, -d * 0.27]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.011, 0.011, 0.11, 10]} />
            {chromeMat}
          </mesh>
          {/* Specchio bagno retroilluminato a LED */}
          <mesh position={[0, h + 0.68, -d / 2 + 0.025]}>
            <boxGeometry args={[w * 0.96, 0.74, 0.018]} />
            <meshStandardMaterial
              color="#fff8ea"
              emissive="#ffefd2"
              emissiveIntensity={0.65}
              roughness={0.3}
            />
          </mesh>
          <mesh position={[0, h + 0.68, -d / 2 + 0.04]}>
            <boxGeometry args={[w * 0.9, 0.68, 0.012]} />
            <meshPhysicalMaterial
              color="#dbeafe"
              roughness={0.05}
              metalness={0.85}
              clearcoat={1}
              envMapIntensity={1.6}
            />
          </mesh>
        </group>
      );
    }

    case 'wc': {
      return (
        <group>
          {/* Cassetta */}
          <mesh position={[0, h * 0.55, -d / 2 + 0.1]} castShadow receiveShadow>
            <boxGeometry args={[w * 0.92, h * 0.72, 0.18]} />
            {mainMat}
          </mesh>
          {/* Base + tazza */}
          <mesh position={[0, 0.21, 0.08]} castShadow receiveShadow>
            <cylinderGeometry args={[w * 0.44, w * 0.34, 0.42, 16]} />
            {mainMat}
          </mesh>
        </group>
      );
    }

    case 'shower': {
      return (
        <group>
          {/* Piatto doccia */}
          <mesh position={[0, 0.05, 0]} receiveShadow>
            <boxGeometry args={[w, 0.1, d]} />
            {mainMat}
          </mesh>
          {/* Pareti in vetro */}
          <mesh position={[w / 2 - 0.015, h / 2, 0]}>
            <boxGeometry args={[0.02, h - 0.1, d]} />
            <meshPhysicalMaterial color="#d6eef8" transparent opacity={0.28} roughness={0.08} />
          </mesh>
          <mesh position={[0, h / 2, d / 2 - 0.015]}>
            <boxGeometry args={[w, h - 0.1, 0.02]} />
            <meshPhysicalMaterial color="#d6eef8" transparent opacity={0.28} roughness={0.08} />
          </mesh>
          {/* Soffione */}
          <mesh position={[0, h - 0.14, -d / 2 + 0.15]} castShadow>
            <cylinderGeometry args={[0.1, 0.1, 0.025, 16]} />
            {chromeMat}
          </mesh>
        </group>
      );
    }

    case 'bathtub': {
      return (
        <group>
          {/* Bordo esterno */}
          <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[w, h, d]} />
            {mainMat}
          </mesh>
          {/* Cavità interna simulata */}
          <mesh position={[0, h - 0.04, 0]}>
            <boxGeometry args={[w - 0.16, 0.08, d - 0.16]} />
            <meshStandardMaterial color="#dce8f0" roughness={0.2} />
          </mesh>
          {/* Rubinetto */}
          <mesh position={[-w / 2 + 0.1, h + 0.08, 0]} castShadow>
            <cylinderGeometry args={[0.018, 0.022, 0.16, 10]} />
            {chromeMat}
          </mesh>
        </group>
      );
    }

    case 'washing_machine': {
      return (
        <group>
          <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[w, h, d]} />
            {mainMat}
          </mesh>
          {/* Oblò frontale */}
          <mesh position={[0, h * 0.46, d / 2 + 0.01]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[w * 0.3, w * 0.3, 0.04, 20]} />
            <meshStandardMaterial color="#334155" roughness={0.25} metalness={0.6} />
          </mesh>
        </group>
      );
    }

    case 'plant': {
      const potH = h * 0.28;
      const potR = Math.min(w, d) * 0.34;
      return (
        <group>
          {/* Vaso in terracotta */}
          <mesh position={[0, potH / 2, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[potR, potR * 0.72, potH, 16]} />
            <meshStandardMaterial color="#b36a4a" roughness={0.82} />
          </mesh>
          {/* Tronco */}
          <mesh position={[0, potH + h * 0.25, 0]} castShadow>
            <cylinderGeometry args={[0.025, 0.035, h * 0.45, 8]} />
            <meshStandardMaterial color="#5c4033" roughness={0.9} />
          </mesh>
          {/* Chioma */}
          <mesh position={[0, h * 0.7, 0]} castShadow>
            <dodecahedronGeometry args={[Math.min(w, d) * 0.48, 1]} />
            <meshStandardMaterial color={color} roughness={0.85} />
          </mesh>
          <mesh position={[0.08, h * 0.82, 0.06]} castShadow>
            <dodecahedronGeometry args={[Math.min(w, d) * 0.32, 1]} />
            <meshStandardMaterial color={color} roughness={0.85} />
          </mesh>
        </group>
      );
    }

    case 'stairs_straight': {
      const steps = 14;
      const stepD = d / steps;
      const stepH = h / steps;
      return (
        <group>
          {Array.from({ length: steps }).map((_, i) => {
            const curH = (i + 1) * stepH;
            const zPos = d / 2 - (i + 0.5) * stepD;
            return (
              <mesh key={i} position={[0, curH / 2, zPos]} castShadow receiveShadow>
                <boxGeometry args={[w, curH, stepD + 0.005]} />
                {mainMat}
              </mesh>
            );
          })}
          {/* Corrimano laterali */}
          {[-w / 2 + 0.04, w / 2 - 0.04].map((rx, idx) => (
            <group key={idx}>
              <mesh position={[rx, 0.52, d / 2 - 0.08]} castShadow>
                <cylinderGeometry args={[0.018, 0.018, 0.95, 8]} />
                {chromeMat}
              </mesh>
              <mesh position={[rx, h + 0.45, -d / 2 + 0.08]} castShadow>
                <cylinderGeometry args={[0.018, 0.018, 0.95, 8]} />
                {chromeMat}
              </mesh>
              <mesh
                position={[rx, h / 2 + 0.92, 0]}
                rotation={[Math.atan2(h, d), 0, 0]}
                castShadow
              >
                <boxGeometry args={[0.04, 0.04, Math.hypot(d, h)]} />
                {legMat}
              </mesh>
            </group>
          ))}
        </group>
      );
    }

    case 'stairs_l': {
      const landingW = w * 0.48;
      const landingD = d * 0.44;
      const landingY = h * 0.52;
      const stepsLower = 8;
      const stepsUpper = 7;
      const lowerRun = d - landingD;
      const upperRun = w - landingW;
      const firstIsRight = item.stairsFirstFlight === 'right';
      const landingCenterX = firstIsRight ? w / 2 - landingW / 2 : -w / 2 + landingW / 2;
      return (
        <group>
          {/* Pianerottolo intermedio */}
          <mesh
            position={[landingCenterX, landingY / 2, -d / 2 + landingD / 2]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[landingW, landingY, landingD]} />
            {mainMat}
          </mesh>
          {/* 1ª rampa inferiore (sale da +Z verso il pianerottolo -Z) */}
          {Array.from({ length: stepsLower }).map((_, i) => {
            const curH = ((i + 1) / (stepsLower + 1)) * landingY;
            const sd = lowerRun / stepsLower;
            const zPos = d / 2 - (i + 0.5) * sd;
            return (
              <mesh
                key={`lo_${i}`}
                position={[landingCenterX, curH / 2, zPos]}
                castShadow
                receiveShadow
              >
                <boxGeometry args={[landingW, curH, sd + 0.005]} />
                {mainMat}
              </mesh>
            );
          })}
          {/* 2ª rampa superiore (sale dal pianerottolo verso +X o -X) */}
          {Array.from({ length: stepsUpper }).map((_, i) => {
            const curH = landingY + ((i + 1) / stepsUpper) * (h - landingY);
            const sw = upperRun / stepsUpper;
            const xPos = firstIsRight
              ? w / 2 - landingW - (i + 0.5) * sw
              : -w / 2 + landingW + (i + 0.5) * sw;
            return (
              <mesh
                key={`up_${i}`}
                position={[xPos, curH / 2, -d / 2 + landingD / 2]}
                castShadow
                receiveShadow
              >
                <boxGeometry args={[sw + 0.005, curH, landingD]} />
                {mainMat}
              </mesh>
            );
          })}
          {/* Parapetto sul pianerottolo */}
          <mesh position={[landingCenterX, landingY + 0.48, -d / 2 + 0.04]} castShadow>
            <boxGeometry args={[landingW, 0.92, 0.04]} />
            <meshPhysicalMaterial color="#dbeafe" transparent opacity={0.35} roughness={0.15} />
          </mesh>
        </group>
      );
    }

    case 'stairs_u': {
      const landingD = d * 0.35;
      const landingY = h * 0.5;
      const flightW = w * 0.45;
      const runLen = d - landingD;
      const stepsPerFlight = 8;
      const firstIsRight = item.stairsFirstFlight === 'right';
      const firstX = firstIsRight ? w / 2 - flightW / 2 : -w / 2 + flightW / 2;
      const secondX = firstIsRight ? -w / 2 + flightW / 2 : w / 2 - flightW / 2;
      return (
        <group>
          {/* Pianerottolo largo di fondo */}
          <mesh position={[0, landingY / 2, -d / 2 + landingD / 2]} castShadow receiveShadow>
            <boxGeometry args={[w, landingY, landingD]} />
            {mainMat}
          </mesh>
          {/* 1ª rampa (sinistra o destra, sale da +Z a -Z fino al pianerottolo) */}
          {Array.from({ length: stepsPerFlight }).map((_, i) => {
            const curH = ((i + 1) / (stepsPerFlight + 1)) * landingY;
            const sd = runLen / stepsPerFlight;
            const zPos = d / 2 - (i + 0.5) * sd;
            return (
              <mesh
                key={`u1_${i}`}
                position={[firstX, curH / 2, zPos]}
                castShadow
                receiveShadow
              >
                <boxGeometry args={[flightW, curH, sd + 0.005]} />
                {mainMat}
              </mesh>
            );
          })}
          {/* 2ª rampa (sale dal pianerottolo -Z verso +Z) */}
          {Array.from({ length: stepsPerFlight }).map((_, i) => {
            const curH = landingY + ((i + 1) / stepsPerFlight) * (h - landingY);
            const sd = runLen / stepsPerFlight;
            const zPos = -d / 2 + landingD + (i + 0.5) * sd;
            return (
              <mesh
                key={`u2_${i}`}
                position={[secondX, curH / 2, zPos]}
                castShadow
                receiveShadow
              >
                <boxGeometry args={[flightW, curH, sd + 0.005]} />
                {mainMat}
              </mesh>
            );
          })}
          {/* Ringhiera / parapetto centrale tra le due rampe */}
          <mesh position={[0, landingY + 0.42, landingD / 2]} castShadow>
            <boxGeometry args={[w * 0.06, 0.9, runLen]} />
            <meshStandardMaterial color="#64748b" roughness={0.4} metalness={0.5} />
          </mesh>
        </group>
      );
    }

    case 'stairs_retractable': {
      const steps = 11;
      const ladderW = Math.max(0.38, w * 0.68);
      const runZ = Math.max(0.7, d * 0.92);
      const slopeLen = Math.hypot(runZ, h);
      const pitchAngle = Math.atan2(runZ, h);
      const railH = 0.08;
      const railT = 0.032;
      return (
        <group>
          {/* Botola / cassonetto a soffitto */}
          <mesh position={[0, h - 0.05, -d * 0.06]} castShadow receiveShadow>
            <boxGeometry args={[w, 0.12, d * 0.92]} />
            <meshStandardMaterial color="#e2e8f0" roughness={0.6} />
          </mesh>
          {/* Rampa inclinata retrattile (montanti + gradini) */}
          <group position={[0, h / 2, 0]} rotation={[pitchAngle, 0, 0]}>
            {[-1, 1].map((side) => (
              <mesh
                key={`ret_rail_${side}`}
                position={[side * (ladderW / 2), 0, 0]}
                castShadow
                receiveShadow
              >
                <boxGeometry args={[railT, slopeLen, railH]} />
                {mainMat}
              </mesh>
            ))}
            {Array.from({ length: steps }).map((_, i) => {
              const frac = (i + 0.5) / steps - 0.5;
              const yPos = frac * slopeLen;
              return (
                <mesh
                  key={`ret_step_${i}`}
                  position={[0, yPos, 0]}
                  rotation={[-pitchAngle, 0, 0]}
                  castShadow
                  receiveShadow
                >
                  <boxGeometry args={[ladderW - railT, 0.028, 0.11]} />
                  {mainMat}
                </mesh>
              );
            })}
            {/* Corrimano laterale metallico rosso/antracite */}
            <mesh position={[ladderW / 2 + 0.03, 0.15, -0.09]} castShadow>
              <boxGeometry args={[0.022, slopeLen * 0.62, 0.022]} />
              <meshStandardMaterial color="#475569" roughness={0.35} metalness={0.65} />
            </mesh>
          </group>
        </group>
      );
    }

    case 'garden_lawn': {
      return <GardenLawn3D w={w} d={d} h={h} color={color} />;
    }

    case 'garden_deck': {
      const deckH = Math.max(0.04, Math.min(0.18, h));
      const plankCount = Math.max(6, Math.min(28, Math.round(d / 0.14)));
      const plankD = d / plankCount;
      const gap = 0.012;
      return (
        <group>
          {/* Sottobase strutturale (estesa fino al terreno esterno) */}
          <mesh position={[0, -0.055, 0]} receiveShadow>
            <boxGeometry args={[w - 0.04, 0.12, d - 0.04]} />
            <meshStandardMaterial color="#4a3728" roughness={0.85} />
          </mesh>
          {/* Listoni decking in legno con fughe */}
          {Array.from({ length: plankCount }).map((_, i) => {
            const z = -d / 2 + (i + 0.5) * plankD;
            return (
              <mesh key={`dkp_${i}`} position={[0, deckH / 2, z]} castShadow receiveShadow>
                <boxGeometry args={[w, deckH, Math.max(0.04, plankD - gap)]} />
                {mainMat}
              </mesh>
            );
          })}
          {/* Fascia perimetrale frontale e laterali */}
          <mesh position={[0, deckH / 2, d / 2 + 0.012]} castShadow receiveShadow>
            <boxGeometry args={[w + 0.04, deckH, 0.024]} />
            {mainMat}
          </mesh>
          <mesh position={[0, deckH / 2, -d / 2 - 0.012]} castShadow receiveShadow>
            <boxGeometry args={[w + 0.04, deckH, 0.024]} />
            {mainMat}
          </mesh>
        </group>
      );
    }

    case 'garden_pool': {
      const rim = Math.min(0.28, Math.min(w, d) * 0.09);
      const wallH = Math.max(0.08, Math.min(0.35, h));
      const iw = Math.max(0.5, w - rim * 2);
      const id = Math.max(0.5, d - rim * 2);
      const copingMat = <meshStandardMaterial color="#e5dfd5" roughness={0.62} metalness={0.02} />;
      return (
        <group>
          {/* Basamento bordo piscina esteso fino al piano terreno esterno */}
          <mesh position={[0, -0.055, 0]} receiveShadow>
            <boxGeometry args={[w + 0.06, 0.12, d + 0.06]} />
            <meshStandardMaterial color="#cfc8bc" roughness={0.82} />
          </mesh>
          {/* 4 bordi in travertino / pietra */}
          <mesh position={[0, wallH / 2, -d / 2 + rim / 2]} castShadow receiveShadow>
            <boxGeometry args={[w, wallH, rim]} />
            {copingMat}
          </mesh>
          <mesh position={[0, wallH / 2, d / 2 - rim / 2]} castShadow receiveShadow>
            <boxGeometry args={[w, wallH, rim]} />
            {copingMat}
          </mesh>
          <mesh position={[-w / 2 + rim / 2, wallH / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[rim, wallH, id]} />
            {copingMat}
          </mesh>
          <mesh position={[w / 2 - rim / 2, wallH / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[rim, wallH, id]} />
            {copingMat}
          </mesh>
          {/* Fondo vasca mosaico azzurro scuro */}
          <mesh position={[0, 0.015, 0]} receiveShadow>
            <boxGeometry args={[iw, 0.02, id]} />
            <meshStandardMaterial color="#0369a1" roughness={0.35} />
          </mesh>
          {/* Superficie acqua lucida e riflettente */}
          <mesh position={[0, wallH - 0.025, 0]} receiveShadow>
            <boxGeometry args={[iw, 0.03, id]} />
            <meshPhysicalMaterial
              color={color}
              transparent
              opacity={0.78}
              roughness={0.05}
              metalness={0.05}
              clearcoat={1}
              clearcoatRoughness={0.04}
              ior={1.33}
              reflectivity={0.95}
              envMapIntensity={1.6}
            />
          </mesh>
          {/* Scaletta piscina in acciaio inox sul lato destro */}
          {[-0.2, 0.2].map((lz, idx) => (
            <group key={`plad_${idx}`}>
              <mesh position={[iw / 2 - 0.04, wallH + 0.24, lz]} castShadow>
                <cylinderGeometry args={[0.018, 0.018, 0.52, 10]} />
                {chromeMat}
              </mesh>
              <mesh position={[iw / 2 + 0.14, wallH + 0.16, lz]} castShadow>
                <cylinderGeometry args={[0.018, 0.018, 0.34, 10]} />
                {chromeMat}
              </mesh>
              <mesh position={[iw / 2 + 0.05, wallH + 0.48, lz]} rotation={[0, 0, Math.PI / 2]} castShadow>
                <cylinderGeometry args={[0.018, 0.018, 0.2, 10]} />
                {chromeMat}
              </mesh>
            </group>
          ))}
        </group>
      );
    }

    case 'garden_pergola': {
      const postW = 0.11;
      const beamH = 0.13;
      const beamT = 0.08;
      const slatCount = Math.max(6, Math.min(18, Math.round(d / 0.26)));
      const corners: [number, number][] = [
        [-w / 2 + postW / 2, -d / 2 + postW / 2],
        [w / 2 - postW / 2, -d / 2 + postW / 2],
        [-w / 2 + postW / 2, d / 2 - postW / 2],
        [w / 2 - postW / 2, d / 2 - postW / 2],
      ];
      return (
        <group>
          {/* 4 pilastri angolari con piastre base in metallo */}
          {corners.map(([px, pz], idx) => (
            <group key={`pgp_${idx}`}>
              <mesh position={[px, 0.015, pz]} castShadow receiveShadow>
                <boxGeometry args={[postW + 0.05, 0.03, postW + 0.05]} />
                <meshStandardMaterial color="#334155" roughness={0.45} metalness={0.7} />
              </mesh>
              <mesh position={[px, (h - beamH) / 2, pz]} castShadow receiveShadow>
                <boxGeometry args={[postW, h - beamH, postW]} />
                {mainMat}
              </mesh>
            </group>
          ))}
          {/* Travi perimetrali superiori */}
          <mesh position={[0, h - beamH / 2, -d / 2 + postW / 2]} castShadow receiveShadow>
            <boxGeometry args={[w + 0.08, beamH, beamT]} />
            {mainMat}
          </mesh>
          <mesh position={[0, h - beamH / 2, d / 2 - postW / 2]} castShadow receiveShadow>
            <boxGeometry args={[w + 0.08, beamH, beamT]} />
            {mainMat}
          </mesh>
          <mesh position={[-w / 2 + postW / 2, h - beamH / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[beamT, beamH, d + 0.08]} />
            {mainMat}
          </mesh>
          <mesh position={[w / 2 - postW / 2, h - beamH / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[beamT, beamH, d + 0.08]} />
            {mainMat}
          </mesh>
          {/* Listelli frangisole superiori */}
          {Array.from({ length: slatCount }).map((_, i) => {
            const z = -d / 2 + postW + ((i + 0.5) / slatCount) * (d - postW * 2);
            return (
              <mesh key={`pgs_${i}`} position={[0, h - 0.02, z]} castShadow receiveShadow>
                <boxGeometry args={[w - postW, 0.06, 0.04]} />
                {mainMat}
              </mesh>
            );
          })}
        </group>
      );
    }

    case 'garden_umbrella': {
      const r = Math.min(w, d) / 2;
      const canopyH = Math.min(0.55, h * 0.22);
      const canopyY = h - canopyH / 2;
      return (
        <group>
          {/* Base zavorrata in pietra/metallo */}
          <mesh position={[0, 0.04, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.26, 0.28, 0.08, 16]} />
            <meshStandardMaterial color="#475569" roughness={0.6} metalness={0.35} />
          </mesh>
          {/* Palo centrale */}
          <mesh position={[0, (h - canopyH * 0.4) / 2, 0]} castShadow>
            <cylinderGeometry args={[0.026, 0.028, h - canopyH * 0.4, 12]} />
            <meshStandardMaterial color="#334155" roughness={0.35} metalness={0.75} />
          </mesh>
          {/* Cupola ottagonale in tessuto */}
          <mesh position={[0, canopyY, 0]} castShadow receiveShadow>
            <coneGeometry args={[r, canopyH, 8]} />
            {mainMat}
          </mesh>
          {/* Puntale sommitale */}
          <mesh position={[0, h + 0.03, 0]} castShadow>
            <cylinderGeometry args={[0.02, 0.035, 0.06, 8]} />
            {legMat}
          </mesh>
        </group>
      );
    }

    case 'garden_table': {
      const topT = 0.045;
      const legH = h - topT;
      const slats = 6;
      const slatD = d / slats;
      return (
        <group>
          {/* Piano a doghe da esterno */}
          {Array.from({ length: slats }).map((_, i) => {
            const z = -d / 2 + (i + 0.5) * slatD;
            return (
              <mesh key={`gts_${i}`} position={[0, h - topT / 2, z]} castShadow receiveShadow>
                <boxGeometry args={[w, topT, Math.max(0.04, slatD - 0.012)]} />
                {mainMat}
              </mesh>
            );
          })}
          {/* Telaio sottopiano */}
          <mesh position={[0, h - topT - 0.03, 0]} castShadow>
            <boxGeometry args={[w - 0.14, 0.05, d - 0.14]} />
            {legMat}
          </mesh>
          {/* 4 gambe robuste */}
          {[-w / 2 + 0.08, w / 2 - 0.08].map((lx, i) =>
            [-d / 2 + 0.08, d / 2 - 0.08].map((lz, j) => (
              <mesh key={`gtl_${i}_${j}`} position={[lx, legH / 2, lz]} castShadow>
                <boxGeometry args={[0.055, legH, 0.055]} />
                {legMat}
              </mesh>
            ))
          )}
        </group>
      );
    }

    case 'garden_chair': {
      const seatY = h * 0.52;
      const backH = h - seatY;
      return (
        <group>
          {/* 4 gambe */}
          {[-w / 2 + 0.04, w / 2 - 0.04].map((lx, i) =>
            [-d / 2 + 0.04, d / 2 - 0.04].map((lz, j) => (
              <mesh key={`gcl_${i}_${j}`} position={[lx, seatY / 2, lz]} castShadow>
                <cylinderGeometry args={[0.014, 0.012, seatY, 8]} />
                {mainMat}
              </mesh>
            ))
          )}
          {/* Seduta */}
          <mesh position={[0, seatY, 0]} castShadow receiveShadow>
            <boxGeometry args={[w - 0.04, 0.035, d - 0.04]} />
            {mainMat}
          </mesh>
          {/* Cuscino da esterno */}
          <RoundedBox
            args={[w - 0.09, 0.045, d - 0.1]}
            radius={0.016}
            smoothness={2}
            position={[0, seatY + 0.038, 0.01]}
            castShadow
            receiveShadow
          >
            <meshStandardMaterial color="#f1ede4" roughness={0.9} />
          </RoundedBox>
          {/* Schienale */}
          <mesh position={[0, seatY + backH / 2, -d / 2 + 0.03]} castShadow receiveShadow>
            <boxGeometry args={[w - 0.04, backH, 0.035]} />
            {mainMat}
          </mesh>
          {/* Braccioli */}
          {[-w / 2 + 0.03, w / 2 - 0.03].map((ax, idx) => (
            <group key={`gca_${idx}`}>
              <mesh position={[ax, seatY + 0.19, 0]} castShadow>
                <boxGeometry args={[0.035, 0.03, d - 0.06]} />
                {mainMat}
              </mesh>
              <mesh position={[ax, seatY + 0.095, d / 2 - 0.04]} castShadow>
                <cylinderGeometry args={[0.012, 0.012, 0.19, 8]} />
                {mainMat}
              </mesh>
            </group>
          ))}
        </group>
      );
    }

    case 'garden_sofa': {
      const legH = 0.12;
      const frameH = 0.14;
      const seatH = 0.16;
      const backH = h - legH - frameH * 0.5;
      const armW = 0.1;
      const woodFrame = <meshStandardMaterial color="#8c6239" roughness={0.58} metalness={0.05} />;
      return (
        <group>
          {/* Gambe e base in teak/legno */}
          {[-w / 2 + 0.08, w / 2 - 0.08].map((lx, i) =>
            [-d / 2 + 0.08, d / 2 - 0.08].map((lz, j) => (
              <mesh key={`gsl_${i}_${j}`} position={[lx, legH / 2, lz]} castShadow>
                <boxGeometry args={[0.055, legH, 0.055]} />
                {woodFrame}
              </mesh>
            ))
          )}
          <mesh position={[0, legH + frameH / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[w, frameH, d]} />
            {woodFrame}
          </mesh>
          {/* Struttura schienale e braccioli a doghe */}
          <mesh position={[0, legH + frameH + backH * 0.4, -d / 2 + 0.04]} castShadow receiveShadow>
            <boxGeometry args={[w, backH * 0.85, 0.07]} />
            {woodFrame}
          </mesh>
          {[-w / 2 + armW / 2, w / 2 - armW / 2].map((ax, idx) => (
            <mesh key={`gsa_${idx}`} position={[ax, legH + frameH + 0.18, 0.02]} castShadow receiveShadow>
              <boxGeometry args={[armW, 0.36, d - 0.08]} />
              {woodFrame}
            </mesh>
          ))}
          {/* 3 cuscini seduta */}
          {[-1, 0, 1].map((ci) => {
            const cw = (w - armW * 2 - 0.06) / 3;
            return (
              <group key={`gsc_${ci}`}>
                <RoundedBox
                  args={[cw - 0.015, seatH, d - 0.16]}
                  radius={0.035}
                  smoothness={3}
                  position={[ci * cw, legH + frameH + seatH / 2, 0.04]}
                  castShadow
                  receiveShadow
                >
                  {mainMat}
                </RoundedBox>
                <RoundedBox
                  args={[cw - 0.02, backH * 0.72, 0.16]}
                  radius={0.04}
                  smoothness={3}
                  position={[ci * cw, legH + frameH + seatH + backH * 0.3, -d / 2 + 0.17]}
                  rotation={[-0.14, 0, 0]}
                  castShadow
                  receiveShadow
                >
                  {mainMat}
                </RoundedBox>
              </group>
            );
          })}
        </group>
      );
    }

    case 'garden_sunbed': {
      const legH = 0.2;
      const frameT = 0.06;
      const padT = 0.07;
      const flatLen = d * 0.62;
      const backLen = d * 0.35;
      const frameMat = <meshStandardMaterial color="#8f623c" roughness={0.55} />;
      return (
        <group>
          {/* Telaio orizzontale + 4 gambe */}
          <mesh position={[0, legH + frameT / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[w, frameT, d]} />
            {frameMat}
          </mesh>
          {[-w / 2 + 0.06, w / 2 - 0.06].map((lx, i) =>
            [-d / 2 + 0.14, d / 2 - 0.14].map((lz, j) => (
              <mesh key={`sbl_${i}_${j}`} position={[lx, legH / 2, lz]} castShadow>
                <boxGeometry args={[0.045, legH, 0.045]} />
                {frameMat}
              </mesh>
            ))
          )}
          {/* Materassino piano inferiore */}
          <RoundedBox
            args={[w - 0.06, padT, flatLen]}
            radius={0.025}
            smoothness={2}
            position={[0, legH + frameT + padT / 2, d / 2 - flatLen / 2 - 0.03]}
            castShadow
            receiveShadow
          >
            {mainMat}
          </RoundedBox>
          {/* Schienale reclinato */}
          <group position={[0, legH + frameT, d / 2 - flatLen - 0.04]} rotation={[0.52, 0, 0]}>
            <RoundedBox
              args={[w - 0.06, padT, backLen]}
              radius={0.025}
              smoothness={2}
              position={[0, padT / 2, -backLen / 2]}
              castShadow
              receiveShadow
            >
              {mainMat}
            </RoundedBox>
            {/* Cuscino poggiatesta */}
            <mesh position={[0, padT + 0.04, -backLen * 0.78]} rotation={[0, 0, Math.PI / 2]} castShadow>
              <cylinderGeometry args={[0.055, 0.055, w * 0.62, 12]} />
              <meshStandardMaterial color="#ffffff" roughness={0.9} />
            </mesh>
          </group>
        </group>
      );
    }

    case 'garden_bench': {
      const seatY = h * 0.52;
      const ironMat = <meshStandardMaterial color="#27313d" roughness={0.4} metalness={0.78} />;
      return (
        <group>
          {/* Fianchi in ferro battuto / metallo scuro */}
          {[-w / 2 + 0.08, w / 2 - 0.08].map((sx, idx) => (
            <group key={`gbs_${idx}`}>
              <mesh position={[sx, seatY / 2, d / 2 - 0.06]} castShadow>
                <boxGeometry args={[0.04, seatY, 0.04]} />
                {ironMat}
              </mesh>
              <mesh position={[sx, h * 0.46, -d / 2 + 0.06]} rotation={[-0.12, 0, 0]} castShadow>
                <boxGeometry args={[0.04, h * 0.92, 0.04]} />
                {ironMat}
              </mesh>
              <mesh position={[sx, seatY + 0.16, 0]} castShadow>
                <boxGeometry args={[0.045, 0.035, d - 0.08]} />
                {ironMat}
              </mesh>
            </group>
          ))}
          {/* 3 doghe seduta */}
          {[-0.14, 0, 0.14].map((sz, i) => (
            <mesh key={`gbt_${i}`} position={[0, seatY, sz]} castShadow receiveShadow>
              <boxGeometry args={[w, 0.035, 0.11]} />
              {mainMat}
            </mesh>
          ))}
          {/* 3 doghe schienale */}
          {[0.12, 0.25, 0.38].map((dy, i) => (
            <mesh
              key={`gbb_${i}`}
              position={[0, seatY + dy, -d / 2 + 0.07 - dy * 0.1]}
              rotation={[-0.14, 0, 0]}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[w, 0.095, 0.03]} />
              {mainMat}
            </mesh>
          ))}
        </group>
      );
    }

    case 'garden_bbq': {
      const baseH = h * 0.72;
      const grillW = w * 0.54;
      const shelfW = (w - grillW) / 2;
      return (
        <group>
          {/* Mobiletto inferiore */}
          <mesh position={[0, baseH / 2 + 0.04, 0]} castShadow receiveShadow>
            <boxGeometry args={[grillW, baseH - 0.04, d * 0.88]} />
            {mainMat}
          </mesh>
          {/* 4 ruote */}
          {[-grillW / 2 + 0.06, grillW / 2 - 0.06].map((wx, i) =>
            [-d / 2 + 0.08, d / 2 - 0.08].map((wz, j) => (
              <mesh key={`bbw_${i}_${j}`} position={[wx, 0.04, wz]} rotation={[0, 0, Math.PI / 2]} castShadow>
                <cylinderGeometry args={[0.04, 0.04, 0.03, 12]} />
                <meshStandardMaterial color="#1e293b" roughness={0.6} />
              </mesh>
            ))
          )}
          {/* Ripiani laterali in acciaio */}
          {[-grillW / 2 - shelfW / 2, grillW / 2 + shelfW / 2].map((sx, idx) => (
            <mesh key={`bbs_${idx}`} position={[sx, baseH, 0]} castShadow receiveShadow>
              <boxGeometry args={[shelfW - 0.02, 0.035, d * 0.85]} />
              {chromeMat}
            </mesh>
          ))}
          {/* Braciere e cappa barbecue */}
          <mesh position={[0, baseH + (h - baseH) * 0.45, -0.02]} castShadow receiveShadow>
            <boxGeometry args={[grillW, (h - baseH) * 0.9, d * 0.82]} />
            <meshStandardMaterial color="#1e293b" roughness={0.35} metalness={0.65} />
          </mesh>
          {/* Maniglia cappa cromata */}
          <mesh position={[0, baseH + (h - baseH) * 0.55, d * 0.43]} castShadow>
            <boxGeometry args={[grillW * 0.65, 0.022, 0.04]} />
            {chromeMat}
          </mesh>
          {/* Manopole frontali */}
          {[-0.16, -0.05, 0.05, 0.16].map((kx, idx) => (
            <mesh key={`bbk_${idx}`} position={[kx, baseH - 0.05, d * 0.45]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.022, 0.022, 0.025, 12]} />
              <meshStandardMaterial color={idx === 0 ? '#dc2626' : '#cbd5e1'} roughness={0.3} metalness={0.7} />
            </mesh>
          ))}
        </group>
      );
    }

    case 'garden_tree': {
      const r = Math.min(w, d) * 0.48;
      const trunkH = h * 0.46;
      const trunkR = Math.max(0.07, Math.min(0.18, r * 0.16));
      return (
        <group>
          {/* Tronco naturale rastremato */}
          <mesh position={[0, trunkH / 2, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[trunkR * 0.72, trunkR * 1.15, trunkH, 12]} />
            <meshStandardMaterial color="#5c4033" roughness={0.92} />
          </mesh>
          {/* Chioma multi-livello rigogliosa */}
          <mesh position={[0, trunkH + (h - trunkH) * 0.42, 0]} castShadow receiveShadow>
            <dodecahedronGeometry args={[r * 0.76, 1]} />
            <meshStandardMaterial color={color} roughness={0.86} />
          </mesh>
          <mesh position={[r * 0.34, trunkH + (h - trunkH) * 0.32, r * 0.24]} castShadow receiveShadow>
            <dodecahedronGeometry args={[r * 0.52, 1]} />
            <meshStandardMaterial color="#4b8c4e" roughness={0.88} />
          </mesh>
          <mesh position={[-r * 0.36, trunkH + (h - trunkH) * 0.36, -r * 0.2]} castShadow receiveShadow>
            <dodecahedronGeometry args={[r * 0.54, 1]} />
            <meshStandardMaterial color="#2f6b36" roughness={0.88} />
          </mesh>
          <mesh position={[0.06, h - r * 0.34, -r * 0.14]} castShadow receiveShadow>
            <dodecahedronGeometry args={[r * 0.46, 1]} />
            <meshStandardMaterial color="#589b56" roughness={0.86} />
          </mesh>
        </group>
      );
    }

    case 'garden_hedge': {
      const count = Math.max(3, Math.min(12, Math.round(w / Math.max(0.32, d * 0.85))));
      const r = Math.min(d * 0.56, (w / count) * 0.7);
      return (
        <group>
          {/* Nucleo siepe squadrata */}
          <RoundedBox
            args={[w * 0.96, h * 0.88, d * 0.86]}
            radius={Math.min(0.12, d * 0.25)}
            smoothness={2}
            position={[0, h * 0.44, 0]}
            castShadow
            receiveShadow
          >
            <meshStandardMaterial color={color} roughness={0.9} />
          </RoundedBox>
          {/* Ciuffi organici superiori per volume naturale */}
          {Array.from({ length: count }).map((_, i) => {
            const hx = -w / 2 + ((i + 0.5) / count) * w;
            return (
              <mesh
                key={`hgc_${i}`}
                position={[hx, h * 0.82 + (i % 2 === 0 ? 0.04 : -0.02), i % 2 === 0 ? 0.03 : -0.03]}
                castShadow
                receiveShadow
              >
                <dodecahedronGeometry args={[r * 0.72, 1]} />
                <meshStandardMaterial color={i % 2 === 0 ? color : '#3c7e44'} roughness={0.9} />
              </mesh>
            );
          })}
        </group>
      );
    }

    case 'garden_planter': {
      const boxH = h * 0.58;
      const count = Math.max(2, Math.min(6, Math.round(w / 0.35)));
      const r = Math.min(d * 0.38, 0.18);
      return (
        <group>
          {/* Vasca fioriera */}
          <mesh position={[0, boxH / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[w, boxH, d]} />
            {mainMat}
          </mesh>
          {/* Bordo superiore */}
          <mesh position={[0, boxH, 0]} castShadow receiveShadow>
            <boxGeometry args={[w + 0.04, 0.045, d + 0.04]} />
            {mainMat}
          </mesh>
          {/* Terriccio */}
          <mesh position={[0, boxH + 0.005, 0]} receiveShadow>
            <boxGeometry args={[w - 0.06, 0.02, d - 0.06]} />
            <meshStandardMaterial color="#4a3525" roughness={0.96} />
          </mesh>
          {/* Piantine e fiori */}
          {Array.from({ length: count }).map((_, i) => {
            const px = -w / 2 + ((i + 0.5) / count) * w;
            const flColor = i % 3 === 0 ? '#f43f5e' : i % 3 === 1 ? '#f59e0b' : '#ec4899';
            return (
              <group key={`pln_${i}`} position={[px, boxH + r * 0.75, 0]}>
                <mesh castShadow receiveShadow>
                  <dodecahedronGeometry args={[r, 1]} />
                  <meshStandardMaterial color={i % 2 === 0 ? '#3f7d4c' : '#4d8f56'} roughness={0.86} />
                </mesh>
                <mesh position={[0.04, r * 0.75, 0.03]}>
                  <sphereGeometry args={[0.035, 8, 8]} />
                  <meshStandardMaterial color={flColor} roughness={0.6} />
                </mesh>
              </group>
            );
          })}
        </group>
      );
    }

    case 'garden_fence': {
      const postCount = Math.max(2, Math.round(w / 1.0) + 1);
      const picketCount = Math.max(6, Math.min(30, Math.round(w / 0.12)));
      const picketW = (w / picketCount) * 0.72;
      return (
        <group>
          {/* Pali verticali */}
          {Array.from({ length: postCount }).map((_, i) => {
            const px = -w / 2 + (i / Math.max(1, postCount - 1)) * w;
            return (
              <mesh key={`fnp_${i}`} position={[px, h / 2 + 0.03, 0]} castShadow receiveShadow>
                <boxGeometry args={[0.075, h + 0.06, Math.max(0.075, d * 0.75)]} />
                {mainMat}
              </mesh>
            );
          })}
          {/* Traverse orizzontali */}
          {[h * 0.25, h * 0.75].map((ry, idx) => (
            <mesh key={`fnr_${idx}`} position={[0, ry, -0.01]} castShadow receiveShadow>
              <boxGeometry args={[w, 0.06, 0.035]} />
              {mainMat}
            </mesh>
          ))}
          {/* Doghe verticali */}
          {Array.from({ length: picketCount }).map((_, i) => {
            const sx = -w / 2 + ((i + 0.5) / picketCount) * w;
            return (
              <mesh key={`fnk_${i}`} position={[sx, h / 2, 0.02]} castShadow receiveShadow>
                <boxGeometry args={[picketW, h, 0.022]} />
                {mainMat}
              </mesh>
            );
          })}
        </group>
      );
    }

    case 'garden_lamp': {
      const r = Math.min(w, d) * 0.34;
      const bodyH = h * 0.68;
      const glassH = h * 0.22;
      return (
        <group>
          {/* Base cilindrica */}
          <mesh position={[0, 0.03, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[r * 1.15, r * 1.25, 0.06, 16]} />
            {mainMat}
          </mesh>
          {/* Palo bollard */}
          <mesh position={[0, 0.06 + bodyH / 2, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[r * 0.62, r * 0.7, bodyH, 16]} />
            {mainMat}
          </mesh>
          {/* Diffusore luce calda */}
          <mesh position={[0, 0.06 + bodyH + glassH / 2, 0]}>
            <cylinderGeometry args={[r * 0.65, r * 0.65, glassH, 16]} />
            <meshStandardMaterial
              color="#fffbeb"
              emissive="#fde68a"
              emissiveIntensity={1.6}
              roughness={0.2}
            />
          </mesh>
          {/* Coperchio superiore */}
          <mesh position={[0, 0.06 + bodyH + glassH + 0.025, 0]} castShadow>
            <cylinderGeometry args={[r * 0.85, r * 0.95, 0.05, 16]} />
            {mainMat}
          </mesh>
        </group>
      );
    }

    case 'garden_firepit': {
      const r = Math.min(w, d) / 2;
      const bowlH = h * 0.72;
      return (
        <group>
          {/* Base braciere */}
          <mesh position={[0, h * 0.14, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[r * 0.55, r * 0.65, h * 0.28, 20]} />
            <meshStandardMaterial color="#334155" roughness={0.65} metalness={0.5} />
          </mesh>
          {/* Coppa esterna in acciaio corten / pietra */}
          <mesh position={[0, h * 0.28 + bowlH / 2, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[r, r * 0.76, bowlH, 24]} />
            {mainMat}
          </mesh>
          {/* Interno braci scure */}
          <mesh position={[0, h - 0.03, 0]}>
            <cylinderGeometry args={[r * 0.82, r * 0.78, 0.05, 20]} />
            <meshStandardMaterial color="#1c1917" emissive="#9a3412" emissiveIntensity={0.7} roughness={0.9} />
          </mesh>
          {/* Ciocchi di legna incrociati */}
          {[-0.45, 0.45, 1.3].map((ang, i) => (
            <mesh key={`fpl_${i}`} position={[0, h + 0.03, 0]} rotation={[Math.PI / 2, 0, ang]} castShadow>
              <cylinderGeometry args={[0.04, 0.045, r * 0.95, 8]} />
              <meshStandardMaterial color="#4a2e1b" roughness={0.92} />
            </mesh>
          ))}
          {/* Fiamme luminose */}
          <mesh position={[0, h + 0.15, 0]}>
            <coneGeometry args={[r * 0.28, 0.28, 7]} />
            <meshStandardMaterial color="#fb923c" emissive="#f97316" emissiveIntensity={2.4} toneMapped={false} roughness={0.2} />
          </mesh>
          <mesh position={[0.06, h + 0.12, -0.04]}>
            <coneGeometry args={[r * 0.18, 0.2, 6]} />
            <meshStandardMaterial color="#fef08a" emissive="#facc15" emissiveIntensity={2.6} toneMapped={false} roughness={0.2} />
          </mesh>
        </group>
      );
    }

    case 'fireplace_classic': {
      const baseH = 0.11;
      const mantelH = 0.11;
      const pillarW = Math.max(0.18, w * 0.18);
      const openingW = Math.max(0.45, w - pillarW * 2);
      const openingH = Math.max(0.45, h - baseH - mantelH - 0.16);
      const backMat = <meshStandardMaterial color="#18181b" roughness={0.85} />;
      return (
        <group>
          {/* Pedana focolare in pietra/marmo */}
          <mesh position={[0, baseH / 2, 0.04]} castShadow receiveShadow>
            <boxGeometry args={[w + 0.1, baseH, d + 0.08]} />
            {mainMat}
          </mesh>
          {/* Fondo refrattario scuro */}
          <mesh position={[0, baseH + openingH / 2, -d / 2 + 0.08]} castShadow receiveShadow>
            <boxGeometry args={[w - 0.04, openingH + 0.16, 0.16]} />
            {backMat}
          </mesh>
          {/* 2 pilastri laterali cornice */}
          {[-w / 2 + pillarW / 2, w / 2 - pillarW / 2].map((px, idx) => (
            <mesh key={`fcp_${idx}`} position={[px, baseH + (h - baseH - mantelH) / 2, 0.02]} castShadow receiveShadow>
              <boxGeometry args={[pillarW, h - baseH - mantelH, d - 0.04]} />
              {mainMat}
            </mesh>
          ))}
          {/* Architrave sopra bocca focolare */}
          <mesh position={[0, h - mantelH - 0.08, 0.02]} castShadow receiveShadow>
            <boxGeometry args={[w, 0.16, d - 0.04]} />
            {mainMat}
          </mesh>
          {/* Mensola superiore sagomata */}
          <mesh position={[0, h - mantelH / 2, 0.04]} castShadow receiveShadow>
            <boxGeometry args={[w + 0.14, mantelH, d + 0.08]} />
            {mainMat}
          </mesh>
          {/* Cappa / canna superiore */}
          <mesh position={[0, h + 0.45, -d * 0.1]} castShadow receiveShadow>
            <boxGeometry args={[w * 0.72, 0.9, d * 0.76]} />
            <meshStandardMaterial color="#f1efe9" roughness={0.88} />
          </mesh>
          {/* Letto di braci + ciocchi + fiamme */}
          <mesh position={[0, baseH + 0.04, 0.02]}>
            <boxGeometry args={[openingW * 0.75, 0.06, d * 0.42]} />
            <meshStandardMaterial color="#431407" emissive="#c2410c" emissiveIntensity={1.1} roughness={0.9} />
          </mesh>
          {[-0.25, 0.25].map((ang, i) => (
            <mesh key={`fcl_${i}`} position={[0, baseH + 0.1, 0.02]} rotation={[0, ang, Math.PI / 2]} castShadow>
              <cylinderGeometry args={[0.04, 0.045, openingW * 0.62, 8]} />
              <meshStandardMaterial color="#4a2e1b" roughness={0.92} />
            </mesh>
          ))}
          {[-0.14, 0, 0.14].map((fx, i) => (
            <mesh key={`fcf_${i}`} position={[fx, baseH + 0.24 + (i === 1 ? 0.05 : 0), 0.02]}>
              <coneGeometry args={[i === 1 ? 0.11 : 0.08, i === 1 ? 0.28 : 0.2, 6]} />
              <meshStandardMaterial
                color={i === 1 ? '#fef08a' : '#fb923c'}
                emissive={i === 1 ? '#facc15' : '#f97316'}
                emissiveIntensity={2.3}
                toneMapped={false}
              />
            </mesh>
          ))}
        </group>
      );
    }

    case 'fireplace_modern': {
      const slotW = w * 0.74;
      const slotH = Math.min(0.38, h * 0.34);
      const slotY = h * 0.48;
      return (
        <group>
          {/* Monolite inferiore sotto focolare */}
          <mesh position={[0, (slotY - slotH / 2) / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[w, slotY - slotH / 2, d]} />
            {mainMat}
          </mesh>
          {/* Fianchi laterali */}
          {[-(w + slotW) / 4, (w + slotW) / 4].map((sx, idx) => (
            <mesh key={`fms_${idx}`} position={[sx, slotY, 0]} castShadow receiveShadow>
              <boxGeometry args={[(w - slotW) / 2, slotH, d]} />
              {mainMat}
            </mesh>
          ))}
          {/* Fascia superiore sopra focolare */}
          <mesh position={[0, slotY + slotH / 2 + (h - slotY - slotH / 2) / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[w, h - slotY - slotH / 2, d]} />
            {mainMat}
          </mesh>
          {/* Sfondo nero panoramico */}
          <mesh position={[0, slotY, -d / 2 + 0.08]}>
            <boxGeometry args={[slotW, slotH, 0.12]} />
            <meshStandardMaterial color="#090d16" roughness={0.6} />
          </mesh>
          {/* Barra braciere lineare LED / elettrico */}
          <mesh position={[0, slotY - slotH / 2 + 0.04, 0.02]}>
            <boxGeometry args={[slotW * 0.9, 0.05, d * 0.45]} />
            <meshStandardMaterial color="#7c2d12" emissive="#ea580c" emissiveIntensity={1.6} toneMapped={false} />
          </mesh>
          {/* Lingue di fiamma lineari */}
          {[-0.32, -0.16, 0, 0.16, 0.32].map((rx, i) => (
            <mesh key={`fmf_${i}`} position={[slotW * rx, slotY - 0.02, 0.02]}>
              <coneGeometry args={[0.055, i % 2 === 0 ? 0.2 : 0.15, 6]} />
              <meshStandardMaterial
                color={i % 2 === 0 ? '#fde047' : '#fb923c'}
                emissive={i % 2 === 0 ? '#f59e0b' : '#f97316'}
                emissiveIntensity={2.5}
                toneMapped={false}
              />
            </mesh>
          ))}
          {/* Vetro panoramico frontale */}
          <mesh position={[0, slotY, d / 2 - 0.02]}>
            <boxGeometry args={[slotW, slotH - 0.02, 0.014]} />
            <meshPhysicalMaterial color="#e0f2fe" transparent opacity={0.22} roughness={0.05} metalness={0.1} />
          </mesh>
        </group>
      );
    }

    case 'fireplace_corner': {
      const baseH = 0.28;
      const bodyH = h - baseH;
      const r = Math.min(w, d) * 0.56;
      return (
        <group>
          {/* Basamento ad angolo con panca in pietra */}
          <mesh position={[-w * 0.08, baseH / 2, -d * 0.08]} castShadow receiveShadow>
            <boxGeometry args={[w * 0.84, baseH, d * 0.84]} />
            <meshStandardMaterial color="#cbd5e1" roughness={0.5} />
          </mesh>
          {/* Corpo caminetto ruotato a 45° verso la stanza */}
          <group position={[-w * 0.06, baseH, -d * 0.06]} rotation={[0, Math.PI / 4, 0]}>
            {/* Camera focolare scura */}
            <mesh position={[0, bodyH * 0.28, -0.08]} castShadow receiveShadow>
              <boxGeometry args={[r * 1.15, bodyH * 0.52, r * 0.72]} />
              <meshStandardMaterial color="#18181b" roughness={0.85} />
            </mesh>
            {/* Fiamme interne */}
            {[-0.1, 0.02, 0.12].map((fx, i) => (
              <mesh key={`fcrf_${i}`} position={[fx, 0.18, 0.05]}>
                <coneGeometry args={[0.075, i === 1 ? 0.26 : 0.19, 6]} />
                <meshStandardMaterial
                  color={i === 1 ? '#fef08a' : '#fb923c'}
                  emissive={i === 1 ? '#facc15' : '#f97316'}
                  emissiveIntensity={2.4}
                  toneMapped={false}
                />
              </mesh>
            ))}
            {/* Vetro frontale */}
            <mesh position={[0, bodyH * 0.26, r * 0.28]}>
              <boxGeometry args={[r * 0.96, bodyH * 0.44, 0.015]} />
              <meshPhysicalMaterial color="#e0f2fe" transparent opacity={0.26} roughness={0.06} />
            </mesh>
            {/* Cappa piramidale moderna */}
            <mesh position={[0, bodyH * 0.78, -0.05]} castShadow receiveShadow>
              <boxGeometry args={[r * 1.18, bodyH * 0.5, r * 0.76]} />
              {mainMat}
            </mesh>
          </group>
        </group>
      );
    }

    case 'fireplace_bio': {
      const baseH = h * 0.56;
      const glassH = h - baseH;
      return (
        <group>
          {/* Struttura freestanding in metallo opaco */}
          <RoundedBox
            args={[w, baseH, d]}
            radius={0.02}
            smoothness={2}
            position={[0, baseH / 2, 0]}
            castShadow
            receiveShadow
          >
            {mainMat}
          </RoundedBox>
          {/* Bruciatore inox incassato */}
          <mesh position={[0, baseH + 0.012, 0]}>
            <boxGeometry args={[w * 0.68, 0.024, d * 0.36]} />
            {chromeMat}
          </mesh>
          {/* Fiamme bioetanolo */}
          {[-0.22, 0, 0.22].map((rx, i) => (
            <mesh key={`fbi_${i}`} position={[w * rx, baseH + 0.12, 0]}>
              <coneGeometry args={[0.045, i === 1 ? 0.2 : 0.15, 6]} />
              <meshStandardMaterial
                color={i === 1 ? '#fef08a' : '#fb923c'}
                emissive={i === 1 ? '#facc15' : '#f97316'}
                emissiveIntensity={2.4}
                toneMapped={false}
              />
            </mesh>
          ))}
          {/* 2 lastre vetro temperato protettivo fronte/retro */}
          {[-d * 0.32, d * 0.32].map((gz, idx) => (
            <mesh key={`fbg_${idx}`} position={[0, baseH + glassH / 2, gz]}>
              <boxGeometry args={[w * 0.88, glassH, 0.012]} />
              <meshPhysicalMaterial
                color="#e0f2fe"
                transparent
                opacity={0.28}
                roughness={0.04}
                metalness={0.1}
                clearcoat={1}
              />
            </mesh>
          ))}
        </group>
      );
    }

    case 'balcony_railing':
    case 'balcony_glass':
    case 'balcony_wall':
    case 'terrace_slab': {
      const slabT = geometryType === 'terrace_slab' ? 0.24 : 0.22;
      const railH = Math.max(0.85, Math.min(1.4, h));
      const sides = item.balconySides ?? '3_sides';
      const hasFront = sides !== 'none';
      const hasLeft = sides === '3_sides' || sides === '2_left' || sides === '4_all';
      const hasRight = sides === '3_sides' || sides === '2_right' || sides === '4_all';
      const hasBack = sides === '4_all';

      const isGlass = geometryType === 'balcony_glass' || geometryType === 'terrace_slab';
      const isMasonry = geometryType === 'balcony_wall';
      const darkMetal = <meshStandardMaterial color="#27313d" roughness={0.35} metalness={0.8} />;
      const plasterMat = <meshStandardMaterial color="#f3f0e8" roughness={0.86} />;
      const copingMat = <meshStandardMaterial color="#dbd4c8" roughness={0.55} />;

      /** Disegna un lato del parapetto (lungo asse X locale, centrato a 0) */
      const renderBalustradeSegment = (
        key: string,
        len: number,
        pos: [number, number, number],
        rotY: number
      ) => {
        if (isMasonry) {
          const wallT = 0.13;
          return (
            <group key={key} position={pos} rotation={[0, rotY, 0]}>
              <mesh position={[0, (railH - 0.04) / 2, 0]} castShadow receiveShadow>
                <boxGeometry args={[len, railH - 0.04, wallT]} />
                {plasterMat}
              </mesh>
              {/* Copertina superiore in pietra */}
              <mesh position={[0, railH - 0.02, 0]} castShadow receiveShadow>
                <boxGeometry args={[len + 0.03, 0.045, wallT + 0.05]} />
                {copingMat}
              </mesh>
            </group>
          );
        }

        if (isGlass) {
          const postCount = Math.max(2, Math.round(len / 1.2) + 1);
          return (
            <group key={key} position={pos} rotation={[0, rotY, 0]}>
              {/* Profilo base in alluminio */}
              <mesh position={[0, 0.04, 0]} castShadow>
                <boxGeometry args={[len, 0.08, 0.05]} />
                {darkMetal}
              </mesh>
              {/* Lastra vetro temperato */}
              <mesh position={[0, railH / 2, 0]}>
                <boxGeometry args={[Math.max(0.1, len - 0.04), railH - 0.1, 0.018]} />
                <meshPhysicalMaterial
                  color="#d9eef9"
                  transparent
                  opacity={0.34}
                  roughness={0.05}
                  metalness={0.08}
                  clearcoat={1}
                  envMapIntensity={1.5}
                />
              </mesh>
              {/* Corrimano superiore inox/antracite */}
              <mesh position={[0, railH, 0]} castShadow>
                <boxGeometry args={[len + 0.02, 0.036, 0.052]} />
                {chromeMat}
              </mesh>
              {/* Montanti sottili */}
              {Array.from({ length: postCount }).map((_, idx) => {
                const px = -len / 2 + (idx / Math.max(1, postCount - 1)) * len;
                return (
                  <mesh key={`${key}_gp_${idx}`} position={[px, railH / 2, 0]} castShadow>
                    <boxGeometry args={[0.032, railH, 0.038]} />
                    {darkMetal}
                  </mesh>
                );
              })}
            </group>
          );
        }

        // Ringhiera metallica a montanti verticali
        const picketCount = Math.max(5, Math.min(34, Math.round(len / 0.12)));
        const postCount = Math.max(2, Math.round(len / 1.25) + 1);
        return (
          <group key={key} position={pos} rotation={[0, rotY, 0]}>
            {/* Corrimano superiore + traverso inferiore */}
            <mesh position={[0, railH, 0]} castShadow>
              <boxGeometry args={[len + 0.02, 0.04, 0.048]} />
              {darkMetal}
            </mesh>
            <mesh position={[0, 0.09, 0]} castShadow>
              <boxGeometry args={[len, 0.025, 0.03]} />
              {darkMetal}
            </mesh>
            {/* Pilastrini principali */}
            {Array.from({ length: postCount }).map((_, idx) => {
              const px = -len / 2 + (idx / Math.max(1, postCount - 1)) * len;
              return (
                <mesh key={`${key}_mp_${idx}`} position={[px, railH / 2, 0]} castShadow>
                  <boxGeometry args={[0.038, railH, 0.038]} />
                  {darkMetal}
                </mesh>
              );
            })}
            {/* Bacchette verticali */}
            {Array.from({ length: picketCount }).map((_, idx) => {
              const bx = -len / 2 + ((idx + 0.5) / picketCount) * len;
              return (
                <mesh key={`${key}_mb_${idx}`} position={[bx, (railH + 0.09) / 2, 0]} castShadow>
                  <cylinderGeometry args={[0.008, 0.008, railH - 0.1, 6]} />
                  {darkMetal}
                </mesh>
              );
            })}
          </group>
        );
      };

      const edgeInset = isMasonry ? 0.065 : 0.04;
      return (
        <group>
          {/* Pavimentazione esterna superiore (a filo y = 0 così sedie e vasi appoggiano perfettamente) */}
          <mesh position={[0, -0.02, 0]} castShadow receiveShadow>
            <boxGeometry args={[w, 0.04, d]} />
            {mainMat}
          </mesh>
          {/* Soletta strutturale a sbalzo + sottobalcone intonacato */}
          <mesh position={[0, -0.04 - (slabT - 0.04) / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[w + 0.02, slabT - 0.04, d + 0.02]} />
            {plasterMat}
          </mesh>
          {/* Bordino gocciolatoio / scossalina perimetrale */}
          <mesh position={[0, -0.03, d / 2 + 0.015]} castShadow>
            <boxGeometry args={[w + 0.05, 0.055, 0.025]} />
            {copingMat}
          </mesh>

          {/* Parapetti sui lati configurati */}
          {hasFront && renderBalustradeSegment('front', w, [0, 0, d / 2 - edgeInset], 0)}
          {hasBack && renderBalustradeSegment('back', w, [0, 0, -d / 2 + edgeInset], 0)}
          {hasLeft && renderBalustradeSegment('left', d, [-w / 2 + edgeInset, 0, 0], Math.PI / 2)}
          {hasRight && renderBalustradeSegment('right', d, [w / 2 - edgeInset, 0, 0], Math.PI / 2)}
        </group>
      );
    }

    case 'railing_metal': {
      const picketCount = Math.max(5, Math.min(34, Math.round(w / 0.12)));
      const postCount = Math.max(2, Math.round(w / 1.15) + 1);
      return (
        <group>
          <mesh position={[0, h, 0]} castShadow>
            <boxGeometry args={[w, 0.04, Math.max(0.045, d * 0.5)]} />
            {mainMat}
          </mesh>
          <mesh position={[0, 0.09, 0]} castShadow>
            <boxGeometry args={[w, 0.025, 0.03]} />
            {mainMat}
          </mesh>
          {Array.from({ length: postCount }).map((_, idx) => {
            const px = -w / 2 + (idx / Math.max(1, postCount - 1)) * w;
            return (
              <mesh key={`rmp_${idx}`} position={[px, h / 2, 0]} castShadow>
                <boxGeometry args={[0.04, h, 0.04]} />
                {mainMat}
              </mesh>
            );
          })}
          {Array.from({ length: picketCount }).map((_, idx) => {
            const bx = -w / 2 + ((idx + 0.5) / picketCount) * w;
            return (
              <mesh key={`rmb_${idx}`} position={[bx, (h + 0.09) / 2, 0]} castShadow>
                <cylinderGeometry args={[0.008, 0.008, h - 0.1, 6]} />
                {mainMat}
              </mesh>
            );
          })}
        </group>
      );
    }

    case 'railing_glass': {
      const postCount = Math.max(2, Math.round(w / 1.2) + 1);
      return (
        <group>
          <mesh position={[0, 0.04, 0]} castShadow>
            <boxGeometry args={[w, 0.08, Math.max(0.05, d * 0.5)]} />
            {mainMat}
          </mesh>
          <mesh position={[0, h / 2, 0]}>
            <boxGeometry args={[Math.max(0.1, w - 0.04), h - 0.1, 0.018]} />
            <meshPhysicalMaterial
              color="#d9eef9"
              transparent
              opacity={0.34}
              roughness={0.05}
              metalness={0.08}
              clearcoat={1}
              envMapIntensity={1.5}
            />
          </mesh>
          <mesh position={[0, h, 0]} castShadow>
            <boxGeometry args={[w + 0.02, 0.036, 0.052]} />
            {chromeMat}
          </mesh>
          {Array.from({ length: postCount }).map((_, idx) => {
            const px = -w / 2 + (idx / Math.max(1, postCount - 1)) * w;
            return (
              <mesh key={`rgp_${idx}`} position={[px, h / 2, 0]} castShadow>
                <boxGeometry args={[0.032, h, 0.038]} />
                {mainMat}
              </mesh>
            );
          })}
        </group>
      );
    }

    case 'parapet_wall': {
      return (
        <group>
          <mesh position={[0, (h - 0.045) / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[w, h - 0.045, d]} />
            {mainMat}
          </mesh>
          <mesh position={[0, h - 0.022, 0]} castShadow receiveShadow>
            <boxGeometry args={[w + 0.04, 0.045, d + 0.05]} />
            <meshStandardMaterial color="#d8d1c5" roughness={0.55} />
          </mesh>
        </group>
      );
    }

    case 'arch_parapet_wall': {
      const totalH = Math.max(1.8, h);
      const wallT = Math.max(0.16, d);
      return (
        <ArchedParapetSegment3D
          span={w}
          totalH={totalH}
          thickness={wallT}
          parapetH={Math.min(1.0, totalH * 0.42)}
          archCount={item.archCount}
          wallColor={color}
        />
      );
    }

    case 'balcony_arches': {
      const sides = item.balconySides ?? '3_sides';
      const hasFront = sides !== 'none';
      const hasLeft = sides === '3_sides' || sides === '2_left' || sides === '4_all';
      const hasRight = sides === '3_sides' || sides === '2_right' || sides === '4_all';
      const hasBack = sides === '4_all';

      const slabT = 0.24;
      const totalH = Math.max(2.1, h);
      const wallT = Math.min(0.3, Math.max(0.22, Math.min(w, d) * 0.12));
      const parapetH = Math.min(1.0, totalH * 0.4);
      const hasRoof = item.balconyHasRoof !== false;

      const plasterMat = <meshStandardMaterial color="#f1efe9" roughness={0.9} />;
      const copingMat = <meshStandardMaterial color="#dbd3c5" roughness={0.56} metalness={0.04} />;

      return (
        <group>
          {/* Pavimentazione esterna del terrazzo a filo y = 0 */}
          <mesh position={[0, -0.02, 0]} castShadow receiveShadow>
            <boxGeometry args={[w, 0.04, d]} />
            <meshStandardMaterial color="#cfc4b2" roughness={0.68} metalness={0.03} />
          </mesh>
          {/* Soletta strutturale + intradosso intonacato */}
          <mesh position={[0, -0.04 - (slabT - 0.04) / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[w + 0.02, slabT - 0.04, d + 0.02]} />
            {plasterMat}
          </mesh>
          {/* Scossalina / gocciolatoio perimetrale */}
          <mesh position={[0, -0.03, d / 2 + 0.018]} castShadow>
            <boxGeometry args={[w + 0.06, 0.055, 0.03]} />
            {copingMat}
          </mesh>

          {/* Pareti ad archi con muretto sui lati configurati */}
          {hasFront && (
            <group position={[0, 0, d / 2 - wallT / 2]}>
              <ArchedParapetSegment3D
                span={w}
                totalH={totalH}
                thickness={wallT}
                parapetH={parapetH}
                archCount={item.archCount}
                wallColor={color}
              />
            </group>
          )}
          {hasBack && (
            <group position={[0, 0, -d / 2 + wallT / 2]}>
              <ArchedParapetSegment3D
                span={w}
                totalH={totalH}
                thickness={wallT}
                parapetH={parapetH}
                archCount={item.archCount}
                wallColor={color}
              />
            </group>
          )}
          {hasLeft && (
            <group position={[-w / 2 + wallT / 2, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
              <ArchedParapetSegment3D
                span={d}
                totalH={totalH}
                thickness={wallT}
                parapetH={parapetH}
                wallColor={color}
              />
            </group>
          )}
          {hasRight && (
            <group position={[w / 2 - wallT / 2, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
              <ArchedParapetSegment3D
                span={d}
                totalH={totalH}
                thickness={wallT}
                parapetH={parapetH}
                wallColor={color}
              />
            </group>
          )}

          {/* Copertura / solaio loggiato opzionale */}
          {hasRoof && (
            <group>
              <mesh position={[0, totalH + 0.08, 0]} castShadow receiveShadow>
                <boxGeometry args={[w + 0.1, 0.16, d + 0.1]} />
                {plasterMat}
              </mesh>
              <mesh position={[0, totalH + 0.175, 0]} castShadow receiveShadow>
                <boxGeometry args={[w + 0.16, 0.04, d + 0.16]} />
                {copingMat}
              </mesh>
              {/* Punto luce centrale a plafone sotto la loggia */}
              <mesh position={[0, totalH - 0.008, 0]}>
                <cylinderGeometry args={[0.14, 0.14, 0.02, 20]} />
                <meshStandardMaterial
                  color="#fff8e7"
                  emissive="#ffedd5"
                  emissiveIntensity={0.45}
                  roughness={0.3}
                />
              </mesh>
            </group>
          )}
        </group>
      );
    }

    default:
      return (
        <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[w, h, d]} />
          {mainMat}
        </mesh>
      );
  }
};

/** Segmento lineare 3D di parete ad archi a tutto sesto con muretto parapetto, copertina in pietra e imposte */
const ArchedParapetSegment3D: React.FC<{
  span: number;
  totalH: number;
  thickness: number;
  parapetH: number;
  archCount?: number;
  wallColor: string;
}> = ({ span, totalH, thickness, parapetH, archCount, wallColor }) => {
  const safeSpan = Math.max(0.8, span);
  const safeH = Math.max(1.6, totalH);
  const safeT = Math.max(0.14, thickness);

  const layout = useMemo(() => {
    const requested =
      archCount && archCount >= 1
        ? Math.min(8, Math.round(archCount))
        : Math.max(1, Math.round(safeSpan / 1.85));

    // Garantisce luce minima arco >= 0.42 m e pilastri proporzionati
    let count = requested;
    let pierW = Math.min(0.32, Math.max(0.18, (safeSpan / count) * 0.16));
    while (count > 1 && (safeSpan - pierW * (count + 1)) / count < 0.42) {
      count -= 1;
      pierW = Math.min(0.32, Math.max(0.18, (safeSpan / count) * 0.16));
    }

    const openW = Math.max(0.32, (safeSpan - pierW * (count + 1)) / count);
    const pH = Math.max(0.15, Math.min(parapetH, safeH * 0.48));
    const topBand = Math.max(0.16, Math.min(0.3, safeH * 0.1));
    const openH = Math.max(0.45, safeH - pH - topBand);
    const rx = openW / 2;
    const ry = Math.min(rx, Math.max(0.12, openH * 0.62));
    const springY = pH + Math.max(0.08, openH - ry);

    const shape = new THREE.Shape();
    shape.moveTo(-safeSpan / 2, 0);
    shape.lineTo(safeSpan / 2, 0);
    shape.lineTo(safeSpan / 2, safeH);
    shape.lineTo(-safeSpan / 2, safeH);
    shape.closePath();

    const bayCenters: number[] = [];
    for (let i = 0; i < count; i++) {
      const cx = -safeSpan / 2 + pierW + i * (openW + pierW) + openW / 2;
      bayCenters.push(cx);

      const hole = new THREE.Path();
      hole.moveTo(cx - rx, pH);
      hole.lineTo(cx + rx, pH);
      hole.lineTo(cx + rx, springY);
      hole.absellipse(cx, springY, rx, ry, 0, Math.PI, false, 0);
      hole.closePath();
      shape.holes.push(hole);
    }

    const pierCenters: number[] = [];
    for (let i = 0; i <= count; i++) {
      pierCenters.push(-safeSpan / 2 + pierW / 2 + i * (openW + pierW));
    }

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: safeT,
      bevelEnabled: false,
      curveSegments: 24,
    });
    geo.translate(0, 0, -safeT / 2);
    geo.computeVertexNormals();

    return { geo, bayCenters, pierCenters, openW, pierW, pH, springY };
  }, [safeSpan, safeH, safeT, parapetH, archCount]);

  useEffect(() => {
    return () => {
      layout.geo.dispose();
    };
  }, [layout.geo]);

  return (
    <group>
      {/* Corpo murario estruso con muretto inferiore, pilastri e arcate */}
      <mesh geometry={layout.geo} castShadow receiveShadow>
        <meshStandardMaterial color={wallColor} roughness={0.86} metalness={0.02} />
      </mesh>

      {/* Copertina / davanzale in pietra sopra il muretto di ciascuna arcata */}
      {layout.bayCenters.map((cx, idx) => (
        <group key={`ap_cop_${idx}`} position={[cx, layout.pH, 0]}>
          <mesh position={[0, 0.022, 0]} castShadow receiveShadow>
            <boxGeometry args={[layout.openW + 0.04, 0.052, safeT + 0.065]} />
            <meshStandardMaterial color="#ddd5c7" roughness={0.58} metalness={0.04} />
          </mesh>
          <mesh position={[0, -0.014, 0]} receiveShadow>
            <boxGeometry args={[layout.openW + 0.01, 0.024, safeT + 0.03]} />
            <meshStandardMaterial color="#cec5b5" roughness={0.68} />
          </mesh>
        </group>
      ))}

      {/* Cornici d'imposta su tutti i pilastri all'altezza di partenza dell'arco */}
      {layout.pierCenters.map((px, idx) => (
        <mesh key={`ap_imp_${idx}`} position={[px, layout.springY, 0]} castShadow receiveShadow>
          <boxGeometry args={[layout.pierW + 0.05, 0.055, safeT + 0.05]} />
          <meshStandardMaterial color="#ddd5c7" roughness={0.62} />
        </mesh>
      ))}

      {/* Cornicione / fascia sommitale */}
      <mesh position={[0, safeH - 0.028, 0]} castShadow receiveShadow>
        <boxGeometry args={[safeSpan + 0.04, 0.06, safeT + 0.055]} />
        <meshStandardMaterial color="#e2dbd0" roughness={0.65} />
      </mesh>
    </group>
  );
};

/** Mesh dedicata al prato da giardino con texture PBR procedurale erba + sottobase a filo terreno */
const GardenLawn3D: React.FC<{ w: number; d: number; h: number; color: string }> = ({
  w,
  d,
  h,
  color,
}) => {
  const lawnH = Math.max(0.02, Math.min(0.12, h));
  const grassPbr = useMemo(
    () => getFloorPbrTextures('prato', Math.max(1, w / 1.8), Math.max(1, d / 1.8), color),
    [w, d, color]
  );

  useEffect(() => {
    return () => {
      grassPbr.map.dispose();
      grassPbr.bumpMap.dispose();
      grassPbr.roughnessMap.dispose();
    };
  }, [grassPbr]);

  return (
    <group>
      {/* Sottobase terra/bordura estesa fino al piano terreno esterno */}
      <mesh position={[0, -0.055, 0]} receiveShadow>
        <boxGeometry args={[w + 0.04, 0.12, d + 0.04]} />
        <meshStandardMaterial color="#5c4938" roughness={0.95} />
      </mesh>
      {/* Manto erboso PBR */}
      <mesh position={[0, lawnH / 2, 0]} receiveShadow>
        <boxGeometry args={[w, lawnH, d]} />
        <meshStandardMaterial
          color="#ffffff"
          map={grassPbr.map}
          bumpMap={grassPbr.bumpMap}
          bumpScale={0.022}
          roughnessMap={grassPbr.roughnessMap}
          roughness={1}
          metalness={0}
          envMapIntensity={0.45}
        />
      </mesh>
    </group>
  );
};

export const FurnitureMesh3D: React.FC<{
  item: Furniture;
  centerX: number;
  centerZ: number;
  walls?: Wall[];
  openings?: Opening[];
}> = ({ item, centerX, centerZ, walls = EMPTY_WALLS, openings = EMPTY_OPENINGS }) => {
  const rotY = (-item.rotation * Math.PI) / 180;

  return (
    <group
      name={`Mobile_${item.name}`}
      position={[item.x - centerX, 0, item.y - centerZ]}
      rotation={[0, rotY, 0]}
    >
      {item.customGlbUrl ? (
        <Suspense fallback={<ProceduralFurniture item={item} walls={walls} openings={openings} />}>
          <CustomGlbModel
            url={item.customGlbUrl}
            width={item.width}
            depth={item.depth}
            height={item.height}
          />
        </Suspense>
      ) : (
        <ProceduralFurniture item={item} walls={walls} openings={openings} />
      )}
    </group>
  );
};
