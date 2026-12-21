// 道路两侧绿化种植方案：行道树（分路段树种 + 间距）与路缘绿篱/灌木带的位置计算。
// 依赖 RoadNetwork 整理后的道路中线、Greenery 的用地约束（建筑/广场/球场/水体/边界）与草坪多边形；
// 这里只负责「定位置」，返回的坐标随后交给 Greenery（行道树）与灌木层渲染。
import { treeClearance, pointOnGreen } from './GreenSite.js';
import { SIDEWALK } from './RoadPrep.js';

const CURB = 0.18;          // 路缘石宽（与 RoadNetwork.ROAD_EDGE.width 一致）
const TREE_GAP = 0.9;       // 行道树树干线：步道外沿再向外 0.9m

// 树种表：name 树种名；form 树形（broadleaf 圆冠阔叶 / conifer 雪松锥形）；size 树高基准（与现有树同尺度，7≈成熟行道树）；spacing 株距。
export const SPECIES = Object.freeze({
  camphor:   { name: '香樟',     form: 'broadleaf', size: 8.6, spacing: 14.2, note: '常绿大乔木，校园主环道骨干树种' },
  plane:     { name: '法国梧桐', form: 'broadleaf', size: 9.4, spacing: 14.8, note: '落叶大乔木，文化与礼仪轴线大道' },
  ginkgo:    { name: '银杏',     form: 'broadleaf', size: 7.6, spacing: 12.6, note: '落叶乔木，秋色叶大道' },
  osmanthus: { name: '桂花',     form: 'broadleaf', size: 6.4, spacing: 11.5, note: '常绿小乔木，支路与生活区林荫道' },
  cedar:     { name: '雪松',     form: 'conifer',  size: 8.6, spacing: 12.0, note: '常绿针叶，主楼前对植/列植' },
});

// 保留双侧行道树的主干道：0 法桐大道、1 香樟主环、2 香樟外环、8 法桐路、12 宿舍银杏路；
// 其余道路只种单侧（自动选可种株数多的一侧），避免全校道路两侧排满树把天空封死。
export const TWO_SIDED_ROADS = new Set([0, 1, 2, 8, 12]);

// 逐路段树种（道路编号按 landscape-v2.json roads；19 号环湖步道沿用既有环湖树，不列）。
export const ROAD_SPECIES = Object.freeze({
  0: 'plane', 1: 'camphor', 2: 'camphor', 3: 'camphor', 4: 'ginkgo', 5: 'osmanthus',
  6: 'cedar', 7: 'camphor', 8: 'plane', 9: 'camphor', 10: 'osmanthus', 11: 'camphor',
  12: 'ginkgo', 13: 'plane', 14: 'camphor', 15: 'osmanthus', 16: 'osmanthus', 17: 'osmanthus', 20: 'osmanthus',
});

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function stations(points) {
  const out = [0];
  for (let i = 1; i < points.length; i++) out.push(out[i - 1] + dist(points[i - 1], points[i]));
  return out;
}
function pointAt(points, st, s) {
  const total = st.at(-1), clamped = Math.max(0, Math.min(total, s));
  let i = 1;
  while (i < points.length - 1 && st[i] < clamped) i++;
  const a = points[i - 1], b = points[i], span = st[i] - st[i - 1] || 1, t = (clamped - st[i - 1]) / span;
  return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], dir: [(b[0] - a[0]) / span, (b[1] - a[1]) / span] };
}
function closest(p, points) {
  let best = { d: Infinity, dir: [1, 0] };
  for (let k = 0; k < points.length - 1; k++) {
    const a = points[k], b = points[k + 1];
    const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2));
    const x = a[0] + dx * t, z = a[1] + dz * t, d = Math.hypot(p[0] - x, p[1] - z);
    if (d < best.d) best = { d, dir: [dx / Math.sqrt(l2), dz / Math.sqrt(l2)] };
  }
  return best;
}
function pointToSegment(p, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2));
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t);
}
const hash2 = (x, z) => { const v = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return v - Math.floor(v); };

// 楼前主入口轴线留空（行道树避让）：笃行楼湖侧正门—台阶—镜湖广场视线通廊。
export const ENTRANCE_CLEARINGS = Object.freeze([
  { x: 8.6, z: -360, r: 12.5, note: '笃行楼正门入口广场' },
]);

