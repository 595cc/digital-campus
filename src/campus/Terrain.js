import { gradedRelief } from './Relief.js';
import * as THREE from 'three';
import { campusGradeAt } from './SiteGrade.js';
import { lakeGroundHeight, setLakeDatum, refineLakeGeometry } from './LakeSite.js';
import {
  TERRAIN_B64,
  TERRAIN_CAMPUS_PLANE,
  TERRAIN_N,
  TERRAIN_SIZE,
} from './terrainData.js';
import {
  CAMPUS_HILL_B64,
  CAMPUS_HILL_NX,
  CAMPUS_HILL_NZ,
  CAMPUS_HILL_STEP,
  CAMPUS_HILL_X0,
  CAMPUS_HILL_Z0,
} from './campusHills.js';

// ── 地形高度场 ──────────────────────────────────────────────────────────────
// 场景坐标 (x 东, z 南, 1 单位 = 1m) -> 相对原点（旧田径场中心）的海拔差。
//
// 数据：terrainData.js（AWS Terrarium 瓦片，Copernicus/SRTM 30m DSM），
//       配准见 _ref/georef.json（原点 WGS-84 29.654973, 115.994300，正北朝上）。
//
// 默认：校外 DEM；校内保留用户确认的明湖南高北低局部坡面。
//       ?terrain=0 关闭 DEM 和绿山，保留场地高差；默认叠加两处绿山，?terrain=flat 关闭绿山
//       （平面坡面 + 校园地图标注的两处绿山）。
//
// 用法：
//   initTerrain({ boundary, lake })  传入校园边界、局部场地高差与湖盆
//   heightAt(x, z)                   取地形高度
//   drapeGeometry(geometry, object)  把贴地几何体的顶点按地形抬高
//   buildTerrain({ color })          生成地形网格（替代原来的大平面地面）

let heights = null;
let boundary = null;
let enabled = true;
let flattenCampus = true;
let lakeLayout = null;
export const getLakeLayout = () => lakeLayout;

// 校外过渡带：从校内场地高程平滑过渡到 DEM。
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

// 校内地面：平面坡面 + 两处绿山的真实起伏（tools/build-campus-hills.py 生成）
//   平面：第 3 步稳健拟合 h = -8.004 + 0.027340x + 0.007151z（东西坡 2.73%，南北 0.72%）
//   绿山：校园地图标注的两处，抬升量取 30m DSM 推算的真实地面（DTM）与平面之差，
//         只在林地与平台（水体/田径场/球场）范围内生效，网格与地形网格同节点
let hillHeights = null;
function rawHill(x, z) {
  if (!hillHeights) hillHeights = decodeHeights(CAMPUS_HILL_B64);
  return bilinear(hillHeights, CAMPUS_HILL_NX, CAMPUS_HILL_NZ, CAMPUS_HILL_X0, CAMPUS_HILL_Z0, CAMPUS_HILL_STEP, x, z);
}

let relief;
function hillAt(x,z) {
  relief??=gradedRelief(rawHill);
  return relief(x,z);
}

export function reliefBounds(from,to){
  relief??=gradedRelief(rawHill);
  return relief.bounds(from,to);
}

function campusAt(x, z) {
  const [c, ax, az] = TERRAIN_CAMPUS_PLANE;
  return c + ax * x + az * z + hillAt(x, z);
}

