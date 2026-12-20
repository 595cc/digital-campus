import * as THREE from 'three';
import {
  brickSurface, glassSurface, windowGlassSurface, plasterSurface, makeSignTexture,
  drawSpacedText, measureSpacedText,
} from './FacadeTextures.js';

// 一食堂（C20）还原版：依据校方 VR 全景「一食堂 / 世纪华联超市」实景 + 卫星影像重建。
// 三层餐饮/商业综合体：首层橙红清水砖墙裙 + 内凹灰蓝玻璃店面，米白横带过渡；
// 二层米白墙成排白框蓝灰窗；三层通长蓝反射玻璃幕墙（世纪华联超市层，贴蓝色海报）；
// 顶部白色铝板招牌带（竖缝），蓝色大字「世纪华联超市」，板带下沿一条蓝线；
// 东南沿街面东端为室外自动扶梯：半透明蓝玻璃弧拱罩 + 白色钢桁架/斜撑，底部白色半圆拱门头
// 与涂鸦矮墙；屋面两组长条天窗、东南端白框玻璃楼梯间与排气管。
const H = 15; // 三层
const PLINTH = 0.6;
const PARAPET = 1.0;

export class Canteen1 {
  constructor(building) {
    this.group = new THREE.Group();
    this.meshes = [];
    this.building = building;
    this.customFinish = true; // 自带写实材质，跳过统一调色板

    // 程序化 PBR 贴图组（颜色 + 粗糙度 + 凹凸）
    const brickSet = brickSurface({
      cols: 5, rows: 15, seed: 121,
      colors: ['#c06a48', '#c97754', '#b45f3f', '#cd7d59', '#b96647', '#c4714f'],
      mortar: '#d8c4b0',
    });
    const creamSet = plasterSurface({ base: '#e8e4da', seed: 123 });
    const whiteSet = plasterSurface({ base: '#f2f0ea', seed: 125, streak: 'rgba(80,74,62,0.04)' });
    const roofSet = plasterSurface({ base: '#bdbdba', seed: 127, rough: 0.92 });
    const baseSet = plasterSurface({ base: '#a9a6a0', seed: 129, rough: 0.9 });
    const winSet = windowGlassSurface({ seed: 35 });
    const storeSet = windowGlassSurface({ seed: 37, top: '#7b96ab', mid: '#4a6478', bottom: '#2e4254' });
    const curtainSet = glassSurface({ seed: 41 });
    for (const t of [curtainSet.map, curtainSet.roughnessMap]) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(3, 1);
    }
    const mat = (o) => new THREE.MeshStandardMaterial({
      roughness: 1, metalness: 0, side: THREE.DoubleSide, ...o,
    });

    this.wall = mat({ ...creamSet, envMapIntensity: 0.45 });
    this.wallLight = mat({ ...creamSet, envMapIntensity: 0.45 });
    this.trim = mat({ ...whiteSet, envMapIntensity: 0.5 });
    this.brick = mat({ ...brickSet, bumpScale: 0.9, envMapIntensity: 0.45 });
    this.brick.userData.meterUV = 1;
    this.glass = new THREE.MeshStandardMaterial({
      ...curtainSet, roughness: 1.0, metalness: 0.55, envMapIntensity: 5.4, side: THREE.DoubleSide,
    }); // 三层通长幕墙
    this.glass.userData.surface = 'glass';
    this.windowGlass = new THREE.MeshStandardMaterial({
      ...winSet, roughness: 1.0, metalness: 0.55, envMapIntensity: 5.2, side: THREE.DoubleSide,
    });
    this.windowGlass.userData.surface = 'glass';
    this.darkGlass = new THREE.MeshStandardMaterial({
      ...storeSet, roughness: 1.0, metalness: 0.55, envMapIntensity: 5.0, side: THREE.DoubleSide,
    }); // 首层店面 / 玻璃门
    this.darkGlass.userData.surface = 'glass';
    this.roof = mat({ ...roofSet, envMapIntensity: 0.35 });
    this.base = mat({ ...baseSet, envMapIntensity: 0.35 });
    this.dark = mat({ color: 0x3d4244, roughness: 0.5, metalness: 0.35, envMapIntensity: 2.2 });
    this.blue = mat({ color: 0x2b6aa3, roughness: 0.4, metalness: 0.35, envMapIntensity: 2.6 }); // 蓝色腰线
    this.metal = mat({ color: 0xdadcdc, roughness: 0.32, metalness: 0.5, envMapIntensity: 3.2 }); // 扶梯钢架/扶手
    this.canopyGlass = new THREE.MeshStandardMaterial({
      color: 0xa3c0d4, transparent: true, opacity: 0.34, roughness: 0.1, metalness: 0.3,
      envMapIntensity: 4.6, side: THREE.DoubleSide, depthWrite: false,
    }); // 扶梯弧拱玻璃罩

