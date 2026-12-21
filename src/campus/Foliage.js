import * as THREE from 'three';

// 叶簇图集：全部在运行时用 Canvas 2D 现画，不依赖外部贴图。
// 每种植物一张 512×512 的 2×2 图集（4 个变体），每格是一团密实的叶簇（边缘参差、中心填满），
// 卡片几何用 alphaTest 裁出叶片轮廓，多张叠在一起即成树冠。
export function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}
const hsl = (h, s, l, a = 1) => `hsla(${h.toFixed(0)},${s.toFixed(0)}%,${l.toFixed(0)}%,${a})`;
const TAU = Math.PI * 2;

// 尖卵形叶片：局部 +y 为叶尖方向
function ovalLeaf(ctx, x, y, ang, len, wid, fill, rib) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
  ctx.beginPath(); ctx.moveTo(0, 0);
  ctx.bezierCurveTo(wid, len * 0.22, wid * 0.85, len * 0.74, 0, len);
  ctx.bezierCurveTo(-wid * 0.85, len * 0.74, -wid, len * 0.22, 0, 0);
  ctx.fillStyle = fill; ctx.fill();
  if (rib) { ctx.strokeStyle = rib; ctx.lineWidth = Math.max(1, len * 0.04); ctx.beginPath(); ctx.moveTo(0, len * 0.08); ctx.lineTo(0, len * 0.85); ctx.stroke(); }
  ctx.restore();
}

// 掌状叶（法桐）：5 裂
function palmateLeaf(ctx, x, y, ang, len, fill, rib) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
  for (const [a, k] of [[-1.02, 0.62], [-0.52, 0.86], [0, 1], [0.52, 0.86], [1.02, 0.62]]) {
    ctx.save(); ctx.rotate(a);
    ctx.beginPath(); ctx.moveTo(0, 0);
    ctx.bezierCurveTo(len * 0.2 * k, len * 0.3 * k, len * 0.16 * k, len * 0.78 * k, 0, len * k);
    ctx.bezierCurveTo(-len * 0.16 * k, len * 0.78 * k, -len * 0.2 * k, len * 0.3 * k, 0, 0);
    ctx.fillStyle = fill; ctx.fill();
    ctx.strokeStyle = rib; ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, len * k * 0.88); ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

// 银杏扇形叶
function fanLeaf(ctx, x, y, ang, len, fill, rib) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
  ctx.beginPath(); ctx.moveTo(0, 0);
  for (let i = 0; i <= 14; i++) {
    const t = i / 14 * 2 - 1, a = t * 0.64, r = len * (1 - 0.07 * Math.abs(t));
    ctx.lineTo(Math.sin(a) * r, Math.cos(a) * r);
  }
  ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
  ctx.strokeStyle = rib; ctx.lineWidth = 1;
  for (const t of [-0.72, -0.36, 0.36, 0.72]) {
    const a = t * 0.64;
    ctx.beginPath(); ctx.moveTo(0, len * 0.18); ctx.lineTo(Math.sin(a) * len * 0.84, Math.cos(a) * len * 0.84); ctx.stroke();
  }
  ctx.restore();
}

// 雪松针叶小枝：中轴 + 两侧密生短针
function needleSpray(ctx, x, y, ang, len, stem, needle) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
  ctx.strokeStyle = stem; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, -len * 0.5); ctx.quadraticCurveTo(len * 0.05, 0, 0, len * 0.5); ctx.stroke();
  ctx.strokeStyle = needle; ctx.lineWidth = 1.7;
  for (let t = -0.5; t <= 0.5; t += 0.017) {
    const px = len * 0.033 * Math.cos(t * 3.1), py = t * len;
    const nl = len * (0.30 * (1 - Math.abs(t) * 1.3) + 0.06);
    for (const sg of [-1, 1]) {
      const a = sg * 0.88;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + Math.sin(a) * nl, py + Math.cos(a) * nl); ctx.stroke();
    }
  }
  ctx.restore();
}

