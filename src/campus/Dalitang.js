import * as THREE from 'three';
import {
  brickSurface, plasterSurface, windowGlassSurface, glassSurface,
} from './FacadeTextures.js';

// 大礼堂（C01）写实还原：依据校方 VR「大礼堂」实景 + 卫星航拍重建。
// 主立面（朝图书馆一侧）：橙红砖墙 + 左翼三条白框通高竖窗带 + 凸出砖垛竖排白字「礼堂」
// + 右半二层起大弧形蓝玻璃幕墙（橙红弧形挑檐收底、米白压顶）+ 底层米白圆柱柱廊与宽石台阶。
const PLINTH = 0.6;
const H = 19.0; // 檐口
const PARAPET = 1.3;
const COL_H = 6.0; // 底层柱廊高（二层楼面）
const RECESS = 4.0; // 底层柱廊进深
const R = 17.0; // 弧形幕墙角部半径
const BAND_H = 0.9; // 幕墙底部橙红弧形挑檐带高

export class Dalitang {
  constructor(building) {
    this.group = new THREE.Group();
    this.meshes = [];
    this.building = building;
    this.customFinish = true; // 自带写实材质，跳过统一调色板

    const mat = (o) => new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, ...o });
    const brickSet = brickSurface({
      cols: 4, rows: 14, seed: 311,
      colors: ['#b4543c', '#bc5c43', '#aa4b35', '#c06249', '#a54732', '#b7563e'],
      mortar: '#cbb6a2',
    });
    const creamSet = plasterSurface({ base: '#efeadf', seed: 313 });
    const trimSet = plasterSurface({ base: '#f5f1e8', seed: 315, rough: 0.76 });
    const roofSet = plasterSurface({ base: '#b9bdbb', seed: 317, rough: 0.9 });
    const baseSet = plasterSurface({ base: '#a8a6a0', seed: 319, rough: 0.9 });
    const winSet = windowGlassSurface({
      seed: 121, top: '#9fbccf', mid: '#5d82a0', bottom: '#33506b',
    });
    const lobbySet = windowGlassSurface({
      seed: 123, top: '#4e6d85', mid: '#273f53', bottom: '#142433',
    });
    const curtainSet = glassSurface({ seed: 125 });

    this.wall = mat({ ...brickSet, bumpScale: 0.8, envMapIntensity: 0.45 }); // 橙红砖墙
    this.wall.userData.meterUV = 1;
    this.wallLight = mat({ ...creamSet, envMapIntensity: 0.5 }); // 米白檐底/柱廊顶
    this.wallLight.userData.meterUV = 1;
    this.trim = mat({ ...trimSet, envMapIntensity: 0.55 }); // 米白石材线脚/压顶/窗框
    this.trim.userData.meterUV = 1;
    this.roof = mat({ color: 0xb9bdbb, roughness: 0.9, envMapIntensity: 0.35 }); // 浅灰金属屋面（纯色，避免大平面周期斑点）
    this.base = mat({ ...baseSet, envMapIntensity: 0.35 }); // 灰花岗岩台基/台阶
    this.base.userData.meterUV = 1;
    this.glass = new THREE.MeshStandardMaterial({
      ...curtainSet, roughness: 1.0, metalness: 0.55, envMapIntensity: 5.4, side: THREE.DoubleSide,
    }); // 弧形蓝玻璃幕墙
    this.glass.userData.surface = 'glass';
    this.windowGlass = new THREE.MeshStandardMaterial({
      ...winSet, roughness: 1.0, metalness: 0.55, envMapIntensity: 5.0, side: THREE.DoubleSide,
    });
    this.windowGlass.userData.surface = 'glass';
    this.darkGlass = new THREE.MeshStandardMaterial({
      ...lobbySet, roughness: 1.0, metalness: 0.55, envMapIntensity: 4.8, side: THREE.DoubleSide,
    }); // 门厅深色玻璃
    this.darkGlass.userData.surface = 'glass';
    this.mullion = mat({ color: 0x47545c, roughness: 0.42, metalness: 0.45, envMapIntensity: 2.4 }); // 幕墙深灰细梃
    this.band = mat({ color: 0xb8573f, roughness: 0.72, envMapIntensity: 0.45 }); // 橙红弧形挑檐带（纯色，弧面不走砖纹）
    this.frame = mat({ color: 0xe9e6df, roughness: 0.5, metalness: 0.2, envMapIntensity: 1.8 }); // 底层门白框

    const fit = fitFootprint(building.polygon, building);
    this.W = fit.depth; // 立面宽（建筑短边，约 54m）
    this.Dp = fit.length; // 礼堂进深（建筑长边，约 100m）
    this.group.rotation.y = fit.angle;
    this.group.position.set(building.x + fit.cx, 0, building.z + fit.cz);

    // 立面局部坐标系：+Z 为正面；再旋转 90° 使正面朝外轮廓的 +X（即图书馆方向）
    this.body = new THREE.Group();
    this.body.rotation.y = Math.PI / 2;
    this.group.add(this.body);

    this.build();
  }

  add(mesh) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = this.building;
    this.body.add(mesh);
    this.meshes.push(mesh);
    return mesh;
  }

  box(w, h, d, material, x, y, z, rotY = 0) {
    const geo = new THREE.BoxGeometry(w, h, d);
    if (material?.userData?.meterUV) scaleBoxUV(geo, w, h, d);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    return this.add(mesh);
  }

  cyl(r, h, material, x, y, z, seg = 20) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), material);
    mesh.position.set(x, y, z);
    return this.add(mesh);
  }

  build() {
    const W = this.W;
    const Dp = this.Dp;
    const front = Dp / 2;
    const eave = PLINTH + H;
    const soffitY = PLINTH + COL_H;
    const glassH = H - COL_H;
    const cx = W / 2 - R;
    const cz = front - R;

    // 台基
    this.box(W + 6, PLINTH, Dp + 6, this.base, 0, PLINTH / 2, 0);

    // 底层内凹门厅（前沿与右侧各退 RECESS，形成柱廊）
    this.box(W - RECESS, COL_H, Dp - RECESS, this.wall, -RECESS / 2, PLINTH + COL_H / 2, -RECESS / 2);

    // 二层以上主体：避开前右角，留出弧形幕墙角部
    this.box(W, glassH, Dp - R, this.wall, 0, soffitY + glassH / 2, -R / 2);
    this.box(W - R, glassH, R, this.wall, -R / 2, soffitY + glassH / 2, front - R / 2);

    // 右前角弧形玻璃幕墙（二层起，90°；底部 BAND_H 让给橙红弧形挑檐）
    const cyl = new THREE.Mesh(
      new THREE.CylinderGeometry(R, R, glassH - BAND_H, 48, 1, true, 0, Math.PI / 2),
      this.glass
    );
    cyl.position.set(cx, soffitY + BAND_H + (glassH - BAND_H) / 2, cz);
    this.add(cyl);

    // 幕墙底部橙红弧形挑檐带（实景：橙红弧带收底，下接米白檐底）
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(R + 0.16, R + 0.16, BAND_H, 48, 1, true, 0, Math.PI / 2),
      this.band
    );
    band.position.set(cx, soffitY + BAND_H / 2, cz);
    this.add(band);
    // 橙带下沿米白压边
    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(R + 0.22, R + 0.22, 0.16, 48, 1, true, 0, Math.PI / 2),
      this.trim
    );
    rim.position.set(cx, soffitY + 0.08, cz);
    this.add(rim);
    // 柱廊顶米白檐底（朝下的四分之一圆盘）
    this.quarterDisc(cx, cz, R - 0.05, soffitY - 0.01, this.wallLight, true);

    // 幕墙深灰细梃：12 竖分格 + 3 道横分格
    const mull = 12;
    const gTop = soffitY + glassH;
    for (let i = 0; i <= mull; i++) {
      const t = (Math.PI / 2) * (i / mull);
      const mx = cx + (R + 0.05) * Math.sin(t);
      const mz = cz + (R + 0.05) * Math.cos(t);
      this.box(0.09, glassH - BAND_H, 0.09, this.mullion, mx, soffitY + BAND_H + (glassH - BAND_H) / 2, mz);
    }
    for (let k = 1; k <= 3; k++) {
      const y = soffitY + BAND_H + ((glassH - BAND_H) * k) / 4;
      const ring = new THREE.Mesh(
        new THREE.CylinderGeometry(R + 0.07, R + 0.07, 0.1, 48, 1, true, 0, Math.PI / 2),
        this.mullion
      );
      ring.position.set(cx, y, cz);
      this.add(ring);
    }

    // 弧形压顶与角部屋面
    const capRing = new THREE.Mesh(
      new THREE.CylinderGeometry(R + 0.14, R + 0.14, PARAPET, 48, 1, true, 0, Math.PI / 2),
      this.trim
    );
    capRing.position.set(cx, eave + PARAPET / 2, cz);
    this.add(capRing);
    this.quarterDisc(cx, cz, R + 0.14, eave + 0.15, this.roof);
    // 弧顶米白压顶帽带
    const capTop = new THREE.Mesh(
      new THREE.CylinderGeometry(R + 0.3, R + 0.3, 0.26, 48, 1, true, 0, Math.PI / 2),
      this.trim
    );
    capTop.position.set(cx, gTop + PARAPET + 0.02, cz);
    this.add(capTop);

    // 平屋面 + 女儿墙
    this.box(W, 0.3, Dp - R, this.roof, 0, eave + 0.15, -R / 2);
    this.box(W - R, 0.3, R, this.roof, -R / 2, eave + 0.15, front - R / 2);
    this.box(0.5, PARAPET, Dp + 0.5, this.trim, -W / 2 - 0.1, eave + PARAPET / 2, 0);
    this.box(W + 0.5, PARAPET, 0.5, this.trim, 0, eave + PARAPET / 2, -Dp / 2 - 0.1);
    this.box(W - R + 0.5, PARAPET, 0.5, this.trim, -R / 2, eave + PARAPET / 2, front + 0.1);
    this.box(0.5, PARAPET, Dp - R + 0.5, this.trim, W / 2 + 0.1, eave + PARAPET / 2, -R / 2);

    // 底层柱廊：6 根米白圆柱沿弧线支撑弧形幕墙（方础 + 圆柱 + 柱头）
    for (const deg of [6, 22, 38, 54, 70, 86]) {
      const t = (deg * Math.PI) / 180;
      const px = cx + (R - 1.6) * Math.sin(t);
      const pz = cz + (R - 1.6) * Math.cos(t);
      this.cyl(0.42, COL_H - 0.5, this.trim, px, PLINTH + 0.25 + (COL_H - 0.5) / 2, pz, 18);
      this.box(1.15, 0.25, 1.15, this.trim, px, PLINTH + 0.125, pz);
      this.box(1.05, 0.25, 1.05, this.trim, px, PLINTH + COL_H - 0.125, pz);
    }

    // 门厅玻璃门（内凹墙面）：深色玻璃 + 白框立挺 + 白门楣
    const doorX = cx - 1;
    this.box(22, 3.8, 0.3, this.darkGlass, doorX, PLINTH + 1.9, front - RECESS - 0.02);
    for (let i = 0; i <= 7; i++) {
      this.box(0.14, 3.8, 0.36, this.frame, doorX - 11 + (22 * i) / 7, PLINTH + 1.9, front - RECESS + 0.02);
    }
    this.box(22.3, 0.3, 0.42, this.frame, doorX, PLINTH + 3.95, front - RECESS + 0.02);

    // 入口宽石台阶：6 级，从台基外沿向广场（+Z）下叠
    const stepN = 6;
    const stepRise = PLINTH / stepN;
    const stepTread = 0.5;
    for (let k = 0; k < stepN; k++) {
      const h = (k + 1) * stepRise;
      const z = front + 3.0 + stepTread / 2 + (stepN - 1 - k) * stepTread;
      this.box(30, h, stepTread, this.base, cx - 1, h / 2, z);
    }

    // 中部凸出砖墙（竖向「礼堂」白字）
    const signX = -2.0;
    this.box(13, H + 1.2, 2.6, this.wall, signX, PLINTH + (H + 1.2) / 2, front + 1.3);
    this.box(13.6, 0.5, 3.0, this.trim, signX, PLINTH + H + 1.2, front + 1.3);
    this.buildSign(signX, front + 2.62);

    // 左侧三组白框通高竖窗带（双列 × 多层分格）
    for (const x of [-W / 2 + 6, -W / 2 + 11, -W / 2 + 16]) {
      this.box(2.0, 12.4, 0.16, this.trim, x, PLINTH + 10.0, front + 0.04);
      this.box(1.66, 12.06, 0.10, this.glass, x, PLINTH + 10.0, front + 0.09);
      for (let r = 1; r <= 4; r++) {
        this.box(1.66, 0.14, 0.14, this.trim, x, PLINTH + 10.0 - 6.03 + r * (12.06 / 5), front + 0.11);
      }
      this.box(0.12, 12.06, 0.14, this.trim, x, PLINTH + 10.0, front + 0.11);
    }
    // 背立面窄窗
    for (let i = 0; i < 5; i++) {
      this.box(1.0, 5.5, 0.14, this.glass, -W / 2 + 8 + i * 9, PLINTH + H - 4.2, -Dp / 2 - 0.04);
    }

    // 屋面设备：中部浅灰大跨屋盖 + 东西端两条红顶（卫星明暗分区）
    this.box(W * 0.62, 1.4, Dp * 0.36, this.trim, 0, eave + 1, -0.015 * Dp);
    for (const side of [-1, 1]) {
      this.box(W * 0.113, 1.7, Dp * 0.23, this.wall, side * W * 0.34, eave + 1.15, -Dp * 0.295);
      for (let j = 0; j < 4; j++) {
        const z = -Dp * 0.33 + j * Dp * 0.125;
        this.box(0.18, 12.4, 1.04, this.darkGlass, side * (W / 2 + 0.02), 9.5, z);
      }
    }
  }

  // 四分之一圆盘（down=true 时朝下，用于檐底）
  quarterDisc(cx, cz, r, y, material, down = false) {
    const pos = [];
    const seg = 40;
    for (let i = 0; i < seg; i++) {
      const t0 = (Math.PI / 2) * (i / seg);
      const t1 = (Math.PI / 2) * ((i + 1) / seg);
      const x0 = cx + r * Math.sin(t0);
      const z0 = cz + r * Math.cos(t0);
      const x1 = cx + r * Math.sin(t1);
      const z1 = cz + r * Math.cos(t1);
      if (down) pos.push(cx, y, cz, x1, y, z1, x0, y, z0);
      else pos.push(cx, y, cz, x0, y, z0, x1, y, z1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    this.add(new THREE.Mesh(g, material));
  }

  buildSign(x, z) {
    const canvas = document.createElement('canvas');
    canvas.width = 260;
    canvas.height = 720;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = '700 215px "KaiTi", "STKaiti", "Microsoft YaHei", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f4efe6';
    ['礼', '堂'].forEach((ch, i) => {
      ctx.fillText(ch, 130, 210 + i * 300);
    });
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 6.8), material);
    mesh.position.set(x, PLINTH + 15.4, z);
    this.add(mesh);
  }
}

