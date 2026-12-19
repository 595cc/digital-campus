// 生成 _ref/landscape-v2.json：水面/田径场/道路/树木
// 树木底表：_ref/refs/trees-v2.json（既有逐点校对的 2532 棵场景布局）
// 运行：node tools/build-landscape.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stadiumPolygon, entranceLayout, forecourtLayout } from '../src/campus/SiteLayout.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => JSON.parse(fs.readFileSync(`${root}/${p}`, 'utf8'));
const v2 = read('_ref/campus-v2.json');
const bv = read('_ref/buildings-v2.json');
const previousLandscape = read('_ref/landscape-v2.json');
const trees = read('_ref/refs/trees-v2.json');
const mark = read('_ref/campus-mark.json');

const DEG = Math.PI / 180;

// 水面岸线：按校园卫星底图描边，场景坐标原点和比例见 tools/mark/osm_px.json。
const water = [
  {
    id: 'library-pond',
    polygon: [
      [21, -416], [35, -422], [47, -423], [57, -420], [64, -415], [68, -407],
      [70, -399], [74, -392], [75, -380], [76, -365], [74, -353], [70, -347],
      [58, -347], [46, -348], [33, -350], [21, -354], [13, -361], [8, -371],
      [6, -381], [6, -390], [9, -401], [14, -411],
    ],
  },
  {
    id: 'stadium-pond',
    polygon: [
      [127, 21], [135, 16], [143, 12], [160, 12], [173, 7], [184, 1],
      [192, -6], [198, -6], [201, 1], [207, 5], [212, 9], [215, 18],
      [215, 29], [212, 41], [207, 53], [199, 62], [187, 69], [175, 74],
      [160, 75], [146, 74], [139, 69], [131, 61], [125, 51], [121, 40],
      [120, 31], [123, 25],
    ],
  },
];
// 田径场：卫星红色跑道检测结果
// 旧田径场（26,44）位于校园边界外，不渲染，仅用于剔除树木
const trackOutOfBounds = { id: 'T2', x: 26, z: 44, width: 129, depth: 179, rotation: 0 };
const tracks = [{ id: 'T1', x: 129, z: -93, width: 134, depth: 167, rotation: 0 }];
const trackMask = [...tracks, trackOutOfBounds];

// 应用标注工具中校正后的田径场位置和旋转角度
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

// 校正后的场景树点位只从新描绘的湖岸范围内退让。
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
function inWater(x, z, pond, pad = 0) {
  if (!pond.polygon) return inEllipse(x, z, pond, pad);
  if (pointInPoly(x, z, pond.polygon)) return true;
  if (pad <= 0) return false;
  for (let i = 0; i < pond.polygon.length; i++) {
    const a = pond.polygon[i];
    const b = pond.polygon[(i + 1) % pond.polygon.length];
    if (distToSegment(x, z, a[0], a[1], b[0], b[1]) <= pad) return true;
  }
  return false;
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
      points: r.pts.map(([x, z]) => [Math.round(x * 100) / 100, Math.round(z * 100) / 100]),
    });
  }
}

// 叠合实际建筑投影后，对临路转角做米级退让。保留原始手工标注，不重复平移。
const adjustments=read('_ref/survey-amendments.json').roadPoints;
for(const [i,j,from,to] of adjustments) {
  const p=roads[i]?.points[j];
  if(p && p[0]===from[0] && p[1]===from[1]) roads[i].points[j]=to;
}