// 两处绿山相对平面坡面的抬升（米）。?terrain=flat 时恒为 0。
export function campusRelief(x, z) {
  return isCampusSlope() ? hillAt(x, z) : 0;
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

export function initTerrain({ boundary: poly, lake = null } = {}) {
  boundary = poly || null;
  // ?terrain=0 仅保留场地高差，?terrain=flat 保留校外 DEM，默认开启两处绿山
  const mode = new URLSearchParams(window.location.search).get('terrain');
  enabled = mode !== '0';
  flattenCampus = mode === 'flat' || mode === '0';
  lakeLayout = lake;
  setLakeDatum(lakeLayout, baseHeightAt);
}

export function setTerrainEnabled(value, { flatten = flattenCampus } = {}) {
  enabled = !!value;
  flattenCampus = !!flatten;
  setLakeDatum(lakeLayout, baseHeightAt);
}

export function isTerrainEnabled() {
  return enabled;
}

// 校内坡面是否打开（?terrain=campus）
export function isCampusSlope() {
  return enabled && !flattenCampus;
}

// 场景坐标 -> 湖盆以外的地面高程。各调试模式均保留南北场地高差。
// 默认显示校外 DEM 和校内绿山。
export function baseHeightAt(x, z) {
  const grade = campusGradeAt(x, z);
  const d = boundary ? signedDistance(x, z) : Infinity;
  // 关闭 DEM 仍须沿校界平滑过渡，临界道路不能从 3.12m 突然跌到 0m。
  const inside = grade + (enabled && !flattenCampus ? campusAt(x, z) : 0);
  // 校界与外围道路间保留连续路肩，越过路肩后再混合到校外 DEM。
  const verge = 24;
  if (d <= verge) return inside;
  const t = Math.min(1, (d-verge) / (BAND-verge));
  const s = t * t * (3 - 2 * t);
  const outside = enabled ? demAt(x, z) : 0;
  return inside + (outside - inside) * s;
}

// 明湖是局部场地结构，在关闭外部 DEM 时也保留湖盆。
export function heightAt(x, z) {
  return lakeGroundHeight(lakeLayout, x, z, baseHeightAt(x, z));
}

// 轮廓点 [[x,z],...] 上的地形高差范围：max 作建筑地坪，min 用于勒脚下沿。
// rings 为一个或多个外轮廓环；除轮廓顶点外，内部再按 6m 补采样——
// 山丘最高点落在楼内部时，只取轮廓顶点会低估地坪，楼的下半截就被地面埋掉。
// 轮廓外 8m 一圈只参与 max：墙根外的地面只要比楼板高，楼看起来就是陷在土里。
const RING_MAX = 8;
export function footprintRange(rings) {
  let min = Infinity;
  let max = -Infinity;
  const consider = (x, z) => {
    const h = heightAt(x, z);
    if (h < min) min = h;
    if (h > max) max = h;
  };
  const considerMax = (x, z) => {
    const h = heightAt(x, z);
    if (h > max) max = h;
  };
  for (const ring of rings) {
    if (!ring || ring.length < 3) continue;
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (const [x, z] of ring) {
      consider(x, z);
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (z < z0) z0 = z;
      if (z > z1) z1 = z;
    }
    const STEP = 6;
    for (let z = z0 - RING_MAX; z <= z1 + RING_MAX; z += STEP) {
      for (let x = x0 - RING_MAX; x <= x1 + RING_MAX; x += STEP) {
        if (pointInRing(x, z, ring)) consider(x, z);
        else if (distanceToRing(x, z, ring) <= RING_MAX) considerMax(x, z);
      }
    }
  }
  if (!Number.isFinite(max)) return { min: 0, max: 0 };
  return { min, max };
}

function distanceToRing(x, z, ring) {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const ax = ring[j][0];
    const az = ring[j][1];
    const dx = ring[i][0] - ax;
    const dz = ring[i][1] - az;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    const d = Math.hypot(x - (ax + t * dx), z - (az + t * dz));
    if (d < best) best = d;
  }
  return best;
}

function pointInRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const zi = ring[i][1];
    const xj = ring[j][0];
    const zj = ring[j][1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

// 把贴地几何体的顶点按地形抬高（在世界空间位移，再换算回局部坐标，任意朝向都适用）。
// base：已经整体抬过的基准高度（门体这类「结构整体水平、地面单独贴合」的情况用）。
export function drapeGeometry(geometry, object, base = 0) {
  if (!enabled && !lakeLayout) return geometry;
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
      const h = heightAt(x, z) - campusRelief(x,z);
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

  let geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry = refineLakeGeometry(geometry, lakeLayout, 2.5);
  if (lakeLayout) {
    const p = geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      p.setY(i, heightAt(x, z) - campusRelief(x,z) - (boundary && signedDistance(x,z) < 0 ? 0.6 : 0));
    }
  }
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 })
  );
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  return mesh;
}
