// 校外周边收口：三座校门外市政道路接顺。
// 依据 _ref/context-osm.json 的实测道路中心线（卫星底图纹理里原本只是平涂的一条灰带），
// 在校园周边截取一段、按校门位置补出入道路，用与校内同一套 RoadNetwork 生成真实几何：
// 车行道面 + 路缘石 + 席纹人行道 + 黄色虚线中线 + 路口斑马线。
// 被真实几何替换掉的那段底图平涂道路由 masks 通知 regionalMap 不再绘制，避免重影。
import * as THREE from 'three';
import ctx from '../../_ref/context-osm.json' with { type: 'json' };
import { RoadNetwork } from './RoadNetwork.js';

const ctxRoads = ctx.roads;
const WIDTH = { primary: 14, secondary: 16, tertiary: 12, service: 5, residential: 7 };
export const OUTSKIRT_ROAD_WIDTH = WIDTH;

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function stationsOf(points) {
  const out = [0];
  for (let i = 1; i < points.length; i++) out.push(out[i - 1] + dist(points[i - 1], points[i]));
  return out;
}
function pointAt(points, st, s) {
  const total = st.at(-1);
  const c = Math.max(0, Math.min(total, s));
  let i = 1;
  while (i < points.length - 1 && st[i] < c) i++;
  const a = points[i - 1], b = points[i];
  const span = st[i] - st[i - 1] || 1, t = (c - st[i - 1]) / span;
  return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], dir: [(b[0] - a[0]) / span, (b[1] - a[1]) / span] };
}
// 折线上 [s0, s1] 的一段（两端插值），s1 超出总长时截到端点
export function sliceByStation(points, s0, s1) {
  const st = stationsOf(points);
  const a = Math.max(0, s0), b = Math.min(st.at(-1), s1);
  if (b - a < 0.5) return null;
  const out = [pointAt(points, st, a).p];
  for (let i = 0; i < points.length; i++) if (st[i] > a + 1e-6 && st[i] < b - 1e-6) out.push(points[i]);
  out.push(pointAt(points, st, b).p);
  return out;
}
function closestStation(points, target) {
  const st = stationsOf(points);
  let best = { s: 0, d: Infinity };
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((target[0] - a[0]) * dx + (target[1] - a[1]) * dz) / l2));
    const d = Math.hypot(target[0] - a[0] - dx * t, target[1] - a[1] - dz * t);
    if (d < best.d) best = { s: st[i] + (st[i + 1] - st[i]) * t, d };
  }
  return best;
}
function stationAtX(points, x) {
  const st = stationsOf(points);
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1];
    if (a[0] !== b[0] && (a[0] - x) * (b[0] - x) <= 0) return st[i] + (st[i + 1] - st[i]) * ((x - a[0]) / (b[0] - a[0]));
  }
  return null;
}
// 射线与折线的交点（取最近的正交点）
function rayHit(p, u, points, max = 400) {
  let best = null;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1], s = [b[0] - a[0], b[1] - a[1]];
    const den = u[0] * s[1] - u[1] * s[0];
    if (Math.abs(den) < 1e-9) continue;
    const t = ((a[0] - p[0]) * s[1] - (a[1] - p[1]) * s[0]) / den;
    const v = ((a[0] - p[0]) * u[1] - (a[1] - p[1]) * u[0]) / den;
    if (t > 0 && t < max && v >= -1e-6 && v <= 1 + 1e-6 && (!best || t < best.t)) best = { t, q: [p[0] + u[0] * t, p[1] + u[1] * t] };
  }
  return best;
}
// 道路中心线里程 s 处、向某侧（side=+1 为行进方向左侧）偏移 offset 的点
function edgeAt(points, s, offset, side = 1) {
  const st = stationsOf(points);
  const { p, dir } = pointAt(points, st, s);
  return [p[0] - dir[1] * offset * side, p[1] + dir[0] * offset * side];
}

// 截取某条实测道路在 focus 前后 [before, after] 米的一段；返回道路与底图需要擦掉的里程范围
function clippedCtx(index, focus, before, after, width = WIDTH[ctxRoads[index].kind] ?? 7) {
  const points = ctxRoads[index].points;
  const st = stationsOf(points);
  const s = closestStation(points, focus).s;
  const s0 = Math.max(0, s - before), s1 = Math.min(st.at(-1), s + after);
  return { road: { width, points: sliceByStation(points, s0, s1), sidewalk: true }, mask: { index, s0, s1 } };
}