// The long straight line originally clipped one of the two facing canopies.
const courtRoad=roads[12]?.points;
if(courtRoad?.length===2 && courtRoad[1][0]===322.62) {
  roads[12].width=6.4; // 夹在技师学院两侧雨棚间，按有效净宽估计。
  courtRoad.splice(1,0,[274.5,427.8],[296.14,457.85],[310.4,479.75]);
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
  if (b.id === 'BK21') {
    // 西北侧球场卫星图清楚可见 4 列 × 2 行，共 8 片；长边沿南北方向。
    const courtW = 15;
    const courtD = 28;
    const pitchU = courtW + 2.5;
    const pitchV = courtD + 4.5;
    for (let row = 0; row < 2; row++) {
      for (let column = 0; column < 4; column++) {
        const cellU = cu + (column - 1.5) * pitchU;
        const cellV = cv + (row - 0.5) * pitchV;
        cells.push({
          x: Math.round((cellU * ux + cellV * vx) * 10) / 10,
          z: Math.round((cellU * uz + cellV * vz) * 10) / 10,
          w: courtW,
          d: courtD,
          rot: Math.round(best.ang * 1000) / 1000,
        });
      }
    }
  } else {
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
  }

  return {
    kind: b.kind,
    id: b.id,
    polygon: pts.map(([x, z]) => [Math.round(x * 10) / 10, Math.round(z * 10) / 10]),
    cells,
  };
});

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
// 跑道外侧硬质缓冲层是跑道轮廓 + 4m。湖岸再退 2m，避免水面/岸线压住跑道外缘。

function cross2(a, b) {
  return a[0] * b[1] - a[1] * b[0];
}

function segmentIntersection(a, b, c, d) {
  const r = [b[0] - a[0], b[1] - a[1]];
  const s = [d[0] - c[0], d[1] - c[1]];
  const denominator = cross2(r, s);
  if (Math.abs(denominator) < 1e-9) return null;
  const delta = [c[0] - a[0], c[1] - a[1]];
  const t = cross2(delta, s) / denominator;
  const u = cross2(delta, r) / denominator;
  if (t < -1e-8 || t > 1 + 1e-8 || u < -1e-8 || u > 1 + 1e-8) return null;
  return {
    t: Math.max(0, Math.min(1, t)),
    u: Math.max(0, Math.min(1, u)),
    point: [a[0] + r[0] * t, a[1] + r[1] * t],
  };
}

function pathAlongRing(ring, start, end, reverse = false) {
  if (reverse) return pathAlongRing(ring, end, start).reverse();
  let from = start.edge + start.t;
  let to = end.edge + end.t;
  if (to <= from + 1e-9) to += ring.length;
  const path = [start.point];
  for (let i = Math.floor(from) + 1; i < to - 1e-8; i++) path.push(ring[i % ring.length]);
  path.push(end.point);
  return path;
}

function insideRatio(path, polygon) {
  let inside = 0;
  let samples = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    for (const t of [0.2, 0.4, 0.6, 0.8]) {
      samples++;
      if (pointInPoly(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, polygon)) inside++;
    }
  }
  return samples ? inside / samples : 0;
}

function trimWaterAtTrack(shoreline, trackPolygon) {
  const events = [];
  for (let i = 0; i < shoreline.length; i++) {
    const a = shoreline[i];
    const b = shoreline[(i + 1) % shoreline.length];
    for (let j = 0; j < trackPolygon.length; j++) {
      const c = trackPolygon[j];
      const d = trackPolygon[(j + 1) % trackPolygon.length];
      const hit = segmentIntersection(a, b, c, d);
      if (!hit) continue;
      if (events.some((event) => Math.hypot(event.point[0] - hit.point[0], event.point[1] - hit.point[1]) < 1e-5)) continue;
      events.push({ edge: i, t: hit.t, trackEdge: j, trackT: hit.u, point: hit.point });
    }
  }
  events.sort((a, b) => a.edge + a.t - b.edge - b.t);
  if (!events.length) return shoreline;
  if (events.length % 2 !== 0) throw new Error('Water/track boundary has an odd number of intersections');

  const output = [events[0].point];
  for (let i = 0; i < events.length; i++) {
    const start = events[i];
    const end = events[(i + 1) % events.length];
    const shorePath = pathAlongRing(shoreline, start, end);
    if (insideRatio(shorePath, trackPolygon) <= 0.5) {
      output.push(...shorePath.slice(1));
      continue;
    }

    const trackStart = { edge: start.trackEdge, t: start.trackT, point: start.point };
    const trackEnd = { edge: end.trackEdge, t: end.trackT, point: end.point };
    const forward = pathAlongRing(trackPolygon, trackStart, trackEnd);
    const backward = pathAlongRing(trackPolygon, trackStart, trackEnd, true);
    const replacement = insideRatio(forward, shoreline) >= insideRatio(backward, shoreline) ? forward : backward;
    output.push(...replacement.slice(1));
  }
  if (Math.hypot(output[0][0] - output.at(-1)[0], output[0][1] - output.at(-1)[1]) < 1e-5) output.pop();
  return output.map(([x, z]) => [Math.round(x * 100) / 100, Math.round(z * 100) / 100]);
}

