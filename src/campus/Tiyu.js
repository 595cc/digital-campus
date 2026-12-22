import * as THREE from 'three';
import { entranceLayout } from './SiteLayout.js';

// 体育馆（U01）写实还原：依据校方「镜湖对岸」实拍照片 + 卫星影像重建。
// 实拍配色（2026-12 重新采色校正）：
// 主馆/附楼/钟楼塔身 = 砖红陶土砖墙；临湖立面 = 浅蓝灰镜面玻璃幕墙 + 米黄石材框格；
// 顶部挑檐带 = 深一档的砖红；檐口压顶/四坡屋面 = 白色；钟楼 = 砖红塔身 + 左侧竖向玻璃井道
// + 青绿色方框白盘钟面（不是米黄石材塔身）。
const H_WALL = 15; // 主馆墙高
const ROOF_RISE = 5; // 四坡顶升起
const H_ANNEX = 13; // 附属楼高
const TOWER_H = 30; // 钟楼高
const TOWER_W = 6.5; // 钟楼边长
const PLATFORM = 1.6; // 入口平台高

export class Tiyu {
  constructor(building) {
    this.group = new THREE.Group();
    this.meshes = [];
    this.groundFootprints = [];
    this.building = building;
    this.customFinish = true; // 自带写实材质，跳过统一调色板

    const mat = (o) => new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, side: THREE.DoubleSide, ...o });
    
    // 实拍采色：塔身砖 #9b543d、背光砖带 #80462f、米黄框格 #d8ccb0、白檐 #e6e1d9、玻璃 #7f9db3
    this.wall = mat({ color: 0xa6503a, roughness: 0.88, envMapIntensity: 0.32 }); // 砖红陶土砖墙（主馆/附楼/塔身）
    this.wallLight = mat({ color: 0xd9cbae, roughness: 0.8, envMapIntensity: 0.42 }); // 米黄石材框格（壁柱/横带）
    this.trim = mat({ color: 0xeeeae1, roughness: 0.74, envMapIntensity: 0.5 }); // 白色檐口/压顶线脚
    this.glass = new THREE.MeshStandardMaterial({
      color: 0x7f9fb5, roughness: 0.14, metalness: 0.55, envMapIntensity: 5.6, side: THREE.DoubleSide,
    }); // 临湖浅蓝灰镜面玻璃幕墙
    this.glass.userData.surface = 'glass';
    this.darkGlass = new THREE.MeshStandardMaterial({
      color: 0x587b92, roughness: 0.16, metalness: 0.55, envMapIntensity: 4.8, side: THREE.DoubleSide,
    }); // 底层门窗/雨棚深蓝灰玻璃
    this.darkGlass.userData.surface = 'glass';
    this.roof = mat({ color: 0xdfe1dd, roughness: 0.88, envMapIntensity: 0.35 }); // 白色金属屋面
    this.base = mat({ color: 0xa9a7a1, roughness: 0.9, envMapIntensity: 0.35 }); // 灰花岗岩台基/台阶
    this.crown = mat({ color: 0x8f4130, roughness: 0.72, envMapIntensity: 0.45 }); // 深一档砖红挑檐带/塔顶压顶
    this.clockBezel = mat({ color: 0x2c8a84, roughness: 0.6, envMapIntensity: 0.5 }); // 钟面青绿色方框
    this.clockFace = mat({ color: 0xf1f3ef, roughness: 0.6, envMapIntensity: 0.5 }); // 白色钟盘
    this.dark = mat({ color: 0x3a4246, roughness: 0.5, metalness: 0.4, envMapIntensity: 2.2 }); // 深灰钢架/窗梃
    this.frame = mat({ color: 0x47545c, roughness: 0.42, metalness: 0.45, envMapIntensity: 2.4 }); // 幕墙细梃
    // 入口玻璃门扇 + 不锈钢长拉手
    this.doorGlass = new THREE.MeshStandardMaterial({
      color: 0x8fb1c6, roughness: 0.1, metalness: 0.55, envMapIntensity: 5.8, side: THREE.DoubleSide,
    });
    this.doorGlass.userData.surface = 'glass';
    this.chrome = mat({ color: 0xc8ced2, roughness: 0.25, metalness: 0.85, envMapIntensity: 3.2 });

    const fit = fitFootprint(building.polygon, building);
    this.cos = fit.cos;
    this.sin = fit.sin;
    this.cu = fit.cu;
    this.cv = fit.cv;
    this.group.rotation.y = fit.angle;
    this.group.position.set(building.x + fit.cx, 0, building.z + fit.cz);

    // 轮廓转到局部坐标（x = 长轴 u，z = 短轴 v），并去掉重复的闭合点
    const pts = [];
    for (const [x, z] of building.polygon) {
      const dx = x - building.x;
      const dz = z - building.z;
      const u = dx * this.cos - dz * this.sin - this.cu;
      const v = dx * this.sin + dz * this.cos - this.cv;
      const last = pts[pts.length - 1];
      if (last && Math.hypot(last[0] - u, last[1] - v) < 0.01) continue;
      pts.push([u, v]);
    }
    if (pts.length > 2) {
      const a = pts[0];
      const b = pts[pts.length - 1];
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.01) pts.pop();
    }
    this.poly = pts;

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
    if (material === this.base && Math.abs(y - h / 2) < 1e-5) {
      const c = Math.cos(rotY), s = Math.sin(rotY);
      this.groundFootprints.push([[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([u, v]) => [x + u * c + v * s, z - u * s + v * c]));
    }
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
    if (material === this.base && Math.abs(y0) < 1e-5) this.groundFootprints.push(points.map(p => [...p]));
    return this.add(mesh);
  }

  // 使用实际落地构件的轮廓，包含外伸台阶、附楼和钟楼；屋檐不作为基座。
  getFoundationParts() {
    this.group.updateWorldMatrix(true, false);
    return this.groundFootprints.map(ring => [ring.map(([x, z]) => {
      const p = new THREE.Vector3(x, 0, z).applyMatrix4(this.group.matrixWorld);
      return [p.x, p.z];
    })]);
  }

  build() {
    const poly = this.poly;
    const c = centroid(poly);

    // 台基 + 主馆墙体 + 四坡顶
    this.extrude(scalePoly(poly, c, 1.02), 0.5, this.base, 0);
    this.extrude(poly, H_WALL, this.wall, 0.5);
    this.buildHipRoof(poly, 0.5 + H_WALL, ROOF_RISE);

    this.buildEntrance(poly, c);
    this.buildAnnex();
    this.buildTower();
  }

  // 四坡顶：外轮廓 → 内缩轮廓的棱台 + 顶面（长轴方向收得少，形成屋脊）
  buildHipRoof(poly, y0, rise) {
    const c = centroid(poly);
    const inner = poly.map(([x, z]) => [c[0] + (x - c[0]) * 0.62, c[1] + (z - c[1]) * 0.24]);
    const pos = [];
    const n = poly.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const [x1, z1] = poly[i];
      const [x2, z2] = poly[j];
      const [x3, z3] = inner[j];
      const [x4, z4] = inner[i];
      pos.push(x1, y0, z1, x2, y0, z2, x3, y0 + rise, z3);
      pos.push(x1, y0, z1, x3, y0 + rise, z3, x4, y0 + rise, z4);
    }
    for (let i = 1; i < n - 1; i++) {
      pos.push(inner[0][0], y0 + rise, inner[0][1], inner[i][0], y0 + rise, inner[i][1], inner[i + 1][0], y0 + rise, inner[i + 1][1]);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    this.add(new THREE.Mesh(geo, this.roof));
  }

  // 主入口：朝广场一侧的弧形（内凹）玻璃幕墙 + 挑出雨棚 + 台阶 + 馆名
  buildEntrance(poly, c) {
    // 临湖凹弧立面中部，使用与入口铺装一致的世界坐标基准。
    const entry = entranceLayout(this.building);
    this.group.updateWorldMatrix(true, false);
    const inverse = this.group.matrixWorld.clone().invert();
    const center = new THREE.Vector3(entry.origin[0], 0, entry.origin[1]).applyMatrix4(inverse);
    const along = new THREE.Vector3(entry.origin[0] + entry.tangent[0], 0, entry.origin[1] + entry.tangent[1]).applyMatrix4(inverse).sub(center);
    const outward = new THREE.Vector3(entry.origin[0] + entry.outward[0], 0, entry.origin[1] + entry.outward[1]).applyMatrix4(inverse).sub(center);
    const len = entry.width;
    const dx = along.x, dz = along.z, nx = outward.x, nz = outward.z;
    const rot = Math.atan2(-dz, dx);
    const at = (t, off = 0) => [center.x + dx * len * (t - 0.5) + nx * off, center.z + dz * len * (t - 0.5) + nz * off];
    const inset = (t) => 0.5 * (1 - Math.pow(2 * t - 1, 2)); // 入口局部轻微内凹

    // 弧形蓝色玻璃幕墙
    const N = 12;
    for (let i = 0; i < N; i++) {
      const t = (i + 0.5) / N;
      const [px, pz] = at(t, .77 - inset(t));
      this.box(len / N + 0.1, H_WALL - 1.5, 0.3, this.glass, px, 0.5 + (H_WALL - 1.5) / 2, pz, rot);
    }
    // 幕墙细竖梃（深灰铝框）
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const [px, pz] = at(t, .93 - inset(t));
      this.box(0.1, H_WALL - 1.5, 0.16, this.frame, px, 0.5 + (H_WALL - 1.5) / 2, pz, rot);
    }
    // 米黄石材壁柱：7 根把弧幕墙分成 6 大间（实拍为米黄框格套浅蓝灰玻璃）
    for (let k = 0; k <= 6; k++) {
      const t = k / 6;
      const [px, pz] = at(t, .84 - inset(t));
      this.box(0.72, H_WALL - 1.4, 0.74, this.wallLight, px, 0.5 + (H_WALL - 1.4) / 2, pz, rot);
    }
    // 米黄石材横带（三层大格）+ 细横梃
    for (const y of [5.3, 9.9]) {
      for (let k = 0; k < 6; k++) {
        const t = (k + 0.5) / 6;
        const [px, pz] = at(t, .86 - inset(t));
        this.box(len / 6 + 0.12, 0.58, 0.68, this.wallLight, px, y, pz, rot);
      }
    }
    for (const y of [2.9, 7.6, 12.3]) {
      for (let i = 0; i < N; i++) {
        if (y === 2.9 && i >= 4 && i <= 7) continue; // 给入口大门门楣让位
        const t = (i + 0.5) / N;
        const [px, pz] = at(t, .92 - inset(t));
        this.box(len / N + 0.1, 0.1, 0.2, this.frame, px, y, pz, rot);
      }
    }
    // 落地玻璃大门（雨棚正下方中央：双扇对开玻璃门 + 两侧固定亮子，深灰门框 + 不锈钢长拉手）
    {
      const doorY0 = PLATFORM;
      const doorH = 2.9;
      const tOf = (m) => 0.5 + m / len;
      const foot = 1.05 - inset(0.5);
      // 门扇玻璃（左右各一扇）
      for (const s of [-1, 1]) {
        const [px, pz] = at(tOf(s * 0.68), foot - 0.05);
        this.box(1.28, doorH - 0.14, 0.08, this.doorGlass, px, doorY0 + doorH / 2 - 0.02, pz, rot);
      }
      // 门框立挺：外框 2 + 门扇边 2 + 中缝 1
      for (const m of [-2.72, -1.36, 0, 1.36, 2.72]) {
        const [px, pz] = at(tOf(m), foot);
        this.box(0.12, doorH, 0.16, this.frame, px, doorY0 + doorH / 2, pz, rot);
      }
      // 门楣横梁
      const [tx2, tz2] = at(0.5, foot);
      this.box(5.56, 0.15, 0.18, this.frame, tx2, doorY0 + doorH + 0.02, tz2, rot);
      // 不锈钢长拉手（门扇中缝两侧）
      for (const s of [-1, 1]) {
        const [hx, hz] = at(tOf(s * 0.15), foot + 0.1);
        this.box(0.055, 1.05, 0.065, this.chrome, hx, doorY0 + 1.15, hz, rot);
      }
    }
    // 立面顶部砖红横带 + 两端砖墩（实拍为整条砖红陶土砖带，非米黄石材）
    const [tx, tz] = at(0.5, -1.2);
    this.box(len + 1.2, 1.6, 2.6, this.crown, tx, 0.5 + H_WALL - 0.3, tz, rot);
    for (const t of [0, 1]) {
      const [px, pz] = at(t, -0.6);
      this.box(3.2, H_WALL, 2.4, this.crown, px, 0.5 + H_WALL / 2, pz, rot);
    }

    // 4.4m 平台 + 八块实心踏步，末级与 0.22m 铺装齐平。
    const [qx, qz] = at(0.5, 2.2);
    this.box(len, PLATFORM, 4.4, this.base, qx, PLATFORM / 2, qz, rot);
    for (let k = 0; k < 8; k++) {
      const h = PLATFORM - (k + 1) * (PLATFORM - 0.22) / 8;
      const [sx, sz] = at(0.5, 4.65 + k * 0.5);
      this.box(len, h, 0.5, this.base, sx, h / 2, sz, rot);
    }

    // 挑出钢雨棚（微上翘）+ V 形撑杆
    const canopyW = len * 0.78;
    const canopyD = 5.4;
    const [cx, cz] = at(0.5, canopyD / 2 + 1.2);
    const canopy = this.box(canopyW, 0.21, canopyD, this.darkGlass, cx, 6.6, cz, rot);
    for (let i=0;i<=12;i++){
      const [x,z]=at(.11+.78*i/12,canopyD/2+1.2);
      this.box(.15,.31,canopyD,this.dark,x,6.35,z,rot);
    }
    // 顶部砖红挑檐带 + 砖红格栅肋 + 白色压顶（临湖可见；实拍顶部为砖红带 + 白檐口）
    for (let i = 0; i <= 16; i++) {
      const [x, z] = at(i / 16, .85);
      this.box(.18, 1.1, 2.5, this.crown, x, 17.66, z, rot);
    }
    for (const [y, h, d, m] of [[16.35, 1.45, 2.7, this.crown], [18.34, .28, 2.9, this.trim]]) {
      const [x, z] = at(.5, .85);
      this.box(len + .4, h, d, m, x, y, z, rot);
    }
    canopy.rotation.z = 0;
    // 斜拉钢杆：从雨棚前缘两端斜拉到幕墙高处（实景为高 level 斜拉杆，不在门前落地）
    const [e1x, e1z] = at(0.5 - 0.3, canopyD + 1.0);
    const [e2x, e2z] = at(0.5 + 0.3, canopyD + 1.0);
    const anchorY = 11.8;
    for (const [ex, ez, side] of [
      [e1x, e1z, -1],
      [e2x, e2z, 1],
    ]) {
      const [bx, bz] = at(0.5 + side * 0.42, 0.5);
      const sx = ex - bx;
      const sz = ez - bz;
      const sy = 6.4 - anchorY;
      const L = Math.hypot(sx, sz, sy);
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.14, L, 0.14), this.frame);
      strut.position.set((ex + bx) / 2, (6.4 + anchorY) / 2, (ez + bz) / 2);
      strut.rotation.y = Math.atan2(-sz, sx);
      strut.rotation.z = Math.atan2(sy, Math.hypot(sx, sz)) - Math.PI / 2;
      this.add(strut);
    }

    // 馆名
    const [gx, gz] = at(0.5, 1.13);
    this.buildSign(gx, 0.5 + 8.64, gz, Math.atan2(nx, nz));
  }

  buildSign(x, y, z, rotY) {
    const canvas = document.createElement('canvas');
    canvas.width = 900;
    canvas.height = 260;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = '800 190px "Microsoft YaHei", "Noto Serif SC", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#d22227';
    ctx.fillText('体育馆', canvas.width / 2, canvas.height / 2 + 8);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(13, 3.7), material);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    this.add(mesh);
  }

  // 北侧三层玻璃幕墙附属楼
  buildAnnex() {
    const cx = 24;
    const cz = -38;
    const w = 36;
    const d = 24;
    this.box(w + 1.6, 0.5, d + 1.6, this.base, cx, 0.25, cz);
    this.box(w, H_ANNEX, d, this.wall, cx, 0.5 + H_ANNEX / 2, cz);
    // 玻璃幕墙（西立面 + 北立面）
    const bays = 8;
    for (let i = 0; i < bays; i++) {
      const v = cz - d / 2 + (d * (i + 0.5)) / bays;
      this.box(0.2, H_ANNEX - 1.4, d / bays - 0.9, this.glass, cx - w / 2 - 0.05, 0.5 + (H_ANNEX - 1.4) / 2, v);
    }
    const baysN = 6;
    for (let i = 0; i < baysN; i++) {
      const u = cx - w / 2 + (w * (i + 0.5)) / baysN;
      this.box(w / baysN - 0.9, H_ANNEX - 1.4, 0.2, this.glass, u, 0.5 + (H_ANNEX - 1.4) / 2, cz - d / 2 - 0.05);
    }
    for (const y of [4.6, 8.8]) {
      this.box(0.3, 0.3, d, this.trim, cx - w / 2 - 0.08, y, cz);
      this.box(w, 0.3, 0.3, this.trim, cx, y, cz - d / 2 - 0.08);
    }
    // 女儿墙 + 屋面
    this.box(w + 0.6, 1.1, 0.6, this.trim, cx, 0.5 + H_ANNEX + 0.55, cz + d / 2);
    this.box(w + 0.6, 1.1, 0.6, this.trim, cx, 0.5 + H_ANNEX + 0.55, cz - d / 2);
    this.box(0.6, 1.1, d + 0.6, this.trim, cx, 0.5 + H_ANNEX + 0.55, cz);
    this.box(0.6, 1.1, d + 0.6, this.trim, cx + w / 2, 0.5 + H_ANNEX + 0.55, cz);
    this.box(w - 0.4, 0.25, d - 0.4, this.roof, cx, 0.5 + H_ANNEX + 0.15, cz);
    // 幕墙深灰细梃（西/北立面竖向分格）
    for (let i = 0; i <= bays; i++) {
      const v = cz - d / 2 + (d * i) / bays;
      this.box(0.14, H_ANNEX - 1.4, 0.14, this.frame, cx - w / 2 - 0.12, 0.5 + (H_ANNEX - 1.4) / 2, v);
    }
    for (let i = 0; i <= baysN; i++) {
      const u = cx - w / 2 + (w * i) / baysN;
      this.box(0.14, H_ANNEX - 1.4, 0.14, this.frame, u, 0.5 + (H_ANNEX - 1.4) / 2, cz - d / 2 - 0.12);
    }
  }

  // 钟楼（实拍校正）：砖红陶土砖塔身 + 左侧竖向玻璃井道 + 四面青绿方框白盘钟面 + 砖红压顶 + 天线
  buildTower() {
    const cx = 42.7;
    const cz = -53.1;
    const w = TOWER_W;
    this.box(w + 1.4, 0.5, w + 1.4, this.base, cx, 0.25, cz);
    this.box(w, TOWER_H, w, this.wall, cx, 0.5 + TOWER_H / 2, cz);
    // 塔顶：深一档砖红压顶 + 内凹浅色屋面
    this.box(w + 0.7, 0.55, w + 0.7, this.crown, cx, 0.5 + TOWER_H + 0.275, cz);
    this.box(w - 0.5, 0.3, w - 0.5, this.roof, cx, 0.5 + TOWER_H + 0.7, cz);
    // 天线
    this.box(0.16, 2.6, 0.16, this.dark, cx - 1.2, 0.5 + TOWER_H + 2.0, cz - 1.2);
    this.box(0.16, 2.0, 0.16, this.dark, cx + 1.2, 0.5 + TOWER_H + 1.7, cz + 1.2);
    // 竖向玻璃井道（实拍：贴在塔身左侧，从地面到钟面下方约 23m，浅蓝灰玻璃 + 深灰分格）
    const GH = 22.8, gy = 0.5 + GH / 2;
    this.box(0.26, GH, w - 0.5, this.glass, cx - w / 2 - 0.1, gy, cz);
    this.box(1.9, GH, 0.26, this.glass, cx - w / 2 + 0.98, gy, cz - w / 2 - 0.1);
    for (let k = 1; k <= 4; k++) {
      const y = 0.5 + k * GH / 5;
      this.box(0.3, 0.16, w - 0.42, this.frame, cx - w / 2 - 0.11, y, cz);
      this.box(1.96, 0.16, 0.3, this.frame, cx - w / 2 + 0.98, y, cz - w / 2 - 0.11);
    }
    this.box(0.3, GH, 0.16, this.frame, cx - w / 2 - 0.11, gy, cz);
    this.box(0.16, GH, 0.3, this.frame, cx - w / 2 + 0.98, gy, cz - w / 2 - 0.11);
    // 四面钟盘：青绿色方框 + 白色圆盘 + 深灰圈/刻度/指针
    const cy = 0.5 + TOWER_H - 4.6;
    const faces = [
      [0, 0, -1],
      [0, 0, 1],
      [-1, 0, 0],
      [1, 0, 0],
    ];
    for (const [fx, , fz] of faces) {
      const px = cx + fx * (w / 2 + 0.06);
      const pz = cz + fz * (w / 2 + 0.06);
      const rotY = Math.atan2(fx, fz);
      this.box(3.0, 3.0, 0.16, this.clockBezel, px, cy, pz, rotY);
      const dial = new THREE.Mesh(new THREE.CircleGeometry(1.12, 40), this.clockFace);
      dial.position.set(px + fx * 0.11, cy, pz + fz * 0.11);
      dial.rotation.y = rotY;
      this.add(dial);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.075, 8, 40), this.dark);
      ring.position.set(px + fx * 0.12, cy, pz + fz * 0.12);
      ring.rotation.y = rotY;
      this.add(ring);
      // 12/3/6/9 点主刻度（钟面局部平面内的右/上方向）
      const rx = Math.cos(rotY), rz = -Math.sin(rotY);
      for (const a of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
        this.box(0.11, 0.2, 0.05, this.dark,
          px + fx * 0.125 + rx * Math.sin(a) * 0.82, cy + Math.cos(a) * 0.82,
          pz + fz * 0.125 + rz * Math.sin(a) * 0.82, rotY);
      }
      this.box(0.1, 0.74, 0.06, this.dark, px + fx * 0.13, cy + 0.26, pz + fz * 0.13, rotY); // 分针
      this.box(0.52, 0.1, 0.06, this.dark, px + fx * 0.13 + rx * 0.2, cy, pz + fz * 0.13 + rz * 0.2, rotY); // 时针
    }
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

// 用轮廓最长边拟合局部坐标
function fitFootprint(polygon, building) {
  let bestLen2 = 0;
  let cos = 1;
  let sin = 0;
  let angle = 0;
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
    cos,
    sin,
    cu,
    cv,
    cx: cu * cos + cv * sin,
    cz: -cu * sin + cv * cos,
  };
}
