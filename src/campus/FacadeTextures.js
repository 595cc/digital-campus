import * as THREE from 'three';

// 程序化立面贴图：给「逐栋还原」的标杆楼用。
// 约定：tile / brick 贴图 1 张 = 1 m × 1 m，ExtrudeGeometry 的 UV 本身就是米；
// BoxGeometry 需要按尺寸缩放 UV（见 Canteen2.box 的 meterUV）。
// 每种材质一次生成三张：color / roughness / bump，让砖缝和瓷砖缝有真实的凹凸和反光差，
// 颜色取样自实拍（review-vr-18 / canteen2-vr-far）。
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function canvasTexture(width, height, paint, { repeat, clamp = false, anisotropy = 8, srgb = true } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  paint(ctx, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  if (repeat) texture.repeat.set(repeat[0], repeat[1]);
  texture.anisotropy = anisotropy;
  return texture;
}

// 一次画三张（颜色 / 粗糙度 / 凹凸），三张共享同一套随机数，砖缝位置严格对齐
function surfaceSet(size, paint) {
  const make = (srgb, fill) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    fill(ctx);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = 8;
    return texture;
  };
  let m; let r; let b;
  const map = make(true, (ctx) => { m = ctx; });
  const roughnessMap = make(false, (ctx) => { r = ctx; });
  const bumpMap = make(false, (ctx) => { b = ctx; });
  paint(m, r, b, size, size);
  m = r = b = null;
  return { map, roughnessMap, bumpMap };
}

