import * as THREE from 'three';

// 青年教师公寓（C12）白模：依据卫星影像屋面轮廓 + 校方 VR 全景整体环境重建，
// 并参考校方「新校区单身教师公寓」报建信息（5 层、平屋顶）。
// 体量为带南侧入口凹口的八边形，南向（东南）为成排宿舍阳台，
// 首层入口凹口内设玻璃门厅与雨棚，西北侧对二食堂设次入口；
// 屋面为浅灰平屋面，中部设楼梯间，东北侧布置屋面设备。
// 白模只用白/浅灰墙体 + 灰玻璃 + 浅灰屋面，楼名用 CanvasTexture。
const PLINTH = 0.3;
const LEVELS = [5.0, 8.9, 12.8, 16.7]; // 一至四层楼面标高
const ROOF = 20.5;
const PARAPET = 0.8;

export class YouthApartment {
  constructor(building) {
    this.group = new THREE.Group();
    this.meshes = [];
    this.building = building;

    this.wall = new THREE.MeshStandardMaterial({ color: 0xe9e6df, roughness: 0.92, side: THREE.DoubleSide });
    this.wallLight = new THREE.MeshStandardMaterial({ color: 0xf3f1ec, roughness: 0.9, side: THREE.DoubleSide });
    this.trim = new THREE.MeshStandardMaterial({ color: 0xfbfaf7, roughness: 0.82, side: THREE.DoubleSide });
    this.glass = new THREE.MeshStandardMaterial({ color: 0x9aa7ad, roughness: 0.26, metalness: 0.24 });
    this.darkGlass = new THREE.MeshStandardMaterial({ color: 0x5b676e, roughness: 0.36, metalness: 0.16 });
    this.roof = new THREE.MeshStandardMaterial({ color: 0xafb2b1, roughness: 0.95, side: THREE.DoubleSide });
    this.base = new THREE.MeshStandardMaterial({ color: 0xc1c0bb, roughness: 0.95, side: THREE.DoubleSide });

    this.group.position.set(building.x, 0, building.z);
    this.poly = dedupe(building.polygon.map(([x, z]) => [x - building.x, z - building.z]));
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

    // 台基与主体
    this.extrude(scalePoly(poly, c, 1.02), PLINTH, this.base, 0);
    this.extrude(poly, ROOF - PLINTH, this.wall, PLINTH);

    // 层间白色横带
    for (const y of LEVELS) {
      this.extrude(scalePoly(poly, c, 1.006), 0.18, this.trim, y - 0.09);
    }

    // 女儿墙与屋面
    this.extrudeRing(
      scalePoly(poly, c, 1.006),
      scalePoly(poly, c, 0.99),
      PARAPET,
      this.trim,
      ROOF
    );
    this.extrudeRing(
      scalePoly(poly, c, 1.012),
      scalePoly(poly, c, 0.986),
      0.1,
      this.trim,
      ROOF + PARAPET
    );
    this.extrude(scalePoly(poly, c, 0.995), 0.14, this.roof, ROOF);

    this.buildWindows();
    this.buildBalconies();
    this.buildEntrances();
    this.buildRoof();
  }

  // 规则窗洞：每层按约 3.5m 开间排窗，窗下白色窗台线
  buildWindows() {
    const poly = this.poly;
    const c = this.c;

    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 6) continue;
      let nx = dz / len;
      let nz = -dx / len;
      const mx = (a[0] + b[0]) / 2;
      const mz = (a[1] + b[1]) / 2;
      if (nx * (mx - c[0]) + nz * (mz - c[1]) < 0) {
        nx = -nx;
        nz = -nz;
      }
      const rot = Math.atan2(-dz, dx);

      // 二至五层
      for (let f = 1; f <= 4; f++) {
        const y0 = LEVELS[f - 1];
        const y1 = f < 4 ? LEVELS[f] : ROOF;
        const sill = y0 + 1.05;
        const h = Math.min(2.0, y1 - y0 - 1.5);
        const bays = Math.max(1, Math.round((len - 1.8) / 3.5));
        const ww = Math.min(2.2, (len / bays) * 0.6);
        for (let k = 0; k < bays; k++) {
          const t = (k + 0.5) / bays;
          const px = a[0] + dx * t + nx * 0.07;
          const pz = a[1] + dz * t + nz * 0.07;
          this.box(ww, h, 0.14, this.glass, px, sill + h / 2, pz, rot);
          this.box(ww + 0.26, 0.12, 0.22, this.trim, px, sill - 0.11, pz, rot);
        }
      }