// 一个小枝：短枝干 + 两侧错落叶片（局部 +y 为延伸方向）
function twig(ctx, rng, x0, y0, ang, len, leafLen, wid, hue, sat, lum, perLeaf) {
  ctx.strokeStyle = hsl(hue - 15, sat * 0.55, lum * 0.5, 0.9); ctx.lineWidth = 2.2;
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 + Math.sin(ang) * len, y0 + Math.cos(ang) * len); ctx.stroke();
  for (let k = 0; k < perLeaf; k++) {
    const t = (k + 0.35) / perLeaf;
    const px = x0 + Math.sin(ang) * len * t, py = y0 + Math.cos(ang) * len * t;
    const side = (k % 2 ? 1 : -1) * (0.55 + rng() * 0.5);
    const la = ang + side;
    const l = leafLen * (0.72 + rng() * 0.42);
    const dh = (rng() - 0.5) * 16, dl = (rng() - 0.5) * 15;
    ovalLeaf(ctx, px, py, la, l, l * wid, hsl(hue + dh, sat, lum + dl), hsl(hue - 8, sat * 0.65, lum + dl + 14));
  }
}

const CELL = 256, LIMIT = 117;
// 密实叶簇（实拍参照：香樟/桂花树冠浓密、叶片小而多，看不到枝干空档）：
// 先铺一层深色底团把中心填实，再放射小枝，外缘补一圈叶片把轮廓做参差，最后叠一层受光的浅色叶。
function cluster(ctx, rng, { hue, sat, lum, leafLen, wid, twigs, perLeaf, reach = 96 }) {
  for (let i = 0; i < 18; i++) {
    const a = rng() * TAU, r = rng() * reach * 0.58;
    ctx.fillStyle = hsl(hue - 6 + (rng() - 0.5) * 10, sat * 0.9, lum * 0.7 + rng() * 5);
    ctx.beginPath(); ctx.arc(Math.sin(a) * r, Math.cos(a) * r, leafLen * (0.95 + rng() * 0.75), 0, TAU); ctx.fill();
  }
  const base = rng() * Math.PI * 2;
  for (let i = 0; i < twigs; i++) {
    const a = base + i * (TAU / twigs) + (rng() - 0.5) * 0.4;
    const r0 = 5 + rng() * 9;
    const maxLen = LIMIT - r0 - leafLen * 1.12;
    const len = Math.max(26, Math.min(reach, maxLen)) * (0.86 + rng() * 0.18);
    twig(ctx, rng, Math.sin(a) * r0, Math.cos(a) * r0, a, len, leafLen, wid, hue, sat, lum, perLeaf);
  }
  for (let i = 0; i < twigs * 2; i++) { // 外缘轮廓
    const a = rng() * TAU, r = reach * (0.7 + rng() * 0.27), l = leafLen * (0.8 + rng() * 0.4);
    ovalLeaf(ctx, Math.sin(a) * r, Math.cos(a) * r, a + (rng() - 0.5) * 0.9, l, l * wid, hsl(hue + (rng() - 0.5) * 14, sat, lum - 2 + rng() * 9), hsl(hue - 8, sat * 0.65, lum + 11));
  }
  for (let i = 0; i < twigs * 2; i++) { // 中心与受光面
    const a = rng() * TAU, r = rng() * reach * 0.66, l = leafLen * (0.8 + rng() * 0.35);
    ovalLeaf(ctx, Math.sin(a) * r, Math.cos(a) * r, a, l, l * wid, hsl(hue + (rng() - 0.5) * 14, sat, lum + 2 + rng() * 10), hsl(hue - 8, sat * 0.65, lum + 14));
  }
}

// 掌状/扇形叶簇的深色底团
function underlay(ctx, rng, hue, sat, lum, reach, size) {
  for (let i = 0; i < 14; i++) {
    const a = rng() * TAU, r = rng() * reach * 0.55;
    ctx.fillStyle = hsl(hue - 6 + (rng() - 0.5) * 10, sat * 0.9, lum * 0.7 + rng() * 5);
    ctx.beginPath(); ctx.arc(Math.sin(a) * r, Math.cos(a) * r, size * (0.8 + rng() * 0.6), 0, TAU); ctx.fill();
  }
}