// 5 cm 奶油色小方砖（1 m × 1 m / 20 × 20 片）：二食堂檐口招牌带、层间带、柱面。
// 实拍颜色偏暖白/米白（不是米黄），砖缝浅灰棕。
export function tileSurface({
  size = 1024, tiles = 20, seed = 11,
  colors = ['#eae2d3', '#ede5d7', '#e5dccb', '#f0e8da', '#e2d8c6'],
  grout = '#c0b5a2',
  roughTile = 0.62,
} = {}) {
  return surfaceSet(size, (m, r, b, w, h) => {
    const rand = rng(seed);
    const step = w / tiles;
    const gap = Math.max(1, Math.round(size * 0.003));
    const edge = Math.max(1, Math.round(step * 0.09));
    m.fillStyle = grout; m.fillRect(0, 0, w, h);
    r.fillStyle = '#f0f0f0'; r.fillRect(0, 0, w, h); // 砖缝最粗糙
    b.fillStyle = '#181818'; b.fillRect(0, 0, w, h); // 砖缝最低
    for (let row = 0; row < tiles; row++) {
      for (let col = 0; col < tiles; col++) {
        const x = col * step;
        const y = row * step;
        const inner = step - gap * 2;
        // 颜色：整块砖略有明暗 + 上亮下暗的釉面过渡
        m.fillStyle = colors[Math.floor(rand() * colors.length)];
        m.fillRect(x + gap, y + gap, inner, inner);
        m.fillStyle = 'rgba(255,255,255,0.16)';
        m.fillRect(x + gap, y + gap, inner, edge);
        m.fillStyle = 'rgba(120,100,70,0.11)';
        m.fillRect(x + gap, y + step - gap - edge, inner, edge);
        m.fillStyle = 'rgba(255,255,255,0.08)';
        m.fillRect(x + gap, y + gap, edge, inner);
        m.fillStyle = 'rgba(90,75,55,0.08)';
        m.fillRect(x + step - gap - edge, y + gap, edge, inner);
        // 粗糙度：釉面砖 0.45–0.75 随机，比砖缝光滑
        const rv = Math.round(Math.min(1, Math.max(0.3, roughTile + (rand() - 0.5) * 0.22)) * 255);
        r.fillStyle = `rgb(${rv},${rv},${rv})`;
        r.fillRect(x + gap, y + gap, inner, inner);
        // 凹凸：砖面微凸，四周留一圈斜坡
        const bv = Math.round(190 + rand() * 45);
        b.fillStyle = `rgb(${bv},${bv},${bv})`;
        const inset = Math.ceil(edge * 0.45);
        b.fillRect(x + gap + inset, y + gap + inset, inner - inset * 2, inner - inset * 2);
        b.fillStyle = 'rgba(255,255,255,0.30)';
        b.fillRect(x + gap, y + gap, inner, Math.ceil(edge * 0.4));
        b.fillStyle = 'rgba(0,0,0,0.28)';
        b.fillRect(x + gap, y + step - gap - Math.ceil(edge * 0.4), inner, Math.ceil(edge * 0.4));
      }
    }
    // 轻微污渍/雨痕：颜色压暗一点，同时把粗糙度抬高
    for (let i = 0; i < 26; i++) {
      const x = rand() * w; const y = rand() * h; const len = 40 + rand() * 160; const wd = 4 + rand() * 14;
      const g = m.createLinearGradient(x, y, x, y + len);
      g.addColorStop(0, 'rgba(96,82,60,0.07)');
      g.addColorStop(1, 'rgba(96,82,60,0)');
      m.fillStyle = g; m.fillRect(x, y, wd, len);
      const gr = r.createLinearGradient(x, y, x, y + len);
      gr.addColorStop(0, 'rgba(255,255,255,0.22)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      r.fillStyle = gr; r.fillRect(x, y, wd, len);
    }
  });
}

// 蓝色幕墙玻璃：竖向天空渐变 + 斜向云影反光；另出一张粗糙度图打破「整面塑料」
export function glassSurface({ width = 512, height = 512, seed = 5 } = {}) {
  const rand = rng(seed);
  const map = canvasTexture(width, height, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#a9c9e6');
    g.addColorStop(0.3, '#6a9fd4');
    g.addColorStop(0.68, '#3d75b1');
    g.addColorStop(1, '#2a5a94');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // 斜向天空/云反光带：玻璃幕墙反射天空时不是均匀蓝
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = '#e8f2ff';
    for (let i = 0; i < 6; i++) {
      ctx.beginPath();
      const x = rand() * w;
      const wd = 30 + rand() * 100;
      ctx.moveTo(x, 0);
      ctx.lineTo(x + wd, 0);
      ctx.lineTo(x + wd - h * 0.6, h);
      ctx.lineTo(x - h * 0.6, h);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    // 大片柔和云影（径向渐变）
    ctx.save();
    for (let i = 0; i < 5; i++) {
      const cx = rand() * w; const cy = rand() * h * 0.6; const rr = 60 + rand() * 130;
      const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, rr);
      rg.addColorStop(0, 'rgba(235,244,255,0.26)');
      rg.addColorStop(1, 'rgba(235,244,255,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(cx - rr, cy - rr, rr * 2, rr * 2);
    }
    ctx.restore();
    for (let i = 0; i < 1200; i++) {
      ctx.fillStyle = rand() < 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(10,30,60,0.04)';
      ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 2, 1 + rand() * 2);
    }
  });
  const roughnessMap = canvasTexture(width, height, (ctx, w, h) => {
    const rand2 = rng(seed + 101);
    ctx.fillStyle = '#0d0d0d'; // 基础粗糙度 ≈ 0.05
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 14; i++) {
      const x = rand2() * w; const y = rand2() * h; const rr = 40 + rand2() * 120;
      const rg = ctx.createRadialGradient(x, y, 0, x, y, rr);
      rg.addColorStop(0, 'rgba(255,255,255,0.16)'); // 局部 haze，粗糙度升到 ~0.09
      rg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(x - rr, y - rr, rr * 2, rr * 2);
    }
    for (let i = 0; i < 30; i++) {
      ctx.strokeStyle = 'rgba(255,255,255,0.05)';
      ctx.lineWidth = 1 + rand2() * 2;
      const x = rand2() * w;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + (rand2() - 0.5) * 30, h); ctx.stroke();
    }
  }, { srgb: false });
  return { map, roughnessMap };
}

