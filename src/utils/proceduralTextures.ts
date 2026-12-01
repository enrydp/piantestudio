/**
 * Generatore procedurale PBR ad alta definizione per PianteStudio 3D e 2D (100% offline):
 * - Pavimenti (Parquet, Piastrelle Grès, Marmo, Cotto, Microcemento, Prato):
 *   genera map (diffuse), bumpMap e roughnessMap rispettando misure reali in cm e tipo di posa
 *   (dritta, sfalsata 50%, sfalsata 1/3, diagonale 45°, spina italiana 90°, spina ungherese chevron)
 * - Pareti intonacate: micro-grana stucco (bumpMap + roughnessMap) per riflessi realistici alla luce radente
 * - Materiali mobili: Legno venato, Tessuto tramato, Pelle martellata e Marmo venato
 */
import * as THREE from 'three';
import type {
  FloorLayingPattern,
  FloorTextureType,
  FurnitureMaterial,
  RoofInnerFinish,
  RoofOuterMaterial,
  RoomFinish,
} from '../types/project';

export const DEFAULT_FLOOR_COLORS: Record<FloorTextureType, string> = {
  parquet: '#b58352',
  piastrelle: '#dcd3c6',
  marmo: '#f0eee9',
  cotto: '#b96e4f',
  cemento: '#b4b8be',
  prato: '#5b9446',
};

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export interface MetricFloorPbrSet extends PbrTextureSet {
  tileWorldW: number;
  tileWorldH: number;
  rotationRad: number;
}

export interface Floor2DPatternSpec {
  canvas: HTMLCanvasElement;
  tileWorldW: number;
  tileWorldH: number;
  rotationRad: number;
}

