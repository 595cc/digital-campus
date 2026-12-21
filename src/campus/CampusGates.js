import * as THREE from 'three';
import { COLORS } from '../core/Config.js';
import { heightAt } from './Terrain.js';
import { BoxBatch } from './PerimeterWall.js';

// 西南门 / 南门 / 东门：门体（按实拍）、门区铺装与门道，以及三处路缘/步道开口。
// 门体局部坐标：原点 = 墙上开口中心，+z 朝校外，+x = 从校外看进去的右手侧。
const LIFT = 0.232; // 门区铺装与车行道齐平（地形 + 0.22）再抬 12mm 防闪面
const C = (hex) => new THREE.Color(hex);
const MAROON = C(0x8f4036);
const MAROON_DARK = C(0x7a352d);
const SW_WALL = C(0x9b4a3d);
const LIGHT = C(0xdcd8cf);
const WHITE = C(0xefeee9);
const GLASS = C(0x24343f);
const STEEL = C(0xc5c9cc);
const DARK = C(0x33363a);
const BLUE = C(0x2f5fa8);
const RED = C(0xc5322b);
const PAVING = C(0xbcb8ad);
const CURB = C(0xc9c8bd);
const UP = new THREE.Vector3(0, 1, 0);

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function distToPolyline(p, points) {
  let best = Infinity;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const l2 = dx * dx + dz * dz;
    const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2)) : 0;
    best = Math.min(best, Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t));
  }
  return best;
}
const carriageway = (p, roads) => roads.find((r) => r.width >= 6 && distToPolyline(p, r.points) <= r.width / 2);

// 从 origin 沿 dir 走到第一条车行道边缘
function marchToRoad(origin, dir, roads, max = 45) {
  const at = (d) => [origin[0] + dir[0] * d, origin[1] + dir[1] * d];
  let prev = 0;
  for (let d = 0; d <= max; d += 0.2) {
    if (carriageway(at(d), roads)) {
      let lo = prev, hi = d;
      for (let i = 0; i < 6; i++) {
        const m = (lo + hi) / 2;
        if (carriageway(at(m), roads)) hi = m;
        else lo = m;
      }
      return at(hi);
    }
    prev = d;
  }
  return null;
}

// 各门的门洞横向采样点 → 车行道边缘上的落点（toRoad = 从门线指向校内道路的方向）
export function gateOpenings(wall, roads) {
  return wall.gates.map((gate) => {
    const half = gate.stub ? gate.stub.width / 2 : gate.width / 2;
    const toRoad = gate.stub ? [-gate.dir[0], -gate.dir[1]] : [-gate.normal[0], -gate.normal[1]];
    const across = [toRoad[1], -toRoad[0]];
    const n = Math.max(2, Math.ceil((half * 2) / 1.5));
    const samples = [];
    for (let i = 0; i <= n; i++) {
      const s = -half + (half * 2 * i) / n;
      const origin = [gate.center[0] + across[0] * s, gate.center[1] + across[1] * s];
      samples.push({ s, origin, hit: marchToRoad(origin, toRoad, roads) });
    }
    return { gate, half, toRoad, across, samples };
  });
}

// 路缘/步道开口：沿车行道边缘逐段给出，两端各外延 0.5m
export function gatePortals(wall, roads) {
  const portals = [];
  for (const { samples } of gateOpenings(wall, roads)) {
    const valid = samples.filter((s) => s.hit);
    for (let i = 0; i < valid.length - 1; i++) portals.push([valid[i].hit, valid[i + 1].hit]);
    if (valid.length < 2) continue;
    const a = valid[0], b = valid[1], c = valid.at(-2), d = valid.at(-1);
    const extend = (from, to) => {
      const l = dist(from.hit, to.hit) || 1;
      return [to.hit[0] + ((to.hit[0] - from.hit[0]) / l) * 0.5, to.hit[1] + ((to.hit[1] - from.hit[1]) / l) * 0.5];
    };
    portals.push([extend(b, a), a.hit]);
    portals.push([d.hit, extend(c, d)]);
  }
  return portals;
}