// 浅色抹灰/涂料墙面（宿舍格构柱、层间带、灰水泥内墙）：细噪点 + 竖向雨痕 + 轻微污渍
export function plasterSurface({
  size = 512, seed = 41,
  base = '#d9d2c4', streak = 'rgba(84,72,56,0.07)', speck = 0.05, rough = 0.82,
} = {}) {
  return surfaceSet(size, (m, r, b, w, h) => {
    const rand = rng(seed);
    m.fillStyle = base; m.fillRect(0, 0, w, h);
    const rv = Math.round(rough * 255);
    r.fillStyle = `rgb(${rv},${rv},${rv})`; r.fillRect(0, 0, w, h);
    b.fillStyle = '#808080'; b.fillRect(0, 0, w, h);
    // 云状深浅（旧涂料不均匀）
    for (let i = 0; i < 26; i++) {
      const x = rand() * w; const y = rand() * h; const rr = 30 + rand() * 90;
      const g = m.createRadialGradient(x, y, 0, x, y, rr);
      const dark = rand() < 0.55;
      g.addColorStop(0, dark ? 'rgba(70,60,48,0.06)' : 'rgba(255,252,244,0.07)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      m.fillStyle = g; m.fillRect(x - rr, y - rr, rr * 2, rr * 2);
    }
    // 竖向雨痕（从檐口往下）
    for (let i = 0; i < 22; i++) {
      const x = rand() * w; const len = h * (0.25 + rand() * 0.75); const wd = 2 + rand() * 10;
      const g = m.createLinearGradient(0, 0, 0, len);
      g.addColorStop(0, streak);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      m.fillStyle = g; m.fillRect(x, 0, wd, len);
      const gr = r.createLinearGradient(0, 0, 0, len);
      gr.addColorStop(0, 'rgba(255,255,255,0.18)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      r.fillStyle = gr; r.fillRect(x, 0, wd, len);
    }
    // 细颗粒
    for (let i = 0; i < size * 3; i++) {
      m.fillStyle = rand() < 0.5 ? `rgba(60,52,42,${speck * 0.7})` : `rgba(255,255,250,${speck})`;
      const rr = 0.6 + rand() * 1.6;
      m.fillRect(rand() * w, rand() * h, rr, rr);
    }
  });
}

// 宿舍窗玻璃：上浅下深的天空反射 + 斜向云影 + 底部室内暗部；
// BoxGeometry 每面 UV 0..1，一张图正好对应一扇窗。roughnessMap 让反光不整片均匀。
export function windowGlassSurface({
  width = 256, height = 256, seed = 7,
  top = '#93aec4', mid = '#5b7b93', bottom = '#324759',
} = {}) {
  const rand = rng(seed);
  const map = canvasTexture(width, height, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, top);
    g.addColorStop(0.45, mid);
    g.addColorStop(0.8, bottom);
    g.addColorStop(1, '#2a3b4a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // 斜向天空反光带（压低透明度，避免每扇窗像贴了同一张反光贴纸）
    ctx.save();
    ctx.globalAlpha = 0.15;
    ctx.fillStyle = '#e9f3ff';
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      const x = rand() * w;
      const wd = 16 + rand() * 42;
      ctx.moveTo(x, 0); ctx.lineTo(x + wd, 0);
      ctx.lineTo(x + wd - h * 0.5, h); ctx.lineTo(x - h * 0.5, h);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    // 云团高光
    for (let i = 0; i < 3; i++) {
      const cx = rand() * w; const cy = rand() * h * 0.5; const rr = 20 + rand() * 50;
      const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, rr);
      rg.addColorStop(0, 'rgba(240,247,255,0.30)');
      rg.addColorStop(1, 'rgba(240,247,255,0)');
      ctx.fillStyle = rg; ctx.fillRect(cx - rr, cy - rr, rr * 2, rr * 2);
    }
    // 室内窗帘/暗部隐约的竖向明暗（下半部）
    ctx.fillStyle = 'rgba(18,26,34,0.16)';
    ctx.fillRect(0, h * 0.62, w, h * 0.38);
  });
  const roughnessMap = canvasTexture(width, height, (ctx, w, h) => {
    ctx.fillStyle = '#101010'; ctx.fillRect(0, 0, w, h);
    const r2 = rng(seed + 13);
    for (let i = 0; i < 8; i++) {
      const x = r2() * w; const y = r2() * h; const rr = 30 + r2() * 70;
      const rg = ctx.createRadialGradient(x, y, 0, x, y, rr);
      rg.addColorStop(0, 'rgba(255,255,255,0.22)');
      rg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = rg; ctx.fillRect(x - rr, y - rr, rr * 2, rr * 2);
    }
  }, { srgb: false });
  return { map, roughnessMap };
}

