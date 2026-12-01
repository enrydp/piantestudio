/**
 * Generatore 3D realistico del Tetto / Sottotetto Mansardato per PianteStudio:
 * - Supporta 2 falde (capanna), 1 falda (inclinato), 4 falde (padiglione) e tetto piano
 * - Giunzioni a spigolo vivo (miter verticale) su colmi e displuvi senza fessure
 * - Fori CSG reali per lucernari / finestre da tetto (tipo Velux) con telaio, imbotte e vetro inclinato
 * - Travi e travetti in legno a vista (naturale o sbiancato) sotto le falde, con salto automatico sui lucernari
 * - Modalità 3D: 'solid' (chiuso), 'translucent' (semitrasparente per arredare), 'hidden'
 */
import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { Brush, Evaluator, SUBTRACTION } from 'three-bvh-csg';
import type { Point2D, RoofConfig, RoofSkylight } from '../types/project';
import {
  getRoofOuterPbrTextures,
  getRoofInnerCeilingTextures,
} from '../utils/proceduralTextures';
import {
  getRoofSlopeInfoAt,
  type RoofFootprintBounds,
  type RoofSlopeFaceId,
} from '../utils/roof';

export type EffectiveRoofRenderMode = 'solid' | 'translucent' | 'hidden';

interface RoofMesh3DProps {
  roof: RoofConfig;
  bounds: RoofFootprintBounds;
  centerX: number;
  centerZ: number;
  mode: EffectiveRoofRenderMode;
}

interface SlopePolygonSpec {
  id: string;
  faceId: RoofSlopeFaceId;
  /** Poligono 2D in coordinate mondo metri (ordine antiorario in piano X-Z visto dall'alto, cioè orario in 2D screen X-Y) */
  polygon: Point2D[];
  /** Direzione orizzontale U (parallela alla gronda) per UV tegole */
  uDir: Point2D;
  /** Direzione lungo la falda V (discendente) per UV tegole */
  vDir: Point2D;
  /** Funzione altezza intradosso Y = h(x, y) */
  heightAt: (x: number, y: number) => number;
  /** Angolo di pendenza in radianti */
  pitchRad: number;
}

const roofCsgEvaluator = new Evaluator();
roofCsgEvaluator.useGroups = false;

/** Costruisce una matrice di orientamento 3D allineata a una falda del tetto */
function buildSkylightBasisMatrix(
  normalArr: [number, number, number],
  downSlope2D: Point2D
): THREE.Matrix4 {
  const up = new THREE.Vector3(normalArr[0], normalArr[1], normalArr[2]).normalize();
  // Proietta la direzione di discesa 2D (dx, 0, dy) sul piano tangente alla falda
  const downRaw = new THREE.Vector3(downSlope2D.x, 0, downSlope2D.y);
  const down = downRaw.clone().addScaledVector(up, -downRaw.dot(up));
  if (down.lengthSq() < 1e-6) {
    down.set(0, 0, 1);
  } else {
    down.normalize();
  }
  const right = new THREE.Vector3().crossVectors(up, down).normalize();
  // Ricalcola down = right x up per terna destrorsa ortonormale (X = right, Y = up, Z = down)
  down.crossVectors(right, up).normalize();
  return new THREE.Matrix4().makeBasis(right, up, down);
}

/**
 * Crea un prisma chiuso (manifold) estruso verticalmente sopra un poligono convesso 2D,
 * seguendo la quota heightAt(x, y) con spessore verticale [yOffsetBottom, yOffsetTop].
 */
