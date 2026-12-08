import * as THREE from 'three';

// 技师学院（D01/D02 两栋）白模：依据卫星影像的深色长条金属屋面轮廓、
// 端部白色楼梯间/门厅体块与校园数据重建。两栋均为 6 层长条实训教学楼，
// 沿长向连续条窗、层间白色横带，端部设白色门厅塔楼；
// 两栋之间的内院长边设主入口雨棚与楼名牌；屋面为浅灰平屋面 + 女儿墙 + 设备。
// 白模只用白/浅灰墙体 + 灰玻璃 + 浅灰屋面，楼名用 CanvasTexture。
const PLINTH = 0.3;
const ROOF = 19.8;
const PARAPET = 0.8;
const LEVELS = [3.55, 6.8, 10.05, 13.3, 16.55]; // 一至五层楼面标高

// 端部白色门厅塔：卫星影像上长条两端的白块，横向跨在端头、两侧各挑出约 4.5m。
// cx/cz 为相对轮廓形心的偏移，rot 与端部短边平行；outZ 指向建筑外侧的局部 Z 方向。
const TOWERS = {
  D01: { cx: -10.41, cz: 32.49, w: 20.0, d: 11.5, rot: 2.144, outZ: -1 },
  D02: { cx: 34.03, cz: 4.70, w: 20.0, d: 11.5, rot: 2.127, outZ: 1 },
};

export class Technician {
  constructor(buildings) {
    this.group = new THREE.Group();
    this.meshes = [];
    this.buildings = buildings;

    this.wall = new THREE.MeshStandardMaterial({ color: 0xe9e6df, roughness: 0.92, side: THREE.DoubleSide });
    this.wallLight = new THREE.MeshStandardMaterial({ color: 0xf3f1ec, roughness: 0.9, side: THREE.DoubleSide });
    this.trim = new THREE.MeshStandardMaterial({ color: 0xfbfaf7, roughness: 0.82, side: THREE.DoubleSide });
    this.glass = new THREE.MeshStandardMaterial({ color: 0x9aa7ad, roughness: 0.26, metalness: 0.24 });
    this.darkGlass = new THREE.MeshStandardMaterial({ color: 0x5b676e, roughness: 0.36, metalness: 0.16 });
    this.roof = new THREE.MeshStandardMaterial({ color: 0xa9adad, roughness: 0.95, side: THREE.DoubleSide });
    this.base = new THREE.MeshStandardMaterial({ color: 0xc1c0bb, roughness: 0.95, side: THREE.DoubleSide });

    const centers = buildings.map((b) => [b.x, b.z]);
    for (let i = 0; i < buildings.length; i++) {
      const other = centers[1 - i] || centers[0];
      // 两栋各自一个局部坐标组，统一挂到根组下
      const inner = new THREE.Group();
      inner.position.set(buildings[i].x, 0, buildings[i].z);
      this.group.add(inner);
      this.inner = inner;
      this.build(buildings[i], other);
    }
  }

