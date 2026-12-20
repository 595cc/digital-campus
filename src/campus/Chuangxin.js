import * as THREE from 'three';
import { makeSignTexture } from './FacadeTextures.js';

// 创新创业学院（C07）写实还原：依据校方 VR 全景实景（蓝玖科技全景「创新创业学院」）。
// 实景：亮橙色大框架（每层橙色横带 + 竖向橙色壁柱）围合米黄色墙面；
// 中央为 4 层通高玻璃幕墙（橙色层间横带分隔 + 深灰细框），底层内凹玻璃门厅，
// 门厅上方米黄色挑檐横梁 + 两根橙色方柱；右侧为米黄窗墙（白框双扇窗）与通高蓝色玻璃楼梯塔（橙色层带）；
// 入口右侧广场立蓝底白字「创新创业学院」院名牌。屋面浅灰 + 天窗 + 设备。
const H = 20.5; // 五层
const PLINTH = 0.6;
const FLOOR = H / 5;
const PARAPET = 1.1;
const BAND = 0.95; // 橙色层间横带高

export class Chuangxin {
  constructor(building) {
    this.group = new THREE.Group();
    this.meshes = [];
    this.building = building;
    this.customFinish = true; // 自带写实材质，跳过统一调色板

    const mat = (o) => new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, side: THREE.DoubleSide, ...o });

    // 实景为亮橙/米黄涂料大面 + 反光蓝玻璃：用干净纯色 + 光照（1m 灰泥贴图在大面会显斑点阵，弃用）
    this.orange = mat({ color: 0xf07a44, roughness: 0.84, envMapIntensity: 0.42 }); // 亮橙色框架/横带/柱
    this.wall = mat({ color: 0xf6d08b, roughness: 0.88, envMapIntensity: 0.42 }); // 米黄墙面
    this.wallLight = mat({ color: 0xf6d08b, roughness: 0.88, envMapIntensity: 0.42 });
    this.cream = mat({ color: 0xfbe2ad, roughness: 0.82, envMapIntensity: 0.48 }); // 米黄挑檐/檐口
    this.trim = mat({ color: 0xf4f1e8, roughness: 0.78, envMapIntensity: 0.5 }); // 白色窗框/压顶
    this.frame = mat({ color: 0x51585c, roughness: 0.5, metalness: 0.45, envMapIntensity: 1.4 }); // 深灰细框
    this.glass = new THREE.MeshStandardMaterial({
      color: 0x9cc3e0, roughness: 0.08, metalness: 0.6, envMapIntensity: 5.6, side: THREE.DoubleSide,
    }); // 浅蓝反光玻璃
    this.glass.userData.surface = 'glass';
    this.darkGlass = new THREE.MeshStandardMaterial({
      color: 0x3d6280, roughness: 0.1, metalness: 0.55, envMapIntensity: 5.0, side: THREE.DoubleSide,
    }); // 底层门厅玻璃
    this.darkGlass.userData.surface = 'glass';
    this.roof = mat({ color: 0xb2b5b4, roughness: 0.95, envMapIntensity: 0.35 });
    this.base = mat({ color: 0xa9a7a1, roughness: 0.92, envMapIntensity: 0.4 });
    this.dark = mat({ color: 0x3a3f42, roughness: 0.6, metalness: 0.3 });
    this.blue = mat({ color: 0x1d5be0, roughness: 0.55 });
    this.yellowSign = mat({ color: 0xf5c11f, roughness: 0.6 });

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
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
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

  build() {
    const poly = this.poly;
    const c = this.c;

    // 台基 + 主体（米黄墙面）
    this.extrude(scalePoly(poly, c, 1.02), PLINTH, this.base, 0);
    this.extrude(poly, H, this.wall, PLINTH);

    // 橙色层间横带（每层顶 0.95m 厚）
    const band = scalePoly(poly, c, 1.007);
    for (let f = 1; f < 5; f++) {
      this.extrude(band, BAND, this.orange, PLINTH + f * FLOOR - BAND);
    }
    // 屋顶女儿墙压顶
    const roofTop = PLINTH + H + 0.2;
    this.extrude(poly, 0.2, this.roof, PLINTH + H).name = 'C07-roof-slab';
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      this.box(Math.hypot(dx, dz) + 0.12, PARAPET, 0.35, this.trim,
        (a[0] + b[0]) / 2, roofTop + PARAPET / 2, (a[1] + b[1]) / 2,
        Math.atan2(-dz, dx)).name = 'C07-parapet-' + i;
    }

    this.buildWindows(poly, c);
    this.buildEntrance(poly, c);

    // 屋面天窗 + 设备
    this.box(10, 0.5, 8, this.trim, c[0] + 4, roofTop + 0.25, c[1] - 6).name = 'C07-roof-skylight';
    this.box(3.6, 1.8, 5.5, this.trim, c[0] - 12, roofTop + 0.9, c[1] + 4).name = 'C07-roof-equipment-1';
    this.box(3.0, 1.4, 4.0, this.trim, c[0] + 14, roofTop + 0.7, c[1] + 8).name = 'C07-roof-equipment-2';
  }

  // 侧/背立面：连续玻璃窗带 + 白色竖梃 + 转角橙色壁柱（入口立面 index 4 单独处理）
  buildWindows(poly, c) {
    const n = poly.length;
    for (let i = 0; i < n; i++) {
      if (i === 4) continue;
      const a = poly[i];
      const b = poly[(i + 1) % n];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 3.5) continue;
      const mx = (a[0] + b[0]) / 2;
      const mz = (a[1] + b[1]) / 2;
      let nx = dz / len;
      let nz = -dx / len;
      if (nx * (mx - c[0]) + nz * (mz - c[1]) < 0) {
        nx = -nx;
        nz = -nz;
      }
      const rot = Math.atan2(-dz, dx);
      for (let f = 0; f < 5; f++) {
        const y = PLINTH + f * FLOOR + 2.0;
        this.box(len - 1.0, 2.3, 0.2, this.glass, mx + nx * 0.07, y, mz + nz * 0.07, rot);
        // 横梃
        this.box(len - 1.0, 0.08, 0.26, this.frame, mx + nx * 0.1, y + 0.35, mz + nz * 0.1, rot);
        const cols = Math.max(1, Math.round((len - 1.4) / 2.6));
        for (let k = 1; k < cols; k++) {
          const t = k / cols;
          this.box(0.13, 2.3, 0.28, this.trim, a[0] + dx * t + nx * 0.1, y, a[1] + dz * t + nz * 0.1, rot);
        }
      }
      // 转角橙色壁柱
      for (const t of [0, 1]) {
        this.box(1.3, H, 0.16, this.orange,
          a[0] + dx * t + nx * 0.08, PLINTH + H / 2, a[1] + dz * t + nz * 0.08, rot);
      }
    }
  }

  // 主入口立面（西南长边 edge 4→5，长约 45m）：左翼窗墙 + 中央玻璃幕墙/门厅 + 右侧窗墙 + 玻璃楼梯塔 + 院名牌
  buildEntrance(poly) {
    const a = poly[4];
    const b = poly[5];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    const ux = dx / len;
    const uz = dz / len;
    let nx = uz;
    let nz = -ux;
    const mx0 = (a[0] + b[0]) / 2;
    const mz0 = (a[1] + b[1]) / 2;
    if (nx * (mx0 - this.c[0]) + nz * (mz0 - this.c[1]) < 0) {
      nx = -nx;
      nz = -nz;
    }
    const rot = Math.atan2(nx, nz); // box 的宽沿立面走、深沿法线走
    // tm: 沿立面距 a 的米数；off: 沿外法线出挑米数
    const at = (tm, off = 0, y = 0) => [a[0] + ux * tm + nx * off, y, a[1] + uz * tm + nz * off];
    const add = (w, h, d, mat, tm, off, y) => {
      const [x, , z] = at(tm, off);
      return this.box(w, h, d, mat, x, y, z, rot);
    };

    // 立面分段（米）：0 左角柱 | 1.1–12.9 左翼窗墙 | 13.2–14.8 橙色主柱 | 14.8–30.8 中央幕墙及门厅 |
    // 31.0–32.6 橙色主柱 | 32.9–37.2 右翼窗墙 | 37.4–44.4 玻璃楼梯塔
    const E = 0.64;
    const floorBase = (f) => PLINTH + f * FLOOR;

    // ---- 左翼窗墙：每层 3 樘白框双扇窗 ----
    const wingWin = (t0, t1, count, ww) => {
      const span = t1 - t0;
      for (let f = 0; f < 5; f++) {
        const yc = floorBase(f) + 2.0;
        for (let k = 0; k < count; k++) {
          const tm = t0 + span * (k + 0.5) / count;
          add(ww + 0.26, 2.5 + 0.26, 0.12, this.trim, tm, E + 0.06, yc); // 白色窗套
          add(ww, 2.5, 0.16, this.glass, tm, E + 0.08, yc); // 玻璃
          add(0.09, 2.5, 0.2, this.trim, tm, E + 0.12, yc); // 中梃
          add(ww, 0.09, 0.2, this.trim, tm, E + 0.12, yc + 0.65); // 横梃（上亮窗）
        }
      }
    };
    wingWin(1.6, 12.6, 3, 2.3);

    // ---- 橙色主柱（贯穿 5 层）----
    for (const tm of [14.0, 31.8]) {
      add(1.6, H, 0.28, this.orange, tm, E + 0.06, PLINTH + H / 2);
    }
    // 左端转角柱（入口面）
    add(1.3, H, 0.2, this.orange, 0.65, E + 0.06, PLINTH + H / 2);

    // ---- 中央幕墙：2F–5F 玻璃幕墙（橙色层带已由主体横带给出）----
    const cwT0 = 14.8, cwT1 = 30.8;
    const cwW = cwT1 - cwT0, cwMid = (cwT0 + cwT1) / 2;
    for (let f = 1; f < 5; f++) {
      const base = floorBase(f);
      const h = 2.95, yc = base + 0.45 + h / 2;
      add(cwW, h, 0.18, this.glass, cwMid, E + 0.07, yc);
      // 竖梃（12 列）
      for (let k = 0; k <= 12; k++) {
        const tm = cwT0 + cwW * k / 12;
        add(0.08, h, 0.16, this.frame, tm, E + 0.12, yc);
      }
      // 横梃（底框 + 中梃 + 顶框）
      add(cwW, 0.12, 0.18, this.frame, cwMid, E + 0.12, base + 0.45);
      add(cwW, 0.08, 0.16, this.frame, cwMid, E + 0.12, base + 2.35);
      add(cwW, 0.1, 0.16, this.frame, cwMid, E + 0.12, base + 0.45 + h);
    }

    // ---- 底层门厅（凹入玻璃门墙 + 米黄挑檐 + 橙色方柱）----
    const lobbyBase = 1.2; // 入口平台顶面
    const canopyBottom = floorBase(1) - 0.2; // 4.5
    const lobbyH = canopyBottom - lobbyBase; // 3.3
    const lobbyYc = (lobbyBase + canopyBottom) / 2;
    add(cwW, lobbyH, 0.18, this.darkGlass, cwMid, E + 0.02, lobbyYc);
    // 门厅细框：竖梃每 1.375m + 顶/底框
    for (let k = 0; k <= 12; k++) {
      const tm = cwT0 + cwW * k / 12;
      add(0.1, lobbyH, 0.22, this.frame, tm, E + 0.06, lobbyYc);
    }
    add(cwW, 0.14, 0.24, this.frame, cwMid, E + 0.06, canopyBottom - 0.07);
    add(cwW, 0.14, 0.24, this.frame, cwMid, E + 0.06, lobbyBase + 0.07);
    // 两樘玻璃门（双扇）：位于 t=19.5 与 t=25.5
    for (const tm of [19.5, 25.5]) {
      const dw = 2.5, dh = 2.5, dy = lobbyBase + dh / 2;
      add(dw + 0.16, 0.12, 0.26, this.dark, tm, E + 0.1, lobbyBase + dh + 0.06); // 门楣
      for (const s of [-1, 0, 1]) add(0.1, dh, 0.26, this.dark, tm + s * dw / 2, E + 0.1, dy); // 门框
      for (const s of [-0.55, 0.55]) add(0.05, 0.95, 0.1, this.trim, tm + s, E + 0.16, lobbyBase + 1.1); // 不锈钢长拉手
    }
    // 米黄色挑檐横梁（悬挑，无撑杆）
    const canopyT0 = 12.6, canopyT1 = 33.0;
    const canopyW = canopyT1 - canopyT0, canopyMid = (canopyT0 + canopyT1) / 2;
    const canopyH = 0.85, canopyD = 3.4, canopyOff = E + canopyD / 2 - 0.1;
    const canopyYc = canopyBottom + canopyH / 2;
    add(canopyW, canopyH, canopyD, this.cream, canopyMid, canopyOff, canopyYc).name = 'C07-canopy';
    add(canopyW + 0.1, 0.12, 0.2, this.trim, canopyMid, E + canopyD - 0.1, canopyYc + canopyH / 2 - 0.06); // 檐口白线
    // 挑檐下橙色装饰托架
    for (const tm of [15.3, 19.0, 26.6, 30.2]) {
      add(0.55, 0.5, 0.7, this.orange, tm, E + canopyD - 0.55, canopyBottom - 0.25);
    }
    // 两根橙色方柱（落于入口平台上）
    for (const tm of [15.1, 30.5]) {
      add(0.9, lobbyH, 0.9, this.orange, tm, E + canopyD - 0.75, lobbyYc).name = 'C07-portal-col';
    }

    // ---- 右翼窗墙：每层 2 樘白框双扇窗 + 1 樘细竖窗 ----
    for (let f = 0; f < 5; f++) {
      const yc = floorBase(f) + 2.0;
      for (const [tm, ww] of [[34.3, 1.9], [36.4, 1.9]]) {
        add(ww + 0.26, 2.5 + 0.26, 0.12, this.trim, tm, E + 0.06, yc);
        add(ww, 2.5, 0.16, this.glass, tm, E + 0.08, yc);
        add(0.09, 2.5, 0.2, this.trim, tm, E + 0.12, yc);
        add(ww, 0.09, 0.2, this.trim, tm, E + 0.12, yc + 0.65);
      }
      add(0.7 + 0.26, 2.5 + 0.26, 0.12, this.trim, 32.95, E + 0.06, yc);
      add(0.7, 2.5, 0.16, this.glass, 32.95, E + 0.08, yc);
    }

    // ---- 通高玻璃楼梯塔（右侧，蓝色反光玻璃 + 橙色层带 + 深灰竖梃，高出屋面）----
    const tw = 7.0, td = 3.4, th = PLINTH + H + 1.6; // 22.7
    const twT0 = 37.5, twT1 = twT0 + tw, twMid = (twT0 + twT1) / 2;
    // 玻璃体（前 + 左右侧）
    add(tw, th - 0.8, 0.2, this.glass, twMid, E + td, th / 2 + 0.4);
    add(0.2, th - 0.8, td, this.glass, twT0, E + td / 2, th / 2 + 0.4);
    add(0.2, th - 0.8, td, this.glass, twT1, E + td / 2, th / 2 + 0.4);
    // 橙色层带
    for (const yb of [floorBase(1), floorBase(2), floorBase(3), floorBase(4), PLINTH + H + 0.35]) {
      add(tw + 0.3, 0.8, 0.22, this.orange, twMid, E + td + 0.02, yb);
    }
    add(tw + 0.3, 0.4, td + 0.2, this.roof, twMid, E + td / 2, th - 0.2); // 顶压顶
    // 竖梃（4 列）
    for (let k = 0; k <= 4; k++) {
      add(0.1, th - 0.8, 0.18, this.frame, twT0 + tw * k / 4, E + td + 0.08, th / 2 + 0.4);
    }
    // 侧立面横梃
    for (let f = 1; f < 5; f++) {
      add(0.22, 0.08, td, this.frame, twT0, E + td / 2, floorBase(f) + 2.0);
      add(0.22, 0.08, td, this.frame, twT1, E + td / 2, floorBase(f) + 2.0);
    }

    // ---- 入口右侧广场：蓝底白字院名牌 ----
    this.buildNameSign(at, 35.8, 6.8);
  }

  // 地面立式景观院名雕塑（对照实景放大图）：深色石质底座 + 亮蓝横条（右侧镂空延伸板）+ 悬挑亮黄横条
  // + 黄条顶上无底板的白色立体字「创新创业学院」；底座左端立蓝/黄双色方柱 + 白色镂空竖牌。
  buildNameSign(at, tm, off) {
    const p0 = at(0, 0), p1 = at(1, 0), pn = at(0, 1);
    const ux = p1[0] - p0[0], uz = p1[2] - p0[2];
    const nx = pn[0] - p0[0], nz = pn[2] - p0[2];
    const [sx, , sz] = at(tm, off);
    const srot = Math.atan2(-uz, ux); // 宽沿立面、深沿外法线
    const put = (w, h, d, mat, dt, y, dOff = 0) => {
      this.box(w, h, d, mat, sx + ux * dt + nx * dOff, y, sz + uz * dt + nz * dOff, srot);
    };

    put(5.4, 0.88, 0.95, this.dark, 0, 0.44); // 深色石质底座
    put(4.8, 0.78, 0.5, this.blue, 0.15, 1.27); // 亮蓝横条
    put(1.6, 0.6, 0.18, this.blue, 3.3, 1.25); // 蓝条右侧镂空延伸板
    put(5.2, 0.62, 0.8, this.yellowSign, -0.35, 1.97); // 悬挑亮黄横条（顶面 y=2.28）
    // 左侧蓝/黄双色方柱 + 白色镂空竖牌
    put(0.34, 3.3, 0.42, this.blue, -3.0, 1.65);
    put(0.34, 3.5, 0.42, this.yellowSign, -2.62, 1.75);
    put(0.9, 3.6, 0.14, this.trim, -2.8, 5.2);

    // 黄条顶上无底板的白色立体字
    const tex = makeSignTexture(1024, 200, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 150px "Microsoft YaHei", "Noto Sans SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('创新创业学院', w / 2, h / 2 + 6);
    });
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide });
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 0.9), mat);
    const dt = -0.5, dOff = 0.16;
    plate.position.set(sx + ux * dt + nx * dOff, 2.74, sz + uz * dt + nz * dOff);
    plate.rotation.y = srot;
    this.add(plate);
  }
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