export interface SurfacePbrSet {
  map?: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap?: THREE.CanvasTexture;
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function parseHexColor(hex: string, fallback: string): [number, number, number] {
  const clean = (hex || fallback).replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) {
    return parseHexColor(fallback, '#cccccc');
  }
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function rgbCss(r: number, g: number, b: number, a = 1): string {
  const cr = clampByte(r);
  const cg = clampByte(g);
  const cb = clampByte(b);
  return a < 1 ? `rgba(${cr}, ${cg}, ${cb}, ${a})` : `rgb(${cr}, ${cg}, ${cb})`;
}

function shiftRgb([r, g, b]: [number, number, number], delta: number): string {
  return rgbCss(r + delta, g + delta, b + delta);
}

/** PRNG deterministico veloce per evitare tremolii tra render */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface FloorCanvasTriplet {
  diffuse: HTMLCanvasElement;
  bump: HTMLCanvasElement;
  roughness: HTMLCanvasElement;
  tileWorldW: number;
  tileWorldH: number;
  baseRotationRad: number;
}

/** Riempie lo sfondo (fughe) in base al tipo di pavimento */
function fillGroutBackground(
  ctx: CanvasRenderingContext2D,
  bCtx: CanvasRenderingContext2D,
  rCtx: CanvasRenderingContext2D,
  size: number,
  type: FloorTextureType,
  base: [number, number, number],
  lum: number
) {
  if (type === 'parquet') {
    ctx.fillStyle =
      lum > 75
        ? rgbCss(base[0] * 0.34, base[1] * 0.29, base[2] * 0.24)
        : 'rgb(22, 22, 22)';
    bCtx.fillStyle = 'rgb(52,52,52)';
    rCtx.fillStyle = 'rgb(225,225,225)';
  } else if (type === 'marmo') {
    ctx.fillStyle = lum > 110 ? shiftRgb(base, -26) : shiftRgb(base, 28);
    bCtx.fillStyle = 'rgb(95,95,95)';
    rCtx.fillStyle = 'rgb(205,205,205)';
  } else if (type === 'cotto') {
    ctx.fillStyle = rgbCss(base[0] * 0.72 + 48, base[1] * 0.72 + 44, base[2] * 0.72 + 38);
    bCtx.fillStyle = 'rgb(42,42,42)';
    rCtx.fillStyle = 'rgb(244,244,244)';
  } else if (type === 'cemento') {
    ctx.fillStyle = shiftRgb(base, -26);
    bCtx.fillStyle = 'rgb(110,110,110)';
    rCtx.fillStyle = 'rgb(200,200,200)';
  } else {
    // piastrelle
    ctx.fillStyle = lum > 110 ? shiftRgb(base, -42) : shiftRgb(base, 38);
    bCtx.fillStyle = 'rgb(50,50,50)';
    rCtx.fillStyle = 'rgb(240,240,240)';
  }

  ctx.fillRect(0, 0, size, size);
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillRect(0, 0, size, size);
}

/**
 * Dipinge il corpo di un singolo elemento (listone o piastrella) in coordinate locali (0, 0, w, h)
 * assumendo che la venatura longitudinale corra lungo l'asse X (larghezza w).
 */
function paintElementTexture(
  ctx: CanvasRenderingContext2D,
  bCtx: CanvasRenderingContext2D,
  rCtx: CanvasRenderingContext2D,
  type: FloorTextureType,
  base: [number, number, number],
  lum: number,
  rand: () => number,
  w: number,
  h: number
) {
  if (type === 'parquet') {
    const toneShift = (rand() - 0.5) * 28;
    const warmShift = (rand() - 0.5) * 10;
    const pr = base[0] + toneShift + warmShift;
    const pg = base[1] + toneShift + warmShift * 0.4;
    const pb = base[2] + toneShift - warmShift * 0.5;

    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, rgbCss(pr + 5, pg + 4, pb + 2));
    grad.addColorStop(0.5, rgbCss(pr, pg, pb));
    grad.addColorStop(1, rgbCss(pr - 7, pg - 6, pb - 4));
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    const rVal = clampByte(102 + rand() * 34);
    rCtx.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
    rCtx.fillRect(0, 0, w, h);

    bCtx.fillStyle = 'rgb(218,218,218)';
    bCtx.fillRect(0, 0, w, h);

    // Venature longitudinali legno
    const grainLines = Math.max(8, Math.min(20, Math.round(h / 7)));
    for (let g = 0; g < grainLines; g++) {
      const gy = ((g + 0.3 + rand() * 0.4) * h) / grainLines;
      const dark = rand() > 0.35;
      const alpha = 0.06 + rand() * 0.14;
      ctx.strokeStyle = dark
        ? rgbCss(pr * 0.42, pg * 0.37, pb * 0.32, alpha)
        : rgbCss(pr + 40, pg + 34, pb + 24, alpha * 0.7);
      ctx.lineWidth = 0.8 + rand() * 1.6;
      const wave1 = (rand() - 0.5) * Math.min(9, h * 0.12);
      const wave2 = (rand() - 0.5) * Math.min(9, h * 0.12);

      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.bezierCurveTo(w * 0.33, gy + wave1, w * 0.66, gy + wave2, w, gy);
      ctx.stroke();

      if (g % 2 === 0) {
        bCtx.strokeStyle = dark ? 'rgba(170,170,170,0.34)' : 'rgba(235,235,235,0.26)';
        bCtx.lineWidth = 1.0;
        bCtx.beginPath();
        bCtx.moveTo(0, gy);
        bCtx.bezierCurveTo(w * 0.33, gy + wave1, w * 0.66, gy + wave2, w, gy);
        bCtx.stroke();

        rCtx.strokeStyle = dark ? 'rgba(155,155,155,0.26)' : 'rgba(86,86,86,0.22)';
        rCtx.lineWidth = 1.3;
        rCtx.beginPath();
        rCtx.moveTo(0, gy);
        rCtx.bezierCurveTo(w * 0.33, gy + wave1, w * 0.66, gy + wave2, w, gy);
        rCtx.stroke();
      }
    }

    // Nodo legno occasionale
    if (rand() > 0.68 && w > 80 && h > 28) {
      const kx = w * (0.2 + rand() * 0.6);
      const ky = h * (0.25 + rand() * 0.5);
      const krx = Math.min(18, w * 0.06) + rand() * 8;
      const kry = Math.min(8, h * 0.15) + rand() * 3;
      ctx.save();
      ctx.translate(kx, ky);
      ctx.scale(1, kry / krx);
      const kGrad = ctx.createRadialGradient(0, 0, 1, 0, 0, krx);
      kGrad.addColorStop(0, rgbCss(pr * 0.35, pg * 0.28, pb * 0.22, 0.52));
      kGrad.addColorStop(0.65, rgbCss(pr * 0.55, pg * 0.48, pb * 0.4, 0.24));
      kGrad.addColorStop(1, rgbCss(pr, pg, pb, 0));
      ctx.fillStyle = kGrad;
      ctx.beginPath();
      ctx.arc(0, 0, krx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Highlight bisello
    ctx.strokeStyle = 'rgba(255,255,255,0.1)';
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, 0.5, w - 1, h - 1);
    return;
  }

  if (type === 'marmo') {
    const delta = (rand() - 0.5) * 10;
    const mr = base[0] + delta;
    const mg = base[1] + delta;
    const mb = base[2] + delta;

    ctx.fillStyle = rgbCss(mr, mg, mb);
    ctx.fillRect(0, 0, w, h);
    bCtx.fillStyle = 'rgb(236,236,236)';
    bCtx.fillRect(0, 0, w, h);
    // Marmo lucido-levigato (roughness ~0.16..0.24)
    const rv = clampByte(42 + rand() * 20);
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(0, 0, w, h);

    // Nuvolature minerali morbide
    for (let i = 0; i < 8; i++) {
      const sx = rand() * w;
      const sy = rand() * h;
      const rad = Math.max(20, Math.min(w, h) * (0.22 + rand() * 0.35));
      const lighter = rand() > 0.5;
      const grad = ctx.createRadialGradient(sx, sy, 2, sx, sy, rad);
      grad.addColorStop(
        0,
        lighter
          ? rgbCss(mr + 14, mg + 14, mb + 12, 0.14)
          : rgbCss(mr - 20, mg - 18, mb - 16, 0.13)
      );
      grad.addColorStop(1, rgbCss(mr, mg, mb, 0));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(sx, sy, rad, 0, Math.PI * 2);
      ctx.fill();
    }

    // Venature marmoree diagonali naturali
    const veinStroke =
      lum > 115
        ? rgbCss(mr * 0.6, mg * 0.61, mb * 0.64, 0.36)
        : rgbCss(mr + 95, mg + 90, mb + 82, 0.34);
    const softVein =
      lum > 115
        ? rgbCss(mr * 0.72, mg * 0.72, mb * 0.74, 0.2)
        : rgbCss(mr + 65, mg + 62, mb + 58, 0.18);

    for (let v = 0; v < 3; v++) {
      const y0 = rand() * h;
      const y1 = rand() * h;
      const c1x = w * (0.25 + rand() * 0.25);
      const c1y = rand() * h;
      const c2x = w * (0.55 + rand() * 0.25);
      const c2y = rand() * h;

      ctx.strokeStyle = softVein;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(0, y0);
      ctx.bezierCurveTo(c1x, c1y, c2x, c2y, w, y1);
      ctx.stroke();

      ctx.strokeStyle = veinStroke;
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      ctx.moveTo(0, y0 + 1);
      ctx.bezierCurveTo(c1x, c1y + 1, c2x, c2y - 1, w, y1);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1;
    ctx.strokeRect(0.6, 0.6, w - 1.2, h - 1.2);
    return;
  }

  if (type === 'cotto') {
    // Cotto artigianale con forte stonalizzazione calda e superficie materica opaca
    const delta = (rand() - 0.5) * 28;
    const warm = (rand() - 0.5) * 14;
    const cr = base[0] + delta + warm;
    const cg = base[1] + delta * 0.85;
    const cb = base[2] + delta * 0.7 - warm * 0.4;

    const grad = ctx.createRadialGradient(w * 0.45, h * 0.45, 4, w * 0.5, h * 0.5, Math.max(w, h) * 0.75);
    grad.addColorStop(0, rgbCss(cr + 9, cg + 6, cb + 4));
    grad.addColorStop(1, rgbCss(cr - 14, cg - 11, cb - 9));
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    bCtx.fillStyle = 'rgb(214,214,214)';
    bCtx.fillRect(0, 0, w, h);
    const rv = clampByte(152 + rand() * 34); // cotto cerato opaco-satinato (~0.6..0.72)
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(0, 0, w, h);

    for (let i = 0; i < 12; i++) {
      const sx = rand() * w;
      const sy = rand() * h;
      const rad = Math.max(12, Math.min(w, h) * (0.14 + rand() * 0.25));
      const lighter = rand() > 0.5;
      const g2 = ctx.createRadialGradient(sx, sy, 2, sx, sy, rad);
      g2.addColorStop(
        0,
        lighter
          ? rgbCss(cr + 22, cg + 16, cb + 10, 0.16)
          : rgbCss(cr - 26, cg - 20, cb - 14, 0.16)
      );
      g2.addColorStop(1, rgbCss(cr, cg, cb, 0));
      ctx.fillStyle = g2;
      ctx.beginPath();
      ctx.arc(sx, sy, rad, 0, Math.PI * 2);
      ctx.fill();

      bCtx.fillStyle = lighter ? 'rgba(232,232,232,0.2)' : 'rgba(182,182,182,0.2)';
      bCtx.beginPath();
      bCtx.arc(sx, sy, rad * 0.5, 0, Math.PI * 2);
      bCtx.fill();
    }

    ctx.strokeStyle = 'rgba(0,0,0,0.12)';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(0.8, 0.8, w - 1.6, h - 1.6);
    return;
  }

  if (type === 'cemento') {
    const delta = (rand() - 0.5) * 10;
    const kr = base[0] + delta;
    const kg = base[1] + delta;
    const kb = base[2] + delta;

    ctx.fillStyle = rgbCss(kr, kg, kb);
    ctx.fillRect(0, 0, w, h);
    bCtx.fillStyle = 'rgb(195,195,195)';
    bCtx.fillRect(0, 0, w, h);
    rCtx.fillStyle = 'rgb(152,152,152)';
    rCtx.fillRect(0, 0, w, h);

    const clouds = Math.max(12, Math.min(40, Math.round((w * h) / 2800)));
    for (let i = 0; i < clouds; i++) {
      const sx = rand() * w;
      const sy = rand() * h;
      const rad = Math.max(18, Math.min(w, h) * (0.15 + rand() * 0.3));
      const light = rand() > 0.5;
      const grad = ctx.createRadialGradient(sx, sy, 3, sx, sy, rad);
      grad.addColorStop(
        0,
        light
          ? rgbCss(kr + 24, kg + 24, kb + 24, 0.11)
          : rgbCss(kr - 24, kg - 24, kb - 24, 0.11)
      );
      grad.addColorStop(1, rgbCss(kr, kg, kb, 0));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(sx, sy, rad, 0, Math.PI * 2);
      ctx.fill();

      const rGrad = rCtx.createRadialGradient(sx, sy, 3, sx, sy, rad);
      rGrad.addColorStop(0, light ? 'rgba(115,115,115,0.22)' : 'rgba(192,192,192,0.22)');
      rGrad.addColorStop(1, 'rgba(152,152,152,0)');
      rCtx.fillStyle = rGrad;
      rCtx.beginPath();
      rCtx.arc(sx, sy, rad, 0, Math.PI * 2);
      rCtx.fill();
    }
    return;
  }

  // Default: piastrelle grès porcellanato
  const delta = (rand() - 0.5) * 14;
  const tr = base[0] + delta;
  const tg = base[1] + delta;
  const tb = base[2] + delta;

  ctx.fillStyle = rgbCss(tr, tg, tb);
  ctx.fillRect(0, 0, w, h);
  bCtx.fillStyle = 'rgb(228,228,228)';
  bCtx.fillRect(0, 0, w, h);
  const rv = clampByte(74 + rand() * 24);
  rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
  rCtx.fillRect(0, 0, w, h);

  for (let i = 0; i < 10; i++) {
    const sx = rand() * w;
    const sy = rand() * h;
    const rad = Math.max(16, Math.min(w, h) * (0.16 + rand() * 0.34));
    const lighter = rand() > 0.5;
    const grad = ctx.createRadialGradient(sx, sy, 2, sx, sy, rad);
    grad.addColorStop(
      0,
      lighter
        ? rgbCss(tr + 18, tg + 18, tb + 16, 0.14)
        : rgbCss(tr - 22, tg - 22, tb - 20, 0.13)
    );
    grad.addColorStop(1, rgbCss(tr, tg, tb, 0));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(sx, sy, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  // Micro-vena pietra leggera
  ctx.strokeStyle =
    lum > 110
      ? rgbCss(tr - 28, tg - 26, tb - 24, 0.16)
      : rgbCss(tr + 36, tg + 34, tb + 32, 0.14);
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(rand() * w * 0.35, rand() * h);
  ctx.bezierCurveTo(w * 0.4, rand() * h, w * 0.7, rand() * h, w, rand() * h);
  ctx.stroke();

  // Micro-bordino rettificato
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 1.1;
  ctx.strokeRect(0.8, 0.8, w - 1.6, h - 1.6);
}

/**
 * Genera texture PBR 1024×1024 perfettamente piastrellabili per qualsiasi materiale,
 * dimensione reale in cm e tipo di posa (dritta, sfalsata 50%, sfalsata 1/3, diagonale,
 * spina italiana 90°, spina ungherese chevron 45°).
 */
function createPatternedFloorTriplet(
  type: FloorTextureType,
  baseColor: string,
  elementWidthCm: number,
  elementLengthCm: number,
  layingPattern: FloorLayingPattern
): FloorCanvasTriplet {
  if (type === 'prato') {
    return createGrassTriplet(baseColor);
  }

  const size = 1024;
  const diffuse = document.createElement('canvas');
  const bump = document.createElement('canvas');
  const roughness = document.createElement('canvas');
  diffuse.width = bump.width = roughness.width = size;
  diffuse.height = bump.height = roughness.height = size;

  const ctx = diffuse.getContext('2d')!;
  const bCtx = bump.getContext('2d')!;
  const rCtx = roughness.getContext('2d')!;

  const base = parseHexColor(baseColor, DEFAULT_FLOOR_COLORS[type] ?? '#cccccc');
  const lum = 0.299 * base[0] + 0.587 * base[1] + 0.114 * base[2];

  fillGroutBackground(ctx, bCtx, rCtx, size, type, base, lum);

  const shortCm = Math.max(5, Math.min(elementWidthCm, elementLengthCm));
  const longCm = Math.max(5, Math.max(elementWidthCm, elementLengthCm));
  const shortM = shortCm / 100;
  const longM = longCm / 100;

  const groutPx =
    type === 'cotto'
      ? 5.5
      : type === 'marmo'
        ? 2.2
        : type === 'cemento'
          ? 2.0
          : type === 'parquet'
            ? 2.6
            : 3.8;

  // Helper per disegnare un rettangolo in (x, y, w, h) con orientamento opzionale (verticale ruota di 90°)
  const drawRectElement = (
    x: number,
    y: number,
    w: number,
    h: number,
    seed: number,
    rotateGrain90 = false
  ) => {
    const ix = x + groutPx / 2;
    const iy = y + groutPx / 2;
    const iw = Math.max(4, w - groutPx);
    const ih = Math.max(4, h - groutPx);
    const rand = mulberry32(seed);

    for (const c of [ctx, bCtx, rCtx]) {
      c.save();
      c.beginPath();
      c.rect(ix, iy, iw, ih);
      c.clip();
      if (rotateGrain90) {
        c.translate(ix + iw, iy);
        c.rotate(Math.PI / 2);
      } else {
        c.translate(ix, iy);
      }
    }

    paintElementTexture(
      ctx,
      bCtx,
      rCtx,
      type,
      base,
      lum,
      rand,
      rotateGrain90 ? ih : iw,
      rotateGrain90 ? iw : ih
    );

    for (const c of [ctx, bCtx, rCtx]) {
      c.restore();
    }
  };

  // =========================================================================
  // 1) SPINA ITALIANA (90° Herringbone — tiling esatto su periodo P = 2*k)
  // =========================================================================
  if (layingPattern === 'spina_italiana') {
    const rawRatio = longM / shortM;
    const k = Math.max(2, Math.min(7, rawRatio < 1.5 ? 3 : Math.round(rawRatio)));
    const P = 2 * k;
    const gridN = P <= 6 ? P * 2 : P;
    const uPx = size / gridN;
    const cellWorldM = longM / k;
    const tileWorld = gridN * cellWorldM;

    for (let r = 0; r < gridN; r++) {
      for (let c = 0; c < gridN; c++) {
        const d = (((c - r) % P) + P) % P;
        if (d === 0) {
          // Listone orizzontale k × 1
          const seed = 10007 + r * 313 + c * 97;
          const x = c * uPx;
          const y = r * uPx;
          const w = k * uPx;
          const h = uPx;
          drawRectElement(x, y, w, h, seed, false);
          if (x + w > size) {
            drawRectElement(x - size, y, w, h, seed, false);
          }
        } else if (d === P - 1) {
          // Listone verticale 1 × k
          const seed = 50021 + r * 419 + c * 131;
          const x = c * uPx;
          const y = r * uPx;
          const w = uPx;
          const h = k * uPx;
          drawRectElement(x, y, w, h, seed, true);
          if (y + h > size) {
            drawRectElement(x, y - size, w, h, seed, true);
          }
        }
      }
    }

    return {
      diffuse,
      bump,
      roughness,
      tileWorldW: tileWorld,
      tileWorldH: tileWorld,
      baseRotationRad: Math.PI / 4,
    };
  }

  // =========================================================================
  // 2) SPINA UNGHERESE (Chevron 45° — 4 colonne = 2 coppie simmetriche)
  // =========================================================================
  if (layingPattern === 'spina_ungherese') {
    const effLongM = Math.max(longM, shortM * 1.65);
    const colWorldM = effLongM * Math.SQRT1_2;
    const rowStepM = shortM * Math.SQRT2;
    const numCols = 4; // 2 coppie di punte chevron
    const tileWorldW = numCols * colWorldM;
    const numRows = Math.max(4, Math.min(20, Math.round(tileWorldW / rowStepM)));
    const tileWorldH = numRows * rowStepM;

    const colW = size / numCols;
    const rowH = size / numRows;
    // Dislivello verticale lungo la colonna in pixel per mantenere l'angolo esatto di 45° in metri
    const risePx = (colWorldM / tileWorldH) * size;
    const extraRows = Math.ceil(risePx / rowH) + 2;
    const inset = groutPx * 0.5;
    const plankLenPx = Math.hypot(colW, risePx) + 8;
    const plankThickPx = rowH * Math.SQRT1_2 + 4;

    for (let col = 0; col < numCols; col++) {
      const x0 = col * colW;
      const x1 = x0 + colW;
      const slantsUp = col % 2 === 0; // '/' se pari, '\' se dispari
      const angle = slantsUp ? -Math.atan2(risePx, colW) : Math.atan2(risePx, colW);

      for (let r = -extraRows; r < numRows + extraRows; r++) {
        const wrapR = ((r % numRows) + numRows) % numRows;
        const seed = 73009 + col * 997 + wrapR * 211;
        const rand = mulberry32(seed);
        const yBase = r * rowH;

        const pts: Array<[number, number]> = slantsUp
          ? [
              [x0 + inset, yBase + inset],
              [x1 - inset, yBase - risePx + inset],
              [x1 - inset, yBase - risePx + rowH - inset],
              [x0 + inset, yBase + rowH - inset],
            ]
          : [
              [x0 + inset, yBase - risePx + inset],
              [x1 - inset, yBase + inset],
              [x1 - inset, yBase + rowH - inset],
              [x0 + inset, yBase - risePx + rowH - inset],
            ];

        const cx = (x0 + x1) / 2;
        const cy = yBase - risePx / 2 + rowH / 2;

        for (const c of [ctx, bCtx, rCtx]) {
          c.save();
          c.beginPath();
          c.moveTo(pts[0][0], pts[0][1]);
          c.lineTo(pts[1][0], pts[1][1]);
          c.lineTo(pts[2][0], pts[2][1]);
          c.lineTo(pts[3][0], pts[3][1]);
          c.closePath();
          c.clip();
          c.translate(cx, cy);
          c.rotate(angle);
          c.translate(-plankLenPx / 2, -plankThickPx / 2);
        }

        paintElementTexture(ctx, bCtx, rCtx, type, base, lum, rand, plankLenPx, plankThickPx);

        for (const c of [ctx, bCtx, rCtx]) {
          c.restore();
        }
      }
    }

    return {
      diffuse,
      bump,
      roughness,
      tileWorldW,
      tileWorldH,
      baseRotationRad: 0,
    };
  }

  // =========================================================================
  // 3) DRITTA / SFALSATA 50% / SFALSATA 1/3 / DIAGONALE 45°
  // =========================================================================
  // Mantiene dimensioni esatte: asse X = elementLengthCm, asse Y = elementWidthCm
  const elemX_m = Math.max(0.05, elementLengthCm / 100);
  const elemY_m = Math.max(0.05, elementWidthCm / 100);

  // Sceglie cols e rows così che il blocco tile resti vicino a 1.6..3.2 m con buona varietà
  let cols = elemX_m >= 1.0 ? 2 : elemX_m >= 0.45 ? 4 : 6;
  let rows = elemY_m >= 1.0 ? 2 : elemY_m >= 0.45 ? 4 : elemY_m >= 0.22 ? 6 : 12;

  if (layingPattern === 'sfalsata_50') {
    if (rows % 2 !== 0) rows += 1;
    if (cols < 2) cols = 2;
  } else if (layingPattern === 'sfalsata_33') {
    rows = Math.max(6, Math.ceil(rows / 3) * 3);
    if (cols < 2) cols = 2;
  }

  const cellW = size / cols;
  const cellH = size / rows;
  const tileWorldW = cols * elemX_m;
  const tileWorldH = rows * elemY_m;

  for (let r = 0; r < rows; r++) {
    const y = r * cellH;
    const shiftFrac =
      layingPattern === 'sfalsata_50'
        ? (r % 2) * 0.5
        : layingPattern === 'sfalsata_33'
          ? ((r % 3) / 3)
          : 0;
    const offsetX = shiftFrac * cellW;

    for (let c = 0; c < cols; c++) {
      const seed = 4219 + r * 389 + c * 73;
      const x = (c * cellW + offsetX) % size;
      drawRectElement(x, y, cellW, cellH, seed, false);
      // Wrap perfetto sul bordo sinistro se la piastrella sfalsata supera `size`
      if (x + cellW > size) {
        drawRectElement(x - size, y, cellW, cellH, seed, false);
      }
    }
  }

  return {
    diffuse,
    bump,
    roughness,
    tileWorldW,
    tileWorldH,
    baseRotationRad: layingPattern === 'diagonale' ? Math.PI / 4 : 0,
  };
}

/** PRATO NATURALE / TAPPETO ERBOSO (1024px) con fili d'erba organici e micro-variazioni di tono */
function createGrassTriplet(baseColor: string): FloorCanvasTriplet {
  const size = 1024;
  const diffuse = document.createElement('canvas');
  const bump = document.createElement('canvas');
  const roughness = document.createElement('canvas');
  diffuse.width = bump.width = roughness.width = size;
  diffuse.height = bump.height = roughness.height = size;

  const ctx = diffuse.getContext('2d')!;
  const bCtx = bump.getContext('2d')!;
  const rCtx = roughness.getContext('2d')!;

  const base = parseHexColor(baseColor, DEFAULT_FLOOR_COLORS.prato);
  const rand = mulberry32(61803);

  ctx.fillStyle = rgbCss(base[0] - 12, base[1] - 10, base[2] - 10);
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(115,115,115)';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(232,232,232)';
  rCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 160; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rad = 36 + rand() * 110;
    const light = rand() > 0.45;
    const grad = ctx.createRadialGradient(x, y, 4, x, y, rad);
    grad.addColorStop(
      0,
      light
        ? rgbCss(base[0] + 24, base[1] + 28, base[2] + 10, 0.18)
        : rgbCss(base[0] - 26, base[1] - 24, base[2] - 18, 0.18)
    );
    grad.addColorStop(1, rgbCss(base[0], base[1], base[2], 0));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let i = 0; i < 9500; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 5 + rand() * 13;
    const ang = rand() * Math.PI * 2;
    const dx = Math.cos(ang) * len;
    const dy = Math.sin(ang) * len;
    const shade = (rand() - 0.45) * 48;
    const warm = (rand() - 0.5) * 16;

    ctx.strokeStyle = rgbCss(
      base[0] + shade * 0.75 + warm,
      base[1] + shade,
      base[2] + shade * 0.55,
      0.55 + rand() * 0.35
    );
    ctx.lineWidth = 1 + rand() * 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + dx, y + dy);
    ctx.stroke();

    if (i % 2 === 0) {
      const bv = clampByte(130 + shade * 1.8);
      bCtx.strokeStyle = `rgba(${bv},${bv},${bv},0.55)`;
      bCtx.lineWidth = 1.4;
      bCtx.beginPath();
      bCtx.moveTo(x, y);
      bCtx.lineTo(x + dx, y + dy);
      bCtx.stroke();
    }
  }

  for (let i = 0; i < 450; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 2 + rand() * 5;
    const rv = clampByte(208 + rand() * 40);
    rCtx.fillStyle = `rgba(${rv},${rv},${rv},0.35)`;
    rCtx.beginPath();
    rCtx.arc(x, y, r, 0, Math.PI * 2);
    rCtx.fill();
  }

  return {
    diffuse,
    bump,
    roughness,
    tileWorldW: 2.2,
    tileWorldH: 2.2,
    baseRotationRad: 0,
  };
}

/** INTONACO PARETI (512px) — bumpMap + roughnessMap finissimo per pareti reali */
function createPlasterMaps(): { bump: HTMLCanvasElement; roughness: HTMLCanvasElement } {
  const size = 512;
  const bump = document.createElement('canvas');
  const roughness = document.createElement('canvas');
  bump.width = roughness.width = size;
  bump.height = roughness.height = size;
  const bCtx = bump.getContext('2d')!;
  const rCtx = roughness.getContext('2d')!;

  bCtx.fillStyle = 'rgb(128,128,128)';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(218,218,218)'; // opaco intonaco (~0.85)
  rCtx.fillRect(0, 0, size, size);

  const rand = mulberry32(7731);
  // Nuvolature morbide di stesura pittura
  for (let i = 0; i < 120; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rad = 20 + rand() * 55;
    const v = rand() > 0.5 ? 148 : 108;
    const g = bCtx.createRadialGradient(x, y, 2, x, y, rad);
    g.addColorStop(0, `rgba(${v},${v},${v},0.22)`);
    g.addColorStop(1, 'rgba(128,128,128,0)');
    bCtx.fillStyle = g;
    bCtx.beginPath();
    bCtx.arc(x, y, rad, 0, Math.PI * 2);
    bCtx.fill();

    const rv = rand() > 0.5 ? 235 : 202;
    rCtx.fillStyle = `rgba(${rv},${rv},${rv},0.18)`;
    rCtx.beginPath();
    rCtx.arc(x, y, rad * 0.7, 0, Math.PI * 2);
    rCtx.fill();
  }

  // Micro-grana fine intonaco civile
  for (let i = 0; i < 3600; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const v = rand() > 0.5 ? 154 : 102;
    bCtx.fillStyle = `rgba(${v},${v},${v},0.35)`;
    bCtx.fillRect(x, y, 2, 2);
  }

  return { bump, roughness };
}

/** LEGNO MOBILI (512px) — venatura naturale tinta sul colore del mobile */
function createFurnitureWoodPair(baseColor: string): {
  diffuse: HTMLCanvasElement;
  bump: HTMLCanvasElement;
} {
  const size = 512;
  const diffuse = document.createElement('canvas');
  const bump = document.createElement('canvas');
  diffuse.width = bump.width = size;
  diffuse.height = bump.height = size;
  const ctx = diffuse.getContext('2d')!;
  const bCtx = bump.getContext('2d')!;

  const base = parseHexColor(baseColor, '#9e7146');
  const rand = mulberry32(5510);

  ctx.fillStyle = rgbCss(base[0], base[1], base[2]);
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(160,160,160)';
  bCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 65; i++) {
    const y = (i / 65) * size + (rand() - 0.5) * 6;
    const dark = rand() > 0.35;
    ctx.strokeStyle = dark
      ? rgbCss(base[0] * 0.52, base[1] * 0.46, base[2] * 0.4, 0.14 + rand() * 0.14)
      : rgbCss(base[0] + 34, base[1] + 28, base[2] + 22, 0.11);
    ctx.lineWidth = 1 + rand() * 2.5;
    const w1 = (rand() - 0.5) * 14;
    const w2 = (rand() - 0.5) * 14;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(size * 0.33, y + w1, size * 0.66, y + w2, size, y);
    ctx.stroke();

    bCtx.strokeStyle = dark ? 'rgba(115,115,115,0.4)' : 'rgba(205,205,205,0.35)';
    bCtx.lineWidth = 1.4;
    bCtx.beginPath();
    bCtx.moveTo(0, y);
    bCtx.bezierCurveTo(size * 0.33, y + w1, size * 0.66, y + w2, size, y);
    bCtx.stroke();
  }

  return { diffuse, bump };
}

/** TESSUTO TRAMATO (256px) — effetto lino/bouclé per divani, letti e tappeti */
function createFabricPair(baseColor: string): {
  diffuse: HTMLCanvasElement;
  bump: HTMLCanvasElement;
} {
  const size = 256;
  const diffuse = document.createElement('canvas');
  const bump = document.createElement('canvas');
  diffuse.width = bump.width = size;
  diffuse.height = bump.height = size;
  const ctx = diffuse.getContext('2d')!;
  const bCtx = bump.getContext('2d')!;

  const base = parseHexColor(baseColor, '#5b6e82');
  ctx.fillStyle = rgbCss(base[0], base[1], base[2]);
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(128,128,128)';
  bCtx.fillRect(0, 0, size, size);

  const step = 4;
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      const alt = ((x / step) + (y / step)) % 2 === 0;
      ctx.fillStyle = alt
        ? rgbCss(base[0] + 15, base[1] + 15, base[2] + 15, 0.25)
        : rgbCss(base[0] - 18, base[1] - 18, base[2] - 18, 0.25);
      ctx.fillRect(x, y, step - 1, step - 1);

      bCtx.fillStyle = alt ? 'rgb(185,185,185)' : 'rgb(85,85,85)';
      bCtx.fillRect(x, y, step - 1, step - 1);
    }
  }

  return { diffuse, bump };
}

