// 生成 _ref/landscape-v2.json：水面/田径场/道路/树木
// 数据来源：tools/analyze.html 导出的 _ref/refs/trees.json（卫星植被采样）
// 运行：node tools/build-landscape.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => JSON.parse(fs.readFileSync(`${root}/${p}`, 'utf8'));
const v2 = read('_ref/campus-v2.json');
const bv = read('_ref/buildings-v2.json');
const trees = read('_ref/refs/trees.json');
const mark = read('_ref/campus-mark.json');

const DEG = Math.PI / 180;

// 水面：卫星色块检测 + 局部量测
const water = [
  { x: 38, z: -385, width: 72, depth: 80, rotation: 0 }, // 图书馆西侧圆湖
  { x: 171, z: 31, width: 93, depth: 84, rotation: 0 }, // 田径场南侧水塘
];

// 田径场：卫星红色跑道检测结果
// 旧田径场（26,44）位于校园边界外，不渲染，仅用于剔除树木
const trackOutOfBounds = { id: 'T2', x: 26, z: 44, width: 129, depth: 179, rotation: 0 };
const tracks = [{ id: 'T1', x: 129, z: -93, width: 134, depth: 167, rotation: 0 }];
const trackMask = [...tracks, trackOutOfBounds];

// 手工移动的田径场位置（需在树木筛选前生效，避免树长到跑道上）
const xyTrack = (mark.landscape_xy || {}).track;
if (xyTrack) {
  tracks[0].x = xyTrack[0];
  tracks[0].z = xyTrack[1];
  tracks[0].rotation = xyTrack[2] || 0;
}

const roads = [];
const addRoad = (points, width = 6) => roads.push({ width, points });

// 校园北入口与中央道路
addRoad([[150, -545], [150, -480], [140, -430], [130, -380]], 7);
addRoad([[130, -380], [120, -300], [125, -220], [129, -176]], 7);
// 两个田径场之间
addRoad([[129, -10], [110, 15], [95, 45], [85, 80]], 6);
// 中央道路向南接宿舍区（止于首排宿舍北侧）
addRoad([[85, 80], [105, 118], [125, 148]], 6);
// 东侧干道（沿东边界内侧）
addRoad([[430, -330], [440, -240], [450, -150], [460, -60], [465, 30], [475, 120], [495, 230], [515, 340], [535, 450]], 7);
// 北部连接路
addRoad([[130, -380], [240, -372], [330, -360], [430, -330]], 6);
// 北侧宿舍（D19-D23）西侧道路
addRoad([[388, -565], [392, -480], [396, -400], [400, -340]], 6);

// 宿舍区网格：按 23 栋宿舍的主方向生成
const dorms = v2.buildings.filter((b) => b.kind === 'dormitory' && b.z > 100);
const dir = { x: Math.cos(56 * DEG), z: Math.sin(56 * DEG) };
const per = { x: -dir.z, z: dir.x };
const pq = dorms.map((b) => ({ p: b.x * per.x + b.z * per.z, q: b.x * dir.x + b.z * dir.z }));
const rows = [...new Set(pq.map((v) => Math.round(v.p / 18) * 18))].sort((a, b) => a - b);
const qMin = Math.min(...pq.map((v) => v.q)) - 15;
const qMax = Math.max(...pq.map((v) => v.q)) + 15;
const pMin = rows[0] - 42;
const pMax = rows[rows.length - 1] + 42;

const toXZ = (p, q) => ({ x: p * per.x + q * dir.x, z: p * per.z + q * dir.z });
const lineAtP = (p) => {
  const a = toXZ(p, qMin);
  const b = toXZ(p, qMax);
  return [[Math.round(a.x), Math.round(a.z)], [Math.round(b.x), Math.round(b.z)]];
};
const lineAtQ = (q) => {
  const a = toXZ(pMin, q);
  const b = toXZ(pMax, q);
  return [[Math.round(a.x), Math.round(a.z)], [Math.round(b.x), Math.round(b.z)]];
};

for (let i = 0; i < rows.length - 1; i++) {
  addRoad(lineAtP((rows[i] + rows[i + 1]) / 2), 5);
}
for (let q = qMin + 30; q < qMax; q += 78) {
  addRoad(lineAtQ(q), 5);
}

