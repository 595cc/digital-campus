// 校园围墙中线（纯几何，不依赖 three，浏览器与 Node 校验脚本共用）。
//
// 边界多边形（buildings-v2.json 的 24 顶点）在西侧、西北角、西南角、南端尖角、东侧都被道路压线或越界，
// 围墙不能直接照边界画：
//   1. 北门：门前广场是校外公共前庭，围墙从门房外端起沿广场两侧斜边接到北边界；
//   2. 其余各段：墙线必须落在校内道路走廊（半宽 + 路缘 + 步道 + 余量）之外；
//      做法：把「校园多边形 ∪ 道路走廊」栅格化，再从外圈灌水求出真正的外包轮廓，墙线取每个边界点到轮廓外最近点的位移；
//   3. 西南门 / 南门：墙线在门位处外凸（recess）留出，门体落在凸出段的墙线上；
//   4. 东门：门道从外环转角伸出，门道本身计入走廊，墙线沿门道两侧走到门线，门洞是门线在墙线上的截口。
import landscape from './campusLandscape.js';

export const WALL_STYLE = Object.freeze({
  margin: 0.6, //        墙中线到道路步道外沿的余量
  spacing: 3.6, //       柱距
  pier: 0.56, //         砖柱边长
  pierH: 2.45, //        砖柱高（含压顶）
  baseH: 0.5, //         石基座高
  baseT: 0.34, //        石基座厚
  railTop: 2.02, //      栏杆上横梁顶
  railLow: 0.62, //      栏杆下横梁
  barGap: 0.14, //       竖杆间距
  bar: 0.024, //         竖杆截面
  cell: 0.5, //          栅格精度
});

// 北门：门房外端 local x=±17.8；门前广场梯形四角（世界坐标）
export const NORTH_GATE = Object.freeze({
  x: 42,
  z: -482,
  houseHalf: 17.8,
  plaza: Object.freeze({ nw: [-32.8, -521.2], sw: [-9.6, -482], se: [90.4, -482], ne: [109.2, -521.2] }),
});

// 三座校门：
//   anchor  门位（卫星/实拍推得），width 为墙上的开口总宽，recess 为门区外凸量；
//   带 from/dir/reach 的门：门道从 from 沿 dir 伸出 reach 米，门线垂直于门道，门道按 stub 计入走廊。
//   solid  门体自带的实墙段（米）：start = 沿墙线起点一侧，end = 终点一侧；这一段不建标准围墙，由门体接上。
export const GATE_SITES = Object.freeze([
  { id: 'southwest', name: '西南门', anchor: [74, 279], width: 11, recess: 3.0, solid: { start: 8.0, end: 1.6 } },
  { id: 'south', name: '南门', anchor: [393, 452], width: 13, recess: 3.5, solid: { start: 6.2, end: 1.5 } },
  {
    id: 'east',
    name: '东门',
    anchor: [612.5, 155.7],
    width: 8.2,
    recess: 0,
    from: [612.5, 155.7],
    dir: [0.888, -0.46],
    reach: 14.5,
    stub: { width: 7, sidewalk: false },
    solid: { start: 1.0, end: 1.0 },
  },
]);

const CURB = 0.18;
const SIDEWALK = 1.5;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const corridorRadius = (road) =>
  road.width / 2 + (road.sidewalk === false ? 0 : road.width >= 6 ? CURB + SIDEWALK : 0) + WALL_STYLE.margin;

const unit = (v) => {
  const l = Math.hypot(v[0], v[1]) || 1;
  return [v[0] / l, v[1] / l];
};

// 校园多边形（闭合环，顺时针）：边界顶点 + 北门绕行。门前广场与门洞连线都算「校外」。
export function campusRing(boundary) {
  const { x, z, houseHalf, plaza } = NORTH_GATE;
  return [
    ...boundary.slice(0, 10),
    plaza.nw,
    plaza.sw,
    [x - houseHalf, z],
    [x + houseHalf, z],
    plaza.se,
    plaza.ne,
    ...boundary.slice(10),
  ];
}

// 各门的门道（只有东门有）
export function gateStubs(gates = GATE_SITES) {
  return gates
    .filter((g) => g.from)
    .map((g) => {
      const u = unit(g.dir);
      return { gate: g.id, width: g.stub.width, sidewalk: g.stub.sidewalk, points: [g.from, [g.from[0] + u[0] * (g.reach + 0.5), g.from[1] + u[1] * (g.reach + 0.5)]] };
    });
}