function buildSlopePrismGeometry(
  spec: SlopePolygonSpec,
  yOffsetBottom: number,
  yOffsetTop: number,
  centerX: number,
  centerZ: number
): THREE.BufferGeometry {
  const poly = spec.polygon;
  const n = poly.length;
  const cosPitch = Math.max(0.35, Math.cos(spec.pitchRad));

  // Assicura orientamento coerente (area firmata > 0 in (x, y) => CCW guardando da +Y in Three.js dove Z = y)
  // Nota: in Three.js (X, Z) con +Y uscente: un triangolo (A, B, C) ha normale +Y se (B-A)x(C-A) ha componente Y > 0,
  // ovvero (bx-ax)*(cz-az) - (bz-az)*(cx-ax) < 0! Quindi in coordinate (x, z) deve avere area firmata NEGATIVA.
  let signedArea2 = 0;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    signedArea2 += a.x * b.y - b.x * a.y;
  }
  const pts = signedArea2 > 0 ? [...poly].reverse() : [...poly];

  const uvOf = (p: Point2D): [number, number] => {
    const u = (p.x - centerX) * spec.uDir.x + (p.y - centerZ) * spec.uDir.y;
    const vHoriz = (p.x - centerX) * spec.vDir.x + (p.y - centerZ) * spec.vDir.y;
    // Scala V per 1/cos(pitch) così le tegole non si stirano sulle falde ripide
    return [u, vHoriz / cosPitch];
  };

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

  const pTop = pts.map((p) => ({
    x: p.x - centerX,
    y: spec.heightAt(p.x, p.y) + yOffsetTop,
    z: p.y - centerZ,
    uv: uvOf(p),
  }));
  const pBot = pts.map((p) => ({
    x: p.x - centerX,
    y: spec.heightAt(p.x, p.y) + yOffsetBottom,
    z: p.y - centerZ,
    uv: uvOf(p),
  }));

  // Faccia superiore (+Y normale)
  for (let i = 1; i < n - 1; i++) {
    const a = pTop[0];
    const b = pTop[i];
    const c = pTop[i + 1];
    pushTri(a.x, a.y, a.z, a.uv[0], a.uv[1], b.x, b.y, b.z, b.uv[0], b.uv[1], c.x, c.y, c.z, c.uv[0], c.uv[1]);
  }

  // Faccia inferiore (-Y normale, ordine invertito)
  for (let i = 1; i < n - 1; i++) {
    const a = pBot[0];
    const b = pBot[i + 1];
    const c = pBot[i];
    pushTri(a.x, a.y, a.z, a.uv[0], a.uv[1], b.x, b.y, b.z, b.uv[0], b.uv[1], c.x, c.y, c.z, c.uv[0], c.uv[1]);
  }

  // Facce laterali (gronda / frontoni)
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const b0 = pBot[i];
    const b1 = pBot[j];
    const t1 = pTop[j];
    const t0 = pTop[i];
    const edgeLen = Math.hypot(b1.x - b0.x, b1.z - b0.z);
    const thick = Math.abs(yOffsetTop - yOffsetBottom);
    // Winding uscente (esterno al poligono)
    pushTri(b0.x, b0.y, b0.z, 0, 0, t0.x, t0.y, t0.z, 0, thick, t1.x, t1.y, t1.z, edgeLen, thick);
    pushTri(b0.x, b0.y, b0.z, 0, 0, t1.x, t1.y, t1.z, edgeLen, thick, b1.x, b1.y, b1.z, edgeLen, 0);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/** Sottrae i fori dei lucernari (Velux) da una geometria falda usando CSG */
function subtractSkylightsFromSlope(
  baseGeo: THREE.BufferGeometry,
  skylights: RoofSkylight[],
  roof: RoofConfig,
  bounds: RoofFootprintBounds,
  centerX: number,
  centerZ: number
): THREE.BufferGeometry {
  if (skylights.length === 0) return baseGeo;
  try {
    let resultBrush = new Brush(baseGeo);
    resultBrush.updateMatrixWorld();

    const cutHeight = Math.max(1.2, (roof.thickness || 0.24) * 5);

    for (const sk of skylights) {
      const info = getRoofSlopeInfoAt(sk.x, sk.y, roof, bounds);
      const mat = buildSkylightBasisMatrix(info.normal, info.downSlopeDir2D);
      const holeGeo = new THREE.BoxGeometry(
        Math.max(0.25, sk.width),
        cutHeight,
        Math.max(0.25, sk.height)
      );
      holeGeo.applyMatrix4(mat);
      holeGeo.translate(
        sk.x - centerX,
        info.height + (roof.thickness || 0.24) * 0.5,
        sk.y - centerZ
      );
      holeGeo.computeVertexNormals();

      const holeBrush = new Brush(holeGeo);
      holeBrush.updateMatrixWorld();
      resultBrush = roofCsgEvaluator.evaluate(resultBrush, holeBrush, SUBTRACTION);
      resultBrush.updateMatrixWorld();
      holeGeo.dispose();
    }

    const out = resultBrush.geometry.clone();
    out.computeVertexNormals();
    baseGeo.dispose();
    return out;
  } catch (err) {
    console.warn('Fallback falda tetto senza foro CSG lucernario:', err);
    return baseGeo;
  }
}