// 门区铺装外扩范围（给 Surroundings 避让校外树木用）：四角点凸四边形
export function gateKeepOut(wall, out = 15) {
  return wall.gates.map((gate) => {
    const t = gate.tangent, n = gate.normal;
    const w = gate.width / 2 + 2.5;
    const p = (s, d) => [gate.center[0] + t[0] * s + n[0] * d, gate.center[1] + t[1] * s + n[1] * d];
    return [p(-w, -14), p(w, -14), p(w, out), p(-w, out)];
  });
}

function drawEmblem(ctx, cx, cy, r) {
  ctx.fillStyle = '#1f5aa6';
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#f4f1ea';
  ctx.beginPath(); ctx.arc(cx, cy, r * 0.74, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#1f5aa6';
  ctx.beginPath(); ctx.moveTo(cx - r * 0.06, cy - r * 0.52); ctx.lineTo(cx + r * 0.44, cy + r * 0.18); ctx.lineTo(cx - r * 0.06, cy + r * 0.18); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(cx - r * 0.2, cy - r * 0.3); ctx.lineTo(cx - r * 0.2, cy + r * 0.18); ctx.lineTo(cx - r * 0.48, cy + r * 0.18); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#1f5aa6';
  ctx.lineWidth = r * 0.09;
  for (let i = 0; i < 2; i++) {
    ctx.beginPath();
    ctx.arc(cx - r * 0.2 + i * r * 0.4, cy + r * 0.42, r * 0.2, Math.PI, 0);
    ctx.stroke();
  }
}

function canvasTexture(width, height, draw, { repeat = false } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  draw(canvas.getContext('2d'));
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

// 南门校名牌：白底、顶部校徽、竖排黑字「九江職業大學」
function nameBoardTexture() {
  return canvasTexture(256, 1320, (ctx) => {
    ctx.fillStyle = '#f3f0e8';
    ctx.fillRect(0, 0, 256, 1320);
    ctx.strokeStyle = '#4a4744';
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 6, 244, 1308);
    drawEmblem(ctx, 128, 128, 76);
    ctx.fillStyle = '#161616';
    ctx.font = 'bold 150px KaiTi, STKaiti, "Kaiti SC", SimSun, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    [...'九江職業大學'].forEach((ch, i) => ctx.fillText(ch, 128, 290 + i * 172));
  });
}

// 南门门卫房屋顶校名：绿字排架
function roofSignTexture() {
  return canvasTexture(1536, 256, (ctx) => {
    ctx.clearRect(0, 0, 1536, 256);
    ctx.fillStyle = '#1e5a38';
    ctx.strokeStyle = '#1e5a38';
    ctx.lineWidth = 7;
    ctx.font = 'bold 196px "Microsoft YaHei", SimHei, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    [...'九江职业大学'].forEach((ch, i) => { ctx.strokeText(ch, 128 + i * 256, 132); ctx.fillText(ch, 128 + i * 256, 132); });
  });
}

// 不锈钢折叠伸缩门：竖杆 + 交叉连杆 + 上下横梁 + 脚轮
function latticeTexture() {
  return canvasTexture(128, 256, (ctx) => {
    ctx.clearRect(0, 0, 128, 256);
    const bar = (x, y, w, h, fill) => { ctx.fillStyle = fill; ctx.fillRect(x, y, w, h); };
    const silver = ctx.createLinearGradient(0, 0, 128, 0);
    silver.addColorStop(0, '#8f9599'); silver.addColorStop(0.5, '#e3e6e8'); silver.addColorStop(1, '#9aa0a4');
    ctx.strokeStyle = '#b9bec2';
    ctx.lineWidth = 7;
    for (const x of [0, 64]) {
      ctx.beginPath(); ctx.moveTo(x, 26); ctx.lineTo(x + 64, 226); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + 64, 26); ctx.lineTo(x, 226); ctx.stroke();
    }
    bar(0, 18, 128, 12, '#c9cdd0'); bar(0, 226, 128, 12, '#c9cdd0');
    bar(0, 124, 128, 8, '#b4b9bd');
    for (const x of [0, 64]) bar(x - 5, 10, 10, 236, silver);
    ctx.fillStyle = '#2c2f33';
    for (const x of [0, 64]) { ctx.beginPath(); ctx.arc(x + 2, 249, 6, 0, Math.PI * 2); ctx.fill(); }
  }, { repeat: true });
}

