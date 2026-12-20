// 道路中心线整理：把量绘折线修成可通车的路网。
//   1. 近乎共线的抖动顶点拉直（直线路段保持笔直）；
//   2. 转角用二次贝塞尔圆弧化（弯道圆润，半径随转角与相邻直段长度自适应）；
//   3. 离相邻道路中线不足 6m 的断头端点吸附到对方中线上（补上漏连的路口）。
// 结果按输入数组缓存，全工程（路面、路缘、绿化避让、步道、斑马线、寻路、小地图）共用同一份整理后的路网。
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const unit = (v) => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };

// 人行步道断面：路缘石外侧再铺 1.5m，面层高出车行道 20cm。
export const SIDEWALK = Object.freeze({ width: 1.5, rise: 0.20 });
export const ROAD_SMOOTH = Object.freeze({ snapLimit: 6, straightDeviation: 0.9, straightTurn: 14, filletStep: 1.2, filletMaxSteps: 18 });
const PROMENADE = 19;

export const isClosedRoad = (points) => points.length > 2 && dist(points[0], points.at(-1)) < 0.05;

// 1. 拉直：顶点相对前后保留点的偏移 < 0.9m 且折角 < 14° 时删掉该点。
function straighten(points) {
  let pts = points.map((p) => [...p]);
  for (let pass = 0; pass < 4; pass++) {
    const out = [pts[0]];
    let changed = false;
    for (let i = 1; i < pts.length - 1; i++) {
      const a = out.at(-1), b = pts[i], c = pts[i + 1];
      const ac = sub(c, a), length = Math.hypot(ac[0], ac[1]) || 1;
      const deviation = Math.abs((b[0] - a[0]) * ac[1] - (b[1] - a[1]) * ac[0]) / length;
      const ab = sub(b, a), bc = sub(c, b);
      const cosine = (ab[0] * bc[0] + ab[1] * bc[1]) / ((Math.hypot(ab[0], ab[1]) * Math.hypot(bc[0], bc[1])) || 1);
      const turn = Math.acos(Math.max(-1, Math.min(1, cosine))) * 180 / Math.PI;
      if (deviation < ROAD_SMOOTH.straightDeviation && turn < ROAD_SMOOTH.straightTurn) { changed = true; continue; }
      out.push(b);
    }
    out.push(pts.at(-1));
    pts = out;
    if (!changed) break;
  }
  return pts;
}

// 2. 圆弧化：每个转角切成二次贝塞尔，切线在两端与直段相切。
function fillet(points, width) {
  const n = points.length;
  if (n < 3) return points.map((p) => [...p]);
  const maxRadius = Math.max(width * 2.6, 10);
  const out = [points[0]];
  for (let i = 1; i < n - 1; i++) {
    const a = points[i - 1], p = points[i], c = points[i + 1];
    const u1 = unit(sub(p, a)), u2 = unit(sub(c, p));
    const turn = Math.acos(Math.max(-1, Math.min(1, u1[0] * u2[0] + u1[1] * u2[1])));
    if (turn < 0.08) { out.push([...p]); continue; }
    const tanHalf = Math.tan(turn / 2);
    const tangent = Math.min(maxRadius * tanHalf, dist(a, p) * 0.46, dist(p, c) * 0.46);
    if (tangent < 0.5) { out.push([...p]); continue; }
    const p0 = [p[0] - u1[0] * tangent, p[1] - u1[1] * tangent];
    const p2 = [p[0] + u2[0] * tangent, p[1] + u2[1] * tangent];
    const steps = Math.max(3, Math.min(ROAD_SMOOTH.filletMaxSteps, Math.ceil(tangent / ROAD_SMOOTH.filletStep)));
    for (let k = 1; k < steps; k++) {
      const s = k / steps, w0 = (1 - s) * (1 - s), w1 = 2 * (1 - s) * s, w2 = s * s;
      out.push([w0 * p0[0] + w1 * p[0] + w2 * p2[0], w0 * p0[1] + w1 * p[1] + w2 * p2[1]]);
    }
    out.push(p2);
  }
  out.push(points[n - 1]);
  return out;
}

// 3. 端点吸附：断头端点投影到最近的另一条道路中线上。
function snapEnds(polylines, skip) {
  const result = polylines.map((pts) => pts.map((p) => [...p]));
  for (let i = 0; i < result.length; i++) {
    if (skip.has(i)) continue;
    const pts = result[i];
    if (pts.length < 2 || isClosedRoad(pts)) continue;
    for (const end of [0, pts.length - 1]) {
      const p = pts[end];
      let best = null;
      for (let j = 0; j < result.length; j++) {
        if (j === i || skip.has(j) || result[j].length < 2) continue;
        const q = result[j], closed = isClosedRoad(q), count = closed ? q.length - 1 : q.length - 1;
        for (let k = 0; k < count; k++) {
          const a = q[k], b = q[(k + 1) % q.length];
          const dx = b[0] - a[0], dz = b[1] - a[1], len2 = dx * dx + dz * dz;
          if (len2 < 1e-9) continue;
          const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / len2));
          const x = a[0] + dx * t, z = a[1] + dz * t, d = Math.hypot(p[0] - x, p[1] - z);
          if (!best || d < best.d) best = { d, point: [x, z] };
        }
      }
      if (best && best.d > 0.04 && best.d <= ROAD_SMOOTH.snapLimit) pts[end] = best.point;
    }
  }
  return result;
}

const cache = new WeakMap();
// 返回整理后的道路数组（不修改入参）。第 19 号环湖步道保持原样。
export function prepareRoads(roads) {
  if (cache.has(roads)) return cache.get(roads);
  const skip = new Set([PROMENADE]);
  const straightened = roads.map((road, i) => skip.has(i) ? road.points.map((p) => [...p]) : straighten(road.points));
  const filleted = straightened.map((pts, i) => skip.has(i) ? pts : fillet(pts, roads[i].width));
  const snapped = snapEnds(filleted, skip);
  const prepared = roads.map((road, i) => ({ ...road, points: snapped[i], sourcePoints: road.points }));
  cache.set(roads, prepared);
  return prepared;
}