import * as THREE from 'three';
import { entranceLayout } from './SiteLayout.js';

// 体育馆（U01）写实还原：依据校方 VR「体育馆」实景 + 卫星影像重建。
// 实景构成：主馆（浅灰四坡顶、米黄石材幕墙框）＋ 朝广场的弧形蓝玻璃幕墙主入口
// （三层石材网格、顶部枣红大挑檐带、深色钢雨棚、宽石台阶、红色馆名）
// ＋ 北侧三层玻璃幕墙附属楼 ＋ 附属楼端部高耸钟楼（石材塔身、四面钟盘、平顶带天线）。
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
    
    // 米黄石材 / 浅米白线脚 / 蓝玻璃：实景为大块规整石材与镜面蓝玻璃，用干净纯色 + 光照
    // （1m 周期灰泥贴图在大面米黄墙上会显斑点阵、在分段玻璃上会显竖条纹，均弃用）
    this.wall = mat({ color: 0xd3c19f, roughness: 0.78, envMapIntensity: 0.42 }); // 米黄石材墙/框
    this.wallLight = mat({ color: 0xe8dec7, roughness: 0.76, envMapIntensity: 0.45 });
    this.trim = mat({ color: 0xf0eadb, roughness: 0.74, envMapIntensity: 0.5 }); // 浅米白石材线脚
    this.glass = new THREE.MeshStandardMaterial({
      color: 0x3a82c6, roughness: 0.12, metalness: 0.62, envMapIntensity: 6.4, side: THREE.DoubleSide,
    }); // 镜面蓝玻璃幕墙
    this.glass.userData.surface = 'glass';
    this.darkGlass = new THREE.MeshStandardMaterial({
      color: 0x30608c, roughness: 0.14, metalness: 0.6, envMapIntensity: 5.4, side: THREE.DoubleSide,
    }); // 底层门窗/雨棚深蓝玻璃
    this.darkGlass.userData.surface = 'glass';
    this.roof = mat({ color: 0xb7b9b8, roughness: 0.9, envMapIntensity: 0.35 }); // 浅灰金属屋面（纯色）
    this.base = mat({ color: 0xa9a7a1, roughness: 0.9, envMapIntensity: 0.35 }); // 灰花岗岩台基/台阶
    this.crown = mat({ color: 0x9d3f33, roughness: 0.62, envMapIntensity: 0.5 }); // 枣红大挑檐带
    this.dark = mat({ color: 0x3a4246, roughness: 0.5, metalness: 0.4, envMapIntensity: 2.2 }); // 深灰钢架/窗梃
    this.frame = mat({ color: 0x47545c, roughness: 0.42, metalness: 0.45, envMapIntensity: 2.4 }); // 幕墙细梃
    // 入口玻璃门扇 + 不锈钢长拉手
    this.doorGlass = new THREE.MeshStandardMaterial({
      color: 0x5b9fd4, roughness: 0.1, metalness: 0.6, envMapIntensity: 6.4, side: THREE.DoubleSide,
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
    // 米黄石材壁柱：7 根把弧幕墙分成 6 大间
    for (let k = 0; k <= 6; k++) {
      const t = k / 6;
      const [px, pz] = at(t, .84 - inset(t));
      this.box(0.72, H_WALL - 1.4, 0.74, this.wall, px, 0.5 + (H_WALL - 1.4) / 2, pz, rot);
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
    // 立面顶部石材横带 + 两端砖墩
    const [tx, tz] = at(0.5, -1.2);
    this.box(len + 1.2, 1.6, 2.6, this.wallLight, tx, 0.5 + H_WALL - 0.3, tz, rot);
    for (const t of [0, 1]) {
      const [px, pz] = at(t, -0.6);
      this.box(3.2, H_WALL, 2.4, this.wallLight, px, 0.5 + H_WALL / 2, pz, rot);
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
    // 顶部枣红大挑檐带 + 米黄石材格栅肋 + 浅色压顶（临湖可见）
    for (let i = 0; i <= 16; i++) {
      const [x, z] = at(i / 16, .85);
      this.box(.18, 1.1, 2.5, this.wallLight, x, 17.66, z, rot);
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

  // 钟楼：方形塔身 + 四面钟盘 + 平顶压顶 + 天线 + 竖向窗带
  buildTower() {
    const cx = 42.7;
    const cz = -53.1;
    const w = TOWER_W;
    this.box(w + 1.4, 0.5, w + 1.4, this.base, cx, 0.25, cz);
    this.box(w, TOWER_H, w, this.wall, cx, 0.5 + TOWER_H / 2, cz);
    // 顶部压顶
    this.box(w + 0.7, 0.5, w + 0.7, this.trim, cx, 0.5 + TOWER_H + 0.25, cz);
    this.box(w - 0.6, 0.3, w - 0.6, this.roof, cx, 0.5 + TOWER_H + 0.6, cz);
    // 天线
    this.box(0.16, 2.6, 0.16, this.dark, cx - 1.2, 0.5 + TOWER_H + 1.9, cz - 1.2);
    this.box(0.16, 2.0, 0.16, this.dark, cx + 1.2, 0.5 + TOWER_H + 1.6, cz + 1.2);
    // 竖向窗带（西立面）
    this.box(0.2, 15, 1.1, this.glass, cx - w / 2 - 0.05, 0.5 + 9.5, cz);
    for (const y of [5.5, 9.5, 13.5]) {
      this.box(0.26, 0.25, 1.3, this.trim, cx - w / 2 - 0.08, y, cz);
    }
    // 四面钟盘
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
      this.box(3.0, 3.0, 0.16, this.trim, px, cy, pz, rotY);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.07, 8, 40), this.dark);
      ring.position.set(px + fx * 0.1, cy, pz + fz * 0.1);
      ring.rotation.y = rotY;
      this.add(ring);
      this.box(0.12, 0.95, 0.06, this.dark, px + fx * 0.12, cy + 0.42, pz + fz * 0.12, rotY);
      this.box(0.7, 0.1, 0.06, this.dark, px + fx * 0.12, cy, pz + fz * 0.12, rotY);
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