let shared = null;
function sharedAssets() {
  if (shared) return shared;
  shared = {
    matte: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 }),
    glass: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.15, metalness: 0.3 }),
    steel: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.85 }),
    lattice: new THREE.MeshStandardMaterial({ map: latticeTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.35, metalness: 0.8 }),
    nameBoard: new THREE.MeshStandardMaterial({ map: nameBoardTexture(), roughness: 0.7 }),
    roofSign: new THREE.MeshStandardMaterial({ map: roofSignTexture(), alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.7 }),
    paving: new THREE.MeshStandardMaterial({ color: PAVING, roughness: 0.95 }),
    asphalt: new THREE.MeshStandardMaterial({ color: COLORS.roads, roughness: 0.95 }),
    curb: new THREE.MeshStandardMaterial({ color: CURB, roughness: 0.95 }),
  };
  shared.asphalt.userData.surface = 'asphalt';
  return shared;
}

class GateBuilder {
  constructor(parent, gate, ground, assets) {
    this.assets = assets;
    this.group = new THREE.Group();
    this.group.name = `gate-${gate.id}`;
    this.group.position.set(gate.center[0], ground(gate.center[0], gate.center[1]), gate.center[1]);
    this.group.rotation.y = Math.atan2(gate.normal[0], gate.normal[1]);
    parent.add(this.group);
    this.batch = { matte: new BoxBatch(), glass: new BoxBatch(), steel: new BoxBatch() };
  }

  box(mat, x0, x1, y0, y1, z0, z1, color) {
    this.batch[mat].box((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0), color);
  }

  // 竖挂校名牌
  nameBoard(x, z, width = 0.95, height = 4.9) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), this.assets.nameBoard);
    mesh.position.set(x, 0.75 + height / 2, z);
    this.group.add(mesh);
  }

  // 屋顶校名字牌（朝外）
  roofSign(x, y, z, width = 5.9, height = 0.95) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), this.assets.roofSign);
    mesh.position.set(x, y, z);
    this.group.add(mesh);
  }

  // 不锈钢折叠伸缩门
  lattice(x0, x1, z, height = 1.45) {
    const width = Math.abs(x1 - x0);
    const geometry = new THREE.PlaneGeometry(width, height);
    const uv = geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) * width) / 0.9);
    const mesh = new THREE.Mesh(geometry, this.assets.lattice);
    mesh.position.set((x0 + x1) / 2, 0.06 + height / 2, z);
    mesh.castShadow = true;
    mesh.userData.keepGeometry = true;
    this.group.add(mesh);
    const lo = Math.min(x0, x1), hi = Math.max(x0, x1);
    this.box('steel', lo - 0.05, lo + 0.42, -0.3, height + 0.1, z - 0.24, z + 0.24, STEEL); // 机头
    this.box('steel', hi - 0.14, hi + 0.05, -0.3, height + 0.04, z - 0.1, z + 0.1, STEEL); // 门尾
  }

  // 道闸：机箱 + 红白相间闸杆（dir = 闸杆伸出的 x 方向）
  barrier(x, z, length, dir, raised = false) {
    this.box('matte', x - 0.19, x + 0.19, -0.5, 1.05, z - 0.16, z + 0.16, DARK);
    this.box('matte', x - 0.21, x + 0.21, 1.05, 1.13, z - 0.18, z + 0.18, RED);
    const a = raised ? (80 * Math.PI) / 180 : 0;
    const ax = new THREE.Vector3(dir * Math.cos(a), Math.sin(a), 0);
    const ay = new THREE.Vector3(-dir * Math.sin(a), Math.cos(a), 0);
    const az = new THREE.Vector3(0, 0, dir);
    const n = Math.max(4, Math.round(length / 0.5));
    for (let k = 0; k < n; k++) {
      const c = new THREE.Vector3(x, 0.92, z + 0.2).addScaledVector(ax, (length * (k + 0.5)) / n);
      this.batch.matte.add(c, ax, ay, az, length / n / 2, 0.045, 0.03, k % 2 ? WHITE : RED);
    }
  }

  finish() {
    for (const [name, batch] of Object.entries(this.batch)) {
      if (batch.empty) continue;
      const mesh = new THREE.Mesh(batch.build(), this.assets[name]);
      mesh.name = `${this.group.name}-${name}`;
      mesh.castShadow = name !== 'glass';
      mesh.receiveShadow = true;
      mesh.userData.keepGeometry = true;
      this.group.add(mesh);
    }
  }
}