// 树木：剔除建筑、水面、田径场、道路附近
function pointInPoly(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
function inEllipse(x, z, e, pad = 0) {
  const a = e.width / 2 + pad;
  const b = e.depth / 2 + pad;
  const dx = x - e.x;
  const dz = z - e.z;
  return (dx * dx) / (a * a) + (dz * dz) / (b * b) <= 1;
}
// 田径场可能被旋转过：先把树木坐标反向旋转回场地局部坐标再判断
function inTrackMask(x, z, e, pad = 0) {
  const rot = ((e.rotation || 0) * Math.PI) / 180;
  if (!rot) return inEllipse(x, z, e, pad);
  const dx = x - e.x;
  const dz = z - e.z;
  const cos = Math.cos(-rot);
  const sin = Math.sin(-rot);
  return inEllipse(e.x + dx * cos - dz * sin, e.z + dx * sin + dz * cos, e, pad);
}
function distToSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz || 1;
  let t = ((px - ax) * dx + (pz - az) * dz) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

// 若标注工具中画了道路，则以人工道路替换自动生成的近似网络
if ((mark.roads_m || []).length) {
  roads.length = 0;
  for (const r of mark.roads_m) {
    roads.push({
      width: r.width || 7,
      points: r.pts.map(([x, z]) => [Math.round(x), Math.round(z)]),
    });
  }
}

// 球场：来自标注工具中 kind=tennis / basketball 的标记
const courtMarks = (mark.custom_buildings_m || []).filter(
  (b) => b.kind === 'tennis' || b.kind === 'basketball'
);

const courts = courtMarks.map((b) => {
  const pts = b.pts.map(([x, z]) => [x, z]);
  // 用最长边确定朝向
  let best = { len: 0, ang: 0 };
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[(i + 1) % pts.length];
    const len = Math.hypot(bx - ax, bz - az);
    if (len > best.len) best = { len, ang: Math.atan2(bz - az, bx - ax) };
  }
  const ux = Math.cos(best.ang);
  const uz = Math.sin(best.ang);
  const vx = -uz;
  const vz = ux;

  const us = pts.map(([x, z]) => x * ux + z * uz);
  const vs = pts.map(([x, z]) => x * vx + z * vz);
  const u0 = Math.min(...us);
  const u1 = Math.max(...us);
  const v0 = Math.min(...vs);
  const v1 = Math.max(...vs);
  const cu = (u0 + u1) / 2;
  const cv = (v0 + v1) / 2;
  const halfU = (u1 - u0) / 2;
  const halfV = (v1 - v0) / 2;

  const [longSide, shortSide] = b.kind === 'tennis' ? [23.77, 10.97] : [28, 15];
  const cells = [];
  for (const di of [-1, 1]) {
    for (const dj of [-1, 1]) {
      const cellU = cu + di * halfU * 0.5;
      const cellV = cv + dj * halfV * 0.5;
      const courtW = halfU >= halfV ? longSide : shortSide;
      const courtD = halfU >= halfV ? shortSide : longSide;
      cells.push({
        x: Math.round((cellU * ux + cellV * vx) * 10) / 10,
        z: Math.round((cellU * uz + cellV * vz) * 10) / 10,
        w: courtW,
        d: courtD,
        rot: Math.round(best.ang * 1000) / 1000,
      });
    }
  }

  return {
    kind: b.kind,
    id: b.id,
    polygon: pts.map(([x, z]) => [Math.round(x * 10) / 10, Math.round(z * 10) / 10]),
    cells,
  };
});

const kept = [];
for (const [x, z, r] of trees) {
  if (bv.buildings.some((b) => pointInPoly(x, z, b.polygon))) continue;
  if (water.some((e) => inEllipse(x, z, e, 5))) continue;
  if (trackMask.some((e) => inTrackMask(x, z, e, 5))) continue;
  if (courts.some((c) => pointInPoly(x, z, c.polygon))) continue;
  let nearRoad = false;
  for (const road of roads) {
    for (let i = 0; i < road.points.length - 1 && !nearRoad; i++) {
      const [ax, az] = road.points[i];
      const [bx, bz] = road.points[i + 1];
      if (distToSegment(x, z, ax, az, bx, bz) < road.width / 2 + 3) nearRoad = true;
    }
    if (nearRoad) break;
  }
  if (!nearRoad) kept.push([x, z, r]);
}


// 按标准 400m 跑道比例修正尺寸（东西 92m、南北 170m）
for (const track of tracks) {
  track.width = 92;
  track.depth = 170;
}

// 田径场西侧观众席（位置依据卫星影像，形态参考校运会新闻照片）
const grandstand = { x: 72, z: -92, length: 80, depth: 14, tiers: 12 };

// 标注工具里的“移动看台/跑道”结果（绝对坐标）
const xy = mark.landscape_xy || {};
if (xy.grandstand) {
  grandstand.x = xy.grandstand[0];
  grandstand.z = xy.grandstand[1];
  grandstand.rotation = xy.grandstand[2] || 0;
}

const out = {
  meta: {
    source: '卫星影像色彩分析 + 影像量测 + 人工标记',
    note: '树木来自植被色块采样；水面/田径场来自色块检测；道路为近似网络；球场来自人工标记',
  },
  water,
  tracks,
  grandstand,
  roads,
  courts,
  trees: kept,
};

fs.writeFileSync(`${root}/_ref/landscape-v2.json`, JSON.stringify(out, null, 1));
console.log('roads', roads.length, 'trees', kept.length, 'water', water.length, 'tracks', tracks.length);