/** Calcola i poligoni planimetrici delle falde del tetto (con sporgenza gronda inclusa) */
function buildRoofSlopeSpecs(
  roof: RoofConfig,
  bounds: RoofFootprintBounds
): {
  slopes: SlopePolygonSpec[];
  ridges: Array<{ a: THREE.Vector3; b: THREE.Vector3 }>;
} {
  const ov = Math.max(0, roof.overhang ?? 0.45);
  const eave = Math.max(0, roof.eaveHeight);
  const eaveA = eave;
  const eaveB = Math.max(0, roof.eaveHeightSecond ?? roof.eaveHeight);
  const ridge = Math.max(eaveA, eaveB, roof.ridgeHeight);
  const dH = ridge - eaveA;
  const x0 = bounds.minX - ov;
  const x1 = bounds.maxX + ov;
  const y0 = bounds.minY - ov;
  const y1 = bounds.maxY + ov;

  const slopes: SlopePolygonSpec[] = [];
  const ridges: Array<{ a: THREE.Vector3; b: THREE.Vector3 }> = [];

  if (roof.type === 'flat' || (Math.abs(ridge - eaveA) < 0.01 && Math.abs(ridge - eaveB) < 0.01)) {
    slopes.push({
      id: 'flat',
      faceId: 'flat',
      polygon: [
        { x: x0, y: y0 },
        { x: x1, y: y0 },
        { x: x1, y: y1 },
        { x: x0, y: y1 },
      ],
      uDir: { x: 1, y: 0 },
      vDir: { x: 0, y: 1 },
      heightAt: () => ridge,
      pitchRad: 0,
    });
    return { slopes, ridges };
  }

  if (roof.type === 'gable') {
    const pos = Math.max(0.15, Math.min(0.85, roof.ridgePosition ?? 0.5));
    const dHA = Math.max(0, ridge - eaveA);
    const dHB = Math.max(0, ridge - eaveB);
    if (roof.ridgeDirection === 'x') {
      const ridgeY = bounds.minY + pos * bounds.height;
      const spanN = Math.max(0.2, ridgeY - bounds.minY);
      const spanS = Math.max(0.2, bounds.maxY - ridgeY);
      const slopeN = dHA / spanN;
      const slopeS = dHB / spanS;

      slopes.push(
        {
          id: 'north',
          faceId: 'north',
          polygon: [
            { x: x0, y: y0 },
            { x: x1, y: y0 },
            { x: x1, y: ridgeY },
            { x: x0, y: ridgeY },
          ],
          uDir: { x: 1, y: 0 },
          vDir: { x: 0, y: -1 },
          heightAt: (_x, y) => ridge - (ridgeY - y) * slopeN,
          pitchRad: Math.atan(slopeN),
        },
        {
          id: 'south',
          faceId: 'south',
          polygon: [
            { x: x0, y: ridgeY },
            { x: x1, y: ridgeY },
            { x: x1, y: y1 },
            { x: x0, y: y1 },
          ],
          uDir: { x: 1, y: 0 },
          vDir: { x: 0, y: 1 },
          heightAt: (_x, y) => ridge - (y - ridgeY) * slopeS,
          pitchRad: Math.atan(slopeS),
        }
      );
      ridges.push({
        a: new THREE.Vector3(x0, ridge, ridgeY),
        b: new THREE.Vector3(x1, ridge, ridgeY),
      });
    } else {
      const ridgeX = bounds.minX + pos * bounds.width;
      const spanW = Math.max(0.2, ridgeX - bounds.minX);
      const spanE = Math.max(0.2, bounds.maxX - ridgeX);
      const slopeW = dHA / spanW;
      const slopeE = dHB / spanE;

      slopes.push(
        {
          id: 'west',
          faceId: 'west',
          polygon: [
            { x: x0, y: y0 },
            { x: ridgeX, y: y0 },
            { x: ridgeX, y: y1 },
            { x: x0, y: y1 },
          ],
          uDir: { x: 0, y: 1 },
          vDir: { x: -1, y: 0 },
          heightAt: (x) => ridge - (ridgeX - x) * slopeW,
          pitchRad: Math.atan(slopeW),
        },
        {
          id: 'east',
          faceId: 'east',
          polygon: [
            { x: ridgeX, y: y0 },
            { x: x1, y: y0 },
            { x: x1, y: y1 },
            { x: ridgeX, y: y1 },
          ],
          uDir: { x: 0, y: 1 },
          vDir: { x: 1, y: 0 },
          heightAt: (x) => ridge - (x - ridgeX) * slopeE,
          pitchRad: Math.atan(slopeE),
        }
      );
      ridges.push({
        a: new THREE.Vector3(ridgeX, ridge, y0),
        b: new THREE.Vector3(ridgeX, ridge, y1),
      });
    }
    return { slopes, ridges };
  }

  if (roof.type === 'shed') {
    const side = roof.shedHighSide ?? 'north';
    if (side === 'north' || side === 'south') {
      const slope = dH / Math.max(0.2, bounds.height);
      const isNorth = side === 'north';
      slopes.push({
        id: isNorth ? 'south' : 'north',
        faceId: isNorth ? 'south' : 'north',
        polygon: [
          { x: x0, y: y0 },
          { x: x1, y: y0 },
          { x: x1, y: y1 },
          { x: x0, y: y1 },
        ],
        uDir: { x: 1, y: 0 },
        vDir: { x: 0, y: isNorth ? 1 : -1 },
        heightAt: (_x, y) =>
          isNorth ? ridge - (y - bounds.minY) * slope : ridge - (bounds.maxY - y) * slope,
        pitchRad: Math.atan(slope),
      });
    } else {
      const slope = dH / Math.max(0.2, bounds.width);
      const isWest = side === 'west';
      slopes.push({
        id: isWest ? 'east' : 'west',
        faceId: isWest ? 'east' : 'west',
        polygon: [
          { x: x0, y: y0 },
          { x: x1, y: y0 },
          { x: x1, y: y1 },
          { x: x0, y: y1 },
        ],
        uDir: { x: 0, y: 1 },
        vDir: { x: isWest ? 1 : -1, y: 0 },
        heightAt: (x) =>
          isWest ? ridge - (x - bounds.minX) * slope : ridge - (bounds.maxX - x) * slope,
        pitchRad: Math.atan(slope),
      });
    }
    return { slopes, ridges };
  }

  // Tetto a 4 falde (padiglione / hip)
  const halfSpan = Math.max(0.2, Math.min(bounds.width, bounds.height) / 2);
  const slope = dH / halfSpan;
  const pitchRad = Math.atan(slope);
  const eaveOutH = eave - ov * slope;

  if (bounds.width >= bounds.height) {
    const rxA = bounds.minX + halfSpan;
    const rxB = bounds.maxX - halfSpan;
    const ry = bounds.centerY;
    const pRA = { x: rxA, y: ry };
    const pRB = { x: rxB, y: ry };

    slopes.push(
      {
        id: 'north',
        faceId: 'north',
        polygon: [
          { x: x0, y: y0 },
          { x: x1, y: y0 },
          pRB,
          pRA,
        ],
        uDir: { x: 1, y: 0 },
        vDir: { x: 0, y: -1 },
        heightAt: (_x, y) => eave + (y - bounds.minY) * slope,
        pitchRad,
      },
      {
        id: 'south',
        faceId: 'south',
        polygon: [
          pRA,
          pRB,
          { x: x1, y: y1 },
          { x: x0, y: y1 },
        ],
        uDir: { x: 1, y: 0 },
        vDir: { x: 0, y: 1 },
        heightAt: (_x, y) => eave + (bounds.maxY - y) * slope,
        pitchRad,
      },
      {
        id: 'west',
        faceId: 'west',
        polygon: [
          { x: x0, y: y0 },
          pRA,
          { x: x0, y: y1 },
        ],
        uDir: { x: 0, y: 1 },
        vDir: { x: -1, y: 0 },
        heightAt: (x) => eave + (x - bounds.minX) * slope,
        pitchRad,
      },
      {
        id: 'east',
        faceId: 'east',
        polygon: [
          { x: x1, y: y0 },
          { x: x1, y: y1 },
          pRB,
        ],
        uDir: { x: 0, y: 1 },
        vDir: { x: 1, y: 0 },
        heightAt: (x) => eave + (bounds.maxX - x) * slope,
        pitchRad,
      }
    );

    if (rxB - rxA > 0.04) {
      ridges.push({
        a: new THREE.Vector3(rxA, ridge, ry),
        b: new THREE.Vector3(rxB, ridge, ry),
      });
    }
    ridges.push(
      { a: new THREE.Vector3(x0, eaveOutH, y0), b: new THREE.Vector3(rxA, ridge, ry) },
      { a: new THREE.Vector3(x0, eaveOutH, y1), b: new THREE.Vector3(rxA, ridge, ry) },
      { a: new THREE.Vector3(x1, eaveOutH, y0), b: new THREE.Vector3(rxB, ridge, ry) },
      { a: new THREE.Vector3(x1, eaveOutH, y1), b: new THREE.Vector3(rxB, ridge, ry) }
    );
  } else {
    const ryA = bounds.minY + halfSpan;
    const ryB = bounds.maxY - halfSpan;
    const rx = bounds.centerX;
    const pRA = { x: rx, y: ryA };
    const pRB = { x: rx, y: ryB };

    slopes.push(
      {
        id: 'west',
        faceId: 'west',
        polygon: [
          { x: x0, y: y0 },
          pRA,
          pRB,
          { x: x0, y: y1 },
        ],
        uDir: { x: 0, y: 1 },
        vDir: { x: -1, y: 0 },
        heightAt: (x) => eave + (x - bounds.minX) * slope,
        pitchRad,
      },
      {
        id: 'east',
        faceId: 'east',
        polygon: [
          pRA,
          { x: x1, y: y0 },
          { x: x1, y: y1 },
          pRB,
        ],
        uDir: { x: 0, y: 1 },
        vDir: { x: 1, y: 0 },
        heightAt: (x) => eave + (bounds.maxX - x) * slope,
        pitchRad,
      },
      {
        id: 'north',
        faceId: 'north',
        polygon: [
          { x: x0, y: y0 },
          { x: x1, y: y0 },
          pRA,
        ],
        uDir: { x: 1, y: 0 },
        vDir: { x: 0, y: -1 },
        heightAt: (_x, y) => eave + (y - bounds.minY) * slope,
        pitchRad,
      },
      {
        id: 'south',
        faceId: 'south',
        polygon: [
          pRB,
          { x: x1, y: y1 },
          { x: x0, y: y1 },
        ],
        uDir: { x: 1, y: 0 },
        vDir: { x: 0, y: 1 },
        heightAt: (_x, y) => eave + (bounds.maxY - y) * slope,
        pitchRad,
      }
    );

    if (ryB - ryA > 0.04) {
      ridges.push({
        a: new THREE.Vector3(rx, ridge, ryA),
        b: new THREE.Vector3(rx, ridge, ryB),
      });
    }
    ridges.push(
      { a: new THREE.Vector3(x0, eaveOutH, y0), b: new THREE.Vector3(rx, ridge, ryA) },
      { a: new THREE.Vector3(x1, eaveOutH, y0), b: new THREE.Vector3(rx, ridge, ryA) },
      { a: new THREE.Vector3(x0, eaveOutH, y1), b: new THREE.Vector3(rx, ridge, ryB) },
      { a: new THREE.Vector3(x1, eaveOutH, y1), b: new THREE.Vector3(rx, ridge, ryB) }
    );
  }

  return { slopes, ridges };
}