export class CampusGates {
  constructor(parent, wall, { roads, ground = heightAt, openings = gateOpenings(wall, roads) } = {}) {
    this.group = new THREE.Group();
    this.group.name = 'campus-gates';
    parent.add(this.group);
    this.openings = openings;
    const assets = sharedAssets();
    for (const opening of openings) {
      const b = new GateBuilder(this.group, opening.gate, ground, assets);
      if (opening.gate.id === 'south') this.buildSouth(b);
      else if (opening.gate.id === 'southwest') this.buildSouthwest(b);
      else if (opening.gate.id === 'east') this.buildEast(b);
      b.finish();
      this.addApron(opening, ground, assets);
    }
  }

  // 南门：西侧竖挂校名的红褐门柱 + 东侧红褐门卫房（浅色挑檐、屋顶校名）+ 13m 开口
  buildSouth(b) {
    // 校名牌门柱（局部 -x）
    b.box('matte', -8.0, -6.5, -0.6, 6.2, -0.6, 0.6, MAROON);
    b.box('matte', -8.1, -6.4, 6.2, 6.42, -0.7, 0.7, MAROON_DARK);
    b.nameBoard(-7.25, 0.615);
    // 门卫房（局部 +x）
    b.box('matte', 6.5, 12.7, -0.6, 3.3, -1.9, 1.5, MAROON);
    b.box('matte', 6.44, 12.76, -0.6, 0.08, -1.96, 1.56, PAVING);
    b.box('matte', 5.9, 13.3, 3.3, 3.62, -2.5, 2.3, LIGHT);
    b.box('matte', 5.9, 13.3, 3.62, 3.68, -2.5, 2.3, MAROON_DARK);
    // 朝外立面：观察窗、门、蓝色标识牌
    b.box('matte', 6.92, 9.68, 0.87, 2.63, 1.46, 1.52, LIGHT);
    b.box('glass', 7.0, 9.6, 0.95, 2.55, 1.48, 1.545, GLASS);
    b.box('matte', 8.26, 8.34, 0.95, 2.55, 1.5, 1.56, LIGHT);
    b.box('matte', 10.55, 11.95, 0.0, 2.35, 1.46, 1.52, DARK);
    b.box('glass', 10.65, 11.85, 1.0, 2.2, 1.48, 1.545, GLASS);
    b.box('matte', 6.56, 6.96, 1.1, 2.5, 1.48, 1.53, BLUE);
    // 屋顶校名排架
    b.box('steel', 6.95, 7.05, 3.68, 4.72, -0.36, -0.26, STEEL);
    b.box('steel', 12.35, 12.45, 3.68, 4.72, -0.36, -0.26, STEEL);
    b.box('steel', 6.95, 12.45, 3.72, 3.78, -0.34, -0.28, STEEL);
    b.roofSign(9.7, 4.25, -0.3);
    // 伸缩门、道闸、告示牌、消防箱
    b.lattice(-6.5, 6.5, 0.95);
    b.barrier(6.0, 1.95, 4.6, -1);
    b.box('matte', -4.5, -3.8, 0.0, 1.25, 1.75, 1.87, BLUE);
    b.box('matte', -1.8, -1.3, 0.0, 0.8, 2.0, 2.3, RED);
  }

  // 西南门：东南侧红褐实墙（8m，接标准围墙）+ 折叠伸缩门 + 西北侧车行道与道闸
  buildSouthwest(b) {
    b.box('matte', 5.5, 6.5, -0.6, 3.6, -0.5, 0.5, MAROON);
    b.box('matte', 5.4, 6.6, 3.6, 3.74, -0.6, 0.6, MAROON_DARK);
    b.box('matte', 6.5, 13.5, -0.6, 3.3, -0.15, 0.15, SW_WALL);
    b.box('matte', 6.5, 13.5, 3.3, 3.42, -0.2, 0.2, SW_WALL);
    b.box('matte', 7.4, 9.0, 1.2, 2.3, -0.2, -0.15, WHITE);
    // 西北侧门房
    b.box('matte', -7.1, -5.5, -0.6, 3.6, -1.3, 1.3, MAROON);
    b.box('matte', -7.2, -5.4, 3.6, 3.74, -1.4, 1.4, MAROON_DARK);
    b.box('glass', -5.54, -5.46, 1.1, 2.4, -0.9, 0.5, GLASS);
    // 折叠伸缩门、黑色控制箱、抬杆道闸
    b.lattice(-1.9, 5.5, -0.2, 1.4);
    b.box('matte', -2.3, -1.9, -0.6, 1.35, -0.5, -0.1, DARK);
    b.barrier(-2.1, 0.9, 3.6, 1, true);
  }