    this.group.position.set(building.x, 0, building.z);
    this.poly = building.polygon.map(([x, z]) => [x - building.x, z - building.z]);
    this.c = centroid(this.poly);

    this.build();
  }

  add(mesh) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = this.building;
    this.group.add(mesh);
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

  extrude(points, height, material, y0) {
    const shape = new THREE.Shape();
    const pts = ensureCCW(points.map(([x, z]) => [x, -z]));
    shape.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
    const mesh = new THREE.Mesh(geo, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = y0;
    return this.add(mesh);
  }

  // 环形拉伸：外轮廓 + 内孔，用于女儿墙等一圈薄墙
  extrudeRing(outer, inner, height, material, y0) {
    const shape = new THREE.Shape();
    const o = ensureCCW(outer.map(([x, z]) => [x, -z]));
    shape.moveTo(o[0][0], o[0][1]);
    for (let i = 1; i < o.length; i++) shape.lineTo(o[i][0], o[i][1]);
    shape.closePath();
    const hole = new THREE.Path();
    const h = ensureCCW(inner.map(([x, z]) => [x, -z]));
    hole.moveTo(h[0][0], h[0][1]);
    for (let i = 1; i < h.length; i++) hole.lineTo(h[i][0], h[i][1]);
    hole.closePath();
    shape.holes.push(hole);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
    const mesh = new THREE.Mesh(geo, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = y0;
    return this.add(mesh);
  }

  build() {
    const poly = this.poly;
    const c = this.c;

    // 台基 + 主体
    this.extrude(scalePoly(poly, c, 1.02), PLINTH, this.base, 0);
    this.extrude(poly, H, this.wall, PLINTH);

    // 白色横带：首层顶、二层顶、玻璃幕墙顶（顶部剩下为超市招牌白色板材带）
    const band = scalePoly(poly, c, 1.008);
    this.extrude(band, 0.5, this.trim, PLINTH + 3.7);
    this.extrude(band, 0.4, this.trim, PLINTH + 7.2);
    this.extrude(band, 0.5, this.trim, PLINTH + 11.7);
    // 顶部白色板材带的分缝线
    for (const y of [13.0, 13.8]) {
      this.extrude(scalePoly(poly, c, 1.004), 0.14, this.base, PLINTH + y);
    }

    // 首层橙红清水砖墙裙（0.6~4.3m）贴各外墙外皮，替代纯色墙体
    for (const e of this.edges()) {
      if (e.len < 4) continue;
      this.box(e.len, 3.7, 0.12, this.brick, e.mx + e.nx * 0.06, PLINTH + 1.85, e.mz + e.nz * 0.06, e.rot);
    }
    // 顶部板带下沿蓝色腰线（实拍：3F 幕墙顶与白色板带之间一条蓝线）
    for (const e of this.edges()) {
      if (e.len < 8) continue;
      this.box(e.len - 0.5, 0.22, 0.14, this.blue, e.mx + e.nx * 0.14, PLINTH + 11.74, e.mz + e.nz * 0.14, e.rot);
    }
    // 女儿墙需做成环形薄墙：若直接实心拉伸会形成盖板，把屋面天窗和设备全部遮住
    this.extrudeRing(
      scalePoly(poly, c, 1.012),
      scalePoly(poly, c, 0.994),
      PARAPET,
      this.trim,
      PLINTH + H
    );
    this.extrude(scalePoly(poly, c, 1.002), 0.2, this.roof, PLINTH + H + 0.02);

    // 二层成排窗洞 + 三层通长玻璃幕墙 + 白色竖梃
    this.buildUpperWindows(poly, c);
    this.buildCurtain(poly, c);

    // 两个主入口：分别朝创新创业学院（东北）与 A 区宿舍（西南）
    // 东南侧不设门，作为沿街店面并布置电动车梯
    this.buildEntrance(0.747, -0.663, false);
    this.buildEntrance(-0.978, 0.207, true);
    this.buildStorefront();
    this.buildEscalator();
    this.buildTopSign();

    // 东南端略高的白框玻璃体量 + 排气管
    this.box(10, 6, 9, this.wallLight, 25, PLINTH + H + 3.0, 8, 0.6);
    this.box(7.2, 5.0, 0.25, this.glass, 27.6, PLINTH + H + 2.9, 11.7, 0.6);
    for (const dx of [-1.8, 0, 1.8]) {
      this.box(0.16, 5.0, 0.32, this.trim, 27.6 + dx * 0.825, PLINTH + H + 2.9, 11.7 - dx * 0.565, 0.6);
    }
    this.box(0.9, 9.0, 0.9, this.trim, 30.5, PLINTH + H + 4.5, 12.5, 0.6);

    // 屋面长条天窗：卫星影像为两组各 4 道，平行于东南主入口立面（CD 边）布置，
    // 中间留出约 8m 的白色检修带
    const axisDx = 33.4;
    const axisDz = -20.2;
    const aLen = Math.hypot(axisDx, axisDz);
    const ux = axisDx / aLen;
    const uz = axisDz / aLen;
    const pxv = -uz;
    const pzv = ux;
    const axis = Math.atan2(-uz, ux);
    // 轮廓形心偏向西北端，天窗组需沿轴向东南平移，避免端头穿出屋面
    const along = 7.8;
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const off = side * (4.25 + i * 3.5);
        const px = c[0] + pxv * off + ux * along;
        const pz = c[1] + pzv * off + uz * along;
        this.box(26, 0.4, 1.9, this.trim, px, PLINTH + H + 0.32, pz, axis);
        this.box(25, 0.18, 1.3, this.darkGlass, px, PLINTH + H + 0.52, pz, axis);
      }
    }

    // 屋面设备：放在两组天窗之间的白色检修带上，避免压在天窗上
    this.box(4.2, 1.4, 3.2, this.trim, c[0] + ux * -4, PLINTH + H + 0.7, c[1] + uz * -4, axis);
    this.box(3.6, 1.2, 2.8, this.trim, c[0] + ux * 9, PLINTH + H + 0.6, c[1] + uz * 9, axis);
  }

  // 东南沿街立面顶部白色板带上的蓝色大字「世纪华联超市」+ 三层幕墙中段蓝色海报
  buildTopSign() {
    const edge = this.pickEdge(0.518, 0.856);
    if (!edge) return;
    const { len, faceRot, at } = edge;

    const tex = makeSignTexture(1024, 160, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#2e6cab';
      ctx.font = '800 118px "Microsoft YaHei", "Noto Sans SC", sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const text = '世纪华联超市';
      const gap = 26;
      const tw = measureSpacedText(ctx, text, gap);
      drawSpacedText(ctx, text, (w - tw) / 2, h / 2 + 6, gap);
    });
    const signMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
    const [sx, sz] = at(0.47, 0.16);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(19.2, 3.0), signMat);
    sign.position.set(sx, PLINTH + 13.85, sz);
    sign.rotation.y = faceRot;
    this.add(sign);

    // 三层幕墙上的蓝色促销海报（实拍为整幅蓝色画面，白色标题块）
    const posterTex = makeSignTexture(512, 256, (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, '#2f7fc4');
      g.addColorStop(0.55, '#1e5fa8');
      g.addColorStop(1, '#1a4c8f');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.fillRect(38, 44, 260, 46);
      ctx.fillRect(38, 112, 190, 26);
      ctx.fillStyle = 'rgba(255,214,64,0.95)';
      ctx.fillRect(38, 166, 150, 40);
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.beginPath();
      ctx.arc(408, 128, 62, 0, Math.PI * 2);
      ctx.fill();
    });
    const posterMat = new THREE.MeshBasicMaterial({ map: posterTex, transparent: true });
    const [px, pz] = at(0.44, 0.22);
    const poster = new THREE.Mesh(new THREE.PlaneGeometry(6.2, 2.9), posterMat);
    poster.position.set(px, PLINTH + 9.7, pz);
    poster.rotation.y = faceRot;
    this.add(poster);
  }

  // 三层（8.35~12.25m）通长玻璃幕墙（超市层）
  buildCurtain(poly, c) {
    const n = poly.length;
    for (let i = 0; i < n; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % n];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 4) continue;
      const mx = (a[0] + b[0]) / 2;
      const mz = (a[1] + b[1]) / 2;
      let nx = dz / len;
      let nz = -dx / len;
      if (nx * (mx - c[0]) + nz * (mz - c[1]) < 0) {
        nx = -nx;
        nz = -nz;
      }
      const rot = Math.atan2(-dz, dx);
      const y = PLINTH + 9.7;
      this.box(len - 0.7, 3.9, 0.2, this.glass, mx + nx * 0.07, y, mz + nz * 0.07, rot);
      // 横向中梃
      this.box(len - 0.7, 0.18, 0.28, this.trim, mx + nx * 0.1, y, mz + nz * 0.1, rot);
      // 竖向分格
      const cols = Math.max(1, Math.round((len - 1.2) / 3.0));
      for (let k = 1; k < cols; k++) {
        const t = k / cols;
        this.box(0.16, 3.9, 0.28, this.trim, a[0] + dx * t + nx * 0.1, y, a[1] + dz * t + nz * 0.1, rot);
      }
    }
  }

  // 二层实墙上的成排方窗
  buildUpperWindows(poly, c) {
    const n = poly.length;
    for (let i = 0; i < n; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % n];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 8) continue;
      const mx = (a[0] + b[0]) / 2;
      const mz = (a[1] + b[1]) / 2;
      let nx = dz / len;
      let nz = -dx / len;
      if (nx * (mx - c[0]) + nz * (mz - c[1]) < 0) {
        nx = -nx;
        nz = -nz;
      }
      const rot = Math.atan2(-dz, dx);
      const count = Math.max(2, Math.floor((len - 2) / 3.2));
      for (let k = 0; k < count; k++) {
        const t = 0.5 + ((k - (count - 1) / 2) * 3.2) / len;
        const px = a[0] + dx * t + nx * 0.06;
        const pz = a[1] + dz * t + nz * 0.06;
        this.box(2.3, 2.0, 0.14, this.windowGlass, px, PLINTH + 5.65, pz, rot);
        // 白色窗框四边（上、下、左、右）
        this.box(2.5, 0.12, 0.2, this.trim, px, PLINTH + 6.7, pz, rot);
        this.box(2.5, 0.14, 0.22, this.trim, px, PLINTH + 4.62, pz, rot);
        const tx = dx / len * 1.2 * 0.5;
        const tz = dz / len * 1.2 * 0.5;
        this.box(0.12, 2.0, 0.2, this.trim, px - tx, PLINTH + 5.65, pz - tz, rot);
        this.box(0.12, 2.0, 0.2, this.trim, px + tx, PLINTH + 5.65, pz + tz, rot);
      }
    }
  }

  // 各外墙边：长度、中点、外法线、沿边旋转角（local x 对齐边向量）
  edges() {
    const poly = this.poly;
    const c = this.c;
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      const mx = (a[0] + b[0]) / 2;
      const mz = (a[1] + b[1]) / 2;
      let nx = dz / len;
      let nz = -dx / len;
      if (nx * (mx - c[0]) + nz * (mz - c[1]) < 0) {
        nx = -nx;
        nz = -nz;
      }
      out.push({ a, b, dx, dz, len, mx, mz, nx, nz, rot: Math.atan2(-dz, dx) });
    }
    return out;
  }

  // 按朝向挑选外墙边：返回边起点/终点、外法线、沿边旋转角与取点函数
  pickEdge(dirX, dirZ) {
    const poly = this.poly;
    const c = this.c;
    let best = null;
    let bestDot = -Infinity;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 10) continue;
      const mx = (a[0] + b[0]) / 2;
      const mz = (a[1] + b[1]) / 2;
      let nx = dz / len;
      let nz = -dx / len;
      if (nx * (mx - c[0]) + nz * (mz - c[1]) < 0) {
        nx = -nx;
        nz = -nz;
      }
      const dot = nx * dirX + nz * dirZ;
      if (dot > bestDot) {
        bestDot = dot;
        best = {
          a, b, len, dx, dz, nx, nz,
          rot: Math.atan2(-dz, dx),      // 沿边盒体：local x 对齐边向量
          faceRot: Math.atan2(nx, nz),   // 朝外贴片：Plane 正面朝外法线
          at: (t, off = 0) => [a[0] + dx * t + nx * off, a[1] + dz * t + nz * off],
        };
      }
    }
    return best;
  }

  // 主入口：按朝向选边，底层双开玻璃门 + 白门框 + 雨棚 + 台阶（可选楼名牌）
  buildEntrance(dirX, dirZ, withSign) {
    const edge = this.pickEdge(dirX, dirZ);
    if (!edge) return;
    const { dx, dz, len, rot, faceRot, at } = edge;

    // 底层玻璃门
    const [gx, gz] = at(0.5, 0.08);
    this.box(7.2, 3.4, 0.25, this.darkGlass, gx, PLINTH + 1.7, gz, rot);
    // 门框：中间双开门缝 + 两侧边梃
    for (const tx of [-0.25, 0, 0.25]) {
      const [px, pz] = at(0.5 + (tx * 7.2) / len, 0.12);
      this.box(tx === 0 ? 0.12 : 0.22, 3.4, 0.34, this.trim, px, PLINTH + 1.7, pz, rot);
    }
    const [lx, lz] = at(0.5, 0.1);
    this.box(7.6, 0.3, 0.3, this.trim, lx, PLINTH + 3.55, lz, rot);

    // 挑出雨棚 + 两根撑杆
    const [cx, cz] = at(0.5, 2.1);
    this.box(9.0, 0.5, 4.0, this.trim, cx, PLINTH + 3.9, cz, rot);
    for (const t of [0.5 - 3.8 / len, 0.5 + 3.8 / len]) {
      const [px, pz] = at(t, 3.95);
      this.box(0.22, 4.2, 0.22, this.trim, px, 2.1, pz);
    }

    // 门前两级台阶（台基高 0.6m）
    for (const [off, h] of [[2.2, 0.44], [3.2, 0.22]]) {
      const [sx, sz] = at(0.5, off);
      this.box(9.4, h, 1.0, this.base, sx, h / 2, sz, rot);
    }

    // 楼名牌挂在雨棚前缘外侧
    if (withSign) {
      const [sx, sz] = at(0.5, 4.3);
      this.buildSign(sx, PLINTH + 4.0, sz, faceRot);
    }
  }

  // 东南侧沿街店面：底层通长玻璃 + 白色竖梃（侧边不设门）
  buildStorefront() {
    const edge = this.pickEdge(0.518, 0.856);
    if (!edge) return;
    const { len, rot, at } = edge;
    const [gx, gz] = at(0.5, 0.08);
    this.box(len - 2.2, 3.3, 0.22, this.darkGlass, gx, PLINTH + 1.75, gz, rot);
    const cols = Math.max(2, Math.round((len - 2) / 4.2));
    for (let k = 1; k < cols; k++) {
      const t = 0.5 + ((k - cols / 2) * 4.2) / len;
      const [px, pz] = at(t, 0.12);
      this.box(0.28, 3.3, 0.3, this.trim, px, PLINTH + 1.75, pz, rot);
    }
    // 砖柱：沿街立面两端墩柱 + 中间三根砖柱，把通长玻璃分成店面开间
    const piers = [
      [0.5 - (len / 2 - 2.0) / len, 2.6],
      [0.30, 1.1],
      [0.52, 1.1],
      [0.74, 1.1],
      [0.5 + (len / 2 - 2.0) / len, 2.6],
    ];
    for (const [t, w] of piers) {
      const [px, pz] = at(t, 0.16);
      this.box(w, 3.7, 0.3, this.brick, px, PLINTH + 1.85, pz, rot);
    }
  }

  // 东南侧室外自动扶梯：弧形玻璃罩 + 梯级/扶手 + 高端钢支架
  // 依据 VR 实景：沿东南立面东端斜向布置，低端在地面、高端接到三层超市层
  buildEscalator() {
    const edge = this.pickEdge(0.518, 0.856);
    if (!edge) return;
    const { dx, dz, len, nx, nz, at } = edge;
    const ex = dx / len;
    const ez = dz / len;

    const L = 17; // 水平投影长度
    const W = 2.6; // 梯宽
    const H0 = 0.45; // 低端梯级面高度
    const H1 = 9.0; // 高端梯级面高度
    const t0 = 0.7; // 沿边中心（靠东南端）
    const slopeLen = Math.hypot(L, H1 - H0);
    const angle = Math.atan2(H1 - H0, L);

    const tLow = t0 - L / 2 / len;
    const tHigh = t0 + L / 2 / len;
    const [ox, oz] = at(tLow, W / 2 + 0.3);

    // 梯段局部坐标系：+x 沿坡向上升，+z 沿立面外法线，+y 垂直梯段
    const origin = new THREE.Vector3(ox, H0, oz);
    const axis = new THREE.Vector3(ex * Math.cos(angle), Math.sin(angle), ez * Math.cos(angle)).normalize();
    const side = new THREE.Vector3(nx, 0, nz).normalize();
    const up = new THREE.Vector3().crossVectors(side, axis).normalize();
    const group = new THREE.Group();
    group.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(axis, up, side));
    group.position.copy(origin);
    this.group.add(group);

    const eb = (w, h, d, x, y, z, material) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData = this.building;
      group.add(mesh);
      this.meshes.push(mesh);
      return mesh;
    };
    // 梯段局部点 → 食堂局部坐标
    const p = (x, y, z) => [
      origin.x + axis.x * x + up.x * y + side.x * z,
      origin.y + axis.y * x + up.y * y + side.y * z,
      origin.z + axis.z * x + up.z * y + side.z * z,
    ];

    // 桁架底板、梯级面与踏步线
    eb(slopeLen, 0.55, W, slopeLen / 2, -0.5, 0, this.wallLight);
    eb(slopeLen, 0.12, W - 0.3, slopeLen / 2, -0.1, 0, this.base);
    eb(slopeLen - 2.2, 0.12, W - 1.2, slopeLen / 2, 0.02, 0, this.wall);
    for (let i = 0; i < 14; i++) {
      const sx = 1.1 + (i / 13) * (slopeLen - 2.4);
      eb(0.08, 0.05, W - 1.25, sx, 0.1, 0, this.base);
    }
    // 两侧栏板玻璃 + 白色扶手
    for (const zs of [-1, 1]) {
      eb(slopeLen, 1.0, 0.07, slopeLen / 2, 0.55, zs * (W / 2 - 0.05), this.darkGlass);
      eb(slopeLen, 0.1, 0.13, slopeLen / 2, 1.14, zs * (W / 2 - 0.05), this.metal);
    }

    // 弧形玻璃罩：沿坡向的一排弧面板 + 白色弧形肋
    const R = 1.7;
    const arcY = 0.85;
    const segs = 8;
    const chord = 2 * R * Math.sin(Math.PI / (2 * segs));
    const canopyMat = this.canopyGlass;
    for (let k = 0; k < segs; k++) {
      const th = ((k + 0.5) / segs) * Math.PI;
      const strip = new THREE.Mesh(new THREE.BoxGeometry(slopeLen, 0.05, chord), canopyMat);
      strip.position.set(slopeLen / 2, arcY + R * Math.sin(th), R * Math.cos(th));
      strip.rotation.x = Math.PI / 2 - th;
      strip.userData = this.building;
      group.add(strip);
      this.meshes.push(strip);
    }
    for (const rx of [0.15, slopeLen * 0.25, slopeLen * 0.5, slopeLen * 0.75, slopeLen - 0.15]) {
      for (let k = 0; k < segs; k++) {
        const th = ((k + 0.5) / segs) * Math.PI;
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, chord), this.trim);
        bar.position.set(rx, arcY + R * Math.sin(th), R * Math.cos(th));
        bar.rotation.x = Math.PI / 2 - th;
        bar.userData = this.building;
        group.add(bar);
        this.meshes.push(bar);
      }
    }
    eb(slopeLen, 0.08, 0.1, slopeLen / 2, arcY + R, 0, this.trim);

    // 高端钢支架：两侧立柱 + 斜撑（对应实景白色支撑架）
    for (const zs of [-1, 1]) {
      const zz = zs * (W / 2 - 0.25);
      const tA = p(slopeLen - 2.6, -0.78, zz);
      const tB = p(slopeLen - 8.2, -0.78, zz);
      this.addBeam([tA[0], 0.12, tA[2]], tA, 0.16, this.trim);
      this.addBeam([tB[0], 0.12, tB[2]], tB, 0.16, this.trim);
      this.addBeam([tA[0], 0.12, tA[2]], tB, 0.13, this.trim);
    }

    // 高端与三层超市层相接的平台 + 白色护栏
    const edgeRot = this.atan2Edge(dx, dz);
    const [lx, lz] = at(tHigh, (W + 0.7) / 2);
    this.box(2.2, 0.18, W + 0.7, this.trim, lx, H1 - 0.09, lz, edgeRot);
    const railY = H1 + 0.95;
    const [rx, rz] = at(tHigh, W + 0.66);
    this.box(2.2, 0.08, 0.1, this.trim, rx, railY, rz, edgeRot);
    for (const s of [-1, 1]) {
      const [ex2, ez2] = at(tHigh + (s * 1.06) / len, (W + 0.7) / 2);
      this.box(0.08, 0.08, W + 0.7, this.trim, ex2, railY, ez2, edgeRot);
      for (const off of [0.08, W + 0.62]) {
        const [px, pz] = at(tHigh + (s * 1.06) / len, off);
        this.box(0.07, 0.95, 0.07, this.trim, px, H1 + 0.475, pz, edgeRot);
      }
    }

    // ---- 下端入口：白色半圆拱门头（蓝字「世纪华联超市」）+ 涂鸦矮墙 ----
    const lowOff = W / 2 + 0.3;
    const [ax, az] = at(tLow, lowOff);
    // 门头朝沿街来向（-edge 方向）
    const portalRot = Math.atan2(-ex, -ez);
    const back = 0.35; // 门头立在扶梯低端前 0.35m
    const pcx = ax - ex * back;
    const pcz = az - ez * back;
    // 两侧白柱
    for (const s of [-1, 1]) {
      this.box(0.34, 2.35, 0.34, this.trim, pcx + nx * s * 1.78, PLINTH + 1.17, pcz + nz * s * 1.78, portalRot);
    }
    // 拱顶板：矩形 0.95m + 半圆 r=1.95m，厚 0.2m
    const arch = new THREE.Shape();
    const AR = 1.95;
    arch.moveTo(-AR, 0);
    arch.lineTo(AR, 0);
    arch.absarc(0, 0, AR, 0, Math.PI, false);
    arch.lineTo(-AR, 0);
    const archMesh = new THREE.Mesh(
      new THREE.ExtrudeGeometry(arch, { depth: 0.2, bevelEnabled: false, curveSegments: 24 }),
      this.trim
    );
    archMesh.position.set(pcx + ex * 0.1, PLINTH + 2.35, pcz + ez * 0.1);
    archMesh.rotation.y = portalRot;
    this.add(archMesh);
    // 门头蓝字：世纪华联超市
    const archTex = makeSignTexture(640, 128, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#2e6cab';
      ctx.font = '800 82px "Microsoft YaHei", "Noto Sans SC", sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const text = '世纪华联超市';
      const gap = 16;
      const tw = measureSpacedText(ctx, text, gap);
      drawSpacedText(ctx, text, (w - tw) / 2, h / 2 + 4, gap);
    });
    const archSign = new THREE.Mesh(
      new THREE.PlaneGeometry(3.35, 0.67),
      new THREE.MeshBasicMaterial({ map: archTex, transparent: true, depthWrite: false })
    );
    archSign.position.set(pcx - ex * 0.14, PLINTH + 2.82, pcz - ez * 0.14);
    archSign.rotation.y = portalRot;
    this.add(archSign);

    // 扶梯下部外侧彩色涂鸦矮墙（实拍：梯脚两侧彩色涂鸦墙）
    const graffitiMat = new THREE.MeshStandardMaterial({
      map: this.graffitiTexture(), roughness: 0.9, metalness: 0, envMapIntensity: 0.35,
    });
    const [gx1, gz1] = at(tLow + 2.4 / len, lowOff + 1.55);
    this.box(5.6, 1.7, 0.22, graffitiMat, gx1, PLINTH + 0.85, gz1, edgeRot);
    const [gx2, gz2] = at(tLow + 5.2 / len, lowOff - 1.6);
    this.box(3.8, 1.45, 0.22, graffitiMat, gx2, PLINTH + 0.72, gz2, edgeRot);
  }

  // 涂鸦彩绘纹理（程序化：深底 + 彩色喷绘块 + 弧线点线）
  graffitiTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 160;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#1b1d20';
    ctx.fillRect(0, 0, 512, 160);
    const cols = ['#e94e3c', '#2fb7e8', '#ffd23f', '#3ddc84', '#ff7ac8', '#8a5cff', '#ffffff', '#ff8a2b'];
    let s = 7;
    const rnd = () => {
      s = (s * 16807) % 2147483647;
      return s / 2147483647;
    };
    for (let i = 0; i < 46; i++) {
      ctx.fillStyle = cols[Math.floor(rnd() * cols.length)];
      const x = rnd() * 512;
      const y = rnd() * 160;
      const r = 10 + rnd() * 34;
      ctx.globalAlpha = 0.82;
      if (rnd() > 0.5) {
        ctx.beginPath();
        ctx.ellipse(x, y, r, r * (0.4 + rnd() * 0.6), rnd() * 3, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.lineWidth = 4 + rnd() * 9;
        ctx.strokeStyle = cols[Math.floor(rnd() * cols.length)];
        ctx.beginPath();
        ctx.moveTo(x - r, y + r * 0.4);
        ctx.quadraticCurveTo(x, y - r, x + r, y + r * 0.2);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  // 沿边方向的旋转角（local x 对齐边向量）
  atan2Edge(dx, dz) {
    return Math.atan2(-dz, dx);
  }

  // 任意两点之间的方管（白框用）
  addBeam(p0, p1, w, material) {
    const a = new THREE.Vector3(p0[0], p0[1], p0[2]);
    const b = new THREE.Vector3(p1[0], p1[1], p1[2]);
    const dir = b.clone().sub(a);
    const len = dir.length();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(len, w, w), material);
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir.normalize());
    return this.add(mesh);
  }

  buildSign(x, y, z, rotY) {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 200;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#eef0f1';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#2f3640';
    ctx.font = '800 128px "Microsoft YaHei", "Noto Sans SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('一食堂', canvas.width / 2, canvas.height / 2 + 6);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshBasicMaterial({ map: texture });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 1.75), material);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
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

function centroid(pts) {
  let x = 0;
  let z = 0;
  for (const [px, pz] of pts) {
    x += px;
    z += pz;
  }
  return [x / pts.length, z / pts.length];
}

function scalePoly(pts, c, s) {
  return pts.map(([x, z]) => [c[0] + (x - c[0]) * s, c[1] + (z - c[1]) * s]);
}

function ensureCCW(pts) {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    area += x1 * y2 - x2 * y1;
  }
  return area < 0 ? pts.slice().reverse() : pts;
}