/** PELLE MARTELLATA (256px) — bumpMap organico */
function createLeatherBump(): HTMLCanvasElement {
  const size = 256;
  const bump = document.createElement('canvas');
  bump.width = bump.height = size;
  const bCtx = bump.getContext('2d')!;
  bCtx.fillStyle = 'rgb(120,120,120)';
  bCtx.fillRect(0, 0, size, size);

  const rand = mulberry32(8842);
  for (let i = 0; i < 700; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 2.5 + rand() * 3.5;
    bCtx.fillStyle = 'rgba(195,195,195,0.45)';
    bCtx.beginPath();
    bCtx.arc(x, y, r, 0, Math.PI * 2);
    bCtx.fill();
  }
  return bump;
}

/** MARMO VENATO PROCEDURALE (512px) */
function createMarbleCanvas(baseColor: string): HTMLCanvasElement {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const base = parseHexColor(baseColor, '#f2f0ec');
  const lum = 0.299 * base[0] + 0.587 * base[1] + 0.114 * base[2];

  ctx.fillStyle = rgbCss(base[0], base[1], base[2]);
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 45; i++) {
    const x = (i * 113 + 37) % size;
    const y = (i * 167 + 29) % size;
    const rad = 45 + (i % 70);
    const delta = i % 2 === 0 ? 18 : -18;
    const grad = ctx.createRadialGradient(x, y, 4, x, y, rad);
    grad.addColorStop(0, rgbCss(base[0] + delta, base[1] + delta, base[2] + delta, 0.13));
    grad.addColorStop(1, rgbCss(base[0], base[1], base[2], 0));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  const mainVeinColor =
    lum > 125
      ? rgbCss(base[0] * 0.62, base[1] * 0.63, base[2] * 0.66, 0.42)
      : rgbCss(base[0] + 105, base[1] + 102, base[2] + 95, 0.36);
  const softVeinColor =
    lum > 125
      ? rgbCss(base[0] * 0.72, base[1] * 0.72, base[2] * 0.74, 0.24)
      : rgbCss(base[0] + 75, base[1] + 72, base[2] + 66, 0.2);

  const drawVein = (startY: number, amp: number, freq: number, width: number, stroke: string) => {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let x = 0; x <= size; x += 8) {
      const t = x / size;
      const y =
        startY +
        t * 210 +
        Math.sin(t * Math.PI * freq + startY * 0.05) * amp +
        Math.sin(t * Math.PI * (freq * 2.7) + 1.2) * (amp * 0.32);
      const wy = ((y % size) + size) % size;
      if (
        x === 0 ||
        Math.abs(wy - ((((startY + ((x - 8) / size) * 210) % size) + size) % size)) > 120
      ) {
        ctx.moveTo(x, wy);
      } else {
        ctx.lineTo(x, wy);
      }
    }
    ctx.stroke();
  };

  drawVein(40, 26, 2.2, 3.2, softVeinColor);
  drawVein(44, 24, 2.2, 1.3, mainVeinColor);
  drawVein(190, 34, 1.8, 4.0, softVeinColor);
  drawVein(192, 32, 1.8, 1.5, mainVeinColor);
  drawVein(340, 22, 2.8, 2.6, softVeinColor);
  drawVein(342, 20, 2.8, 1.1, mainVeinColor);
  drawVein(460, 18, 3.3, 1.0, mainVeinColor);

  return canvas;
}