// 栅格化「校园 ∪ 道路走廊」，从外圈灌水，返回 inside(x,z)：该点是否在围墙应当包住的范围内。
// 多边形内缩约 0.35m 栅格化，使边界线本身落在「校外」，没有道路压线的边界段墙线正好贴着边界。
export function wallRegion(ring, roads, extras = [], cell = WALL_STYLE.cell) {
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of ring) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  }
  const pad = 40;
  minX -= pad;
  minZ -= pad;
  maxX += pad;
  maxZ += pad;
  const nx = Math.ceil((maxX - minX) / cell);
  const nz = Math.ceil((maxZ - minZ) / cell);
  // 多边形扫描线填充
  const poly = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j++) {
    const z = minZ + (j + 0.5) * cell;
    const xs = [];
    for (let i = 0, k = ring.length - 1; i < ring.length; k = i++) {
      const [x1, z1] = ring[k];
      const [x2, z2] = ring[i];
      if (z1 > z !== z2 > z) xs.push(x1 + ((z - z1) / (z2 - z1)) * (x2 - x1));
    }
    xs.sort((a, b) => a - b);
    for (let p = 0; p + 1 < xs.length; p += 2) {
      const a = Math.max(0, Math.ceil((xs[p] - minX) / cell - 0.5));
      const b = Math.min(nx - 1, Math.floor((xs[p + 1] - minX) / cell - 0.5));
      for (let i = a; i <= b; i++) poly[j * nx + i] = 1;
    }
  }
  // 内缩一格（0.5m）：只有四邻都在多边形内的格子才算校园，使边界线本身落在「校外」
  const solid = new Uint8Array(nx * nz);
  for (let j = 1; j < nz - 1; j++) {
    for (let i = 1; i < nx - 1; i++) {
      const k = j * nx + i;
      solid[k] = poly[k] & poly[k - 1] & poly[k + 1] & poly[k - nx] & poly[k + nx];
    }
  }
  for (const road of [...roads, ...extras]) {
    const r = corridorRadius(road);
    const pts = road.points;
    for (let k = 0; k < pts.length - 1; k++) {
      const [ax, az] = pts[k];
      const [bx, bz] = pts[k + 1];
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - r - minX) / cell));
      const i1 = Math.min(nx - 1, Math.ceil((Math.max(ax, bx) + r - minX) / cell));
      const j0 = Math.max(0, Math.floor((Math.min(az, bz) - r - minZ) / cell));
      const j1 = Math.min(nz - 1, Math.ceil((Math.max(az, bz) + r - minZ) / cell));
      const dx = bx - ax;
      const dz = bz - az;
      const l2 = dx * dx + dz * dz || 1;
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const x = minX + (i + 0.5) * cell;
          const z = minZ + (j + 0.5) * cell;
          const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
          if ((x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2 <= r * r) solid[j * nx + i] = 1;
        }
      }
    }
  }
  const outside = new Uint8Array(nx * nz);
  const stack = new Int32Array(nx * nz);
  let top = 0;
  const push = (i) => {
    if (!solid[i] && !outside[i]) {
      outside[i] = 1;
      stack[top++] = i;
    }
  };
  for (let i = 0; i < nx; i++) {
    push(i);
    push((nz - 1) * nx + i);
  }
  for (let j = 0; j < nz; j++) {
    push(j * nx);
    push(j * nx + nx - 1);
  }
  while (top) {
    const i = stack[--top];
    const x = i % nx;
    const j = (i - x) / nx;
    if (x > 0) push(i - 1);
    if (x < nx - 1) push(i + 1);
    if (j > 0) push(i - nx);
    if (j < nz - 1) push(i + nx);
  }
  return {
    inside: (x, z) => {
      const i = Math.floor((x - minX) / cell);
      const j = Math.floor((z - minZ) / cell);
      if (i < 0 || j < 0 || i >= nx || j >= nz) return false;
      return !outside[j * nx + i];
    },
  };
}

function stationsOf(points) {
  const out = [0];
  for (let i = 1; i < points.length; i++) out.push(out[i - 1] + dist(points[i - 1], points[i]));
  return out;
}
function pointAtStation(points, stations, s) {
  const total = stations.at(-1);
  const clamped = Math.max(0, Math.min(total, s));
  let i = 1;
  while (i < points.length - 1 && stations[i] < clamped) i++;
  const a = points[i - 1];
  const b = points[i];
  const span = stations[i] - stations[i - 1] || 1;
  const t = (clamped - stations[i - 1]) / span;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}
