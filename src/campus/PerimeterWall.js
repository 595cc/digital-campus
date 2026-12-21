import * as THREE from 'three';
import { heightAt } from './Terrain.js';
import { WALL_STYLE as S } from './WallPath.js';

// 校园围墙：红砖方柱 + 青绿铁艺栏杆 + 深灰石基座（实拍样式，整圈统一）。
// 墙线来自 WallPath.js（已避开道路与步道）；柱距按各段长度均分，柱、基座、横档逐段随地形找坡，竖杆为 InstancedMesh。
const BURY = 0.9; // 柱/基座向下埋深，跨过地形起伏
const UP = new THREE.Vector3(0, 1, 0);
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const C = (r, g, b) => new THREE.Color().setRGB(r, g, b); // 线性色
const BRICK_TILE = 1.2; // 砖贴图一个周期 1.2m（5 块砖 × 20 皮）
const STONE_AVG = 0.32; // 花岗岩贴图平均线性亮度，顶点色按它反推
const METAL = new THREE.Color(0x86b3a6);

function lcg(seed) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

// 红砖贴图：错缝顺砌，砖色逐块有深浅
function brickTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#b5a498';
  ctx.fillRect(0, 0, size, size);
  const rows = 20, cols = 5, bh = size / rows, bw = size / cols;
  const rand = lcg(11);
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (bw / 2);
    for (let c = -1; c < cols; c++) {
      const k = rand();
      ctx.fillStyle = `rgb(${(150 + k * 36) | 0},${(60 + k * 22) | 0},${(50 + k * 18) | 0})`;
      ctx.fillRect(c * bw + off + 1, r * bh + 1, bw - 2, bh - 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// 深灰花岗岩基座贴图：细麻点
function stoneTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#9a9da0';
  ctx.fillRect(0, 0, size, size);
  const rand = lcg(29);
  for (let i = 0; i < 2600; i++) {
    const v = (110 + rand() * 90) | 0;
    ctx.fillStyle = `rgba(${v},${v},${v},0.55)`;
    ctx.fillRect(rand() * size, rand() * size, 1.5, 1.5);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 一批带顶点色的长方体，按材质合成一个网格
export class BoxBatch {
  constructor() {
    this.position = [];
    this.normal = [];
    this.uv = [];
    this.color = [];
    this.index = [];
  }

  get empty() {
    return this.index.length === 0;
  }

  // c 中心；ax/ay/az 三个正交单位轴；hx/hy/hz 半尺寸；color 线性色；tile 贴图周期（米），0 表示不带贴图
  add(c, ax, ay, az, hx, hy, hz, color, tile = 0) {
    const nax = ax.clone().negate(), nay = ay.clone().negate(), naz = az.clone().negate();
    const faces = [
      [ax, naz, ay, hz, hy, hx],
      [nax, az, ay, hz, hy, hx],
      [ay, ax, naz, hx, hz, hy],
      [nay, ax, az, hx, hz, hy],
      [az, ax, ay, hx, hy, hz],
      [naz, nax, ay, hx, hy, hz],
    ];
    for (const [n, u, v, hu, hv, hn] of faces) {
      const base = this.position.length / 3;
      for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        this.position.push(
          c.x + n.x * hn + u.x * su * hu + v.x * sv * hv,
          c.y + n.y * hn + u.y * su * hu + v.y * sv * hv,
          c.z + n.z * hn + u.z * su * hu + v.z * sv * hv,
        );
        this.normal.push(n.x, n.y, n.z);
        this.uv.push(tile ? ((su + 1) * hu) / tile : 0, tile ? ((sv + 1) * hv) / tile : 0);
        this.color.push(color.r, color.g, color.b);
      }
      this.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    return this;
  }

  // 轴对齐便捷写法
  box(x, y, z, sx, sy, sz, color, tile = 0) {
    return this.add(V(x, y, z), V(1, 0, 0), UP, V(0, 0, 1), sx / 2, sy / 2, sz / 2, color, tile);
  }

  build() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    geometry.setIndex(this.index);
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    return geometry;
  }
}

function stationsOf(points) {
  const st = [0];
  for (let i = 1; i < points.length; i++) st.push(st[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  return st;
}

function pointAt(points, st, s) {
  const total = st.at(-1);
  const clamped = Math.max(0, Math.min(total, s));
  let i = 1;
  while (i < points.length - 1 && st[i] < clamped) i++;
  const a = points[i - 1], b = points[i];
  const span = st[i] - st[i - 1] || 1;
  const t = (clamped - st[i - 1]) / span;
  return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], dir: [(b[0] - a[0]) / span, (b[1] - a[1]) / span] };
}

const hash2 = (x, z) => {
  const v = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

export class PerimeterWall {
  constructor(parent, wall, { ground = heightAt } = {}) {
    this.wall = wall;
    this.group = new THREE.Group();
    this.group.name = 'perimeter-wall';
    parent.add(this.group);
    this.brick = new BoxBatch();
    this.stone = new BoxBatch();
    this.metal = new BoxBatch();
    this.bars = [];
    this.pierKeys = new Set();
    this.ground = ground;
    for (const run of wall.runs) this.buildRun(run);
    this.finish();
  }

  buildRun(run) {
    const { points } = run;
    const st = stationsOf(points);
    const total = st.at(-1);
    if (total < 0.5) return;
    const bays = Math.max(1, Math.round(total / S.spacing));
    const bay = total / bays;
    const at = (i) => pointAt(points, st, i * bay);
    const dirs = [];
    for (let i = 0; i < bays; i++) {
      const a = at(i).p, b = at(i + 1).p;
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      dirs.push([(b[0] - a[0]) / l, (b[1] - a[1]) / l]);
    }
    for (let i = 0; i <= bays; i++) this.addPier(at(i).p, dirs[Math.min(i, bays - 1)]);
    for (let i = 0; i < bays; i++) this.addBay(at(i).p, at(i + 1).p);
  }

  addPier(p, dir) {
    const key = `${Math.round(p[0] * 5)}_${Math.round(p[1] * 5)}`;
    if (this.pierKeys.has(key)) return;
    this.pierKeys.add(key);
    const g = this.ground(p[0], p[1]);
    const ax = V(dir[0], 0, dir[1]).normalize();
    const az = V(-ax.z, 0, ax.x);
    const k = 0.92 + hash2(p[0], p[1]) * 0.16;
    this.brick.add(V(p[0], g + (S.pierH - BURY) / 2, p[1]), ax, UP, az, S.pier / 2, (S.pierH + BURY) / 2, S.pier / 2, C(k, k, k), BRICK_TILE);
    // 浅色压顶：略外挑的平板 + 收分小台
    const cap = C(0.62 / STONE_AVG, 0.58 / STONE_AVG, 0.5 / STONE_AVG);
    const top = S.pierH;
    this.stone.add(V(p[0], g + top + 0.04, p[1]), ax, UP, az, S.pier / 2 + 0.05, 0.04, S.pier / 2 + 0.05, cap, 0.6);
    this.stone.add(V(p[0], g + top + 0.11, p[1]), ax, UP, az, S.pier / 2 - 0.03, 0.03, S.pier / 2 - 0.03, cap, 0.6);
  }

  addBay(a, b) {
    const A = V(a[0], this.ground(a[0], a[1]), a[1]);
    const B = V(b[0], this.ground(b[0], b[1]), b[1]);
    const d = B.clone().sub(A);
    const L = d.length();
    if (L < 0.6) return;
    const ux = d.divideScalar(L);
    const az = V(-ux.z, 0, ux.x).normalize();
    const ay = az.clone().cross(ux).normalize();
    const mid = A.clone().add(B).multiplyScalar(0.5);
    // 石基座（贯通柱身，柱脚处被砖柱包住）
    const k = 0.9 + hash2(a[0] + b[1], b[0] - a[1]) * 0.2;
    this.stone.add(mid.clone().addScaledVector(ay, (S.baseH - BURY) / 2), ux, ay, az, L / 2, (S.baseH + BURY) / 2, S.baseT / 2, C(0.36 * k, 0.37 * k, 0.39 * k), 0.6);
    // 上/中/下三道横档
    const rails = [S.railTop - 0.025, (S.railTop + S.railLow) / 2, S.railLow + 0.02];
    for (const h of rails) {
      this.metal.add(mid.clone().addScaledVector(ay, h), ux, ay, az, L / 2 - S.pier / 2 + 0.02, 0.02, 0.022, METAL, 0);
    }
    // 竖杆
    const clear = L - S.pier;
    const count = Math.max(2, Math.round(clear / S.barGap));
    const rot = Math.atan2(-ux.z, ux.x);
    for (let i = 0; i <= count; i++) {
      const q = A.clone().addScaledVector(ux, S.pier / 2 + (clear * i) / count);
      this.bars.push(q.x, q.y + S.baseH + 0.005, q.z, rot, S.railTop - S.baseH - 0.01);
    }
  }

  finish() {
    const make = (name, batch, material, shadow = true) => {
      if (batch.empty) return null;
      const mesh = new THREE.Mesh(batch.build(), material);
      mesh.name = name;
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      mesh.userData.keepGeometry = true;
      this.group.add(mesh);
      return mesh;
    };
    make('wall-piers', this.brick, new THREE.MeshStandardMaterial({ map: brickTexture(), roughness: 0.92, vertexColors: true }));
    make('wall-bases', this.stone, new THREE.MeshStandardMaterial({ map: stoneTexture(), roughness: 0.9, vertexColors: true }));
    make('wall-rails', this.metal, new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.35, vertexColors: true }));

    const count = this.bars.length / 5;
    const geometry = new THREE.BoxGeometry(S.bar, 1, S.bar);
    geometry.translate(0, 0.5, 0);
    const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({ color: METAL, roughness: 0.5, metalness: 0.4 }), count);
    const matrix = new THREE.Matrix4(), quaternion = new THREE.Quaternion();
    const position = new THREE.Vector3(), scale = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      const [x, y, z, rot, h] = this.bars.slice(i * 5, i * 5 + 5);
      quaternion.setFromAxisAngle(UP, rot);
      matrix.compose(position.set(x, y, z), quaternion, scale.set(1, h, 1));
      mesh.setMatrixAt(i, matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    mesh.name = 'wall-bars';
    mesh.userData.keepGeometry = true;
    this.group.add(mesh);
    this.barCount = count;
  }
}