const stadiumPond = water.find((pond) => pond.id === 'stadium-pond');
if (stadiumPond?.polygon && tracks.length) {
  // 跑道 apron 为 width/depth + 8m；+6m 的裁剪轮廓留出 2m 可见岸带。
  stadiumPond.polygon = trimWaterAtTrack(stadiumPond.polygon, stadiumPolygon(tracks[0], 6));
}
// 绿化精修：树木必须位于校园边界内，并避让水岸、道路、建筑、运动场地和看台。
// trees-v2 是既有逐点校对底表；这里仅做“硬冲突”清理，不重新随机生成树，保证布局可复现。
function distanceToPolygon(x, z, polygon) {
  if (pointInPoly(x, z, polygon)) return 0;
  let min = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    min = Math.min(min, distToSegment(x, z, a[0], a[1], b[0], b[1]));
  }
  return min;
}

function distanceToRoad(x, z, road) {
  let min = Infinity;
  for (let i = 0; i < road.points.length - 1; i++) {
    const a = road.points[i];
    const b = road.points[i + 1];
    min = Math.min(min, distToSegment(x, z, a[0], a[1], b[0], b[1]));
  }
  return min - road.width / 2;
}

function inTrackClearance(x, z, track, pad = 2.5) {
  // 与 Landscape.stadiumShape 同一思路：长轴沿 z，两端半圆。
  // 先转到跑道局部坐标，再计算到体育场形区域的距离。
  const angle = -(track.rotation || 0) * DEG;
  const dx = x - track.x;
  const dz = z - track.z;
  const lx = dx * Math.cos(angle) - dz * Math.sin(angle);
  const lz = dx * Math.sin(angle) + dz * Math.cos(angle);
  const radius = track.width / 2 + pad;
  const straight = Math.max(track.depth / 2 - track.width / 2, 0);
  const qz = Math.max(-straight, Math.min(straight, lz));
  return Math.hypot(lx, lz - qz) <= radius;
}

const buildingParts = bv.buildings.flatMap((b) => {
  if (b.parts?.length) return b.parts.filter((part) => part[0]?.length >= 3);
  return b.polygon ? [[b.polygon]] : [];
});

function distanceToBuilding(x, z, rings) {
  const [outer, ...holes] = rings;
  if (!outer) return Infinity;
  if (pointInPoly(x, z, outer) && !holes.some((hole) => pointInPoly(x, z, hole))) return 0;
  let min = Infinity;
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      min = Math.min(min, distToSegment(x, z, a[0], a[1], b[0], b[1]));
    }
  }
  return min;
}
const courtPolygons = courts.map((court) => court.polygon);
const standPolygon = grandstand
  ? (() => {
      const a = (grandstand.rotation || 0) * DEG;
      const c = Math.cos(a), s = Math.sin(a);
      const hw = grandstand.length / 2 + 2.5;
      const hd = grandstand.depth / 2 + 2.5;
      return [[-hw,-hd],[hw,-hd],[hw,hd],[-hw,hd]].map(([px,pz]) => [
        grandstand.x + px * c - pz * s,
        grandstand.z + px * s + pz * c,
      ]);
    })()
  : null;

