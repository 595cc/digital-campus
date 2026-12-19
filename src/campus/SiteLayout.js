import { roadBoundaryHit } from './RoadSite.js';

// 场地共用的平面几何。供景观生成、模型和校验同时使用，坐标均为世界 x/z。
export function pointInPolygon([x, z], polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

export function stadiumBoundary(width, depth, segments = 48) {
  const radius = width / 2;
  const straight = Math.max(depth / 2 - radius, 0);
  const points = [];
  for (let i = 0; i <= segments; i++) {
    const a = Math.PI * i / segments;
    points.push([radius * Math.cos(a), -straight - radius * Math.sin(a)]);
  }
  for (let i = 0; i <= segments; i++) {
    const a = Math.PI + Math.PI * i / segments;
    points.push([radius * Math.cos(a), straight - radius * Math.sin(a)]);
  }
  return points;
}

export function stadiumPolygon(track, padding = 0) {
  const a = -(track.rotation || 0) * Math.PI / 180;
  const c = Math.cos(a), s = Math.sin(a);
  return stadiumBoundary(track.width + padding * 2, track.depth + padding * 2).map(([x, z]) => [
    track.x + x * c + z * s, track.z - x * s + z * c,
  ]);
}

function edgeFrame(a, b, center) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const tangent = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  const origin = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  let outward = [-tangent[1], tangent[0]];
  if (outward[0] * (origin[0] - center[0]) + outward[1] * (origin[1] - center[1]) < 0) outward = outward.map(v => -v);
  return { origin, tangent, outward, length };
}

// The three courts on U15 are voids above the ground-floor podium.
// Bounds are in the local frame used by Wenyuan and the field inspector.
export function wenyuanFrame(building) {
  const angle=.1485, c=Math.cos(angle), s=Math.sin(angle);
  const center=[building.x-.20,building.z-.79];
  const toWorld=([u,v])=>[center[0]+u*c+v*s,center[1]-u*s+v*c];
  const holes=[[-69,-29],[-25,25],[29,69]].map(([l,r])=>
    [[l,-14.2],[l,14.2],[r,14.2],[r,-14.2]].map(toWorld));
  return {angle,center,holes,toWorld};
}

export function entranceLayout(building) {
  if (building.id === 'U15') {
    // 与 Wenyuan 的既有局部坐标系、南侧中庭一致。
    const {angle,toWorld} = wenyuanFrame(building), c = Math.cos(angle), s = Math.sin(angle);
    return { id: building.id, origin: toWorld([0,23]), tangent: [c, -s], outward: [s, c],
      stepEnd: 7.25, width: 38, courtWidth: 40, courtDepth: 10, pathWidth: 6, roadIndex: 2 };
  }
  if (building.id === 'U16') {
    const pts = building.polygon.slice(0, -1);
    const center = pts.reduce((sum, p) => [sum[0] + p[0] / pts.length, sum[1] + p[1] / pts.length], [0, 0]);
    const edge = pts.map((a, i) => edgeFrame(a, pts[(i + 1) % pts.length], center))
      .filter(e => e.length > 30).sort((a, b) => a.origin[1] - b.origin[1])[0];
    return { ...edge, id: building.id, stepEnd: 6.1, width: 16.8, courtWidth: 24, courtDepth: 10, pathWidth: 5, roadIndex: 2 };
  }
  if (building.id === 'U01') {
    // 卫星轮廓的凹弧中段（顶点 5→6）临湖；短边上的旧宽台阶会跨过道路。
    const edge = edgeFrame(building.polygon[5], building.polygon[6], [building.x, building.z]);
    return { ...edge, id: building.id, stepEnd: 8.4, width: 26, courtWidth: 30, courtDepth: 8, pathWidth: 6, roadIndex: 1 };
  }
  return null;
}

export function entrancePoint(entry, across = 0, outward = 0) {
  return [entry.origin[0] + across * entry.tangent[0] + outward * entry.outward[0],
    entry.origin[1] + across * entry.tangent[1] + outward * entry.outward[1]];
}

// 与道路模型共用转角斜接和端帽轮廓，入口统一查询实际路缘。
export function roadEdgeHit(origin, direction, road) {
  return roadBoundaryHit(origin, direction, road);
}

export function forecourtLayout(entry, roads) {
  const start = entrancePoint(entry, 0, entry.stepEnd - 0.04);
  const road = roads[entry.roadIndex];
  const contact = roadEdgeHit(start, entry.outward, road);
  if (!contact || contact.distance > 90) throw new Error('入口没有朝向目标道路: ' + entry.id);
  const depth = Math.min(entry.courtDepth, contact.distance);
  const point = (u, v) => [start[0] + u * entry.tangent[0] + v * entry.outward[0], start[1] + u * entry.tangent[1] + v * entry.outward[1]];
  const half = entry.courtWidth / 2;
  const nearLeft = point(-half, 0), nearRight = point(half, 0);
  const touchesRoad = contact.distance <= entry.courtDepth + 0.01;
  const far = (u) => {
    const from = point(u, 0), hit = roadEdgeHit(from, entry.outward, road);
    if (touchesRoad && !hit) throw new Error('入口边缘没有接到道路: ' + entry.id);
    return touchesRoad ? hit.point : point(u, depth);
  };
  const court = [nearLeft, nearRight, far(half), far(-half)];
  const polygons = [court];
  let connection = [court[3], court[2]];
  if (!touchesRoad) {
    const pathHalf = entry.pathWidth / 2;
    const left = point(-pathHalf, depth - 0.04), right = point(pathHalf, depth - 0.04);
    const leftHit = roadEdgeHit(left, entry.outward, road), rightHit = roadEdgeHit(right, entry.outward, road);
    if (!leftHit || !rightHit) throw new Error('入口步道没有接到道路: ' + entry.id);
    polygons.push([left, right, rightHit.point, leftHit.point]);
    connection = [leftHit.point, rightHit.point];
  }
  return { id: entry.id, entry, start, depth, polygons, connection };
}
