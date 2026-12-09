import * as THREE from 'three';
import {
  TERRAIN_B64,
  TERRAIN_N,
  TERRAIN_SIZE,
} from './terrainData.js';
import {
  CAMPUS_DTM_B64,
  CAMPUS_DTM_NX,
  CAMPUS_DTM_NZ,
  CAMPUS_DTM_STEP,
  CAMPUS_DTM_X0,
  CAMPUS_DTM_Z0,
} from './campusDtm.js';

// ── 地形高度场 ──────────────────────────────────────────────────────────────
// 场景坐标 (x 东, z 南, 1 单位 = 1m) -> 相对原点（旧田径场中心）的海拔差。
//
// 数据：terrainData.js（AWS Terrarium 瓦片，Copernicus/SRTM 30m DSM），
//       配准见 _ref/georef.json（原点 WGS-84 29.654973, 115.994300，正北朝上）。
//
// 现状：地形默认打开 —— 校外按 DEM 起地形，校内保持平整（第 3 步再放开校内坡面）。
//       ?terrain=0 关闭（与改动前逐像素一致），?terrain=campus 连校内坡面一起打开。
//
// 用法：
//   initTerrain({ boundary })        传入校园边界多边形（[[x,z],...]）
//   heightAt(x, z)                   取地形高度
//   drapeGeometry(geometry, object)  把贴地几何体的顶点按地形抬高
//   buildTerrain({ color })          生成地形网格（替代原来的大平面地面）

let heights = null;
let boundary = null;
let enabled = true;
let flattenCampus = true;

// 校外过渡带：校内地形为 0，向外用 smoothstep 过渡到 DEM 真实高度
const BAND = 260;

// 地形网格在 DEM 范围外再向外拉伸一圈（边缘高度沿用），把边界推到雾里
const SKIRT = 1500;

function decodeHeights(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Int16Array(bytes.buffer); // 单位：分米，小端
}

function bilinear(grid, nx, nz, x0, z0, step, x, z) {
  const fx = Math.min(nx - 1.0001, Math.max(0, (x - x0) / step));
  const fz = Math.min(nz - 1.0001, Math.max(0, (z - z0) / step));
  const i = Math.floor(fx);
  const j = Math.floor(fz);
  const u = fx - i;
  const v = fz - j;
  const k = j * nx + i;
  const h00 = grid[k];
  const h10 = grid[k + 1];
  const h01 = grid[k + nx];
  const h11 = grid[k + nx + 1];
  return ((h00 * (1 - u) + h10 * u) * (1 - v) + (h01 * (1 - u) + h11 * u) * v) / 10;
}

function demAt(x, z) {
  if (!heights) heights = decodeHeights(TERRAIN_B64);
  const half = TERRAIN_SIZE / 2;
  return bilinear(heights, TERRAIN_N, TERRAIN_N, -half, -half, TERRAIN_SIZE / (TERRAIN_N - 1), x, z);
}

// 校内地面：DTM（tools/build-campus-dtm.py 生成）——DSM 挖掉建筑、扣除树冠、
// 压平水体/田径场/球场后的地面，与地形网格同节点
let campusHeights = null;
function campusAt(x, z) {
  if (!campusHeights) campusHeights = decodeHeights(CAMPUS_DTM_B64);
  return bilinear(campusHeights, CAMPUS_DTM_NX, CAMPUS_DTM_NZ, CAMPUS_DTM_X0, CAMPUS_DTM_Z0, CAMPUS_DTM_STEP, x, z);
}

// 到校园边界的有符号距离：校内为负，校外为正
function signedDistance(x, z) {
  if (!boundary) return Infinity;
  let inside = false;
  let minD = Infinity;
  const n = boundary.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = boundary[i][0];
    const zi = boundary[i][1];
    const xj = boundary[j][0];
    const zj = boundary[j][1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    const dx = xj - xi;
    const dz = zj - zi;
    const t = Math.max(0, Math.min(1, ((x - xi) * dx + (z - zi) * dz) / (dx * dx + dz * dz || 1)));
    const d = Math.hypot(x - (xi + t * dx), z - (zi + t * dz));
    if (d < minD) minD = d;
  }
  return inside ? -minD : minD;
}

export function initTerrain({ boundary: poly } = {}) {
  boundary = poly || null;
  // 调试开关：?terrain=0 关闭地形，?terrain=campus 连校内坡面一起打开
  const mode = new URLSearchParams(window.location.search).get('terrain');
  if (mode === '0') enabled = false;
  if (mode === 'campus') flattenCampus = false;
}

export function setTerrainEnabled(value, { flatten = flattenCampus } = {}) {
  enabled = !!value;
  flattenCampus = !!flatten;
}

