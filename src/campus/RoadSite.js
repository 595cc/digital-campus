// 共用的道路平面：保留量绘中心线、宽度，消除路口重复面，并供入口查询真实路缘。
const EPS = 1e-7;
const SNAP = 1e6;
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
export const roadMix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const key = p => p.map(v => Math.round(v * SNAP)).join(',');
const snap = p => p.map(v => Math.round(v * SNAP) / SNAP);
export const ringArea = ring => ring.reduce((sum, p, i) => sum + cross(p, ring[(i + 1) % ring.length]), 0) / 2;
export function roadContains(p, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

export function roadFootprint(road) {
  const points = road.points.filter((p, i, a) => i === 0 || distance(p, a[i - 1]) > EPS).map(p => [...p]);
  const closed = points.length > 2 && distance(points[0], points.at(-1)) < EPS;
  if (closed) points.pop();
  if (points.length < 2 || !(road.width > 0)) return { points, closed, offsets: [], sections: [], boundary: [] };
  const half = road.width / 2;
  const offsets = points.map((p, i) => {
    const prev = i > 0 || closed ? points[(i - 1 + points.length) % points.length] : null;
    const next = i < points.length - 1 || closed ? points[(i + 1) % points.length] : null;
    const normal = (a, b) => { const d = sub(b, a), l = Math.hypot(...d); return [-d[1] / l, d[0] / l]; };
    const n0 = prev ? normal(prev, p) : normal(p, next);
    const n1 = next ? normal(p, next) : n0;
    const denominator = Math.max(0.2, 1 + n0[0] * n1[0] + n0[1] * n1[1]);
    let nx = (n0[0] + n1[0]) / denominator, nz = (n0[1] + n1[1]) / denominator;
    const length = Math.hypot(nx, nz);
    if (length < EPS) [nx, nz] = n1;
    if (length > 2.2) { nx *= 2.2 / length; nz *= 2.2 / length; }
    return { left: [p[0] + nx * half, p[1] + nz * half], right: [p[0] - nx * half, p[1] - nz * half] };
  });
  const count = closed ? points.length : points.length - 1;
  const sections = Array.from({ length: count }, (_, i) => {
    const j = (i + 1) % points.length;
    const ring = [offsets[i].left, offsets[i].right, offsets[j].right, offsets[j].left];
    return ringArea(ring) > 0 ? ring : ring.reverse();
  });
  const boundary = [];
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % points.length;
    boundary.push([offsets[i].left, offsets[j].left], [offsets[i].right, offsets[j].right]);
  }
  if (!closed) boundary.push([offsets[0].left, offsets[0].right], [offsets.at(-1).left, offsets.at(-1).right]);
  return { points, closed, offsets, sections, boundary };
}

// 两线段的交点参数；共线时也切开重合区，避免重复路缘和拓扑断头。
function splitParameters(a, b, c, d) {
  const r = sub(b, a), s = sub(d, c), delta = sub(c, a), denominator = cross(r, s);
  if (Math.abs(denominator) > EPS) {
    const t = cross(delta, s) / denominator, u = cross(delta, r) / denominator;
    return t >= -EPS && t <= 1 + EPS && u >= -EPS && u <= 1 + EPS ? [Math.max(0, Math.min(1, t))] : [];
  }
  if (Math.abs(cross(delta, r)) > EPS) return [];
  const length2 = r[0] ** 2 + r[1] ** 2;
  if (length2 < EPS * EPS) return [];
  return [c, d].map(p => ((p[0] - a[0]) * r[0] + (p[1] - a[1]) * r[1]) / length2).filter(t => t >= -EPS && t <= 1 + EPS).map(t => Math.max(0, Math.min(1, t)));
}

