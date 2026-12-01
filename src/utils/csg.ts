/**
 * Generazione geometria muri 3D con:
 * - Taglio automatico a falda per livelli mansardati / sottotetto (1, 2 o 4 falde)
 * - Fori reali per porte, finestre, portefinestre e archi mediante CSG (three-bvh-csg)
 */
import * as THREE from 'three';
import { Brush, Evaluator, SUBTRACTION } from 'three-bvh-csg';
import type { Opening, RoofConfig, Wall } from '../types/project';
import { wallAngleRad, wallLength } from './geometry';
import {
  getEffectiveWallHeightAt,
  getWallRoofCreaseParams,
  type RoofFootprintBounds,
} from './roof';

const evaluator = new Evaluator();
evaluator.useGroups = false;

/**
 * Costruisce una geometria muro chiusa (manifold) sagomata esattamente sotto la falda del tetto
 * lungo sia la lunghezza X sia lo spessore Z, con facce esterne coerenti per CSG e PBR.
 */
function buildSlopedWallBaseGeometry(
  wall: Wall,
  extendedLen: number,
  segs: number,
  roof: RoofConfig,
  roofBounds: RoofFootprintBounds
): THREE.BufferGeometry {
  const angle = wallAngleRad(wall);
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  const midWorldX = (wall.start.x + wall.end.x) / 2;
  const midWorldY = (wall.start.y + wall.end.y) / 2;
  const halfLen = extendedLen / 2;
  const halfT = wall.thickness / 2;

  const toWorld = (lx: number, lz: number) => ({
    x: midWorldX + lx * cosA - lz * sinA,
    y: midWorldY + lx * sinA + lz * cosA,
  });

  // Raccoglie tutte le stazioni X: suddivisioni uniformi + intersezioni esatte con colmo/displuvi
  const extStart = toWorld(-halfLen, 0);
  const extEnd = toWorld(halfLen, 0);
  const creaseTs = getWallRoofCreaseParams(extStart, extEnd, roof, roofBounds);
  const rawXs: number[] = [];

  for (let i = 0; i <= segs; i++) {
    rawXs.push(-halfLen + (i / segs) * extendedLen);
  }
  for (const t of creaseTs) {
    rawXs.push(-halfLen + t * extendedLen);
  }
  rawXs.sort((a, b) => a - b);

  const xs: number[] = [];
  for (const x of rawXs) {
    if (xs.length === 0 || x - xs[xs.length - 1] > 0.008) {
      xs.push(x);
    }
  }
  if (xs[xs.length - 1] < halfLen - 0.001) {
    xs[xs.length - 1] = halfLen;
  }

  // Piccola compenetrazione di 1.5 cm nello spessore del tetto per sigillare eventuali micro-fessure di luce
  const roofTuck = 0.015;
  const hNeg = xs.map((lx) => {
    const w = toWorld(lx, -halfT);
    return getEffectiveWallHeightAt(wall, w.x, w.y, roof, roofBounds) + roofTuck;
  });
  const hPos = xs.map((lx) => {
    const w = toWorld(lx, halfT);
    return getEffectiveWallHeightAt(wall, w.x, w.y, roof, roofBounds) + roofTuck;
  });

  const maxH = Math.max(wall.height, ...hNeg, ...hPos, 0.5);
  const positions: number[] = [];
  const uvs: number[] = [];

  const pushTri = (
    ax: number,
    ay: number,
    az: number,
    au: number,
    av: number,
    bx: number,
    by: number,
    bz: number,
    bu: number,
    bv: number,
    cx: number,
    cy: number,
    cz: number,
    cu: number,
    cv: number
  ) => {
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    uvs.push(au, av, bu, bv, cu, cv);
  };

  const pushQuad = (
    a: [number, number, number, number, number],
    b: [number, number, number, number, number],
    c: [number, number, number, number, number],
    d: [number, number, number, number, number]
  ) => {
    pushTri(a[0], a[1], a[2], a[3], a[4], b[0], b[1], b[2], b[3], b[4], c[0], c[1], c[2], c[3], c[4]);
    pushTri(a[0], a[1], a[2], a[3], a[4], c[0], c[1], c[2], c[3], c[4], d[0], d[1], d[2], d[3], d[4]);
  };

  for (let i = 0; i < xs.length - 1; i++) {
    const x0 = xs[i];
    const x1 = xs[i + 1];
    const u0 = (x0 + halfLen) / extendedLen;
    const u1 = (x1 + halfLen) / extendedLen;
    const hn0 = hNeg[i];
    const hn1 = hNeg[i + 1];
    const hp0 = hPos[i];
    const hp1 = hPos[i + 1];

    // Faccia anteriore (+Z)
    pushQuad(
      [x0, 0, halfT, u0, 0],
      [x1, 0, halfT, u1, 0],
      [x1, hp1, halfT, u1, hp1 / maxH],
      [x0, hp0, halfT, u0, hp0 / maxH]
    );

    // Faccia posteriore (-Z)
    pushQuad(
      [x1, 0, -halfT, 1 - u1, 0],
      [x0, 0, -halfT, 1 - u0, 0],
      [x0, hn0, -halfT, 1 - u0, hn0 / maxH],
      [x1, hn1, -halfT, 1 - u1, hn1 / maxH]
    );

    // Faccia superiore inclinata (segue esattamente la falda su entrambi i lati)
    pushQuad(
      [x0, hn0, -halfT, u0, 0],
      [x0, hp0, halfT, u0, 1],
      [x1, hp1, halfT, u1, 1],
      [x1, hn1, -halfT, u1, 0]
    );

    // Faccia inferiore (y = 0)
    pushQuad(
      [x0, 0, -halfT, u0, 0],
      [x1, 0, -halfT, u1, 0],
      [x1, 0, halfT, u1, 1],
      [x0, 0, halfT, u0, 1]
    );
  }

  // Testata sinistra (-X)
  const xF = xs[0];
  pushQuad(
    [xF, 0, -halfT, 0, 0],
    [xF, 0, halfT, 1, 0],
    [xF, hPos[0], halfT, 1, hPos[0] / maxH],
    [xF, hNeg[0], -halfT, 0, hNeg[0] / maxH]
  );

  // Testata destra (+X)
  const last = xs.length - 1;
  const xL = xs[last];
  pushQuad(
    [xL, 0, halfT, 0, 0],
    [xL, 0, -halfT, 1, 0],
    [xL, hNeg[last], -halfT, 1, hNeg[last] / maxH],
    [xL, hPos[last], halfT, 0, hPos[last] / maxH]
  );

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Crea la BufferGeometry di un singolo muro centrato localmente lungo l'asse X
 * (da -length/2 a +length/2), Y da 0 all'altezza effettiva (piatta o sagomata sotto tetto),
 * Z da -thickness/2 a +thickness/2, sottraendo con CSG tutte le aperture agganciate al muro.
 */
export function buildWallGeometryWithCSG(
  wall: Wall,
  wallOpenings: Opening[],
  widthSegments = 1,
  roof?: RoofConfig,
  roofBounds?: RoofFootprintBounds
): THREE.BufferGeometry {
  const len = Math.max(0.05, wallLength(wall));
  // Leggero overlap agli estremi per giunzioni d'angolo pulite senza fessure
  const extendedLen = len + wall.thickness * 0.98;
  const segs = Math.max(1, Math.min(32, Math.round(widthSegments)));

  const hasSlopedRoof = Boolean(roof?.enabled && roofBounds);
  const baseGeo: THREE.BufferGeometry = hasSlopedRoof
    ? buildSlopedWallBaseGeometry(wall, extendedLen, segs, roof!, roofBounds!)
    : (() => {
        const g = new THREE.BoxGeometry(extendedLen, wall.height, wall.thickness, segs, 1, 1);
        g.translate(0, wall.height / 2, 0);
        return g;
      })();

  if (wallOpenings.length === 0) {
    return baseGeo;
  }

  const angle = wallAngleRad(wall);
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  const midWorldX = (wall.start.x + wall.end.x) / 2;
  const midWorldY = (wall.start.y + wall.end.y) / 2;

  try {
    let resultBrush = new Brush(baseGeo);
    resultBrush.updateMatrixWorld();

    for (const op of wallOpenings) {
      const clampedWidth = Math.min(op.width, Math.max(0.2, len - 0.08));
      const localX = (op.position - 0.5) * len;

      // In mansarda controlla l'altezza reale disponibile sui due bordi dell'apertura
      let availWallH = wall.height;
      if (hasSlopedRoof && roof && roofBounds) {
        const xA = midWorldX + (localX - clampedWidth / 2) * cosA;
        const yA = midWorldY + (localX - clampedWidth / 2) * sinA;
        const xB = midWorldX + (localX + clampedWidth / 2) * cosA;
        const yB = midWorldY + (localX + clampedWidth / 2) * sinA;
        availWallH = Math.min(
          getEffectiveWallHeightAt(wall, xA, yA, roof, roofBounds),
          getEffectiveWallHeightAt(wall, xB, yB, roof, roofBounds)
        );
      }

      if (availWallH < 0.35) continue;
      const clampedSill = Math.max(0, Math.min(op.sillHeight, availWallH - 0.25));
      const clampedHeight = Math.min(op.height, availWallH - clampedSill - 0.04);
      if (clampedWidth <= 0.05 || clampedHeight <= 0.05) continue;

      const cutDepth = wall.thickness + 0.16;
      const bottomExtend = clampedSill <= 0.005 ? 0.06 : 0;
      const bottomY = clampedSill - bottomExtend;

      if (op.type === 'arch') {
        const archRadius = Math.min(clampedWidth / 2, Math.max(0.05, clampedHeight - 0.05));
        const springY = clampedSill + Math.max(0.05, clampedHeight - archRadius);

        const shape = new THREE.Shape();
        shape.moveTo(-archRadius, bottomY);
        shape.lineTo(archRadius, bottomY);
        shape.lineTo(archRadius, springY);
        shape.absarc(0, springY, archRadius, 0, Math.PI, false);
        shape.closePath();

        const archGeo = new THREE.ExtrudeGeometry(shape, {
          depth: cutDepth,
          bevelEnabled: false,
          curveSegments: 24,
        });
        archGeo.translate(localX, 0, -cutDepth / 2);
        archGeo.computeVertexNormals();

        const archBrush = new Brush(archGeo);
        archBrush.updateMatrixWorld();
        resultBrush = evaluator.evaluate(resultBrush, archBrush, SUBTRACTION);
        resultBrush.updateMatrixWorld();
        archGeo.dispose();
      } else {
        const holeH = clampedHeight + bottomExtend;
        const holeGeo = new THREE.BoxGeometry(clampedWidth, holeH, cutDepth);
        holeGeo.translate(localX, bottomY + holeH / 2, 0);
        const holeBrush = new Brush(holeGeo);
        holeBrush.updateMatrixWorld();

        resultBrush = evaluator.evaluate(resultBrush, holeBrush, SUBTRACTION);
        resultBrush.updateMatrixWorld();
        holeGeo.dispose();
      }
    }

    const finalGeo = resultBrush.geometry.clone();
    finalGeo.computeVertexNormals();
    baseGeo.dispose();
    return finalGeo;
  } catch (err) {
    console.warn('Fallback geometria muro senza CSG:', err);
    return baseGeo;
  }
}
