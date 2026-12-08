import * as THREE from 'three';

// 创新创业学院（C07）白模：依据校方 VR 全景「创新创业学院」实景重建。
// 实景为五层大体量建筑：橙红色墙面向白色横带 + 通长玻璃窗带（横向节奏很强），
// 主入口设挑出雨棚与院名字牌，入口左侧为通高玻璃楼梯塔；平屋顶带天窗与设备。
// 白模只用白/浅灰墙体 + 灰玻璃 + 浅灰屋面，院名用 CanvasTexture。
const H = 20.5; // 五层
const PLINTH = 0.6;
const FLOOR = H / 5;
const PARAPET = 1.1;

export class Chuangxin {
  constructor(building) {
    this.group = new THREE.Group();
    this.meshes = [];
    this.building = building;

    this.wall = new THREE.MeshStandardMaterial({ color: 0xe7e4dd, roughness: 0.92, side: THREE.DoubleSide });
    this.wallLight = new THREE.MeshStandardMaterial({ color: 0xf3f1ec, roughness: 0.9, side: THREE.DoubleSide });
    this.trim = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, side: THREE.DoubleSide });
    this.glass = new THREE.MeshStandardMaterial({ color: 0x98a4aa, roughness: 0.28, metalness: 0.22 });
    this.darkGlass = new THREE.MeshStandardMaterial({ color: 0x5d6a71, roughness: 0.36, metalness: 0.16 });
    this.roof = new THREE.MeshStandardMaterial({ color: 0xaeb1b0, roughness: 0.95, side: THREE.DoubleSide });
    this.base = new THREE.MeshStandardMaterial({ color: 0xbfbeb9, roughness: 0.95, side: THREE.DoubleSide });
    this.dark = new THREE.MeshStandardMaterial({ color: 0x3d4244, roughness: 0.6 });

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

    // 台基 + 主体
    this.extrude(scalePoly(poly, c, 1.02), PLINTH, this.base, 0);
    this.extrude(poly, H, this.wall, PLINTH);

    // 白色横向楼层带（实景最强特征）
    const band = scalePoly(poly, c, 1.007);
    for (let f = 1; f < 5; f++) {
      this.extrude(band, 0.5, this.trim, PLINTH + f * FLOOR - 0.25);
    }
    // 女儿墙 + 屋面
    this.extrude(scalePoly(poly, c, 1.012), PARAPET, this.trim, PLINTH + H);
    this.extrude(scalePoly(poly, c, 1.002), 0.2, this.roof, PLINTH + H + 0.02);

    this.buildWindows(poly, c);
    this.buildEntrance(poly, c);

    // 屋面天窗 + 设备
    this.box(10, 0.5, 8, this.trim, c[0] + 4, PLINTH + H + 0.45, c[1] - 6);
    this.box(3.6, 1.8, 5.5, this.trim, c[0] - 12, PLINTH + H + 1.0, c[1] + 4);
    this.box(3.0, 1.4, 4.0, this.trim, c[0] + 14, PLINTH + H + 0.8, c[1] + 8);
  }

  // 通长玻璃窗带 + 白色竖梃
  buildWindows(poly, c) {
    const n = poly.length;
    for (let i = 0; i < n; i++) {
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
      const ux = dx / len;
      const uz = dz / len;
      for (let f = 0; f < 5; f++) {
        const y = PLINTH + f * FLOOR + 2.05;
        this.box(len - 0.8, 2.05, 0.2, this.glass, mx + nx * 0.07, y, mz + nz * 0.07, rot);
        const cols = Math.max(1, Math.round((len - 1.4) / 2.6));
        for (let k = 1; k < cols; k++) {
          const t = k / cols;
          this.box(0.13, 2.05, 0.28, this.trim, a[0] + dx * t + nx * 0.1, y, a[1] + dz * t + nz * 0.1, rot);
        }
      }
      void ux;
      void uz;
    }
  }

  // 主入口：西南长边，挑出雨棚 + 院名字牌 + 通高玻璃楼梯塔 + 台阶
  buildEntrance(poly, c) {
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
    if (nx * (mx0 - c[0]) + nz * (mz0 - c[1]) < 0) {
      nx = -nx;
      nz = -nz;
    }
    const rot = Math.atan2(nx, nz);
    const at = (t, off = 0) => [a[0] + dx * t + nx * off, a[1] + dz * t + nz * off];

    // 入口平台 + 台阶
    const [px, pz] = at(0.5, 3.4);
    this.box(22, 1.2, 6, this.base, px, 0.6, pz, rot);
    for (let k = 0; k < 4; k++) {
      const h = 1.2 - k * 0.28;
      const [sx, sz] = at(0.5, 6.4 + 0.55 + k * 1.1);
      this.box(22, h, 1.1, this.base, sx, h / 2, sz, rot);
    }

    // 入口玻璃门带
    const [gx, gz] = at(0.5, -0.05);
    this.box(18, 4.2, 0.25, this.darkGlass, gx, PLINTH + 2.1, gz, rot);
    for (let k = 1; k < 5; k++) {
      const [mx2, mz2] = at(0.5 - 0.36 + 0.18 * k, 0.0);
      this.box(0.16, 4.2, 0.36, this.trim, mx2, PLINTH + 2.1, mz2, rot);
    }

    // 挑出雨棚 + 院名字牌
    const [cx, cz] = at(0.5, 3.6);
    this.box(20, 0.6, 7, this.trim, cx, 5.6, cz, rot);
    const [sx, sz] = at(0.5, 7.15);
    this.buildSign(sx, 6.55, sz, rot);
    // 雨棚撑杆
    for (const t of [0.18, 0.82]) {
      const [s1x, s1z] = at(t, 6.9);
      this.box(0.25, 5.2, 0.25, this.trim, s1x, 2.8, s1z);
    }

    // 通高玻璃楼梯塔（入口左侧）
    const [tx, tz] = at(0.1, 2.4);
    this.box(7.5, H + 1.2, 6.5, this.wallLight, tx, PLINTH + (H + 1.2) / 2, tz, rot);
    const [fx, fz] = at(0.1, 5.7);
    this.box(6.2, H - 1.0, 0.25, this.glass, fx, PLINTH + (H - 1.0) / 2 + 0.4, fz, rot);
    for (let f = 1; f < 5; f++) {
      const [ly, lz] = at(0.1, 5.78);
      this.box(6.4, 0.3, 0.34, this.trim, ly, PLINTH + f * FLOOR, lz, rot);
    }
  }

  buildSign(x, y, z, rotY) {
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 220;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#eef0f1';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#2f3640';
    ctx.font = '700 132px "Microsoft YaHei", "Noto Sans SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('创新创业学院', canvas.width / 2, canvas.height / 2 + 6);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshBasicMaterial({ map: texture });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(15, 2.4), material);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    this.add(mesh);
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