const boundary = bv.meta.boundary_m;
const forecourts = bv.buildings.map(entranceLayout).filter(Boolean).map(entry => forecourtLayout(entry, roads));
const pavingPolygons = forecourts.flatMap(court => court.polygons);
const kept = trees.filter(([x, z]) => {
  if (!pointInPoly(x, z, boundary)) return false;
  if (pavingPolygons.some(poly => distanceToPolygon(x, z, poly) < 1.8)) return false;
  // 水岸留出 5m，避免树干/大树冠压进水面。
  if (water.some((pond) => inWater(x, z, pond, 5))) return false;
  // 行车/步行道路：树干中心至少退到道路边缘外 1.8m；允许行道树保持贴路但不站在路面上。
  if (roads.some((road) => distanceToRoad(x, z, road) < 1.8)) return false;
  // 建筑外墙退让 2.8m，清掉穿墙、贴墙过近的树。
  if (buildingParts.some((part) => distanceToBuilding(x, z, part) < 2.8)) return false;
  // 球场与跑道属于硬质活动面，边缘留出维护带。
  if (courtPolygons.some((poly) => distanceToPolygon(x, z, poly) < 2.2)) return false;
  if (tracks.some((track) => inTrackClearance(x, z, track, 2.5))) return false;
  if (standPolygon && distanceToPolygon(x, z, standPolygon) < 0.1) return false;
  return true;
});


const out = {
  meta: {
    source: '卫星影像色彩分析 + 影像量测 + 人工标记',
    note: '湖岸和球场轮廓按校园卫星底图量绘；树木沿用既有逐点校对数据，并避让水岸、道路、建筑与运动场地；跑道和道路来自校园标注数据',
  },
  water,
  tracks,
  grandstand,
  roads,
  courts,
  trees: kept,
};

function topLevelArrayRange(text, key) {
  const keyAt = text.indexOf(JSON.stringify(key));
  if (keyAt < 0) throw new Error('Missing array property: ' + key);
  const start = text.indexOf('[', keyAt);
  let depth = 0;
  let quoted = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') quoted = false;
      continue;
    }
    if (char === '"') { quoted = true; continue; }
    if (char === '[') depth++;
    else if (char === ']' && --depth === 0) return { start, end: i + 1 };
  }
  throw new Error('Unclosed array property: ' + key);
}

function rawArrayEntries(text, key) {
  const { start, end } = topLevelArrayRange(text, key);
  const entries = [];
  let depth = 0;
  let quoted = false;
  let escaped = false;
  let itemStart = -1;
  for (let i = start; i < end; i++) {
    const char = text[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') quoted = false;
      continue;
    }
    if (char === '"') { quoted = true; continue; }
    if (char === '[') {
      if (depth === 1) itemStart = i;
      depth++;
    } else if (char === ']') {
      depth--;
      if (depth === 1 && itemStart >= 0) {
        const raw = text.slice(itemStart, i + 1);
        entries.push({ raw, value: JSON.parse(raw) });
        itemStart = -1;
      }
    }
  }
  return entries;
}

function preserveTreeFormatting(jsonText, treePoints, outputPath) {
  const previousText = fs.readFileSync(outputPath, 'utf8');
  const rawRows = new Map(rawArrayEntries(previousText, 'trees').map(({ raw, value }) => [value.join(','), raw]));
  const rows = treePoints.map((point) => rawRows.get(point.join(',')) || '[' + '\n   ' + point.join(',\n   ') + '\n  ]');
  const treeArray = '[\n' + rows.map((row) => '  ' + row).join(',\n') + '\n ]';
  const range = topLevelArrayRange(jsonText, 'trees');
  return jsonText.slice(0, range.start) + treeArray + jsonText.slice(range.end);
}

const outputPath = path.resolve(root, '_ref/landscape-v2.json');
const serialized = JSON.stringify(out, null, 1);
fs.writeFileSync(outputPath, preserveTreeFormatting(serialized, kept, outputPath));
console.log('roads', roads.length, 'trees', kept.length, 'water', water.length, 'tracks', tracks.length);
