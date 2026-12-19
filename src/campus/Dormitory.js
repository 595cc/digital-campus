import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// 学生宿舍（A/B/C/D 区共 21 栋）白模：依据卫星影像的深色坡屋面、南向成排阳台、
// 端部白色楼梯间与校园数据重建。每栋均为 6 层长条形（约 51m × 15.6m），
// 长向一侧为连续阳台（玻璃栏板 + 白色隔板），另一侧为规则窗洞；
// 屋顶为浅灰坡屋面（脊线沿长向），近端设白色楼梯间出屋面；
// 北侧长边中部设主入口雨棚与楼名牌。白模只用白/浅灰墙体 + 灰玻璃 + 浅灰屋面。
const PLINTH = 0.3;
const RISE = 2.2; // 屋脊相对檐口的高度
const EAVE = 0.65; // 坡屋面挑檐
const BAY = 3.3; // 宿舍开间
const BAND = 0.14; // 层间白色横带厚度

export class Dormitory {
  // A/G 区板楼、琴房与宿舍同一套板楼标准；options.noBalcony 指定不做阳台的楼栋
  constructor(buildings, options = {}) {
    this.group = new THREE.Group();
    this.meshes = [];
    this.buildings = buildings;
    this.noBalcony = options.noBalcony || new Set();

    this.wall = new THREE.MeshStandardMaterial({ color: 0xe9e6df, roughness: 0.92, side: THREE.DoubleSide });
    this.wallLight = new THREE.MeshStandardMaterial({ color: 0xf3f1ec, roughness: 0.9, side: THREE.DoubleSide });
    this.trim = new THREE.MeshStandardMaterial({ color: 0xfbfaf7, roughness: 0.82, side: THREE.DoubleSide });
    this.glass = new THREE.MeshStandardMaterial({ color: 0x9aa7ad, roughness: 0.26, metalness: 0.24 });
    this.darkGlass = new THREE.MeshStandardMaterial({ color: 0x5b676e, roughness: 0.36, metalness: 0.16 });
    this.roof = new THREE.MeshStandardMaterial({ color: 0xa9adad, roughness: 0.95, side: THREE.DoubleSide });
    this.base = new THREE.MeshStandardMaterial({ color: 0xc1c0bb, roughness: 0.95, side: THREE.DoubleSide });

    for (const building of buildings) this.buildOne(building);
  }

  buildOne(building) {
    this.building = building;
    this.pending = new Map();

    const inner = new THREE.Group();
    inner.position.set(building.x, 0, building.z);
    this.group.add(inner);
    this.inner = inner;

    const poly = dedupe(building.polygon.map(([x, z]) => [x - building.x, z - building.z]));
    const c = centroid(poly);
    const ccw = polygonIsCCW(poly);
    const roofY = building.height || 19.8;
    const floors = building.floors || 6;
    const floorH = roofY / floors;
    const levels = [];
    for (let f = 1; f < floors; f++) levels.push(floorH * f);

    // 台基与主体
    this.extrude(scalePoly(poly, c, 1.02), PLINTH, this.base, 0);
    this.extrude(poly, roofY - PLINTH, this.wall, PLINTH);

    // 层间白色横带
    for (const y of levels) {
      this.extrude(scalePoly(poly, c, 1.006), BAND, this.trim, y - BAND / 2);
    }

    // 轮廓边按长度分为长边 / 短边，并取外法线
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
      edges.push({
        a, b, dx, dz, len, nx, nz,
        rot: Math.atan2(-dz, dx),
        at: (t, off = 0) => [a[0] + dx * t + nx * off, a[1] + dz * t + nz * off],
      });
    }
    const maxLen = Math.max(...edges.map((e) => e.len));
    const longEdges = edges.filter((e) => e.len > maxLen * 0.6);
    const shortEdges = edges.filter((e) => e.len <= maxLen * 0.6);

    // 南向长边做阳台（琴房、A 区板楼不做），另一长边开窗
    longEdges.sort((e1, e2) => e2.nz - e1.nz);
    const balcony = longEdges[0];
    const north = longEdges[1] || longEdges[0];