// =========================================================================
// CACHE CANVAS (evita rigenerazioni costose a ogni render)
// =========================================================================
const floorCache = new Map<string, FloorCanvasTriplet>();
const canvasCache = new Map<string, HTMLCanvasElement>();
const pairCache = new Map<string, { diffuse: HTMLCanvasElement; bump: HTMLCanvasElement }>();
let cachedPlaster: { bump: HTMLCanvasElement; roughness: HTMLCanvasElement } | null = null;
let cachedLeatherBump: HTMLCanvasElement | null = null;
const MAX_CACHE_ENTRIES = 28;

function configureTex(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  isColor: boolean,
  rotationRad = 0
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.anisotropy = 8;
  tex.center.set(0, 0);
  tex.rotation = rotationRad;
  tex.repeat.set(Math.max(0.05, repeatX), Math.max(0.05, repeatY));
  tex.needsUpdate = true;
  return tex;
}

function getOrCreateFloorTriplet(
  type: FloorTextureType,
  floorColor?: string,
  elementWidthCm?: number,
  elementLengthCm?: number,
  layingPattern?: FloorLayingPattern
): FloorCanvasTriplet {
  const resolvedColor = (floorColor || DEFAULT_FLOOR_COLORS[type] || '#cccccc').toLowerCase();
  const wCm = Math.max(5, Math.round(elementWidthCm || (type === 'parquet' ? 15 : type === 'cotto' ? 30 : type === 'cemento' ? 120 : 60)));
  const lCm = Math.max(5, Math.round(elementLengthCm || (type === 'parquet' ? 120 : type === 'marmo' ? 120 : type === 'cotto' ? 30 : type === 'cemento' ? 120 : 60)));
  const pattern: FloorLayingPattern =
    layingPattern || (type === 'parquet' ? 'sfalsata_33' : 'dritta');

  const key =
    type === 'prato'
      ? `${type}_${resolvedColor}`
      : `${type}_${resolvedColor}_${wCm}x${lCm}_${pattern}`;

  let triplet = floorCache.get(key);
  if (!triplet) {
    triplet = createPatternedFloorTriplet(type, resolvedColor, wCm, lCm, pattern);
    if (floorCache.size >= MAX_CACHE_ENTRIES) {
      const oldest = floorCache.keys().next().value;
      if (oldest) floorCache.delete(oldest);
    }
    floorCache.set(key, triplet);
  }
  return triplet;
}

