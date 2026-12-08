import * as THREE from 'three';

// 立美楼（U02）白模：依据校方 VR 全景「立美楼」场景实景重建。
// 实景为五层弧形/多翼组合教学楼，主立面为朝向广场的弧形段，竖向窗列 + 横向楼板带，
// 白色竖向壁柱、灰玻璃、浅灰屋面。此处直接按 OSM 真实轮廓拉伸，保证平面拓扑准确。
// 白模只用白/浅灰墙体 + 灰玻璃 + 浅灰屋面，仅楼名用 CanvasTexture。
const PLINTH = 0.6;
const H = 20.5; // 五层
const PARAPET = 1.2;

export class Limei {
  constructor(building) {
    this.group = new THREE.Group();
    this.meshes = [];
    this.building = building;

    this.wall = new THREE.MeshStandardMaterial({ color: 0xe7e4dd, roughness: 0.92, side: THREE.DoubleSide });
    this.trim = new THREE.MeshStandardMaterial({ color: 0xf7f6f2, roughness: 0.86, side: THREE.DoubleSide });
    this.glass = new THREE.MeshStandardMaterial({ color: 0x98a4aa, roughness: 0.28, metalness: 0.22 });
    this.darkGlass = new THREE.MeshStandardMaterial({ color: 0x59666d, roughness: 0.36, metalness: 0.16 });
    this.roof = new THREE.MeshStandardMaterial({ color: 0xa9adad, roughness: 0.95, side: THREE.DoubleSide });
    this.base = new THREE.MeshStandardMaterial({ color: 0xb8b7b2, roughness: 0.95, side: THREE.DoubleSide });

    this.group.position.set(building.x, 0, building.z);
    this.poly = building.polygon.map(([x, z]) => [x - building.x, z - building.z]);
    this.centroid = centroid(this.poly);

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

  // 把平面多边形竖向拉伸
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
    const c = this.centroid;

    // 台基 / 主体 / 楼板带 / 女儿墙 / 屋面
    this.extrude(scalePoly(poly, c, 1.02), PLINTH, this.base, 0);
    this.extrude(poly, H, this.wall, PLINTH);
    const band = scalePoly(poly, c, 1.005);
    for (const y of [4.6, 8.6, 12.6, 16.6]) this.extrude(band, 0.3, this.trim, y);
    this.extrude(scalePoly(poly, c, 1.012), PARAPET, this.trim, PLINTH + H);
    this.extrude(scalePoly(poly, c, 1.002), 0.2, this.roof, PLINTH + H + 0.02);

    // 各立面窗阵（沿真实轮廓逐边布窗）
    const floors = [2.3, 6.3, 10.3, 14.3, 17.9];
    const edgeW = 4.0;
    const winW = 2.6;
    for (let i = 0; i < poly.length - 1; i++) {
      const [x1, z1] = poly[i];
      const [x2, z2] = poly[i + 1];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 2.5) continue;
      const ux = dx / len;
      const uz = dz / len;
      let nx = uz;
      let nz = -ux;
      const mx = (x1 + x2) / 2 - c[0];
      const mz = (z1 + z2) / 2 - c[1];
      if (nx * mx + nz * mz < 0) {
        nx = -nx;
        nz = -nz;
      }
      const n = Math.max(1, Math.round(len / edgeW));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        const px = x1 + dx * t + nx * 0.12;
        const pz = z1 + dz * t + nz * 0.12;
        for (const y of floors) {
          const g = new THREE.Mesh(new THREE.BoxGeometry(winW, 2.7, 0.18), this.glass);
          g.position.set(px, PLINTH + y, pz);
          g.rotation.y = Math.atan2(-dz, dx);
          this.add(g);
        }
      }
    }

    // 底层南向弧形段通长玻璃（门厅/展示面）
    for (let i = 14; i < 21; i++) {
      const [x1, z1] = poly[i];
      const [x2, z2] = poly[i + 1];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 3) continue;
      const mx = (x1 + x2) / 2;
      const mz = (z1 + z2) / 2;
      let nx = dz / len;
      let nz = -dx / len;
      if (nx * (mx - c[0]) + nz * (mz - c[1]) < 0) {
        nx = -nx;
        nz = -nz;
      }
      this.box(len - 0.5, 3.6, 0.18, this.glass, mx + nx * 0.06, PLINTH + 1.9, mz + nz * 0.06, Math.atan2(-dz, dx));
    }

    // 主入口：弧形段西端的两层圆角门厅（底层玻璃 + 白色上层 + 楼名）
    // 楼名：放在朝田径场一侧（最西）的外墙上
    const track = this.westEdge(poly, 8);
    if (track) {
      this.buildSign(track.mx + track.nx * 0.35, PLINTH + 15.4, track.mz + track.nz * 0.35, Math.atan2(track.nx, track.nz));
    }

    // 屋面设备
    this.box(6, 1.8, 4.5, this.trim, c[0] + 6, PLINTH + H + 0.9, c[1] - 4);
  }

  box(w, h, d, material, x, y, z, rotY = 0) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    return this.add(mesh);
  }

  cyl(r, h, material, x, y, z) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 32), material);
    mesh.position.set(x, y, z);
    return this.add(mesh);
  }

  // 找最西（面向田径场）的外墙边
  westEdge(poly, minLen) {
    let best = null;
    let bestX = Infinity;
    const c = this.centroid;
    for (let i = 0; i < poly.length - 1; i++) {
      const [x1, z1] = poly[i];
      const [x2, z2] = poly[i + 1];
      const len = Math.hypot(x2 - x1, z2 - z1);
      if (len < minLen) continue;
      const mx = (x1 + x2) / 2;
      if (mx >= bestX) continue;
      const mz = (z1 + z2) / 2;
      let nx = (z2 - z1) / len;
      let nz = -(x2 - x1) / len;
      if (nx * (mx - c[0]) + nz * (mz - c[1]) < 0) {
        nx = -nx;
        nz = -nz;
      }
      bestX = mx;
      best = { mx, mz, nx, nz, len };
    }
    return best;
  }

  buildSign(x, y, z, rotY) {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 220;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = '800 150px "Microsoft YaHei", "Noto Serif SC", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#3d4244';
    ctx.fillText('立美楼', canvas.width / 2, canvas.height / 2 + 6);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(6, 2.1), material);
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