function scaleBoxUV(geo, w, h, d) {
  const uv = geo.attributes.uv;
  const faces = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]; // +x -x +y -y +z -z
  for (let f = 0; f < 6; f++) {
    const [du, dv] = faces[f];
    for (let k = 0; k < 4; k++) {
      const i = f * 4 + k;
      uv.setXY(i, uv.getX(i) * du, uv.getY(i) * dv);
    }
  }
  uv.needsUpdate = true;
}

// 用轮廓最长边拟合局部坐标：返回长、进深、朝向及中心偏移
function fitFootprint(polygon, building) {
  let bestLen2 = 0;
  let angle = 0;
  let cos = 1;
  let sin = 0;
  for (let i = 0; i < polygon.length; i++) {
    const [x1, z1] = polygon[i];
    const [x2, z2] = polygon[(i + 1) % polygon.length];
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len2 = dx * dx + dz * dz;
    if (len2 > bestLen2) {
      bestLen2 = len2;
      const len = Math.sqrt(len2);
      cos = dx / len;
      sin = -dz / len;
      angle = Math.atan2(-dz, dx);
    }
  }

  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const [x, z] of polygon) {
    const dx = x - building.x;
    const dz = z - building.z;
    const u = dx * cos - dz * sin;
    const v = dx * sin + dz * cos;
    minU = Math.min(minU, u);
    maxU = Math.max(maxU, u);
    minV = Math.min(minV, v);
    maxV = Math.max(maxV, v);
  }

  const cu = (minU + maxU) / 2;
  const cv = (minV + maxV) / 2;
  return {
    length: maxU - minU,
    depth: maxV - minV,
    angle,
    cx: cu * cos + cv * sin,
    cz: -cu * sin + cv * cos,
  };
}