/**
 * Restituisce texture PBR configurate per mesh con UV in METRI REALI (1 UV = 1 metro):
 * rispetta esattamente tipo pavimento, colore, misure in cm, tipo di posa e orientamento 0°/90°.
 */
export function getFloorPbrTexturesMetric(
  finish: Pick<
    RoomFinish,
    | 'floorTexture'
    | 'floorColor'
    | 'elementWidthCm'
    | 'elementLengthCm'
    | 'layingPattern'
    | 'layingRotation'
  >
): MetricFloorPbrSet {
  const triplet = getOrCreateFloorTriplet(
    finish.floorTexture,
    finish.floorColor,
    finish.elementWidthCm,
    finish.elementLengthCm,
    finish.layingPattern
  );
  const extraRot = finish.layingRotation === 90 ? Math.PI / 2 : 0;
  const rotationRad = triplet.baseRotationRad + extraRot;
  const rx = 1 / Math.max(0.1, triplet.tileWorldW);
  const ry = 1 / Math.max(0.1, triplet.tileWorldH);

  return {
    map: configureTex(triplet.diffuse, rx, ry, true, rotationRad),
    bumpMap: configureTex(triplet.bump, rx, ry, false, rotationRad),
    roughnessMap: configureTex(triplet.roughness, rx, ry, false, rotationRad),
    tileWorldW: triplet.tileWorldW,
    tileWorldH: triplet.tileWorldH,
    rotationRad,
  };
}