      // 首层窗（入口凹口两边与南侧阳台墙另作处理）
      if (i === 2 || i === 3) continue;
      const bays = Math.max(1, Math.round((len - 2.2) / 4.6));
      const ww = Math.min(2.6, (len / bays) * 0.52);
      for (let k = 0; k < bays; k++) {
        const t = (k + 0.5) / bays;
        const px = a[0] + dx * t + nx * 0.07;
        const pz = a[1] + dz * t + nz * 0.07;
        this.box(ww, 2.4, 0.14, this.glass, px, PLINTH + 2.8, pz, rot);
        this.box(ww + 0.26, 0.12, 0.22, this.trim, px, PLINTH + 1.54, pz, rot);
      }
    }
  }

  // 东南两面为宿舍阳台：每开间一块白色挑板 + 灰玻璃栏板
  buildBalconies() {
    const poly = this.poly;
    const c = this.c;
    const edges = [4, 5]; // e→f、f→g 为东南向

    for (const i of edges) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      let nx = dz / len;
      let nz = -dx / len;
      const mx = (a[0] + b[0]) / 2;
      const mz = (a[1] + b[1]) / 2;
      if (nx * (mx - c[0]) + nz * (mz - c[1]) < 0) {
        nx = -nx;
        nz = -nz;
      }
      const rot = Math.atan2(-dz, dx);
      const bays = Math.max(2, Math.round(len / 3.5));
      const bw = Math.min(3.0, (len / bays) * 0.82);

      for (let f = 1; f <= 4; f++) {
        const y = LEVELS[f - 1];
        for (let k = 0; k < bays; k++) {
          const t = (k + 0.5) / bays;
          const px = a[0] + dx * t + nx * 0.68;
          const pz = a[1] + dz * t + nz * 0.68;
          this.box(bw, 0.15, 1.32, this.trim, px, y + 0.08, pz, rot);
          this.box(bw - 0.1, 0.9, 0.06, this.glass, px + nx * 0.6, y + 0.6, pz + nz * 0.6, rot);
          this.box(bw - 0.04, 0.07, 0.12, this.trim, px + nx * 0.6, y + 1.08, pz + nz * 0.6, rot);
          // 阳台侧板
          for (const s of [-1, 1]) {
            this.box(0.08, 0.34, 1.3, this.wallLight,
              px + (dx / len) * s * (bw / 2),
              y + 0.24,
              pz + (dz / len) * s * (bw / 2),
              rot);
          }
        }
      }
    }
  }

  buildEntrances() {
    // 南侧入口凹口：玻璃门厅 + 横向雨棚 + 台阶 + 楼名牌
    const c = this.c;
    const poly = this.poly;
    const pc = poly[2]; // c
    const pe = poly[4]; // e
    const mid = [(pc[0] + pe[0]) / 2, (pc[1] + pe[1]) / 2];
    const ex = pe[0] - pc[0];
    const ez = pe[1] - pc[1];
    const elen = Math.hypot(ex, ez);
    const tx = ex / elen;
    const tz = ez / elen;
    // 凹口内法线（指向建筑内部，即北侧）
    let nx = -tz;
    let nz = tx;
    if (nx * (this.c[0] - mid[0]) + nz * (this.c[1] - mid[1]) < 0) {
      nx = -nx;
      nz = -nz;
    }
    const rot = Math.atan2(-tz, tx);
    const depth = 2.6;
    const wx = mid[0] + nx * depth;
    const wz = mid[1] + nz * depth;

    // 门厅玻璃幕
    this.box(10.8, 3.7, 0.22, this.darkGlass, wx, PLINTH + 1.95, wz, rot);
    for (let k = 1; k < 6; k++) {
      const t = -0.5 + k / 6;
      this.box(0.14, 3.7, 0.28, this.trim, wx + tx * t * 10.8, PLINTH + 1.95, wz + tz * t * 10.8, rot);
    }
    this.box(11.0, 0.4, 0.3, this.trim, wx, PLINTH + 4.02, wz, rot);
    this.box(11.0, 0.28, 0.3, this.trim, wx, PLINTH + 0.16, wz, rot);

    // 雨棚：横跨凹口，外沿做白色招牌带
    const cy = 4.42;
    this.box(13.6, 0.28, 4.8, this.trim, mid[0] + nx * 2.1, cy, mid[1] + nz * 2.1, rot);
    this.box(13.6, 0.86, 0.22, this.trim, mid[0] - nx * 0.05, cy - 0.3, mid[1] - nz * 0.05, rot);
    for (const s of [-1, 1]) {
      this.box(0.24, 4.3, 0.24, this.wallLight,
        mid[0] + tx * s * 6.2 - nx * 0.15,
        2.15,
        mid[1] + tz * s * 6.2 - nz * 0.15,
        rot);
    }

    // 台阶
    for (const [off, h] of [[0.55, 0.3], [1.35, 0.16]]) {
      this.box(12.6, h, 1.1, this.base,
        mid[0] - nx * off, h / 2, mid[1] - nz * off, rot);
    }

    // 楼名牌：雨棚立面上，朝南
    const signRot = Math.atan2(-nx, -nz);
    this.buildSign(mid[0] - nx * 0.18, cy - 0.3, mid[1] - nz * 0.18, signRot);

    // 西北侧次入口（对二食堂）
    const back = this.pickEdge(-0.55, -0.84);
    if (back) {
      const { len, rot: brot, at } = back;
      const t0 = 0.5;
      const [gx, gz] = at(t0, 0.07);
      this.box(3.4, 2.9, 0.18, this.darkGlass, gx, PLINTH + 1.75, gz, brot);
      for (const s of [-1, 0, 1]) {
        const [px, pz] = at(t0 + (s * 1.7) / len, 0.12);
        this.box(0.18, 2.9, 0.26, this.trim, px, PLINTH + 1.75, pz, brot);
      }
      const [cx, cz] = at(t0, 0.8);
      this.box(5.4, 0.26, 2.4, this.trim, cx, 3.35, cz, brot);
      for (const s of [-1, 1]) {
        const [px, pz] = at(t0 + (s * 2.4) / len, 1.8);
        this.box(0.2, 3.3, 0.2, this.wallLight, px, 1.65, pz, brot);
      }
      for (const [off, h] of [[0.4, 0.28], [1.1, 0.14]]) {
        const [sx, sz] = at(t0, off);
        this.box(5.8, h, 1.0, this.base, sx, h / 2, sz, brot);
      }
    }
  }

  buildRoof() {
    const c = this.c;
    const y = ROOF + 0.14;

    // 中部楼梯间
    const px = c[0] + 0.6;
    const pz = c[1] + 7.6;
    const rot = 0.173;
    this.box(9.0, 3.0, 6.4, this.wallLight, px, y + 1.5, pz, rot);
    this.box(9.4, 0.22, 6.8, this.trim, px, y + 3.06, pz, rot);
    this.box(1.2, 2.2, 0.16, this.darkGlass, px + 0.9, y + 1.1, pz + 3.2, rot);

    // 屋面设备
    for (const [ox, oz, w, d, h] of [[8.6, -8.4, 3.4, 2.2, 1.2], [12.6, 0.6, 2.8, 2.0, 1.0]]) {
      this.box(w, h, d, this.trim, c[0] + ox, y + h / 2, c[1] + oz, rot);
      this.box(w * 0.64, 0.12, d * 0.64, this.darkGlass, c[0] + ox, y + h + 0.06, c[1] + oz, rot);
    }
  }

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
          rot: Math.atan2(nx, nz),
          at: (t, off = 0) => [a[0] + dx * t + nx * off, a[1] + dz * t + nz * off],
        };
      }
    }
    return best;
  }

  buildSign(x, y, z, rotY) {
    const canvas = document.createElement('canvas');
    canvas.width = 1000;
    canvas.height = 160;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#eef0f1';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#2f3640';
    ctx.font = '700 96px "Microsoft YaHei", "Noto Sans SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('青年教师公寓', canvas.width / 2, canvas.height / 2 + 5);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshBasicMaterial({ map: texture });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(6.2, 0.7), material);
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

function dedupe(pts) {
  const out = pts.slice();
  if (out.length > 1) {
    const [x0, z0] = out[0];
    const [x1, z1] = out[out.length - 1];
    if (Math.hypot(x1 - x0, z1 - z0) < 0.01) out.pop();
  }
  return out;
}
