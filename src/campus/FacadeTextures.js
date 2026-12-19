import * as THREE from 'three';

// 程序化立面贴图：给「逐栋还原」的标杆楼用。
// 约定：tile / brick 贴图 1 张 = 1 m × 1 m，ExtrudeGeometry 的 UV 本身以米为单位，
// 所以 repeat 保持 1 即可得到真实尺度的砖缝和瓷砖缝；BoxGeometry 每个面 UV 0..1，
// 小构件（柱、门套）直接用，大构件请改用其它材质。
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function canvasTexture(width, height, paint, { repeat, clamp = false, anisotropy = 8 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  paint(ctx, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  if (repeat) texture.repeat.set(repeat[0], repeat[1]);
  texture.anisotropy = anisotropy;
  return texture;
}

// 5 cm 奶油色小方砖（1 m × 1 m / 20 × 20 片）：二食堂檐口招牌带、层间带、柱面
export function tileTexture({
  size = 1024, tiles = 20, seed = 11,
  colors = ['#e3d8c2', '#e7ddc8', '#dfd4bd', '#eae1cd', '#dcd0b8'],
  grout = '#c9bca4',
} = {}) {
  return canvasTexture(size, size, (ctx, w, h) => {
    const rand = rng(seed);
    ctx.fillStyle = grout;
    ctx.fillRect(0, 0, w, h);
    const step = w / tiles;
    const gap = Math.max(1, Math.round(size * 0.0022));
    const edge = Math.max(1, Math.round(step * 0.06));
    for (let row = 0; row < tiles; row++) {
      for (let col = 0; col < tiles; col++) {
        const x = col * step;
        const y = row * step;
        ctx.fillStyle = colors[Math.floor(rand() * colors.length)];
        ctx.fillRect(x + gap, y + gap, step - gap * 2, step - gap * 2);
        ctx.fillStyle = 'rgba(255,255,255,0.07)';
        ctx.fillRect(x + gap, y + gap, step - gap * 2, edge);
        ctx.fillStyle = 'rgba(0,0,0,0.05)';
        ctx.fillRect(x + gap, y + step - gap - edge, step - gap * 2, edge);
      }
    }
    for (let i = 0; i < size * 2; i++) {
      ctx.fillStyle = rand() < 0.5 ? 'rgba(70,60,45,0.035)' : 'rgba(255,255,255,0.035)';
      const r = 0.5 + rand() * 2.0;
      ctx.fillRect(rand() * w, rand() * h, r, r);
    }
  });
}

// 蓝色幕墙玻璃：竖向天空渐变 + 柔和的云影反光，配合 surface='glass' 的菲涅尔/分格提亮
export function glassTexture({ width = 512, height = 512, seed = 5 } = {}) {
  return canvasTexture(width, height, (ctx, w, h) => {
    const rand = rng(seed);
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#8fbbe3');
    g.addColorStop(0.32, '#4f8ec9');
    g.addColorStop(0.7, '#2f66a3');
    g.addColorStop(1, '#1f4b80');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // 斜向天空反光带
    ctx.save();
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = '#dcecff';
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      const x = rand() * w;
      const wd = 40 + rand() * 90;
      ctx.moveTo(x, 0);
      ctx.lineTo(x + wd, 0);
      ctx.lineTo(x + wd - h * 0.55, h);
      ctx.lineTo(x - h * 0.55, h);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    // 细颗粒噪点，避免纯色发假
    for (let i = 0; i < 2200; i++) {
      ctx.fillStyle = rand() < 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(10,30,60,0.05)';
      ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 2, 1 + rand() * 2);
    }
  });
}

// 红棕色清水砖墙（1 m × 1 m / 4 列 × 14 行）：砖约 25 cm × 7 cm
export function brickTexture({
  size = 1024, cols = 4, rows = 14, seed = 23,
  colors = ['#9d4b31', '#a9553a', '#b05c3e', '#97452c', '#a65136', '#b26044'],
  mortar = '#bfa98e',
} = {}) {
  return canvasTexture(size, size, (ctx, w, h) => {
    const rand = rng(seed);
    ctx.fillStyle = mortar;
    ctx.fillRect(0, 0, w, h);
    const bw = w / cols;
    const bh = h / rows;
    const gap = Math.max(2, Math.round(size * 0.003));
    const hl = Math.max(1, Math.round(bh * 0.12));
    for (let row = 0; row < rows; row++) {
      const off = row % 2 ? bw / 2 : 0;
      for (let col = -1; col <= cols; col++) {
        const color = colors[Math.floor(rand() * colors.length)];
        for (const wrap of [0, w, -w]) {
          const x = col * bw + off + wrap;
          const y = row * bh;
          if (x + bw < 0 || x > w) continue;
          ctx.fillStyle = color;
          ctx.fillRect(x + gap, y + gap, bw - gap * 2, bh - gap * 2);
          ctx.fillStyle = 'rgba(255,235,215,0.10)';
          ctx.fillRect(x + gap, y + gap, bw - gap * 2, hl);
          ctx.fillStyle = 'rgba(0,0,0,0.16)';
          ctx.fillRect(x + gap, y + bh - gap - hl, bw - gap * 2, hl);
        }
      }
    }
    for (let i = 0; i < size * 5; i++) {
      ctx.fillStyle = rand() < 0.55 ? 'rgba(40,20,10,0.08)' : 'rgba(255,220,190,0.06)';
      const r = 0.6 + rand() * 2.4;
      ctx.fillRect(rand() * w, rand() * h, r, r);
    }
  });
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