export function isTerrainEnabled() {
  return enabled;
}

// 校内坡面是否打开（?terrain=campus）
export function isCampusSlope() {
  return enabled && !flattenCampus;
}

// 场景坐标 -> 地形高度（米）。未启用时恒为 0。
//   默认（校内压平）：校内 0，校外 260m 过渡到 DEM。
//   校内坡面（?terrain=campus）：校内用 DTM（真实地面，30m 分辨率，
//     校园内高差约 40m），边界外过渡到 DEM。
export function heightAt(x, z) {
  if (!enabled) return 0;
  const dem = demAt(x, z);
  const d = boundary ? signedDistance(x, z) : Infinity;
  const inside = flattenCampus ? 0 : campusAt(x, z);
  if (d <= 0) return inside;
  const t = Math.min(1, d / BAND);
  const s = t * t * (3 - 2 * t);
  return inside + (dem - inside) * s;
}

// 轮廓点 [[x,z],...] 上的地形高差范围：max 作建筑地坪，min 用于勒脚下沿
export function footprintRange(points) {
  let min = Infinity;
  let max = -Infinity;
  for (const [x, z] of points) {
    const h = heightAt(x, z);
    if (h < min) min = h;
    if (h > max) max = h;
  }
  if (!Number.isFinite(max)) return { min: 0, max: 0 };
  return { min, max };
}

// 把贴地几何体的顶点按地形抬高（在世界空间位移，再换算回局部坐标，任意朝向都适用）。
// base：已经整体抬过的基准高度（门体这类「结构整体水平、地面单独贴合」的情况用）。
export function drapeGeometry(geometry, object, base = 0) {
  if (!enabled) return geometry;
  const position = geometry.attributes.position;
  if (object) object.updateWorldMatrix(true, false);
  const matrix = object ? object.matrixWorld : null;
  const inverse = matrix ? new THREE.Matrix4().copy(matrix).invert() : null;
  const v = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i);
    if (matrix) v.applyMatrix4(matrix);
    const h = heightAt(v.x, v.z) - base;
    if (h === 0) continue;
    v.y += h;
    if (inverse) v.applyMatrix4(inverse);
    position.setXYZ(i, v.x, v.y, v.z);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

// 地形网格：替代原来的 2400m 大平面。
//  - 校内地形压低 0.6m，避免与校园地面（y=0.15）打架
//  - 外圈向外拉伸 SKIRT 米，把网格边界推到雾里
//  - 顶点色：低处沿用地面色，越高越偏植被绿，坡越陡越暗（配色是风格化近似，非影像取样）
export function buildTerrain({ color = 0xffffff, hill = 0x8d9b88 } = {}) {
  const n = TERRAIN_N;
  const half = TERRAIN_SIZE / 2;
  const step = TERRAIN_SIZE / (n - 1);
  const m = n + 2; // 四周各加一圈拉伸顶点
  const positions = new Float32Array(m * m * 3);
  const colors = new Float32Array(m * m * 3);
  const base = new THREE.Color(color);
  const top = new THREE.Color(hill);
  const c = new THREE.Color();
  const coord = (i) => (i < 0 ? -half - SKIRT : i > n - 1 ? half + SKIRT : -half + step * i);
  const smoothstep = (a, b, x) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };

  for (let j = -1; j <= n; j++) {
    const z = coord(j);
    for (let i = -1; i <= n; i++) {
      const x = coord(i);
      const k = ((j + 1) * m + (i + 1)) * 3;
      const inside = boundary ? signedDistance(x, z) < 0 : false;
      const h = heightAt(x, z);
      positions[k] = x;
      positions[k + 1] = h - (inside ? 0.6 : 0);
      positions[k + 2] = z;

      const gx = (demAt(x + 15, z) - demAt(x - 15, z)) / 30;
      const gz = (demAt(x, z + 15) - demAt(x, z - 15)) / 30;
      const slope = Math.hypot(gx, gz);
      c.copy(base).lerp(top, smoothstep(6, 75, h) * 0.9);
      const dark = 1 - Math.min(0.2, slope * 2.4);
      colors[k] = c.r * dark;
      colors[k + 1] = c.g * dark;
      colors[k + 2] = c.b * dark;
    }
  }

  const indices = new Uint32Array((m - 1) * (m - 1) * 6);
  let p = 0;
  for (let j = 0; j < m - 1; j++) {
    for (let i = 0; i < m - 1; i++) {
      const a = j * m + i;
      const b = a + 1;
      const cc = a + m;
      const d = cc + 1;
      indices[p++] = a;
      indices[p++] = cc;
      indices[p++] = b;
      indices[p++] = b;
      indices[p++] = cc;
      indices[p++] = d;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 })
  );
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  return mesh;
}