/** Restituisce il canvas diffuse e la scala metrica per il preview 2D su Konva e nelle card UI */
export function getFloor2DPatternSpec(
  finish: Pick<
    RoomFinish,
    | 'floorTexture'
    | 'floorColor'
    | 'elementWidthCm'
    | 'elementLengthCm'
    | 'layingPattern'
    | 'layingRotation'
  >
): Floor2DPatternSpec {
  const triplet = getOrCreateFloorTriplet(
    finish.floorTexture,
    finish.floorColor,
    finish.elementWidthCm,
    finish.elementLengthCm,
    finish.layingPattern
  );
  const extraRot = finish.layingRotation === 90 ? Math.PI / 2 : 0;
  return {
    canvas: triplet.diffuse,
    tileWorldW: triplet.tileWorldW,
    tileWorldH: triplet.tileWorldH,
    rotationRad: triplet.baseRotationRad + extraRot,
  };
}

export function getFloorPbrTextures(
  type: FloorTextureType,
  repeatX = 4,
  repeatY = 4,
  floorColor?: string
): PbrTextureSet {
  const triplet = getOrCreateFloorTriplet(type, floorColor);
  return {
    map: configureTex(triplet.diffuse, Math.max(1, repeatX), Math.max(1, repeatY), true, triplet.baseRotationRad),
    bumpMap: configureTex(triplet.bump, Math.max(1, repeatX), Math.max(1, repeatY), false, triplet.baseRotationRad),
    roughnessMap: configureTex(triplet.roughness, Math.max(1, repeatX), Math.max(1, repeatY), false, triplet.baseRotationRad),
  };
}

