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
// 密实叶簇：twigs 根小枝从中心向外放射，末尾再补一圈中心叶把空档填满。
function cluster(ctx, rng, { hue, sat, lum, leafLen, wid, twigs, perLeaf, reach = 80 }) {
  const base = rng() * Math.PI * 2;
  for (let i = 0; i < twigs; i++) {
    const a = base + i * (TAU / twigs) + (rng() - 0.5) * 0.4;
    const r0 = 5 + rng() * 9;
    const maxLen = LIMIT - r0 - leafLen * 1.12;
    const len = Math.max(26, Math.min(reach, maxLen)) * (0.86 + rng() * 0.18);
    twig(ctx, rng, Math.sin(a) * r0, Math.cos(a) * r0, a, len, leafLen, wid, hue, sat, lum, perLeaf);
  }
  for (let i = 0; i < twigs * 2; i++) {
    const a = rng() * TAU, r = rng() * 26, l = leafLen * (0.8 + rng() * 0.35);
    ovalLeaf(ctx, Math.sin(a) * r, Math.cos(a) * r, a, l, l * wid, hsl(hue + (rng() - 0.5) * 14, sat, lum - 3 + rng() * 10), hsl(hue - 8, sat * 0.65, lum + 12));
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
    camphor: atlas((ctx, rng) => cluster(ctx, rng, { hue: 118, sat: 42, lum: 29, leafLen: 34, wid: 0.48, twigs: 5, perLeaf: 11, reach: 78 })),
    // 法桐：大掌状叶，3 组叠放
    plane: atlas((ctx, rng) => {
      const base = rng() * TAU;
      for (let g = 0; g < 3; g++) {
        const ga = base + g * 2.1 + (rng() - 0.5) * 0.5, gr = g === 0 ? 10 : 40;
        const gx = Math.sin(ga) * gr, gy = Math.cos(ga) * gr;
        const n = g === 0 ? 5 : 4;
        for (let i = 0; i < n; i++) {
          const a = rng() * TAU, r = rng() * 20, len = 48 + rng() * 16;
          const fill = hsl(88 + rng() * 14, 42, 31 + rng() * 8);
          palmateLeaf(ctx, gx + Math.sin(a) * r, gy + Math.cos(a) * r, a * 0.5 + (rng() - 0.5) * 0.8, len, fill, hsl(92, 40, 46, 0.75));
        }
      }
    }),
    // 银杏：扇形叶成团，黄绿
    ginkgo: atlas((ctx, rng) => {
      const base = rng() * TAU;
      for (let g = 0; g < 3; g++) {
        const ga = base + g * 2.1 + (rng() - 0.5) * 0.5, gr = g === 0 ? 8 : 42;
        const gx = Math.sin(ga) * gr, gy = Math.cos(ga) * gr;
        for (let i = 0; i < 9; i++) {
          const a = rng() * TAU, r = rng() * 24, len = 36 + rng() * 14;
          fanLeaf(ctx, gx + Math.sin(a) * r, gy + Math.cos(a) * r, a + (rng() - 0.5) * 0.8, len, hsl(66 + rng() * 16, 54, 40 + rng() * 11), hsl(68, 45, 54, 0.8));
        }
      }
    }),
    // 桂花：叶小而密，墨绿
    osmanthus: atlas((ctx, rng) => cluster(ctx, rng, { hue: 124, sat: 36, lum: 24, leafLen: 29, wid: 0.36, twigs: 6, perLeaf: 12, reach: 74 })),
    // 雪松：针叶小枝放射
    cedar: atlas((ctx, rng) => {
      const base = rng() * TAU;
      for (let i = 0; i < 10; i++) {
        const a = base + i * (TAU / 10) + (rng() - 0.5) * 0.35;
        const r = 4 + rng() * 20;
        needleSpray(ctx, Math.sin(a) * r, Math.cos(a) * r, a + (rng() - 0.5) * 0.4, 116 + rng() * 34, hsl(150, 30, 23), hsl(148 + rng() * 12, 32, 26 + rng() * 10));
      }
    }),
    // 灌木：小圆叶密球
    shrub: atlas((ctx, rng) => cluster(ctx, rng, { hue: 108, sat: 46, lum: 31, leafLen: 23, wid: 0.6, twigs: 7, perLeaf: 12, reach: 66 })),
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

// ── 内冠底纹：可无缝平铺的密叶贴图（256×256），乘在实心内冠上，负责树的「叶团质感」──
// 与上面的叶簇图集分开：图集保留基线画法（单片叶可读、透光）给外缘卡片用；
// 这里只做一整块密叶肌理，远看是浑圆浓密的一团，近看有叶片层次。
function canopyTile({ hue, sat, lum, size, count, seed, leaf = 'oval', hueVar = 16, lumVar = 9 }) {
  const S = 256;
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = S;
  const ctx = canvas.getContext('2d');
  const rng = makeRng(seed);
  ctx.fillStyle = hsl(hue - 8, sat * 0.8, lum * 0.62); ctx.fillRect(0, 0, S, S);
  // 大尺度明暗起伏（跨边界画 9 份保证无缝），避免平铺重复感
  for (let i = 0; i < 20; i++) {
    const x = rng() * S, y = rng() * S, r = 26 + rng() * 42;
    const h = hue + (rng() - 0.5) * 10, l = lum * (0.64 + rng() * 0.42);
    for (const [ox, oy] of [[0, 0], [-S, 0], [S, 0], [0, -S], [0, S], [-S, -S], [S, -S], [-S, S], [S, S]]) {
      const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      g.addColorStop(0, hsl(h, sat * 0.85, l, 0.5)); g.addColorStop(1, hsl(h, sat * 0.85, l, 0));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x + ox, y + oy, r, 0, TAU); ctx.fill();
    }
  }
  // 密铺叶片：靠近边界的叶片在另一侧补画副本
  for (let i = 0; i < count; i++) {
    const x = rng() * S, y = rng() * S, ang = rng() * TAU;
    const len = size * (0.68 + rng() * 0.64);
    const l = Math.max(8, lum + (rng() - 0.45) * lumVar * 2);
    const fill = hsl(hue + (rng() - 0.5) * hueVar, sat * (0.82 + rng() * 0.36), l);
    const m = len * 1.3 + 2;
    const xs = x < m ? [0, S] : x > S - m ? [0, -S] : [0];
    const ys = y < m ? [0, S] : y > S - m ? [0, -S] : [0];
    for (const ox of xs) for (const oy of ys) {
      if (leaf === 'palmate') palmateLeaf(ctx, x + ox, y + oy, ang, len, fill, hsl(hue, sat * 0.9, Math.min(70, l + 14), 0.6));
      else if (leaf === 'fan') fanLeaf(ctx, x + ox, y + oy, ang, len, fill, hsl(hue, sat * 0.8, Math.min(74, l + 14), 0.75));
      else ovalLeaf(ctx, x + ox, y + oy, ang, len, len * (leaf === 'needle' ? 0.2 : 0.46), fill, null);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export function buildCanopyTiles() {
  return {
    camphor: canopyTile({ hue: 116, sat: 40, lum: 25, size: 15, count: 900, seed: 811 }),
    plane: canopyTile({ hue: 92, sat: 38, lum: 27, size: 26, count: 380, seed: 823, leaf: 'palmate', hueVar: 14, lumVar: 8 }),
    ginkgo: canopyTile({ hue: 70, sat: 45, lum: 33, size: 16, count: 700, seed: 827, leaf: 'fan', hueVar: 15, lumVar: 9 }),
    osmanthus: canopyTile({ hue: 124, sat: 34, lum: 20, size: 13, count: 1000, seed: 829, hueVar: 12, lumVar: 8 }),
    cedar: canopyTile({ hue: 150, sat: 30, lum: 24, size: 15, count: 900, seed: 839, leaf: 'needle', hueVar: 12, lumVar: 8 }),
  };
}