  add(mesh, building) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = building;
    this.inner.add(mesh);
    this.meshes.push(mesh);
    return mesh;
  }

  box(w, h, d, material, x, y, z, rotY, building) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    return this.add(mesh, building);
  }

  extrude(points, height, material, y0, building) {
    const shape = new THREE.Shape();
    const pts = ensureCCW(points.map(([x, z]) => [x, -z]));
    shape.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
    const mesh = new THREE.Mesh(geo, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = y0;
    return this.add(mesh, building);
  }

  build(building, otherCenter) {
    const poly = dedupe(building.polygon.map(([x, z]) => [x - building.x, z - building.z]));
    const c = centroid(poly);
    // 用多边形绕向直接判断外法线，避免之字形轮廓上形心测试误判
    const ctx = { building, poly, c, ccw: polygonIsCCW(poly), ox: building.x, oz: building.z };

    // 台基与主体
    this.extrude(scalePoly(poly, c, 1.015), PLINTH, this.base, 0, building);
    this.extrude(poly, ROOF - PLINTH, this.wall, PLINTH, building);

    // 层间白色横带
    for (const y of LEVELS) {
      this.extrude(scalePoly(poly, c, 1.004), 0.16, this.trim, y - 0.08, building);
    }

    // 女儿墙与屋面
    this.buildParapet(ctx, ROOF);
    this.extrude(scalePoly(poly, c, 0.995), 0.13, this.roof, ROOF, building);

    this.buildWindows(ctx);
    this.buildTower(ctx);
    this.buildEntrance(ctx, otherCenter);
    this.buildRoof(ctx);
  }

  // 沿每条轮廓边等宽布置女儿墙，避免按形心缩放导致宽窄不均
  buildParapet(ctx, y0) {
    const { building, poly } = ctx;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 0.3) continue;
      this.box(len + 0.3, PARAPET + 0.1, 0.38, this.trim,
        (a[0] + b[0]) / 2, y0 + (PARAPET + 0.1) / 2, (a[1] + b[1]) / 2,
        Math.atan2(-dz, dx), building);
    }
  }

  // 长向连续条窗 + 白色竖梃
  buildWindows(ctx) {
    const { building, poly, ccw } = ctx;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 6) continue;
      const nx = (ccw ? dz : -dz) / len;
      const nz = (ccw ? -dx : dx) / len;
      const mx = (a[0] + b[0]) / 2;
      const mz = (a[1] + b[1]) / 2;
      const rot = Math.atan2(-dz, dx);
      const cols = Math.max(2, Math.round((len - 1) / 3.2));

      for (let f = 0; f < 6; f++) {
        const y0 = f === 0 ? PLINTH : LEVELS[f - 1];
        const y1 = f < 5 ? LEVELS[f] : ROOF;
        const sill = y0 + (f === 0 ? 1.0 : 0.85);
        const h = Math.min(f === 0 ? 1.95 : 1.7, y1 - y0 - 1.35);
        const px = mx + nx * 0.07;
        const pz = mz + nz * 0.07;
        this.box(len - 0.8, h, 0.14, this.glass, px, sill + h / 2, pz, rot, building);
        this.box(len - 0.7, 0.1, 0.2, this.trim, px, sill - 0.08, pz, rot, building);
        if (len > 12) {
          for (let k = 1; k < cols; k++) {
            const t = k / cols;
            this.box(0.12, h, 0.22, this.trim,
              a[0] + dx * t + nx * 0.12,
              sill + h / 2,
              a[1] + dz * t + nz * 0.12,
              rot,
              building);
          }
        }
      }
    }
  }

  // 端部白色门厅塔：卫星影像上长条两端的白块，横跨端头、略高出主屋面
  buildTower(ctx) {
    const { building, c } = ctx;
    const t = TOWERS[building.id];
    if (!t) return;
    const x = c[0] + t.cx;
    const z = c[1] + t.cz;
    const cos = Math.cos(t.rot);
    const sin = Math.sin(t.rot);
    const top = ROOF + 0.9;

    // 白塔落地（底面 y=0，避免悬空），顶面为白色平屋面
    this.box(t.w, top, t.d, this.wallLight, x, top / 2, z, t.rot, building);
    this.box(t.w + 0.4, 0.24, t.d + 0.4, this.trim, x, top + 0.12, z, t.rot, building);
    this.box(t.w + 0.1, 0.9, 0.36, this.trim,
      x + (t.d / 2 - 0.18) * sin, top + 0.6, z + (t.d / 2 - 0.18) * cos, t.rot, building);
    this.box(t.w + 0.1, 0.9, 0.36, this.trim,
      x - (t.d / 2 - 0.18) * sin, top + 0.6, z - (t.d / 2 - 0.18) * cos, t.rot, building);
    this.box(0.36, 0.9, t.d + 0.1, this.trim,
      x + (t.w / 2 - 0.18) * cos, top + 0.6, z - (t.w / 2 - 0.18) * sin, t.rot, building);
    this.box(0.36, 0.9, t.d + 0.1, this.trim,
      x - (t.w / 2 - 0.18) * cos, top + 0.6, z + (t.w / 2 - 0.18) * sin, t.rot, building);

    // 两长面按层开条窗，与主体条窗对齐；两端山墙补竖向窗洞
    const across = t.w - 3.2;
    for (let f = 0; f < 6; f++) {
      const y0 = f === 0 ? PLINTH : LEVELS[f - 1];
      const y1 = f < 5 ? LEVELS[f] : ROOF;
      const sill = y0 + (f === 0 ? 1.0 : 0.85);
      const h = Math.min(f === 0 ? 1.95 : 1.7, y1 - y0 - 1.35);
      for (const sd of [-1, 1]) {
        const off = sd * (t.d / 2 + 0.07);
        this.box(across, h, 0.14, this.glass,
          x + off * sin, sill + h / 2, z + off * cos, t.rot, building);
        this.box(across + 0.1, 0.1, 0.2, this.trim,
          x + off * sin, sill - 0.08, z + off * cos, t.rot, building);
      }
      for (const sx of [-1, 1]) {
        const off = sx * (t.w / 2 + 0.07);
        this.box(0.14, h, 2.4, this.glass,
          x + off * cos, sill + h / 2, z - off * sin, t.rot, building);
      }
    }

    // 外侧首层入口：玻璃门 + 门廊雨棚 + 台阶
    const face = t.outZ * (t.d / 2);
    this.box(3.6, 2.9, 0.16, this.darkGlass,
      x + (face + 0.05) * sin, 1.75, z + (face + 0.05) * cos, t.rot, building);
    const canopy = t.outZ * (t.d / 2 + 1.0);
    this.box(4.8, 0.26, 2.0, this.trim,
      x + canopy * sin, 3.95, z + canopy * cos, t.rot, building);
    for (const [so, sh] of [[1.4, 0.24], [2.1, 0.12]]) {
      const off = t.outZ * (t.d / 2 + so);
      this.box(5.0, sh, 1.0, this.base, x + off * sin, sh / 2, z + off * cos, t.rot, building);
    }
  }

  // 内院一侧主入口：雨棚 + 台阶 + 楼名牌
  // 内院两侧的主入口：两栋相对的短边各设一处（卫星影像上两处米白色门厅）
  buildEntrance(ctx, otherCenter) {
    const { building, c } = ctx;
    const dx = otherCenter[0] - building.x - c[0];
    const dz = otherCenter[1] - building.z - c[1];
    const l = Math.hypot(dx, dz) || 1;
    const edges = pickEdges(ctx, dx / l, dz / l, 0.94)
      .filter((edge) => edge.len >= 10 && edge.len <= 17);
    for (const edge of edges) this.makeEntrance(edge, building);
  }

  makeEntrance(edge, building) {
    const { len, rot, nx, nz, at } = edge;
    const t0 = 0.5;
    const [gx, gz] = at(t0, 0.07);
    this.box(6.4, 2.8, 0.18, this.darkGlass, gx, 1.7, gz, rot, building);
    for (const s of [-1, 0, 1]) {
      const [px, pz] = at(t0 + (s * 3.2) / len, 0.12);
      this.box(0.18, 2.8, 0.26, this.trim, px, 1.7, pz, rot, building);
    }
    // 雨棚
    const [cx, cz] = at(t0, 1.15);
    this.box(9.6, 0.28, 3.4, this.trim, cx, 4.15, cz, rot, building);
    for (const s of [-1, 1]) {
      const [px, pz] = at(t0 + (s * 3.8) / len, 2.6);
      this.box(0.22, 4.0, 0.22, this.wallLight, px, 2.0, pz, rot, building);
    }
    // 台阶
    for (const [off, h] of [[0.5, 0.28], [1.2, 0.14]]) {
      const [sx, sz] = at(t0, off + 0.2);
      this.box(9.8, h, 1.0, this.base, sx, h / 2, sz, rot, building);
    }
    // 楼名牌：立在雨棚顶面外沿，下缘落在雨棚上，不悬空
    const [bx, bz] = at(t0, 2.45);
    this.box(5.4, 1.0, 0.16, this.trim, bx, 4.79, bz, rot, building);
    const [sx, sz] = at(t0, 2.54);
    this.buildSign(sx, 4.79, sz, Math.atan2(nx, nz), building);
  }

  buildRoof(ctx) {
    const { building, poly } = ctx;
    const y = ROOF + 0.13;
    // 之字形轮廓的顶点形心落在轮廓外，先在轮廓内找一个离边足够远的落点
    const [ix, iz] = interiorPoint(poly);
    const boxes = [[0, 0, 3.4, 2.0, 1.1], [7.5, 3.5, 2.6, 1.8, 0.9], [-6.0, -3.0, 2.2, 1.6, 0.8]];
    for (const [ox, oz, w, d, h] of boxes) {
      const px = ix + ox;
      const pz = iz + oz;
      if (!pointInPoly(px, pz, poly)) continue;
      this.box(w, h, d, this.trim, px, y + h / 2, pz, 0.4, building);
      this.box(w * 0.62, 0.1, d * 0.62, this.darkGlass, px, y + h + 0.05, pz, 0.4, building);
    }
  }

  buildSign(x, y, z, rotY, building) {
    const canvas = document.createElement('canvas');
    canvas.width = 800;
    canvas.height = 160;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#eef0f1';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#2f3640';
    ctx.font = '800 104px "Microsoft YaHei", "Noto Sans SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('技师学院', canvas.width / 2, canvas.height / 2 + 5);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshBasicMaterial({ map: texture });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(5.0, 1.0), material);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    this.add(mesh, building);
  }
}