// 金属竖向格栅/穿孔网幕墙（图书馆弧形主体）：细密竖向百叶条 + 水平楼层分缝带 + 轻微色差
export function meshScreenSurface({
  size = 512, seed = 71, cols = 64, rows = 8,
  base = '#b3b1aa', dark = '#6e6e69', band = '#8e8d87',
} = {}) {
  return surfaceSet(size, (m, r, b, w, h) => {
    const rand = rng(seed);
    m.fillStyle = base; m.fillRect(0, 0, w, h);
    const rv = 128; r.fillStyle = `rgb(${rv},${rv},${rv})`; r.fillRect(0, 0, w, h);
    b.fillStyle = '#808080'; b.fillRect(0, 0, w, h);
    const cw = w / cols;
    // 每根竖肋：左侧受光、右侧阴影，形成立体条感
    for (let i = 0; i < cols; i++) {
      const x = i * cw;
      const shade = 0.82 + rand() * 0.3;
      m.fillStyle = `rgba(255,252,240,${0.06 * shade})`;
      m.fillRect(x, 0, cw * 0.55, h);
      m.fillStyle = dark;
      m.globalAlpha = 0.42 + rand() * 0.25;
      m.fillRect(x + cw * 0.62, 0, cw * 0.36, h);
      m.globalAlpha = 1;
      // 凹凸：肋凸缝凹
      b.fillStyle = '#d8d8d8'; b.fillRect(x, 0, cw * 0.6, h);
      b.fillStyle = '#3a3a3a'; b.fillRect(x + cw * 0.62, 0, cw * 0.36, h);
      // 粗糙度：金属肋面较光滑，缝隙粗糙
      r.fillStyle = '#5c5c5c'; r.fillRect(x, 0, cw * 0.6, h);
      r.fillStyle = '#b8b8b8'; r.fillRect(x + cw * 0.62, 0, cw * 0.36, h);
    }
    // 水平楼层分缝带 + 每层板边阴影
    const bh = h / rows;
    for (let j = 0; j < rows; j++) {
      const y = j * bh;
      m.fillStyle = band; m.globalAlpha = 0.9; m.fillRect(0, y, w, bh * 0.11); m.globalAlpha = 1;
      m.fillStyle = 'rgba(30,30,28,0.35)'; m.fillRect(0, y + bh * 0.11, w, bh * 0.045);
      b.fillStyle = '#c8c8c8'; b.fillRect(0, y, w, bh * 0.11);
      r.fillStyle = '#d0d0d0'; r.fillRect(0, y, w, bh * 0.11);
    }
    // 整面轻微污渍
    for (let i = 0; i < 10; i++) {
      const x = rand() * w; const y = rand() * h; const rr = 40 + rand() * 80;
      const g = m.createRadialGradient(x, y, 0, x, y, rr);
      g.addColorStop(0, 'rgba(60,58,52,0.06)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      m.fillStyle = g; m.fillRect(x - rr, y - rr, rr * 2, rr * 2);
    }
  });
}

// 兼容旧调用：只要颜色图
export function glassTexture(opts = {}) {
  return glassSurface(opts).map;
}

// 兼容旧调用：只要颜色图
export function tileTexture(opts = {}) {
  return tileSurface(opts).map;
}

// 红棕色清水砖墙（1 m × 1 m / 4 列 × 14 行）：砖约 25 cm × 7 cm，颜色取自实拍砖墙
export function brickSurface({
  size = 1024, cols = 4, rows = 14, seed = 23,
  colors = ['#9c4f36', '#a65a3f', '#964830', '#aa5f44', '#8f442d', '#a3563b'],
  mortar = '#c2b29e',
} = {}) {
  return surfaceSet(size, (m, r, b, w, h) => {
    const rand = rng(seed);
    m.fillStyle = mortar; m.fillRect(0, 0, w, h);
    r.fillStyle = '#f2f2f2'; r.fillRect(0, 0, w, h); // 勾缝粗糙
    b.fillStyle = '#1a1a1a'; b.fillRect(0, 0, w, h); // 勾缝凹陷
    const bw = w / cols;
    const bh = h / rows;
    const gap = Math.max(2, Math.round(size * 0.0035));
    const hl = Math.max(1, Math.round(bh * 0.12));
    const bevel = Math.max(1, Math.round(bh * 0.09));
    for (let row = 0; row < rows; row++) {
      const off = row % 2 ? bw / 2 : 0;
      for (let col = -1; col <= cols; col++) {
        const color = colors[Math.floor(rand() * colors.length)];
        const rough = Math.round((0.72 + rand() * 0.2) * 255);
        const bump = Math.round(185 + rand() * 55);
        for (const wrap of [0, w, -w]) {
          const x = col * bw + off + wrap;
          const y = row * bh;
          if (x + bw < 0 || x > w) continue;
          // 颜色
          m.fillStyle = color;
          m.fillRect(x + gap, y + gap, bw - gap * 2, bh - gap * 2);
          m.fillStyle = 'rgba(255,235,215,0.10)';
          m.fillRect(x + gap, y + gap, bw - gap * 2, hl);
          m.fillStyle = 'rgba(0,0,0,0.16)';
          m.fillRect(x + gap, y + bh - gap - hl, bw - gap * 2, hl);
          // 粗糙度：每块砖不同，砖面比勾缝光滑
          r.fillStyle = `rgb(${rough},${rough},${rough})`;
          r.fillRect(x + gap, y + gap, bw - gap * 2, bh - gap * 2);
          // 凹凸：砖面凸起，四周倒角
          b.fillStyle = `rgb(${bump},${bump},${bump})`;
          b.fillRect(x + gap + bevel, y + gap + bevel, bw - gap * 2 - bevel * 2, bh - gap * 2 - bevel * 2);
          b.fillStyle = 'rgba(255,255,255,0.22)';
          b.fillRect(x + gap, y + gap, bw - gap * 2, bevel);
          b.fillStyle = 'rgba(0,0,0,0.25)';
          b.fillRect(x + gap, y + bh - gap - bevel, bw - gap * 2, bevel);
        }
      }
    }
    // 雨水冲刷留下的竖向色差
    for (let i = 0; i < 14; i++) {
      const x = rand() * w; const len = 60 + rand() * 220; const wd = 8 + rand() * 26;
      const g = m.createLinearGradient(0, 0, 0, len);
      g.addColorStop(0, 'rgba(50,25,15,0.10)');
      g.addColorStop(1, 'rgba(50,25,15,0)');
      m.fillStyle = g; m.fillRect(x, 0, wd, len);
    }
    for (let i = 0; i < size * 4; i++) {
      m.fillStyle = rand() < 0.55 ? 'rgba(40,20,10,0.07)' : 'rgba(255,220,190,0.05)';
      const rr = 0.6 + rand() * 2.0;
      m.fillRect(rand() * w, rand() * h, rr, rr);
    }
  });
}

// 兼容旧调用：只要颜色图
export function brickTexture(opts = {}) {
  return brickSurface(opts).map;
}

// 光伏阵列（一张贴图 = 8 × 4 块组件）
export function pvTexture({ width = 1024, height = 512, cols = 8, rows = 4 } = {}) {
  return canvasTexture(width, height, (ctx, w, h) => {
    ctx.fillStyle = '#c9ced2';
    ctx.fillRect(0, 0, w, h);
    const frame = Math.round(w * 0.006);
    const cw = (w - frame * 2) / cols;
    const ch = (h - frame * 2) / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = frame + c * cw;
        const y = frame + r * ch;
        const m = Math.round(cw * 0.035);
        const g = ctx.createLinearGradient(x, y, x + cw, y + ch);
        g.addColorStop(0, '#16294a');
        g.addColorStop(0.5, '#0f2039');
        g.addColorStop(1, '#1b3257');
        ctx.fillStyle = g;
        ctx.fillRect(x + m, y + m, cw - m * 2, ch - m * 2);
        ctx.strokeStyle = 'rgba(130,165,205,0.30)';
        ctx.lineWidth = 1;
        const cells = 6;
        for (let i = 1; i < cells; i++) {
          const xx = x + m + ((cw - m * 2) * i) / cells;
          ctx.beginPath();
          ctx.moveTo(xx, y + m);
          ctx.lineTo(xx, y + ch - m);
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.moveTo(x + m, y + ch / 2);
        ctx.lineTo(x + cw - m, y + ch / 2);
        ctx.stroke();
      }
    }
  });
}

// 招牌 / 海报：透明底或自有底色，clamp 不重复
export function makeSignTexture(width, height, paint) {
  return canvasTexture(width, height, paint, { clamp: true });
}

// 沿 x 逐字绘制（手动字距，避免依赖 ctx.letterSpacing），返回结束位置
export function drawSpacedText(ctx, text, x, y, gap = 0) {
  for (const ch of text) {
    ctx.fillText(ch, x, y);
    x += ctx.measureText(ch).width + gap;
  }
  return x;
}

export function measureSpacedText(ctx, text, gap = 0) {
  let w = 0;
  for (const ch of text) w += ctx.measureText(ch).width + gap;
  return w - gap;
}

// 圆角矩形
export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}