// 三座校门外的出入道路：从门区铺装外沿（或东门门道外端）接到最近一条市政道路
function gateApproaches(wall) {
  const gate = (id) => wall.gates.find((g) => g.id === id);
  const list = [];
  // 南门：正对莲花大道（context 22/26 是它的两幅平行中线：26 三点、22 是六点的反向折线，按最近顶点配成一对）
  {
    const g = gate('south');
    const a = ctxRoads[26].points;
    const b = ctxRoads[22].points;
    const mid = a.map((p) => {
      const q = b.reduce((best, v) => (dist(p, v) < dist(p, best) ? v : best), b[0]);
      return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    });
    const hit = rayHit(g.center, g.normal, mid);
    if (hit) list.push({ id: 'south-approach', width: 7, points: [[g.center[0] + g.normal[0] * 6.8, g.center[1] + g.normal[1] * 6.8], hit.q], sidewalk: true, door: g, main: { mid, hit } });
  }
  // 东门：从门道外端沿门道方向直行接到东侧市政路
  {
    const g = gate('east');
    const hit = rayHit(g.center, g.normal, ctxRoads[1].points);
    if (hit) list.push({ id: 'east-approach', width: 7, points: [[g.center[0] + g.normal[0] * 12.5, g.center[1] + g.normal[1] * 12.5], hit.q], sidewalk: true, noMarkings: true, door: g, main: { hit } });
  }
  return list;
}

export function buildOutskirtPlan(wall) {
  const roads = [], masks = [], portals = [], extraCrossings = [];
  const add = (road, mask) => {
    const index = roads.length;
    roads.push(road);
    if (mask) masks.push(mask);
    return index;
  };
  const approaches = gateApproaches(wall);
  const southApproach = approaches.find((a) => a.id === 'south-approach');
  const eastApproach = approaches.find((a) => a.id === 'east-approach');

  // 1. 北门：濂溪大道（正门前的城市主干道）
  const north = clippedCtx(0, [61, -538], 215, 215);
  add({ ...north.road, name: 'lianxi-avenue' }, north.mask);
  // 门前广场与濂溪大道之间不设路缘和步道（广场直接与车行道齐平相接）：沿道路南缘整段开口
  {
    const half = north.road.width / 2, pts = north.road.points;
    const xs = [-42, ...pts.map((p) => p[0]).filter((x) => x > -42 && x < 122), 122];
    const edge = xs.map((x) => edgeAt(pts, stationAtX(pts, x), half, 1));
    for (let i = 0; i < edge.length - 1; i++) portals.push([edge[i], edge[i + 1]]);
    // 门前广场东西两端各一条过街斑马线（对应实拍里广场两侧的过街人行横道）
    for (const x of [-22, 128]) {
      const s = stationAtX(pts, x);
      if (s != null) extraCrossings.push({ roadIndex: 0, s });
    }
  }

  // 2. 南门：门外大街（22/26 合为一条 15m 双向路）+ 出入道路
  if (southApproach) {
    const { mid, hit } = southApproach.main;
    const st = stationsOf(mid);
    const s = closestStation(mid, hit.q).s;
    const s0 = Math.max(0, s - 195), s1 = Math.min(st.at(-1), s + 195);
    add({ name: 'south-avenue', width: 15, points: sliceByStation(mid, s0, s1), sidewalk: true });
    // 底图上原来的两幅宽路擦掉（与真实几何等长）
    for (const index of [22, 26]) {
      const sc = closestStation(ctxRoads[index].points, hit.q).s;
      masks.push({ index, s0: sc - 195, s1: sc + 195 });
    }
    add({ name: southApproach.id, width: southApproach.width, points: southApproach.points, sidewalk: true });
  }

  // 3. 西南门：门外即校外街（实测 tertiary，无中线小街），围墙外整条街做出来
  const sw = clippedCtx(8, [65, 285], 180, 180);
  const swIndex = add({ ...sw.road, name: 'southwest-street', noMarkings: true }, sw.mask);
  {
    const g = wall.gates.find((x) => x.id === 'southwest');
    const half = sw.road.width / 2;
    const sc = closestStation(sw.road.points, g.center);
    // 校门一侧的路缘/步道在 11m 门洞范围内断开；门口画一条过街斑马线
    const side = dist(edgeAt(sw.road.points, sc.s, half, 1), g.center) <= dist(edgeAt(sw.road.points, sc.s, half, -1), g.center) ? 1 : -1;
    const e0 = edgeAt(sw.road.points, sc.s - 7.6, half, side), e1 = edgeAt(sw.road.points, sc.s + 7.6, half, side);
    portals.push([e0, e1]);
    extraCrossings.push({ roadIndex: swIndex, s: sc.s });
  }

  // 4. 东门：东侧市政路 + 从门道外端直通过去的出入道路
  if (eastApproach) {
    const east = clippedCtx(1, eastApproach.main.hit.q, 205, 205);
    add({ ...east.road, name: 'east-avenue' }, east.mask);
    add({ name: eastApproach.id, width: eastApproach.width, points: eastApproach.points, sidewalk: true, noMarkings: true });
  }

  // 树木/建筑避让用：每条校外道路（含步道、路缘）的走廊半宽
  const corridors = roads.map((r) => ({ points: r.points, half: r.width / 2 + 3.0 }));
  return { roads, masks, portals, extraCrossings, corridors };
}

export function addOutskirts(scene, wall) {
  const group = new THREE.Group();
  group.name = 'outskirts';
  scene.add(group);
  const plan = buildOutskirtPlan(wall);
  const network = new RoadNetwork(group, plan.roads, { extraCrossings: plan.extraCrossings });
  network.addEdges(plan.portals);
  return { group, ...plan, network };
}