    if (this.noBalcony.has(building.id)) this.buildWindows(balcony, floors, floorH, 0);
    else this.buildBalconies(balcony, floors, floorH);
    this.buildWindows(north, floors, floorH, 0);
    for (const edge of shortEdges) this.buildWindows(edge, floors, floorH, 1);
    this.buildRoof(poly, c, roofY, balcony);
    this.buildEntrance(north);
    this.flush();
  }

  add(mesh) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = this.building;
    this.inner.add(mesh);
    this.meshes.push(mesh);
    return mesh;
  }

  push(geo, material) {
    const list = this.pending.get(material);
    if (geo.index) geo = geo.toNonIndexed();
    geo.clearGroups();
    if (list) list.push(geo);
    else this.pending.set(material, [geo]);
  }

  // 每栋楼按材质合并为少量网格，避免 21 栋宿舍产生上万次绘制
  flush() {
    for (const [material, list] of this.pending) {
      const merged = mergeGeometries(list, false);
      for (const geo of list) geo.dispose();
      const mesh = new THREE.Mesh(merged, material);
      this.add(mesh);
    }
    this.pending = new Map();
  }

  box(w, h, d, material, x, y, z, rotY = 0) {
    const geo = new THREE.BoxGeometry(w, h, d);
    if (rotY) geo.rotateY(rotY);
    geo.translate(x, y, z);
    this.push(geo, material);
  }

  extrude(points, height, material, y0) {
    const shape = new THREE.Shape();
    const pts = ensureCCW(points.map(([x, z]) => [x, -z]));
    shape.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, y0, 0);
    this.push(geo, material);
  }

  // 长向一侧的宿舍阳台：推拉门 + 挑板 + 玻璃栏板 + 白色分户隔板
  buildBalconies(edge, floors, floorH) {
    const { a, b, dx, dz, len, nx, nz, rot } = edge;
    const bays = Math.max(3, Math.round((len - 1.0) / BAY));
    const bw = Math.min(3.0, (len / bays) * 0.84);

    for (let f = 1; f < floors; f++) {
      const y = floorH * f;
      for (let k = 0; k < bays; k++) {
        const t = (k + 0.5) / bays;
        const px = a[0] + dx * t;
        const pz = a[1] + dz * t;
        // 阳台门：灰玻璃 + 白色门框与中梃
        this.box(bw * 0.72, 2.2, 0.12, this.glass,
          px + nx * 0.05, y + 1.14, pz + nz * 0.05, rot);
        this.box(bw * 0.72 + 0.16, 0.12, 0.16, this.trim,
          px + nx * 0.05, y + 2.2, pz + nz * 0.05, rot);
        this.box(0.08, 2.2, 0.14, this.trim,
          px + nx * 0.09, y + 1.14, pz + nz * 0.09, rot);
        // 阳台挑板
        this.box(bw, 0.16, 1.34, this.trim,
          px + nx * 0.74, y + 0.1, pz + nz * 0.74, rot);
        // 白色实心栏板 + 上部玻璃 + 白色压顶
        this.box(bw - 0.06, 0.58, 0.09, this.wallLight,
          px + nx * 1.35, y + 0.47, pz + nz * 1.35, rot);
        this.box(bw - 0.1, 0.32, 0.06, this.glass,
          px + nx * 1.35, y + 0.92, pz + nz * 1.35, rot);
        this.box(bw, 0.08, 0.13, this.trim,
          px + nx * 1.35, y + 1.12, pz + nz * 1.35, rot);
        // 分户白色隔板
        for (const s of [-1, 1]) {
          const ex = px + (dx / len) * s * (bw / 2);
          const ez = pz + (dz / len) * s * (bw / 2);
          this.box(0.09, 1.12, 1.36, this.wallLight,
            ex + nx * 0.68, y + 0.62, ez + nz * 0.68, rot);
        }
      }
    }

    // 首层对应位置为普通窗
    for (let k = 0; k < bays; k++) {
      const t = (k + 0.5) / bays;
      const px = a[0] + dx * t + nx * 0.07;
      const pz = a[1] + dz * t + nz * 0.07;
      this.box(bw * 0.72, 1.85, 0.12, this.glass, px, PLINTH + 1.9, pz, rot);
      this.box(bw * 0.8, 0.1, 0.18, this.trim, px, PLINTH + 0.92, pz, rot);
    }
  }

  // 规则窗洞：每层按开间排窗，窗下白色窗台线；end=1 时窗洞收窄（山墙楼梯间）
  buildWindows(edge, floors, floorH, end) {
    const { a, dx, dz, len, nx, nz, rot } = edge;
    const bays = end ? 2 : Math.max(3, Math.round((len - 1.4) / BAY));
    const ww = end ? Math.min(1.35, (len / bays) * 0.5) : Math.min(1.9, (len / bays) * 0.56);

    for (let f = 0; f < floors; f++) {
      const y0 = f === 0 ? PLINTH : floorH * f;
      const sill = y0 + (f === 0 ? 0.95 : 0.9);
      const h = Math.min(f === 0 ? 1.9 : 1.85, floorH - 1.4);
      for (let k = 0; k < bays; k++) {
        const t = (k + 0.5) / bays;
        const px = a[0] + dx * t + nx * 0.07;
        const pz = a[1] + dz * t + nz * 0.07;
        this.box(ww, h, 0.12, this.glass, px, sill + h / 2, pz, rot);
        this.box(ww + 0.26, 0.1, 0.2, this.trim, px, sill - 0.09, pz, rot);
        if (!end) {
          this.box(0.07, h, 0.16, this.wallLight, px, sill + h / 2, pz, rot);
        }
      }
    }
  }

  // 浅灰坡屋面：脊线沿长向，两端白灰山墙；近端设白色楼梯间出屋面
  buildRoof(poly, c, roofY, edge) {
    const ux = edge.dx / edge.len;
    const uz = edge.dz / edge.len;
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (const [x, z] of poly) {
      const u = (x - c[0]) * ux + (z - c[1]) * uz;
      const v = (x - c[0]) * -uz + (z - c[1]) * ux;
      minU = Math.min(minU, u);
      maxU = Math.max(maxU, u);
      minV = Math.min(minV, v);
      maxV = Math.max(maxV, v);
    }
    const L = maxU - minU + EAVE * 2;
    const D = maxV - minV + EAVE * 2;
    const centerU = (minU + maxU) / 2;
    const centerV = (minV + maxV) / 2;
    // 不规则轮廓的顶点均值不等于包围盒中心，屋面和屋顶构件统一按轮廓投影中心定位。
    const roofX = c[0] + ux * centerU - uz * centerV;
    const roofZ = c[1] + uz * centerU + ux * centerV;
    const rot = Math.atan2(-uz, ux);

    // 坡屋面与两端山墙按实际轮廓中心放置，檐口仍保留原有外挑。
    const roofGeo = gableRoofGeometry(L, D, RISE);
    roofGeo.rotateY(rot);
    roofGeo.translate(roofX, roofY, roofZ);
    this.push(roofGeo, this.roof);
    for (const side of [1, -1]) {
      const endGeo = gableEndGeometry(L, D, RISE, side);
      endGeo.rotateY(rot);
      endGeo.translate(roofX, roofY, roofZ);
      this.push(endGeo, this.wallLight);
    }
    // 檐口和檐底封板共用屋面中心，避免切角轮廓处出现错位。
    for (const s of [-1, 1]) {
      const ex = roofX - uz * s * (D / 2 - 0.06);
      const ez = roofZ + ux * s * (D / 2 - 0.06);
      this.box(L, 0.34, 0.18, this.trim, ex, roofY - 0.06, ez, rot);
    }
    for (const s of [-1, 1]) {
      const off = D / 2 - EAVE / 2;
      this.box(L, 0.07, EAVE + 0.1, this.trim,
        roofX - uz * s * off, roofY - 0.06, roofZ + ux * s * off, rot);
      const off2 = L / 2 - EAVE / 2;
      this.box(EAVE + 0.1, 0.07, D, this.trim,
        roofX + ux * s * off2, roofY - 0.06, roofZ + uz * s * off2, rot);
    }

    // 楼梯间靠近屋脊一端，并沿屋面进深居中。
    const px = roofX + ux * (maxU - centerU - 6.2);
    const pz = roofZ + uz * (maxU - centerU - 6.2);
    const ph = 3.4;
    this.box(6.4, ph, 5.0, this.wallLight, px, roofY + ph / 2, pz, rot);
    this.box(6.8, 0.22, 5.4, this.trim, px, roofY + ph + 0.11, pz, rot);
    this.box(1.2, 2.2, 0.12, this.darkGlass,
      px + edge.nx * 2.56, roofY + 1.1, pz + edge.nz * 2.56, rot);
    this.box(1.0, 0.8, 0.12, this.darkGlass,
      px - edge.nx * 2.56, roofY + 2.2, pz - edge.nz * 2.56, rot);

    // 屋面设备沿屋脊布置，并使用校正后的屋面中心。
    for (const [u, w, d, h] of [[maxU - centerU - 16, 1.6, 1.4, 0.9], [maxU - centerU - 24, 1.3, 1.2, 0.8]]) {
      const ex = roofX + ux * u;
      const ez = roofZ + uz * u;
      this.box(w, h, d, this.trim, ex, roofY + RISE - 0.35 + h / 2, ez, rot);
    }
  }

  // 北侧长边主入口：玻璃门 + 雨棚 + 台阶 + 楼名牌
  buildEntrance(edge) {
    const { len, rot, nx, nz, at } = edge;
    const t0 = 0.5;
    const [gx, gz] = at(t0, 0.08);
    this.box(4.2, 2.75, 0.16, this.darkGlass, gx, PLINTH + 1.375, gz, rot);
    for (const s of [-1, 0, 1]) {
      const [px, pz] = at(t0 + (s * 2.1) / len, 0.12);
      this.box(0.16, 2.75, 0.24, this.trim, px, PLINTH + 1.375, pz, rot);
    }
    // 雨棚与支柱
    const [cx, cz] = at(t0, 1.35);
    this.box(7.4, 0.26, 3.2, this.trim, cx, 3.95, cz, rot);
    for (const s of [-1, 1]) {
      const [px, pz] = at(t0 + (s * 2.7) / len, 2.7);
      this.box(0.22, 3.9, 0.22, this.wallLight, px, 1.95, pz, rot);
    }
    // 台阶
    for (const [off, h] of [[0.55, 0.28], [1.25, 0.14]]) {
      const [sx, sz] = at(t0, off + 0.25);
      this.box(7.8, h, 1.0, this.base, sx, h / 2, sz, rot);
    }
    // 楼名牌：宿舍 / 板楼补「栋」，琴房等专用名直接使用
    const raw = this.building.name || '';
    const name = raw ? (/[楼房馆厅]$|中心|学院/.test(raw) ? raw : `${raw}栋`) : '';
    if (!name) return;
    const [bx, bz] = at(t0, 0.13);
    this.box(4.8, 0.95, 0.14, this.trim, bx, 5.45, bz, rot);
    const [sx, sz] = at(t0, 0.21);
    this.buildSign(name, sx, 5.45, sz, Math.atan2(nx, nz));
  }

  buildSign(text, x, y, z, rotY) {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 160;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#eef0f1';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#2f3640';
    ctx.font = '800 96px "Microsoft YaHei", "Noto Sans SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 5);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshBasicMaterial({ map: texture });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 0.86), material);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    this.add(mesh);
  }
}