/** Singolo segmento 3D (trave o colmo) posizionato tra due punti 3D */
const BeamSegment3D: React.FC<{
  a: THREE.Vector3;
  b: THREE.Vector3;
  width: number;
  height: number;
  color: string;
  transparent?: boolean;
  opacity?: number;
  roughness?: number;
}> = ({ a, b, width, height, color, transparent = false, opacity = 1, roughness = 0.72 }) => {
  const { mid, quat, len } = useMemo(() => {
    const dir = new THREE.Vector3().subVectors(b, a);
    const length = dir.length();
    const midpoint = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    const q = new THREE.Quaternion();
    if (length > 1e-4) {
      q.setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir.normalize());
    }
    return { mid: midpoint, quat: q, len: length };
  }, [a, b]);

  if (len < 0.05) return null;

  return (
    <mesh position={mid} quaternion={quat} castShadow={!transparent} receiveShadow={!transparent}>
      <boxGeometry args={[len, height, width]} />
      <meshStandardMaterial
        color={color}
        roughness={roughness}
        metalness={0.05}
        transparent={transparent}
        opacity={opacity}
        depthWrite={!transparent}
      />
    </mesh>
  );
};

/** Infisso 3D completo per finestra da tetto (lucernario tipo Velux) allineato alla falda */
const Skylight3D: React.FC<{
  skylight: RoofSkylight;
  roof: RoofConfig;
  bounds: RoofFootprintBounds;
  centerX: number;
  centerZ: number;
  translucent: boolean;
}> = ({ skylight, roof, bounds, centerX, centerZ, translucent }) => {
  const { pos, quat } = useMemo(() => {
    const info = getRoofSlopeInfoAt(skylight.x, skylight.y, roof, bounds);
    const basis = buildSkylightBasisMatrix(info.normal, info.downSlopeDir2D);
    const q = new THREE.Quaternion().setFromRotationMatrix(basis);
    const thick = roof.thickness || 0.24;
    const p = new THREE.Vector3(
      skylight.x - centerX,
      info.height + thick * 0.52,
      skylight.y - centerZ
    );
    return { pos: p, quat: q };
  }, [skylight, roof, bounds, centerX, centerZ]);

  const w = Math.max(0.3, skylight.width);
  const h = Math.max(0.3, skylight.height);
  const thick = Math.max(0.14, roof.thickness || 0.24);
  const frameT = 0.055;
  const outerColor = skylight.color || '#334155';
  const innerWood = roof.innerFinish === 'wood_beams' ? '#c59969' : '#f1f5f9';

  return (
    <group position={pos} quaternion={quat} name={`Lucernario_${skylight.id}`}>
      {/* Cornice esterna perimetrale (scossalina in alluminio) */}
      <mesh position={[0, thick * 0.48, -h / 2 - frameT * 0.35]} castShadow={!translucent}>
        <boxGeometry args={[w + frameT * 2.2, 0.055, frameT * 1.4]} />
        <meshStandardMaterial color={outerColor} roughness={0.45} metalness={0.35} transparent={translucent} opacity={translucent ? 0.45 : 1} />
      </mesh>
      <mesh position={[0, thick * 0.48, h / 2 + frameT * 0.35]} castShadow={!translucent}>
        <boxGeometry args={[w + frameT * 2.2, 0.055, frameT * 1.4]} />
        <meshStandardMaterial color={outerColor} roughness={0.45} metalness={0.35} transparent={translucent} opacity={translucent ? 0.45 : 1} />
      </mesh>
      <mesh position={[-w / 2 - frameT * 0.35, thick * 0.48, 0]} castShadow={!translucent}>
        <boxGeometry args={[frameT * 1.4, 0.055, h]} />
        <meshStandardMaterial color={outerColor} roughness={0.45} metalness={0.35} transparent={translucent} opacity={translucent ? 0.45 : 1} />
      </mesh>
      <mesh position={[w / 2 + frameT * 0.35, thick * 0.48, 0]} castShadow={!translucent}>
        <boxGeometry args={[frameT * 1.4, 0.055, h]} />
        <meshStandardMaterial color={outerColor} roughness={0.45} metalness={0.35} transparent={translucent} opacity={translucent ? 0.45 : 1} />
      </mesh>

      {/* Imbotte interno (telaio che attraversa lo spessore del tetto) */}
      <mesh position={[0, 0, -h / 2 + frameT * 0.4]}>
        <boxGeometry args={[w, thick + 0.02, frameT * 0.8]} />
        <meshStandardMaterial color={innerWood} roughness={0.65} transparent={translucent} opacity={translucent ? 0.4 : 1} />
      </mesh>
      <mesh position={[0, 0, h / 2 - frameT * 0.4]}>
        <boxGeometry args={[w, thick + 0.02, frameT * 0.8]} />
        <meshStandardMaterial color={innerWood} roughness={0.65} transparent={translucent} opacity={translucent ? 0.4 : 1} />
      </mesh>
      <mesh position={[-w / 2 + frameT * 0.4, 0, 0]}>
        <boxGeometry args={[frameT * 0.8, thick + 0.02, h - frameT * 1.5]} />
        <meshStandardMaterial color={innerWood} roughness={0.65} transparent={translucent} opacity={translucent ? 0.4 : 1} />
      </mesh>
      <mesh position={[w / 2 - frameT * 0.4, 0, 0]}>
        <boxGeometry args={[frameT * 0.8, thick + 0.02, h - frameT * 1.5]} />
        <meshStandardMaterial color={innerWood} roughness={0.65} transparent={translucent} opacity={translucent ? 0.4 : 1} />
      </mesh>

      {/* Barra maniglia/aerazione superiore tipica Velux */}
      <mesh position={[0, -thick * 0.12, -h / 2 + frameT * 1.15]}>
        <boxGeometry args={[w * 0.62, 0.022, 0.028]} />
        <meshStandardMaterial color="#cbd5e1" roughness={0.3} metalness={0.7} />
      </mesh>

      {/* Vetro isolante stratificato traslucido */}
      <mesh position={[0, thick * 0.25, 0]}>
        <boxGeometry args={[Math.max(0.15, w - frameT * 1.6), 0.018, Math.max(0.15, h - frameT * 1.6)]} />
        <meshStandardMaterial
          color="#bae6fd"
          transparent
          opacity={translucent ? 0.2 : 0.34}
          roughness={0.08}
          metalness={0.18}
          envMapIntensity={1.6}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
};

export const RoofMesh3D: React.FC<RoofMesh3DProps> = React.memo(
  ({ roof, bounds, centerX, centerZ, mode }) => {
    const outerMaps = useMemo(
      () => getRoofOuterPbrTextures(roof.outerMaterial),
      [roof.outerMaterial]
    );
    const innerMaps = useMemo(
      () => getRoofInnerCeilingTextures(roof.innerFinish),
      [roof.innerFinish]
    );

    useEffect(() => {
      return () => {
        outerMaps.map.dispose();
        outerMaps.bumpMap.dispose();
      };
    }, [outerMaps]);

    useEffect(() => {
      return () => {
        innerMaps?.map.dispose();
        innerMaps?.bumpMap.dispose();
      };
    }, [innerMaps]);

    const { slopeMeshes, ridgeLines, rafters } = useMemo(() => {
      if (!roof.enabled || mode === 'hidden') {
        return {
          slopeMeshes: [] as Array<{ id: string; outerGeo: THREE.BufferGeometry; innerGeo: THREE.BufferGeometry }>,
          ridgeLines: [] as Array<{ a: THREE.Vector3; b: THREE.Vector3 }>,
          rafters: [] as Array<{ a: THREE.Vector3; b: THREE.Vector3 }>,
        };
      }

      const { slopes, ridges } = buildRoofSlopeSpecs(roof, bounds);
      const thick = Math.max(0.12, roof.thickness || 0.24);
      const skylights = roof.skylights ?? [];

      const meshes = slopes.map((spec) => {
        const cosP = Math.max(0.35, Math.cos(spec.pitchRad));
        const totalVertH = thick / cosP;
        const innerVertH = Math.min(totalVertH * 0.22, 0.04 / cosP);

        const matchingSkylights = skylights.filter((sk) => {
          const info = getRoofSlopeInfoAt(sk.x, sk.y, roof, bounds);
          return info.faceId === spec.faceId || roof.type === 'shed' || roof.type === 'flat';
        });

        const rawOuter = buildSlopePrismGeometry(spec, innerVertH * 0.9, totalVertH, centerX, centerZ);
        const rawInner = buildSlopePrismGeometry(spec, 0, innerVertH, centerX, centerZ);

        const outerGeo = subtractSkylightsFromSlope(
          rawOuter,
          matchingSkylights,
          roof,
          bounds,
          centerX,
          centerZ
        );
        const innerGeo = subtractSkylightsFromSlope(
          rawInner,
          matchingSkylights,
          roof,
          bounds,
          centerX,
          centerZ
        );

        return { id: spec.id, outerGeo, innerGeo };
      });

      const centeredRidges = ridges.map((r) => ({
        a: new THREE.Vector3(r.a.x - centerX, r.a.y, r.a.z - centerZ),
        b: new THREE.Vector3(r.b.x - centerX, r.b.y, r.b.z - centerZ),
      }));

      // Calcola travetti in legno a vista lungo le falde (per gable e shed)
      const beamList: Array<{ a: THREE.Vector3; b: THREE.Vector3 }> = [];
      const hasBeams =
        (roof.innerFinish === 'wood_beams' || roof.innerFinish === 'wood_white') &&
        roof.type !== 'flat';

      if (hasBeams) {
        const spacing = 0.85;
        const hitsSkylight = (x0: number, y0: number, x1: number, y1: number) => {
          for (const sk of skylights) {
            const minX = Math.min(x0, x1) - 0.1;
            const maxX = Math.max(x0, x1) + 0.1;
            const minY = Math.min(y0, y1) - 0.1;
            const maxY = Math.max(y0, y1) + 0.1;
            if (
              sk.x + sk.width / 2 >= minX &&
              sk.x - sk.width / 2 <= maxX &&
              sk.y + sk.height / 2 >= minY &&
              sk.y - sk.height / 2 <= maxY
            ) {
              return true;
            }
          }
          return false;
        };

        const addRafter = (ax: number, ay: number, bx: number, by: number) => {
          if (hitsSkylight(ax, ay, bx, by)) return;
          const ha = getRoofSlopeInfoAt(ax, ay, roof, bounds).height - 0.055;
          const hb = getRoofSlopeInfoAt(bx, by, roof, bounds).height - 0.055;
          beamList.push({
            a: new THREE.Vector3(ax - centerX, ha, ay - centerZ),
            b: new THREE.Vector3(bx - centerX, hb, by - centerZ),
          });
        };

        if (roof.type === 'gable') {
          const pos = Math.max(0.15, Math.min(0.85, roof.ridgePosition ?? 0.5));
          if (roof.ridgeDirection === 'x') {
            const ridgeY = bounds.minY + pos * bounds.height;
            const count = Math.max(2, Math.floor(bounds.width / spacing));
            for (let i = 1; i < count; i++) {
              const x = bounds.minX + (i / count) * bounds.width;
              addRafter(x, bounds.minY + 0.05, x, ridgeY);
              addRafter(x, ridgeY, x, bounds.maxY - 0.05);
            }
          } else {
            const ridgeX = bounds.minX + pos * bounds.width;
            const count = Math.max(2, Math.floor(bounds.height / spacing));
            for (let i = 1; i < count; i++) {
              const y = bounds.minY + (i / count) * bounds.height;
              addRafter(bounds.minX + 0.05, y, ridgeX, y);
              addRafter(ridgeX, y, bounds.maxX - 0.05, y);
            }
          }
        } else if (roof.type === 'shed') {
          const side = roof.shedHighSide ?? 'north';
          if (side === 'north' || side === 'south') {
            const count = Math.max(2, Math.floor(bounds.width / spacing));
            for (let i = 1; i < count; i++) {
              const x = bounds.minX + (i / count) * bounds.width;
              addRafter(x, bounds.minY + 0.05, x, bounds.maxY - 0.05);
            }
          } else {
            const count = Math.max(2, Math.floor(bounds.height / spacing));
            for (let i = 1; i < count; i++) {
              const y = bounds.minY + (i / count) * bounds.height;
              addRafter(bounds.minX + 0.05, y, bounds.maxX - 0.05, y);
            }
          }
        }
      }

      return { slopeMeshes: meshes, ridgeLines: centeredRidges, rafters: beamList };
    }, [roof, bounds, centerX, centerZ, mode]);

    useEffect(() => {
      return () => {
        for (const sm of slopeMeshes) {
          sm.outerGeo.dispose();
          sm.innerGeo.dispose();
        }
      };
    }, [slopeMeshes]);

    if (!roof.enabled || mode === 'hidden' || slopeMeshes.length === 0) {
      return null;
    }

    const translucent = mode === 'translucent';
    const outerRoughness =
      roof.outerMaterial === 'metal'
        ? 0.36
        : roof.outerMaterial === 'slate'
          ? 0.72
          : 0.84;
    const outerMetalness = roof.outerMaterial === 'metal' ? 0.52 : 0.04;
    const ridgeCapColor =
      roof.outerMaterial === 'terracotta'
        ? '#8f442c'
        : roof.outerMaterial === 'slate'
          ? '#2f3640'
          : roof.outerMaterial === 'metal'
            ? '#3e4650'
            : '#725138';
    const beamColor = roof.innerFinish === 'wood_white' ? '#dcd5ca' : '#7b5233';
    const thick = Math.max(0.12, roof.thickness || 0.24);
    const showBeams =
      (roof.innerFinish === 'wood_beams' || roof.innerFinish === 'wood_white') &&
      roof.type !== 'flat';

    return (
      <group name="Tetto_Sottotetto">
        {/* Falde del tetto: manto esterno + intradosso interno */}
        {slopeMeshes.map((sm) => (
          <React.Fragment key={sm.id}>
            <mesh
              geometry={sm.outerGeo}
              castShadow={!translucent}
              receiveShadow={!translucent}
            >
              <meshStandardMaterial
                map={outerMaps.map}
                bumpMap={outerMaps.bumpMap}
                bumpScale={roof.outerMaterial === 'terracotta' ? 0.035 : 0.018}
                roughness={outerRoughness}
                metalness={outerMetalness}
                transparent={translucent}
                opacity={translucent ? 0.24 : 1}
                depthWrite={!translucent}
              />
            </mesh>
            <mesh geometry={sm.innerGeo} receiveShadow={!translucent}>
              <meshStandardMaterial
                color={roof.innerFinish === 'plaster' ? '#f8fafc' : '#ffffff'}
                map={innerMaps?.map ?? null}
                bumpMap={innerMaps?.bumpMap ?? null}
                bumpScale={innerMaps ? 0.012 : 0}
                roughness={roof.innerFinish === 'plaster' ? 0.92 : 0.72}
                metalness={0.02}
                transparent={translucent}
                opacity={translucent ? 0.16 : 1}
                depthWrite={!translucent}
              />
            </mesh>
          </React.Fragment>
        ))}

        {/* Colmi e displuvi esterni (coppi di colmo / scossaline) */}
        {ridgeLines.map((rl, idx) => (
          <BeamSegment3D
            key={`ridge_cap_${idx}`}
            a={new THREE.Vector3(rl.a.x, rl.a.y + thick + 0.05, rl.a.z)}
            b={new THREE.Vector3(rl.b.x, rl.b.y + thick + 0.05, rl.b.z)}
            width={0.22}
            height={0.1}
            color={ridgeCapColor}
            transparent={translucent}
            opacity={translucent ? 0.35 : 1}
            roughness={0.78}
          />
        ))}

        {/* Trave di colmo e travetti interni in legno a vista */}
        {showBeams &&
          ridgeLines.map((rl, idx) => (
            <BeamSegment3D
              key={`ridge_beam_${idx}`}
              a={new THREE.Vector3(rl.a.x, rl.a.y - 0.11, rl.a.z)}
              b={new THREE.Vector3(rl.b.x, rl.b.y - 0.11, rl.b.z)}
              width={0.18}
              height={0.22}
              color={beamColor}
              transparent={translucent}
              opacity={translucent ? 0.28 : 1}
            />
          ))}
        {showBeams &&
          rafters.map((rf, idx) => (
            <BeamSegment3D
              key={`rafter_${idx}`}
              a={rf.a}
              b={rf.b}
              width={0.085}
              height={0.12}
              color={beamColor}
              transparent={translucent}
              opacity={translucent ? 0.22 : 1}
            />
          ))}

        {/* Finestre da tetto (Lucernari / Velux) */}
        {(roof.skylights ?? []).map((sk) => (
          <Skylight3D
            key={sk.id}
            skylight={sk}
            roof={roof}
            bounds={bounds}
            centerX={centerX}
            centerZ={centerZ}
            translucent={translucent}
          />
        ))}
      </group>
    );
  }
);

RoofMesh3D.displayName = 'RoofMesh3D';