function atlas(drawCell) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 512, 512);
  for (let cy = 0; cy < 2; cy++) for (let cx = 0; cx < 2; cx++) {
    ctx.save();
    ctx.beginPath(); ctx.rect(cx * CELL, cy * CELL, CELL, CELL); ctx.clip();
    ctx.translate(cx * CELL + CELL / 2, cy * CELL + CELL / 2);
    drawCell(ctx, makeRng(6101 + cx * 31 + cy * 97), cx + cy * 2);
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export function buildFoliageAtlases() {
  return {
    // 香樟：小枝密、叶卵形，深绿
    camphor: atlas((ctx, rng) => cluster(ctx, rng, { hue: 116, sat: 44, lum: 29, leafLen: 22, wid: 0.5, twigs: 9, perLeaf: 13, reach: 96 })),
    // 法桐：掌状叶，3 组叠放
    plane: atlas((ctx, rng) => {
      underlay(ctx, rng, 92, 40, 30, 92, 26);
      const base = rng() * TAU;
      for (let g = 0; g < 3; g++) {
        const ga = base + g * 2.1 + (rng() - 0.5) * 0.5, gr = g === 0 ? 10 : 44;
        const gx = Math.sin(ga) * gr, gy = Math.cos(ga) * gr;
        const n = g === 0 ? 9 : 8;
        for (let i = 0; i < n; i++) {
          const a = rng() * TAU, r = rng() * 26, len = 34 + rng() * 12;
          const fill = hsl(88 + rng() * 14, 42, 30 + rng() * 10);
          palmateLeaf(ctx, gx + Math.sin(a) * r, gy + Math.cos(a) * r, a * 0.5 + (rng() - 0.5) * 0.8, len, fill, hsl(92, 40, 46, 0.75));
        }
      }
    }),
    // 银杏：扇形叶成团，黄绿
    ginkgo: atlas((ctx, rng) => {
      underlay(ctx, rng, 72, 48, 34, 90, 22);
      const base = rng() * TAU;
      for (let g = 0; g < 3; g++) {
        const ga = base + g * 2.1 + (rng() - 0.5) * 0.5, gr = g === 0 ? 8 : 44;
        const gx = Math.sin(ga) * gr, gy = Math.cos(ga) * gr;
        for (let i = 0; i < 15; i++) {
          const a = rng() * TAU, r = rng() * 28, len = 26 + rng() * 10;
          fanLeaf(ctx, gx + Math.sin(a) * r, gy + Math.cos(a) * r, a + (rng() - 0.5) * 0.8, len, hsl(66 + rng() * 16, 54, 39 + rng() * 12), hsl(68, 45, 54, 0.8));
        }
      }
    }),
    // 桂花：叶小而密，墨绿
    osmanthus: atlas((ctx, rng) => cluster(ctx, rng, { hue: 124, sat: 38, lum: 25, leafLen: 19, wid: 0.38, twigs: 10, perLeaf: 14, reach: 94 })),
    // 雪松：针叶小枝放射
    cedar: atlas((ctx, rng) => {
      underlay(ctx, rng, 150, 30, 23, 84, 24);
      const base = rng() * TAU;
      for (let i = 0; i < 12; i++) {
        const a = base + i * (TAU / 12) + (rng() - 0.5) * 0.35;
        const r = 4 + rng() * 22;
        needleSpray(ctx, Math.sin(a) * r, Math.cos(a) * r, a + (rng() - 0.5) * 0.4, 116 + rng() * 34, hsl(150, 30, 23), hsl(148 + rng() * 12, 32, 26 + rng() * 10));
      }
    }),
    // 灌木：小圆叶密球
    shrub: atlas((ctx, rng) => cluster(ctx, rng, { hue: 108, sat: 46, lum: 31, leafLen: 17, wid: 0.62, twigs: 10, perLeaf: 13, reach: 90 })),
    // 草丛：树池里的放射状草叶（根部在下、叶尖朝上）
    tuft: atlas((ctx, rng) => {
      for (let i = 0; i < 64; i++) {
        const a = (rng() - 0.5) * 2.5, len = 74 + rng() * 52, x0 = (rng() - 0.5) * 26;
        ctx.strokeStyle = hsl(92 + rng() * 28, 46 + rng() * 16, 30 + rng() * 18);
        ctx.lineWidth = 3 + rng() * 3.4; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(x0, 122);
        ctx.quadraticCurveTo(x0 + Math.sin(a) * len * 0.45, 122 - len * 0.6, x0 + Math.sin(a) * len, 122 - len * Math.cos(a * 0.55));
        ctx.stroke();
      }
    }),
  };
}