// 双坡屋面：脊线沿 X，檐口在 z=±D/2，底面 y=0
function gableRoofGeometry(L, D, rise) {
  const hx = L / 2;
  const hz = D / 2;
  const v = [];
  const tri = (a, b, c) => v.push(...a, ...b, ...c);
  // 南坡（+Z）
  tri([-hx, 0, hz], [hx, 0, hz], [hx, rise, 0]);
  tri([-hx, 0, hz], [hx, rise, 0], [-hx, rise, 0]);
  // 北坡（-Z）
  tri([-hx, 0, -hz], [-hx, rise, 0], [hx, rise, 0]);
  tri([-hx, 0, -hz], [hx, rise, 0], [hx, 0, -hz]);
  return simpleGeometry(v);
}

// 山墙三角：side=1 为 +X 端，-1 为 -X 端
function gableEndGeometry(L, D, rise, side) {
  const x = (side * L) / 2;
  const hz = D / 2;
  const v = [];
  if (side > 0) {
    v.push(x, 0, hz, x, 0, -hz, x, rise, 0);
  } else {
    v.push(x, 0, -hz, x, 0, hz, x, rise, 0);
  }
  return simpleGeometry(v);
}

function simpleGeometry(positions) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const uvs = [];
  for (let i = 0; i < positions.length / 3; i++) uvs.push(0, 0);
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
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