  // 东门：两端红褐门柱 + 白色小门卫室（门道北侧、校内）+ 半开伸缩门与道闸
  buildEast(b) {
    for (const s of [-1, 1]) {
      b.box('matte', s * 4.1, s * 5.1, -0.6, 3.6, -0.5, 0.5, MAROON);
      b.box('matte', s * 4.0, s * 5.2, 3.6, 3.74, -0.6, 0.6, MAROON_DARK);
    }
    b.box('matte', -7.4, -4.7, -0.6, 2.75, -5.6, -2.6, WHITE);
    b.box('matte', -7.7, -4.4, 2.75, 2.95, -5.9, -2.3, LIGHT);
    b.box('glass', -4.74, -4.66, 1.0, 2.2, -5.3, -3.5, GLASS);
    b.box('matte', -4.72, -4.64, 0.0, 2.05, -3.35, -2.75, DARK);
    b.lattice(-4.1, 0.6, 0.4, 1.4);
    b.barrier(-3.7, -1.3, 5.6, 1);
  }

  // 门区铺装：从车行道边缘到门线，再向校外延伸 out 米
  addApron(opening, ground, assets) {
    const { gate, half, toRoad, across, samples } = opening;
    const valid = samples.filter((s) => s.hit);
    if (valid.length < 2) return;
    // 西南门外 1.1m 就是校外街车行道边线（东门 stub 13m、南门 7m 后接新做的出入道路）
    const out = gate.stub ? 13 : gate.id === 'southwest' ? 1.1 : 7;
    const row = (d) => valid.map(({ s }) => [gate.center[0] + across[0] * s + toRoad[0] * d, gate.center[1] + across[1] * s + toRoad[1] * d]);
    const rows = [valid.map((s) => s.hit), row(0), row(-out)];
    const positions = [];
    const push = (p) => positions.push(p[0], ground(p[0], p[1]) + LIFT, p[1]);
    for (let r = 0; r < rows.length - 1; r++) {
      for (let i = 0; i < valid.length - 1; i++) {
        const a = rows[r][i], b = rows[r][i + 1], c = rows[r + 1][i + 1], d = rows[r + 1][i];
        // 保证面朝上
        const cross = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
        if (cross > 0) { push(a); push(c); push(b); push(a); push(d); push(c); } else { push(a); push(b); push(c); push(a); push(c); push(d); }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, gate.stub ? assets.asphalt : assets.paving);
    mesh.name = `gate-apron-${gate.id}`;
    mesh.receiveShadow = true;
    mesh.userData.keepGeometry = true;
    this.group.add(mesh);

    if (!gate.stub) return;
    // 东门门道两侧路缘石
    const curb = new BoxBatch();
    for (const end of [valid[0], valid.at(-1)]) {
      const a = end.hit, b = row(0)[valid.indexOf(end)];
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const L = Math.hypot(dx, dz);
      if (L < 0.5) continue;
      const ux = new THREE.Vector3(dx / L, 0, dz / L);
      const az = new THREE.Vector3(-ux.z, 0, ux.x);
      const side = end.s < 0 ? -1 : 1;
      const mid = [(a[0] + b[0]) / 2 + az.x * side * 0.09, (a[1] + b[1]) / 2 + az.z * side * 0.09];
      curb.add(new THREE.Vector3(mid[0], ground(mid[0], mid[1]) + 0.12, mid[1]), ux, UP, az, L / 2, 0.3, 0.09, CURB);
    }
    if (!curb.empty) {
      const mesh2 = new THREE.Mesh(curb.build(), assets.curb);
      mesh2.name = `gate-stub-curb-${gate.id}`;
      mesh2.castShadow = true;
      mesh2.receiveShadow = true;
      mesh2.userData.keepGeometry = true;
      this.group.add(mesh2);
    }
  }
}