export function unionRoadSections(sections, { contains = null } = {}) {
  const polygons = sections.map(section => ({ ring: section.ring || section, roadIndex: section.roadIndex,
    bounds: (section.ring || section).reduce((b, p) => [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])], [Infinity, Infinity, -Infinity, -Infinity]) }));
  const edges = polygons.flatMap(p => p.ring.map((a, i) => ({ a, b: p.ring[(i + 1) % p.ring.length], roadIndex: p.roadIndex, cuts: [0, 1] })));
  for (let i = 0; i < edges.length; i++) for (let j = i + 1; j < edges.length; j++) {
    const a = edges[i], b = edges[j];
    if (Math.max(a.a[0], a.b[0]) < Math.min(b.a[0], b.b[0]) - EPS || Math.min(a.a[0], a.b[0]) > Math.max(b.a[0], b.b[0]) + EPS ||
        Math.max(a.a[1], a.b[1]) < Math.min(b.a[1], b.b[1]) - EPS || Math.min(a.a[1], a.b[1]) > Math.max(b.a[1], b.b[1]) + EPS) continue;
    a.cuts.push(...splitParameters(a.a, a.b, b.a, b.b));
    b.cuts.push(...splitParameters(b.a, b.b, a.a, a.b));
  }
  const inside = contains || (p => polygons.some(({ ring, bounds: b }) => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3] && roadContains(p, ring)));
  const boundary = new Map();
  for (const edge of edges) {
    const cuts = edge.cuts.sort((a, b) => a - b).filter((t, i, all) => !i || t - all[i - 1] > 1e-10);
    for (let i = 1; i < cuts.length; i++) {
      let a = snap(roadMix(edge.a, edge.b, cuts[i - 1])), b = snap(roadMix(edge.a, edge.b, cuts[i]));
      const length = distance(a, b);
      if (length < 2 / SNAP) continue;
      const p = roadMix(a, b, 0.5), n = [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
      const probe = Math.min(0.0001, length / 10);
      const left = inside([p[0] + n[0] * probe, p[1] + n[1] * probe]), right = inside([p[0] - n[0] * probe, p[1] - n[1] * probe]);
      if (left === right) continue;
      if (!left) [a, b] = [b, a];
      boundary.set(key(a) + '/' + key(b), { a, b, roadIndex: edge.roadIndex });
    }
  }
  const remaining = new Set(boundary.values()), starts = new Map();
  for (const e of remaining) { const k = key(e.a); if (!starts.has(k)) starts.set(k, []); starts.get(k).push(e); }
  const rings = [];
  while (remaining.size) {
    const first = remaining.values().next().value, ring = [], origin = key(first.a);
    let edge = first;
    for (let guard = 0; guard <= boundary.size; guard++) {
      if (!remaining.delete(edge)) throw new Error('道路边界重复遍历');
      ring.push(edge.a);
      if (key(edge.b) === origin) break;
      const candidates = (starts.get(key(edge.b)) || []).filter(e => remaining.has(e));
      if (!candidates.length) throw new Error('道路边界未闭合: ' + key(edge.b));
      if (candidates.length === 1) edge = candidates[0];
      else {
        const incoming = Math.atan2(edge.b[1] - edge.a[1], edge.b[0] - edge.a[0]);
        const turn = e => (incoming - Math.atan2(e.b[1] - e.a[1], e.b[0] - e.a[0]) + Math.PI * 3) % (Math.PI * 2);
        edge = candidates.sort((a, b) => turn(a) - turn(b))[0];
      }
    }
    if (ring.length >= 3 && Math.abs(ringArea(ring)) > 1e-5) rings.push(ring);
  }
  const parts = rings.filter(r => ringArea(r) > 0).map(outer => ({ outer, holes: [] }));
  for (const hole of rings.filter(r => ringArea(r) < 0)) {
    const parent = parts.filter(p => roadContains(hole[0], p.outer)).sort((a, b) => Math.abs(ringArea(a.outer)) - Math.abs(ringArea(b.outer)))[0];
    if (!parent) throw new Error('道路内环没有外轮廓');
    parent.holes.push(hole);
  }
  return { parts, rings, boundary: [...boundary.values()], sections };
}

export function createRoadLayout(roads, { exclude = [] } = {}) {
  const footprints = roads.map(roadFootprint), sections = [];
  for (const [roadIndex, footprint] of footprints.entries()) {
    if (exclude.includes(roadIndex)) continue;
    sections.push(...footprint.sections.map(ring => ({ ring, roadIndex })));
  }
  // 相接的独立道路在公共端点补圆角，避免两片平头留下外侧缺角。
  const ends = footprints.flatMap((f, roadIndex) => exclude.includes(roadIndex) || f.closed || f.points.length < 2 ? [] : [f.points[0], f.points.at(-1)].map(p => ({ p, roadIndex })));
  const joined = new Set();
  for (let i = 0; i < ends.length; i++) for (let j = i + 1; j < ends.length; j++) {
    const a = ends[i], b = ends[j];
    if (a.roadIndex === b.roadIndex || distance(a.p, b.p) > 0.01 || joined.has(key(a.p))) continue;
    joined.add(key(a.p));
    const radius = Math.min(roads[a.roadIndex].width, roads[b.roadIndex].width) / 2;
    sections.push({ roadIndex: a.roadIndex, ring: Array.from({ length: 24 }, (_, k) => { const t = k * Math.PI / 12; return [a.p[0] + Math.cos(t) * radius, a.p[1] + Math.sin(t) * radius]; }) });
  }
  return { ...unionRoadSections(sections), footprints };
}

const footprintCache = new WeakMap();
export function roadBoundaryHit(origin, direction, road) {
  let footprint = footprintCache.get(road);
  if (!footprint) { footprint = roadFootprint(road); footprintCache.set(road, footprint); }
  const candidates = [];
  for (const [a, b] of footprint.boundary) {
    const s = sub(b, a), denominator = cross(direction, s);
    if (Math.abs(denominator) < EPS) continue;
    const d = sub(a, origin), t = cross(d, s) / denominator, u = cross(d, direction) / denominator;
    if (t >= 0 && u >= -EPS && u <= 1 + EPS) candidates.push({ distance: t, point: [origin[0] + direction[0] * t, origin[1] + direction[1] * t] });
  }
  return candidates.sort((a, b) => a.distance - b.distance)[0] || null;
}

// 在前广场、田径场入口和下湖台阶的接路口断开路缘；入口位置切到真实线段交点。
export function openRoadBoundary(boundary, portals, margin = 0.18) {
  const openings = portals.filter(p => p?.length === 2 && distance(...p) > EPS).map(([a, b]) => {
    const length = distance(a, b), u = [(b[0] - a[0]) / length, (b[1] - a[1]) / length], n = [-u[1], u[0]];
    const point = (t, s) => [a[0] + u[0] * t + n[0] * s, a[1] + u[1] * t + n[1] * s];
    return [point(-margin, -0.55), point(length + margin, -0.55), point(length + margin, 0.55), point(-margin, 0.55)];
  });
  return boundary.flatMap(edge => {
    const cuts = [0, 1];
    for (const ring of openings) for (let i = 0; i < ring.length; i++) cuts.push(...splitParameters(edge.a, edge.b, ring[i], ring[(i + 1) % ring.length]));
    const sorted = [...new Set(cuts)].sort((a, b) => a - b), pieces = [];
    for (let i = 1; i < sorted.length; i++) {
      const a = roadMix(edge.a, edge.b, sorted[i - 1]), b = roadMix(edge.a, edge.b, sorted[i]);
      if (distance(a, b) > EPS && !openings.some(r => roadContains(roadMix(a, b, 0.5), r))) pieces.push({ ...edge, a, b });
    }
    return pieces;
  });
}


