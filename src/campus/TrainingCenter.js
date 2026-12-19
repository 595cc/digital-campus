import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// 培训中心（天艺·睿酒店）。北门远照可见两层深色裙房、红砖窄窗、上部玻璃带及塔冠。
// 屋顶尺寸及主体层数按透视照片估计。地面轮廓来自原卫星标注。
const PLINTH = .3, BAND = .13;

export class TrainingCenter {
  constructor(buildings) {
    this.buildings = Array.isArray(buildings) ? buildings : [buildings];
    this.group = new THREE.Group();
    this.meshes = [];

    this.wall = new THREE.MeshStandardMaterial({ color: 0xe9e6df, roughness: 0.92, side: THREE.DoubleSide });
    this.wallLight = new THREE.MeshStandardMaterial({ color: 0xf3f1ec, roughness: 0.9, side: THREE.DoubleSide });
    this.trim = new THREE.MeshStandardMaterial({ color: 0xfbfaf7, roughness: 0.82, side: THREE.DoubleSide });
    this.glass = new THREE.MeshStandardMaterial({ color: 0x9aa7ad, roughness: 0.26, metalness: 0.24 });
    this.darkGlass = new THREE.MeshStandardMaterial({ color: 0x5b676e, roughness: 0.36, metalness: 0.16 });
    this.roof = new THREE.MeshStandardMaterial({ color: 0xa9adad, roughness: 0.95, side: THREE.DoubleSide });
    this.base = new THREE.MeshStandardMaterial({ color: 0xc1c0bb, roughness: 0.95, side: THREE.DoubleSide });

    for (const building of this.buildings) this.buildOne(building);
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
    const roofY = building.height || 20.5;
    const floors = building.floors || 5;
    const floorH = roofY / floors;

    // 台基与主体
    this.extrude(scalePoly(poly, c, 1.02), PLINTH, this.base, 0);
    this.extrude(poly, floorH*2 - PLINTH, this.darkGlass, PLINTH);
    this.extrude(poly, roofY - floorH*3, this.wall, floorH*2);
    this.extrude(poly, floorH, this.glass, roofY-floorH);

    // 层间白色横带
    for (let f = 1; f < floors; f++) {
      this.extrude(scalePoly(poly, c, 1.006), BAND, this.trim, floorH * f - BAND / 2);
    }

    // 轮廓边外法线
    const edges = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 4) continue;
      const nx = (ccw ? dz : -dz) / len;
      const nz = (ccw ? -dx : dx) / len;
      edges.push({
        a, b, dx, dz, len, nx, nz,
        rot: Math.atan2(-dz, dx),
        at: (t, off = 0) => [a[0] + dx * t + nx * off, a[1] + dz * t + nz * off],
      });
    }

    this.buildWindows(edges, floors, floorH);
    this.buildRoof(poly, edges, c, roofY);
    this.buildColonnade(edges);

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
    if (geo.index) geo = geo.toNonIndexed();
    geo.clearGroups();
    const list = this.pending.get(material);
    if (list) list.push(geo);
    else this.pending.set(material, [geo]);
  }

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

  // 各立面规则窗洞：按 3.2m 开间排窗，窗下白色窗台
  buildWindows(edges, floors, floorH) {
    for (const edge of edges) {
      if (edge.len < 6) continue;
      const bays = Math.max(1, Math.round((edge.len - 1.2) / 3.2));
      const ww = Math.min(1.85, (edge.len / bays) * 0.55);
      for (let f = 0; f < floors; f++) {
        const y0 = f === 0 ? PLINTH : floorH * f;
        const sill = y0 + 1.0;
        const h = Math.min(1.9, floorH - 1.5);
        for (let k = 0; k < bays; k++) {
          const t = (k + 0.5) / bays;
          const px = edge.a[0] + edge.dx * t + edge.nx * 0.07;
          const pz = edge.a[1] + edge.dz * t + edge.nz * 0.07;
          this.box(ww, h, 0.12, this.glass, px, sill + h / 2, pz, edge.rot);
          this.box(ww + 0.26, 0.1, 0.2, this.trim, px, sill - 0.09, pz, edge.rot);
          this.box(0.07, h, 0.16, this.wallLight, px, sill + h / 2, pz, edge.rot);
        }
      }
    }
  }

  buildRoof(poly,edges,c,h) {
    this.extrude(poly,.28,this.roof,h);
    for(const e of edges) {
      const [x,z]=e.at(.5);
      this.box(e.len+.15,.42,.42,this.trim,x,h+.21,z,e.rot);
      const n=Math.round(e.len/3.2);
      for(let i=0;i<=n;i++){
        const [u,v]=e.at(i/n,.24);
        this.box(.45,h-6.2,.54,this.wall,u,7.2+(h-6.2)/2,v,e.rot);
      }
    }
    const x=c[0],z=c[1];
    this.box(16,3.8,12,this.darkGlass,x,h+2.18,z);
    this.box(17,.4,13,this.trim,x,h+4.28,z);
    this.box(10,3,8,this.glass,x,h+5.98,z);
    this.box(11,.36,9,this.roof,x,h+7.66,z);
    this.box(4,2,3.4,this.darkGlass,x,h+8.84,z);
    this.box(.12,3.2,.12,this.darkGlass,x,h+11.44,z);
    for(const sign of [-1,1])for(let i=0;i<4;i++){
      this.box(3.1,1.05,3.2,this.base,x+sign*(11+i*3.8),h+.805,z+2);
    }
  }

  // 南侧两层柱廊 + 门厅 + 楼名牌
  buildColonnade(edges) {
    const south = edges
      .filter((e) => e.len >= 18)
      .sort((e1, e2) => e2.nz - e1.nz)[0];
    if (!south) return;
    const { len, rot, at } = south;
    const margin = 2.2;
    const spacing = 3.0;
    const count = Math.max(4, Math.floor((len - margin * 2) / spacing) + 1);
    for (let i = 0; i < count; i++) {
      const t = (margin + (i * (len - margin * 2)) / (count - 1)) / len;
      const [px, pz] = at(t, 2.75);
      this.box(0.36, 8.2, 0.36, this.wallLight, px, 4.1, pz, rot);
    }
    // 柱廊顶板 + 白色封边
    const [cx, cz] = at(0.5, 1.45);
    this.box(len - margin, 0.32, 3.5, this.trim, cx, 8.36, cz, rot);
    const [fx, fz] = at(0.5, 3.12);
    this.box(len - margin, 0.52, 0.18, this.trim, fx, 8.42, fz, rot);
    // 门厅：玻璃门 + 白框 + 台阶
    const [gx, gz] = at(0.5, 0.08);
    this.box(6.6, 2.9, 0.16, this.darkGlass, gx, PLINTH + 1.45, gz, rot);
    for (const s of [-1, 0, 1]) {
      const [px, pz] = at(0.5 + (s * 3.3) / len, 0.12);
      this.box(0.18, 2.9, 0.26, this.trim, px, PLINTH + 1.45, pz, rot);
    }
    for (const [off, h] of [[0.6, 0.3], [1.4, 0.15]]) {
      const [sx, sz] = at(0.5, off + 0.2);
      this.box(7.6, h, 1.1, this.base, sx, h / 2, sz, rot);
    }
    // 楼名牌：贴在二层窗顶与三层楼板之间的实墙带上
    const [bx, bz] = at(0.5, 0.1);
    this.box(6.0, 0.9, 0.14, this.trim, bx, 11.66, bz, rot);
    const [sx, sz] = at(0.5, 0.18);
    this.buildSign(this.building.name || '', sx, 11.66, sz, Math.atan2(south.nx, south.nz));
  }

  buildSign(text, x, y, z, rotY) {
    if (!text) return;
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 160;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#eef0f1';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#2f3640';
    ctx.font = '800 88px "Microsoft YaHei", "Noto Sans SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 5);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshBasicMaterial({ map: texture });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 0.8), material);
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