/** Compatibilità retroattiva */
export function getFloorTexture(
  type: FloorTextureType,
  repeatX = 4,
  repeatY = 4,
  floorColor?: string
): THREE.CanvasTexture {
  return getFloorPbrTextures(type, repeatX, repeatY, floorColor).map;
}

/** Restituisce bumpMap e roughnessMap per pareti intonacate */
export function getWallPlasterTextures(repeatX = 2, repeatY = 1.5): SurfacePbrSet {
  if (!cachedPlaster) {
    cachedPlaster = createPlasterMaps();
  }
  return {
    bumpMap: configureTex(cachedPlaster.bump, repeatX, repeatY, false),
    roughnessMap: configureTex(cachedPlaster.roughness, repeatX, repeatY, false),
  };
}

export function getMarbleTexture(baseColor: string): THREE.CanvasTexture {
  const resolved = (baseColor || '#f2f0ec').toLowerCase();
  const key = `marble_${resolved}`;

  let canvas = canvasCache.get(key);
  if (!canvas) {
    canvas = createMarbleCanvas(resolved);
    if (canvasCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = canvasCache.keys().next().value;
      if (oldestKey) canvasCache.delete(oldestKey);
    }
    canvasCache.set(key, canvas);
  }

  return configureTex(canvas, 1, 1, true);
}

/** Genera texture PBR procedurali (legno venato, tessuto tramato, pelle, marmo) per i mobili 3D */
export function getFurnitureMaterialMaps(
  material: FurnitureMaterial,
  baseColor: string
): { map?: THREE.CanvasTexture; bumpMap?: THREE.CanvasTexture } | null {
  const resolved = (baseColor || '#cccccc').toLowerCase();

  if (material === 'marble') {
    return { map: getMarbleTexture(resolved) };
  }

  if (material === 'wood') {
    const key = `wood_${resolved}`;
    let pair = pairCache.get(key);
    if (!pair) {
      pair = createFurnitureWoodPair(resolved);
      if (pairCache.size >= MAX_CACHE_ENTRIES) {
        const oldest = pairCache.keys().next().value;
        if (oldest) pairCache.delete(oldest);
      }
      pairCache.set(key, pair);
    }
    return {
      map: configureTex(pair.diffuse, 1.5, 1.5, true),
      bumpMap: configureTex(pair.bump, 1.5, 1.5, false),
    };
  }

  if (material === 'fabric') {
    const key = `fabric_${resolved}`;
    let pair = pairCache.get(key);
    if (!pair) {
      pair = createFabricPair(resolved);
      if (pairCache.size >= MAX_CACHE_ENTRIES) {
        const oldest = pairCache.keys().next().value;
        if (oldest) pairCache.delete(oldest);
      }
      pairCache.set(key, pair);
    }
    return {
      map: configureTex(pair.diffuse, 4, 4, true),
      bumpMap: configureTex(pair.bump, 4, 4, false),
    };
  }

  if (material === 'leather') {
    if (!cachedLeatherBump) {
      cachedLeatherBump = createLeatherBump();
    }
    return {
      bumpMap: configureTex(cachedLeatherBump, 4, 4, false),
    };
  }

  return null;
}

// =========================================================================
// TEXTURE PROCEDURALI COPERTURA TETTO (TEGOLE, ARDESIA, LAMIERA, LEGNO)
// =========================================================================
const roofOuterCache = new Map<string, { diffuse: HTMLCanvasElement; bump: HTMLCanvasElement }>();