function slicePath(points, stations, s0, s1) {
  const out = [pointAtStation(points, stations, s0)];
  for (let i = 0; i < points.length; i++) if (stations[i] > s0 + 1e-6 && stations[i] < s1 - 1e-6) out.push(points[i]);
  out.push(pointAtStation(points, stations, s1));
  return out;
}
function closestStation(points, stations, target) {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((target[0] - a[0]) * dx + (target[1] - a[1]) * dz) / l2));
    const d = Math.hypot(target[0] - a[0] - dx * t, target[1] - a[1] - dz * t);
    if (d < bestD) {
      bestD = d;
      best = stations[i] + (stations[i + 1] - stations[i]) * t;
    }
  }
  return { station: best, distance: bestD };
}

// 墙线：返回 { points, stations, length, runs, gates, offsets, samples }
// boundary 取 buildings-v2.json 的 meta.boundary_m（24 顶点），roads 取 campusLandscape.roads（已 prepare）
export function buildWallPath({ boundary, roads = landscape.roads, gates = GATE_SITES } = {}) {
  const ring = campusRing(boundary);
  const { x, z, houseHalf } = NORTH_GATE;
  const houseW = [x - houseHalf, z];
  const houseE = [x + houseHalf, z];
  const same = (p, q) => Math.abs(p[0] - q[0]) < 1e-6 && Math.abs(p[1] - q[1]) < 1e-6;
  const iW = ring.findIndex((p) => same(p, houseW));
  const iE = ring.findIndex((p) => same(p, houseE));
  // 开口折线：东门房外端 → 沿边界顺时针一圈 → 西门房外端
  const base = [];
  for (let i = iE; ; i = (i + 1) % ring.length) {
    base.push(ring[i]);
    if (i === iW) break;
  }
  const edgeCount = base.length - 1;
  const fixedEdge = (k) => k <= 2 || k >= edgeCount - 3; // 北门绕行段（含与北边界相接的两条短边）

  // 1m 加密；每段记录外法线（多边形顺时针，外法线 = (dz, -dx)）
  const samples = [];
  for (let k = 0; k < edgeCount; k++) {
    const a = base[k];
    const b = base[k + 1];
    const length = dist(a, b);
    const n = Math.max(1, Math.round(length));
    const normal = [(b[1] - a[1]) / length, -(b[0] - a[0]) / length];
    for (let i = 0; i < n; i++) {
      samples.push({ p: [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n], n: normal, edge: k, vertex: i === 0 });
    }
  }
  samples.push({ p: base.at(-1), n: samples.at(-1).n, edge: edgeCount - 1, vertex: true });
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    s.dir = s.n;
    if (i > 0 && i < samples.length - 1 && s.vertex) {
      const a = samples[i - 1].n;
      const l = Math.hypot(a[0] + s.n[0], a[1] + s.n[1]);
      if (l > 0.2) s.dir = [(a[0] + s.n[0]) / l, (a[1] + s.n[1]) / l];
    }
    s.fixed = fixedEdge(s.edge) || (s.vertex && (s.edge === 3 || s.edge === edgeCount - 3));
  }

  // 外推到「校园 ∪ 道路走廊」外包轮廓外最近点：在法线 ±50° 的扇形内找最短出路，
  // 这样压在走廊里的边界点会垂直于走廊外沿出去，而不是顺着法线斜穿出去
  // 外推到「校园 ∪ 道路走廊」外包轮廓外：每个边界点在法线半平面（±90°）的扇形内记录各方向的出界距离，
  // 原始外推量取最短出路；墙点方向在平滑之后再按「出界距离 ≤ 平滑外推量」重新选取（见下），保证墙点落在走廊外
  const region = wallRegion(ring, roads, gateStubs(gates));
  const FAN = [];
  for (let a = -90; a <= 90; a += 5) FAN.push((a * Math.PI) / 180);
  const FAN_MID = (FAN.length - 1) / 2;
  const STEP = WALL_STYLE.cell / 2;
  const raw = samples.map((s) => {
    s.exit = null;
    if (s.fixed) return 0;
    const exit = new Float32Array(FAN.length);
    let best = Infinity;
    for (let k = 0; k < FAN.length; k++) {
      const c = Math.cos(FAN[k]);
      const sn = Math.sin(FAN[k]);
      const dx = s.dir[0] * c - s.dir[1] * sn;
      const dz = s.dir[0] * sn + s.dir[1] * c;
      let t = STEP;
      for (; t <= 40; t += STEP) if (!region.inside(s.p[0] + dx * t, s.p[1] + dz * t)) break;
      exit[k] = t;
      if (t < best) best = t;
    }
    s.exit = exit;
    // 边界线本身落在栅格化的「校外」（多边形内缩了一格），第一小步就出界说明没有道路压线，外推量为 0
    return best <= STEP ? 0 : best;
  });
  const baseStations = stationsOf(samples.map((s) => s.p));

  // 先取 ±12m 内的最大值（保证平滑后仍不压道路），再两次 ±6m 均值平滑
  const DILATE = 12;
  const dilated = raw.map((_, i) => {
    let m = 0;
    for (let j = Math.max(0, i - DILATE); j <= Math.min(raw.length - 1, i + DILATE); j++) m = Math.max(m, raw[j]);
    return m;
  });
  let offsets = dilated;
  for (let pass = 0; pass < 2; pass++) {
    offsets = dilated.map((_, i) => {
      let sum = 0;
      let count = 0;
      for (let j = Math.max(0, i - 6); j <= Math.min(dilated.length - 1, i + 6); j++) {
        sum += dilated[j];
        count++;
      }
      return sum / count;
    });
  }
  // 门区外凸：门区 ±(开口/2+3m) 内压平到「门区内最大值 + recess」，再在 8m 内过渡回去，门体才能正对道路
  const gateStation = gates.map((g) => closestStation(samples.map((s) => s.p), baseStations, g.anchor));
  gates.forEach((g, gi) => {
    if (!g.recess) return;
    const flat = g.width / 2 + 3;
    let level = 0;
    baseStations.forEach((s, i) => {
      if (Math.abs(s - gateStation[gi].station) <= flat) level = Math.max(level, offsets[i]);
    });
    level += g.recess;
    baseStations.forEach((s, i) => {
      if (samples[i].fixed) return;
      const d = Math.abs(s - gateStation[gi].station);
      const fall = d <= flat ? 1 : Math.max(0, 1 - (d - flat) / 8);
      if (fall > 0) offsets[i] += (level - offsets[i]) * fall;
    });
  });
  for (let i = 0; i < offsets.length; i++) offsets[i] = samples[i].fixed ? 0 : Math.max(offsets[i], raw[i]);

  // 墙点：在法线半平面内取「出界距离 ≤ 外推量」且最接近法线的方向（再在相邻两方向间插值），
  // 这样压在走廊里的边界点会贴着走廊外沿出去，门区外凸等大外推量则沿法线出去
  const points = samples.map((s, i) => {
    const T = offsets[i];
    if (!s.exit || T <= 0) return [s.p[0], s.p[1]];
    let k = FAN_MID;
    if (s.exit[k] > T + 1e-6) {
      for (let d = 1; d <= FAN_MID; d++) {
        if (s.exit[FAN_MID - d] <= T + 1e-6) {
          k = FAN_MID - d;
          break;
        }
        if (s.exit[FAN_MID + d] <= T + 1e-6) {
          k = FAN_MID + d;
          break;
        }
      }
    }
    let a = FAN[k];
    if (k !== FAN_MID) {
      const kp = k + (k < FAN_MID ? 1 : -1);
      const tp = s.exit[kp];
      const tk = s.exit[k];
      if (tp > T && tp - tk > 1e-6) a = FAN[kp] + ((FAN[k] - FAN[kp]) * (tp - T)) / (tp - tk);
    }
    const c = Math.cos(a);
    const sn = Math.sin(a);
    return [s.p[0] + (s.dir[0] * c - s.dir[1] * sn) * T, s.p[1] + (s.dir[0] * sn + s.dir[1] * c) * T];
  });
  // 带门道的门（东门）：门道走廊会把转角处的墙点折回门道两侧，这里直接把门区内的墙线换成门道两侧的墙端
  const stubEnds = {};
  gates.forEach((g) => {
    if (!g.from) return;
    const u = unit(g.dir);
    const perp = [-u[1], u[0]];
    const r = corridorRadius(g.stub);
    const aim = [g.from[0] + u[0] * g.reach, g.from[1] + u[1] * g.reach];
    const zoneR = r + 6;
    let ci = 0;
    let cd = Infinity;
    samples.forEach((s, i) => {
      const d = dist(s.p, aim);
      if (d < cd) {
        cd = d;
        ci = i;
      }
    });
    let iN = ci;
    while (iN > 0 && dist(samples[iN - 1].p, aim) < zoneR) iN--;
    let iS = ci;
    while (iS < samples.length - 1 && dist(samples[iS + 1].p, aim) < zoneR) iS++;
    const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
    const sgn = Math.sign(cross(u, [points[iN][0] - aim[0], points[iN][1] - aim[1]])) || 1;
    const near = [aim[0] + perp[0] * r * sgn, aim[1] + perp[1] * r * sgn];
    const far = [aim[0] - perp[0] * r * sgn, aim[1] - perp[1] * r * sgn];
    stubEnds[g.id] = { iNear: iN + 1, iFar: iN + 2, aim, u };
    points.splice(iN + 1, iS - iN - 1, near, far);
  });
  const wallStations = stationsOf(points);
  const wallLength = wallStations.at(-1);

  // 折角（柱位必须落在折角上）：按弧长取前后各 4m 的弦来量转角
  const corners = [];
  const CHORD = 4;
  const turns = points.map((_, i) => {
    if (i < 2 || i > points.length - 3) return 0;
    const a = pointAtStation(points, wallStations, wallStations[i] - CHORD);
    const b = points[i];
    const c = pointAtStation(points, wallStations, wallStations[i] + CHORD);
    const u = [b[0] - a[0], b[1] - a[1]];
    const v = [c[0] - b[0], c[1] - b[1]];
    const cos = (u[0] * v[0] + u[1] * v[1]) / ((Math.hypot(...u) || 1) * (Math.hypot(...v) || 1));
    return (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
  });
  for (let i = 2; i < points.length - 2; i++) {
    if (turns[i] < 22) continue;
    let peak = true;
    for (let j = Math.max(0, i - CHORD); j <= Math.min(points.length - 1, i + CHORD); j++) if (turns[j] > turns[i] || (turns[j] === turns[i] && j < i)) peak = false;
    if (peak) corners.push(wallStations[i]);
  }

  // 校门开口
  const gateList = gates.map((g) => {
    let s0;
    let s1;
    let aim;
    if (g.from) {
      const end = stubEnds[g.id];
      s0 = wallStations[end.iNear];
      s1 = wallStations[end.iFar];
      aim = end.aim;
    } else {
      const { station } = closestStation(points, wallStations, g.anchor);
      s0 = station - g.width / 2;
      s1 = station + g.width / 2;
      aim = pointAtStation(points, wallStations, station);
    }
    const a = pointAtStation(points, wallStations, s0);
    const b = pointAtStation(points, wallStations, s1);
    const tangent = unit([b[0] - a[0], b[1] - a[1]]);
    // 门体自带实墙段占掉的墙线范围
    const solidStart = g.solid?.start || 0, solidEnd = g.solid?.end || 0;
    const sA = s0 - solidStart, sB = s1 + solidEnd;
    return {
      id: g.id,
      name: g.name,
      width: dist(a, b),
      recess: g.recess,
      from: g.from ?? null,
      dir: g.from ? unit(g.dir) : null,
      reach: g.reach ?? null,
      stub: g.stub ?? null,
      solid: { start: solidStart, end: solidEnd },
      sA,
      sB,
      solidFrom: pointAtStation(points, wallStations, sA),
      solidTo: pointAtStation(points, wallStations, sB),
      station: (s0 + s1) / 2,
      s0,
      s1,
      left: a, //  沿墙线行进方向的起点
      right: b,
      center: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
      aim,
      tangent,
      normal: [tangent[1], -tangent[0]], // 朝校外
    };
  });

  const breaks = [0, ...corners, ...gateList.flatMap((g) => [g.sA, g.sB]), wallLength].sort((a, b) => a - b);
  const runs = [];
  for (let i = 0; i < breaks.length - 1; i++) {
    const a = breaks[i];
    const b = breaks[i + 1];
    if (b - a < 0.5) continue;
    if (gateList.some((g) => a >= g.sA - 1e-6 && b <= g.sB + 1e-6)) continue;
    runs.push({ from: a, to: b, points: slicePath(points, wallStations, a, b) });
  }
  return { points, stations: wallStations, length: wallLength, runs, gates: gateList, offsets, samples, region };
}

let cached = null;
// 全工程只算一次（栅格化 + 灌水约一百多毫秒）
export function getWallPath(boundary) {
  cached ??= buildWallPath({ boundary });
  return cached;
}