// 计算整条路侧绿化位置。返回 {streetTrees:[{road,side,x,z,size,species}], shrubs:[{road,x,z,r}], stats}。
export function planRoadside({ roads, constraints, lawnLayout, existing = [], portals = [] }) {
  const openings = portals.filter(s => s?.length === 2 && dist(s[0], s[1]) > 0.01);
  const farFromOpening = (p, r) => openings.every(([a, b]) => pointToSegment(p, a, b) > r);
  const streetTrees = [], placed = [];
  const clearOfTrees = (p, rExisting, rPlaced) => existing.every(t => Math.hypot(t[0] - p[0], t[1] - p[1]) > rExisting) && placed.every(t => Math.hypot(t.x - p[0], t.z - p[1]) > rPlaced);
  const roadCorridor = (p, self, extra) => {
    for (let j = 0; j < roads.length; j++) {
      if (j === self) continue;
      const w = roads[j].width;
      const reach = w / 2 + (w >= 6 ? CURB + SIDEWALK.width : 0) + extra;
      if (closest(p, roads[j].points).d < reach) return true;
    }
    return false;
  };

  const perRoad = {};
  for (const [roadIndex, road] of roads.entries()) {
    const key = ROAD_SPECIES[roadIndex];
    if (!key || road.width < 6) continue;
    const sp = SPECIES[key], pts = road.points, st = stations(pts), total = st.at(-1);
    const lateral = road.width / 2 + CURB + SIDEWALK.width + TREE_GAP;
    const twoSided = TWO_SIDED_ROADS.has(roadIndex);
    const minGap = sp.spacing * 0.72;           // 相邻行道树最小间距（同侧/跨侧/与已定树）
    const count = { L: 0, R: 0 };
    const sideCandidates = {};
    for (const side of [1, -1]) {
      const candidates = [];
      // 双侧道路两侧错半株距；起止各让 3m 避开路口端头。
      const start = 3 + (twoSided && side < 0 ? sp.spacing * 0.5 : 0);
      for (let s = start; s <= total - 3; s += sp.spacing) {
        const { p, dir } = pointAt(pts, st, s);
        const nx = -dir[1] * side, nz = dir[0] * side;
        const pos = [p[0] + nx * lateral, p[1] + nz * lateral];
        if (treeClearance(pos, sp.size, constraints) < 0) continue;      // 建筑/广场/球场/水体/边界/其他道路车行道
        if (!clearOfTrees(pos, 5.2, minGap)) continue;                    // 避开既有树与已定新树（保持通透间距）
        if (!farFromOpening(pos, 5.0)) continue;                          // 避开楼前广场口与斑马线口
        if (roadCorridor(pos, roadIndex, 1.0)) continue;                  // 不落到别的道路或步道上
        if (ENTRANCE_CLEARINGS.some(c => Math.hypot(pos[0] - c.x, pos[1] - c.z) < c.r)) continue; // 楼前主入口轴线留空
        candidates.push({ x: pos[0], z: pos[1], side: side > 0 ? 'L' : 'R' });
      }
      if (twoSided) {
        for (const c of candidates) {
          placed.push({ x: c.x, z: c.z });
          streetTrees.push({ road: roadIndex, side: c.side, x: +c.x.toFixed(2), z: +c.z.toFixed(2), size: +sp.size.toFixed(1), species: key });
          count[c.side]++;
        }
      } else {
        sideCandidates[side] = candidates;
      }
    }
    if (!twoSided) {
      // 单侧道路：自动保留可种株数多的一侧（并列取 L）。
      const pick = (sideCandidates[-1]?.length || 0) > (sideCandidates[1]?.length || 0) ? -1 : 1;
      for (const c of sideCandidates[pick] || []) {
        placed.push({ x: c.x, z: c.z });
        streetTrees.push({ road: roadIndex, side: c.side, x: +c.x.toFixed(2), z: +c.z.toFixed(2), size: +sp.size.toFixed(1), species: key });
        count[c.side]++;
      }
    }
    perRoad[roadIndex] = { species: key, ...count };
  }

  // 灌木绿篱：沿临主路的草坪边线内侧 0.85m 带状布点，遇树干/开口/另一条道路让开。
  const shrubs = [];
  if (lawnLayout?.prepared) {
    const nearTree = p => existing.some(t => Math.hypot(t[0] - p[0], t[1] - p[1]) < 2.1) || placed.some(t => Math.hypot(t.x - p[0], t.z - p[1]) < 2.1);
    for (const part of lawnLayout.prepared) {
      for (const ring of [part.outer, ...(part.holes || [])]) {
        for (let k = 0; k < ring.length; k++) {
          const a = ring[k], b = ring[(k + 1) % ring.length], len = dist(a, b);
          if (len < 0.8) continue;
          const steps = Math.max(1, Math.round(len / 1.3));
          for (let q = 0; q < steps; q++) {
            const t = (q + 0.5) / steps, p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
            let best = null;
            for (let i = 0; i < roads.length; i++) {
              const w = roads[i].width;
              if (w < 6) continue;
              const c = closest(p, roads[i].points);
              const inner = w / 2 + CURB + SIDEWALK.width;
              if (c.d >= inner + 0.35 && c.d <= inner + 3.6 && (!best || c.d < best.d)) best = { ...c, i, inner };
            }
            if (!best) continue;
            const nx = -best.dir[1], nz = best.dir[0];
            let inside = null;
            for (const sg of [1, -1]) {
              const c = [p[0] + nx * sg * 0.85, p[1] + nz * sg * 0.85];
              if (pointOnGreen(c, lawnLayout)) { inside = c; break; }
            }
            if (!inside) continue;
            if (treeClearance(inside, 3, constraints) < 0) continue;
            if (nearTree(inside) || !farFromOpening(inside, 1.8) || roadCorridor(inside, best.i, 0.5)) continue;
            const h = hash2(inside[0], inside[1]);
            if (h < 0.08) continue;                                       // 留出少量豁口，不连成死板的一整条
            shrubs.push({ road: best.i, x: +inside[0].toFixed(2), z: +inside[1].toFixed(2), r: +(0.5 + h * 0.28).toFixed(2) });
          }
        }
      }
    }
  }

  const total = streetTrees.reduce((m, t) => m + t.size, 0);
  return { streetTrees, shrubs, perRoad, stats: { trees: streetTrees.length, shrubs: shrubs.length, avgSize: streetTrees.length ? +(total / streetTrees.length).toFixed(2) : 0 } };
}