function createRoofOuterPair(
  material: RoofOuterMaterial
): { diffuse: HTMLCanvasElement; bump: HTMLCanvasElement } {
  const size = 512;
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const dctx = diffCanvas.getContext('2d')!;
  const bctx = bumpCanvas.getContext('2d')!;

  if (material === 'terracotta') {
    // Coppi / tegole italiane a file sfalsate con gradiente cilindrico e variazione cromatica naturale
    dctx.fillStyle = '#9c4c34';
    dctx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#606060';
    bctx.fillRect(0, 0, size, size);

    const cols = 8;
    const rows = 6;
    const cw = size / cols;
    const rh = size / rows;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = c * cw;
        const y = r * rh;
        const shade = ((r * 13 + c * 7) % 9) - 4;
        const baseR = Math.max(120, Math.min(205, 168 + shade * 4));
        const baseG = Math.max(55, Math.min(120, 82 + shade * 3));
        const baseB = Math.max(40, Math.min(90, 56 + shade * 2));

        const grad = dctx.createLinearGradient(x, y, x + cw, y);
        grad.addColorStop(0, `rgb(${Math.round(baseR * 0.68)},${Math.round(baseG * 0.66)},${Math.round(baseB * 0.65)})`);
        grad.addColorStop(0.45, `rgb(${baseR},${baseG},${baseB})`);
        grad.addColorStop(0.75, `rgb(${Math.min(230, Math.round(baseR * 1.12))},${Math.min(160, Math.round(baseG * 1.1))},${Math.min(130, Math.round(baseB * 1.08))})`);
        grad.addColorStop(1, `rgb(${Math.round(baseR * 0.62)},${Math.round(baseG * 0.6)},${Math.round(baseB * 0.6)})`);
        dctx.fillStyle = grad;
        dctx.fillRect(x, y, cw, rh);

        // Ombra sovrapposizione fila superiore
        const rowGrad = dctx.createLinearGradient(x, y, x, y + rh * 0.22);
        rowGrad.addColorStop(0, 'rgba(35,15,10,0.42)');
        rowGrad.addColorStop(1, 'rgba(35,15,10,0)');
        dctx.fillStyle = rowGrad;
        dctx.fillRect(x, y, cw, rh * 0.22);

        const bGrad = bctx.createLinearGradient(x, y, x + cw, y);
        bGrad.addColorStop(0, '#383838');
        bGrad.addColorStop(0.5, '#f0f0f0');
        bGrad.addColorStop(1, '#383838');
        bctx.fillStyle = bGrad;
        bctx.fillRect(x, y, cw, rh - 3);
        bctx.fillStyle = '#202020';
        bctx.fillRect(x, y + rh - 3, cw, 3);
      }
    }
  } else if (material === 'slate') {
    // Ardesia grigio antracite a scandole sfalsate
    dctx.fillStyle = '#3b424d';
    dctx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, size, size);

    const cols = 6;
    const rows = 8;
    const cw = size / cols;
    const rh = size / rows;
    for (let r = 0; r < rows; r++) {
      const shift = (r % 2) * (cw * 0.5);
      for (let c = -1; c <= cols; c++) {
        const x = c * cw + shift;
        const y = r * rh;
        const delta = ((r * 11 + c * 17 + 100) % 7) - 3;
        const v = 64 + delta * 4;
        dctx.fillStyle = `rgb(${v},${v + 5},${v + 12})`;
        dctx.fillRect(x + 1, y + 1, cw - 2, rh - 2);
        dctx.strokeStyle = 'rgba(15,20,28,0.55)';
        dctx.lineWidth = 2;
        dctx.strokeRect(x + 1, y + 1, cw - 2, rh - 2);

        bctx.fillStyle = `rgb(${155 + delta * 8},${155 + delta * 8},${155 + delta * 8})`;
        bctx.fillRect(x + 2, y + 2, cw - 4, rh - 4);
        bctx.fillStyle = '#2a2a2a';
        bctx.fillRect(x, y + rh - 3, cw, 3);
      }
    }
  } else if (material === 'metal') {
    // Lamiera aggraffata moderna (standing seam) con nervature verticali lungo la pendenza
    dctx.fillStyle = '#4f5864';
    dctx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#787878';
    bctx.fillRect(0, 0, size, size);

    const panels = 5;
    const pw = size / panels;
    for (let i = 0; i < panels; i++) {
      const x = i * pw;
      const g = dctx.createLinearGradient(x, 0, x + pw, 0);
      g.addColorStop(0, '#3e4650');
      g.addColorStop(0.08, '#5b6572');
      g.addColorStop(0.5, '#525b67');
      g.addColorStop(0.92, '#49525e');
      g.addColorStop(1, '#363d46');
      dctx.fillStyle = g;
      dctx.fillRect(x, 0, pw, size);

      // Giunto aggraffato in rilievo
      dctx.fillStyle = '#6c7785';
      dctx.fillRect(x, 0, 5, size);
      dctx.fillStyle = '#2f363f';
      dctx.fillRect(x + 5, 0, 3, size);

      bctx.fillStyle = '#f2f2f2';
      bctx.fillRect(x, 0, 6, size);
      bctx.fillStyle = '#303030';
      bctx.fillRect(x + 6, 0, 3, size);
    }
  } else {
    // Scandole in legno di cedro
    dctx.fillStyle = '#8b6546';
    dctx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#858585';
    bctx.fillRect(0, 0, size, size);

    const cols = 8;
    const rows = 6;
    const cw = size / cols;
    const rh = size / rows;
    for (let r = 0; r < rows; r++) {
      const shift = (r % 2) * (cw * 0.45);
      for (let c = -1; c <= cols; c++) {
        const x = c * cw + shift;
        const y = r * rh;
        const delta = ((r * 7 + c * 19 + 50) % 9) - 4;
        dctx.fillStyle = `rgb(${138 + delta * 5},${100 + delta * 4},${70 + delta * 3})`;
        dctx.fillRect(x + 1, y + 1, cw - 2, rh - 2);
        dctx.fillStyle = 'rgba(42,26,14,0.38)';
        dctx.fillRect(x, y + rh - 3, cw, 3);

        bctx.fillStyle = `rgb(${150 + delta * 6},${150 + delta * 6},${150 + delta * 6})`;
        bctx.fillRect(x + 1, y + 1, cw - 2, rh - 4);
        bctx.fillStyle = '#282828';
        bctx.fillRect(x, y + rh - 3, cw, 3);
      }
    }
  }

  return { diffuse: diffCanvas, bump: bumpCanvas };
}

/** Texture PBR per il manto di copertura esterno del tetto (UV in metri reali, ~1.4 m per ripetizione) */
export function getRoofOuterPbrTextures(
  material: RoofOuterMaterial
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  let pair = roofOuterCache.get(material);
  if (!pair) {
    pair = createRoofOuterPair(material);
    roofOuterCache.set(material, pair);
  }
  const rep = material === 'metal' ? 0.55 : 0.72;
  return {
    map: configureTex(pair.diffuse, rep, rep, true),
    bumpMap: configureTex(pair.bump, rep, rep, false),
  };
}

/** Texture doghe legno per intradosso tetto mansardato (legno naturale o sbiancato) */
export function getRoofInnerCeilingTextures(
  finish: RoofInnerFinish
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } | null {
  if (finish === 'plaster') return null;
  const baseHex = finish === 'wood_white' ? '#ece7de' : '#c69a6b';
  const key = `roof_inner_${finish}`;
  let pair = pairCache.get(key);
  if (!pair) {
    pair = createFurnitureWoodPair(baseHex);
    pairCache.set(key, pair);
  }
  return {
    map: configureTex(pair.diffuse, 0.85, 0.85, true),
    bumpMap: configureTex(pair.bump, 0.85, 0.85, false),
  };
}