function pickEdges(ctx, dirX, dirZ, minDot) {
  const { poly, ccw } = ctx;
  const edges = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 6) continue;
    const nx = (ccw ? dz : -dz) / len;
    const nz = (ccw ? -dx : dx) / len;
    if (nx * dirX + nz * dirZ < minDot) continue;
    edges.push({
      a, b, len, dx, dz, nx, nz,
      rot: Math.atan2(-dz, dx),
      at: (t, off = 0) => [a[0] + dx * t + nx * off, a[1] + dz * t + nz * off],
    });
  }
  return edges;
}

function pointInPoly(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

// 轮廓内的落点：网格采样，取离轮廓边界足够远、且靠近顶点形心的点
function interiorPoint(poly) {
  const xs = poly.map((p) => p[0]);
  const zs = poly.map((p) => p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minZ = Math.min(...zs);
  const maxZ = Math.max(...zs);
  const cx = xs.reduce((s, v) => s + v, 0) / xs.length;
  const cz = zs.reduce((s, v) => s + v, 0) / zs.length;
  let best = [cx, cz];
  let bestD = Infinity;
  for (let x = minX + 2; x < maxX; x += 2) {
    for (let z = minZ + 2; z < maxZ; z += 2) {
      if (!pointInPoly(x, z, poly)) continue;
      if (edgeDistance(x, z, poly) < 3) continue;
      const d = Math.hypot(x - cx, z - cz);
      if (d < bestD) {
        bestD = d;
        best = [x, z];
      }
    }
  }
  return best;
}

function edgeDistance(x, z, poly) {
  let min = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [ax, az] = poly[i];
    const [bx, bz] = poly[(i + 1) % poly.length];
    const dx = bx - ax;
    const dz = bz - az;
    const len2 = dx * dx + dz * dz || 1;
    let t = ((x - ax) * dx + (z - az) * dz) / len2;
    t = Math.max(0, Math.min(1, t));
    min = Math.min(min, Math.hypot(x - (ax + t * dx), z - (az + t * dz)));
  }
  return min;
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

// 平面 (x,z) 下的绕向：正面积为逆时针，此时边 a→b 的外法线为 (dz,-dx)
function polygonIsCCW(poly) {
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, z1] = poly[i];
    const [x2, z2] = poly[(i + 1) % poly.length];
    area += x1 * z2 - x2 * z1;
  }
  return area > 0;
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
