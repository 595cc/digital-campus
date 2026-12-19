import * as THREE from 'three';
import { pointInPolygon, stadiumPolygon } from './SiteLayout.js';

// 用户确认：南侧道路比水面高 3—4m，向北逐渐平接田径场。水面保持水平。
export const MING_LAKE = Object.freeze({ id: 'stadium-pond', drop: 3.5, walkAboveWater: 0.38,
  reference: [152.46, 94.12], northReference: [141, 4], roadLift: 0.22, walkInner: 0.7, walkOuter: 3.3, rim: 14.5, promenadeRoad: 19 });

export function nearestRoad(point, roads) {
  let best = { distance: Infinity };
  for (const road of roads) for (let i = 1; i < road.points.length; i++) {
    const a = road.points[i - 1], b = road.points[i];
    const dx = b[0] - a[0], dz = b[1] - a[1], length2 = dx * dx + dz * dz;
    if (!length2) continue;
    const t = Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dz) / length2));
    const center = [a[0] + t * dx, a[1] + t * dz];
    const distance = Math.hypot(point[0] - center[0], point[1] - center[1]);
    if (distance - road.width / 2 < best.distance) {
      const direction = distance ? [(point[0] - center[0]) / distance, (point[1] - center[1]) / distance] : [-dz / Math.sqrt(length2), dx / Math.sqrt(length2)];
      best = { distance: distance - road.width / 2, point: [center[0] + direction[0] * road.width / 2, center[1] + direction[1] * road.width / 2] };
    }
  }
  return best;
}

function smoothRing(points) {
  return points.flatMap((a, i) => {
    const b = points[(i + 1) % points.length];
    return [[a[0] * 0.8 + b[0] * 0.2, a[1] * 0.8 + b[1] * 0.2], [a[0] * 0.2 + b[0] * 0.8, a[1] * 0.2 + b[1] * 0.8]];
  });
}

export function createLakeLayout(pond, roads, tracks, boundary) {
  if (!pond?.polygon) return null;
  const shore = smoothRing(pond.polygon);
  const majorRoads = roads.filter((road, i) => i !== MING_LAKE.promenadeRoad);
  const trackPolygons = tracks.map(track => stadiumPolygon(track, 4.2));
  const center = shore.reduce((s, p) => [s[0] + p[0] / shore.length, s[1] + p[1] / shore.length], [0, 0]);
  const inner = [], outer = [], rim = [];
  for (let i = 0; i < shore.length; i++) {
    const previous = shore[(i - 1 + shore.length) % shore.length], point = shore[i], next = shore[(i + 1) % shore.length];
    const dx = next[0] - previous[0], dz = next[1] - previous[1], length = Math.hypot(dx, dz);
    let nx = -dz / length, nz = dx / length;
    if (nx * (point[0] - center[0]) + nz * (point[1] - center[1]) < 0) { nx = -nx; nz = -nz; }
    const at = d => [point[0] + nx * d, point[1] + nz * d];
    const clear = p => (!boundary || pointInPolygon(p, boundary)) && nearestRoad(p, majorRoads).distance > 0.5 && !trackPolygons.some(poly => pointInPolygon(p, poly));
    let available = 0;
    for (let d = 0.25; d <= MING_LAKE.rim; d += 0.25) { if (!clear(at(d))) break; available = d; }
    if (available < 2.5) throw new Error('明湖岸带宽度不足，需复核湖岸与道路: ' + i);
    const walkOuter = Math.min(MING_LAKE.walkOuter, available - 1.0);
    inner.push(at(Math.min(MING_LAKE.walkInner, walkOuter * 0.3)));
    outer.push(at(walkOuter)); rim.push(at(available));
  }
  const bounds = { minX: Math.min(...rim.map(p => p[0])), maxX: Math.max(...rim.map(p => p[0])), minZ: Math.min(...rim.map(p => p[1])), maxZ: Math.max(...rim.map(p => p[1])) };
  const stairs = [[139, 69], [207, 53]].map((target, index) => {
    let vertex = 0;
    for (let i = 1; i < shore.length; i++) if (Math.hypot(shore[i][0] - target[0], shore[i][1] - target[1]) < Math.hypot(shore[vertex][0] - target[0], shore[vertex][1] - target[1])) vertex = i;
    const foot = inner[vertex].map((v, i) => (v + outer[vertex][i]) / 2);
    return { foot, head: nearestRoad(rim[vertex], majorRoads).point, width: index ? 2.8 : 3.4, risers: 18 };
  });
  return { ...MING_LAKE, shore, inner, outer, rim, center, bounds, majorRoads, stairs, triangles: [] };
}

export function setLakeDatum(lake, baseHeightAt) {
  if (!lake) return;
  // 北侧环湖步道与田径场外侧道路齐平，以此确定水平水面。
  lake.waterY = baseHeightAt(...lake.northReference) + lake.roadLift - lake.walkAboveWater;
  lake.walkY = lake.waterY + lake.walkAboveWater;
  lake.bedY = lake.waterY - 0.8;
  const rings = [lake.shore, lake.inner, lake.outer, lake.rim];
  const levels = [(x,z) => lake.bedY, (x,z) => lake.walkY - 0.19, (x,z) => lake.walkY - 0.19, baseHeightAt];
  lake.triangles = [];
  for (let r = 0; r < rings.length - 1; r++) for (let i = 0; i < lake.shore.length; i++) {
    const j = (i + 1) % lake.shore.length;
    const at = (ring, k) => [...rings[ring][k], levels[ring](...rings[ring][k])];
    lake.triangles.push([at(r,i), at(r+1,i), at(r+1,j)], [at(r,i), at(r+1,j), at(r,j)]);
  }
  for (const stair of lake.stairs) {
    stair.topY = baseHeightAt(...stair.head) + lake.roadLift;
    stair.risers = Math.max(1, Math.ceil((stair.topY - lake.walkY) / 0.175));
    stair.rise = (stair.topY - lake.walkY) / stair.risers;
    stair.length = Math.hypot(stair.head[0] - stair.foot[0], stair.head[1] - stair.foot[1]);
  }
}

function triangleHeight(x, z, [a,b,c]) {
  const den = (b[1]-c[1])*(a[0]-c[0]) + (c[0]-b[0])*(a[1]-c[1]);
  if (Math.abs(den) < 1e-9) return null;
  const u = ((b[1]-c[1])*(x-c[0])+(c[0]-b[0])*(z-c[1]))/den;
  const v = ((c[1]-a[1])*(x-c[0])+(a[0]-c[0])*(z-c[1]))/den;
  return u >= -1e-6 && v >= -1e-6 && u+v <= 1+1e-6 ? a[2]*u+b[2]*v+c[2]*(1-u-v) : null;
}

export function lakeGroundHeight(lake, x, z, fallback) {
  if (!lake) return fallback;
  const b = lake.bounds;
  if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) return fallback;
  if (pointInPolygon([x,z], lake.shore)) return lake.bedY;
  if (!pointInPolygon([x,z], lake.rim)) return fallback;
  let height = fallback;
  for (const triangle of lake.triangles) { const y = triangleHeight(x,z,triangle); if (y !== null) { height = y; break; } }
  // 台阶下方留结构厚度，原草坡不能穿过踏面。
  for (const stair of lake.stairs) {
    const dx = (stair.head[0]-stair.foot[0])/stair.length, dz = (stair.head[1]-stair.foot[1])/stair.length;
    const along = (x-stair.foot[0])*dx + (z-stair.foot[1])*dz;
    const across = -(x-stair.foot[0])*dz + (z-stair.foot[1])*dx;
    if (along >= 0 && along < stair.length && Math.abs(across) < stair.width/2 + 0.08) {
      const level = Math.min(stair.risers, Math.floor(along / stair.length * stair.risers) + 1);
      height = Math.min(height, lake.walkY + level * stair.rise - 0.22);
    }
  }
  return height;
}

// 仅在下沉湖区附近加密网格；插值保留顶点色等属性，避免大三角跨过湖盆盖住水面。
export function refineLakeGeometry(geometry, lake, maxEdge = 2) {
  if (!lake) return geometry;
  const p = geometry.attributes.position, b = lake.bounds;
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (box.max.x < b.minX || box.min.x > b.maxX || box.max.z < b.minZ || box.min.z > b.maxZ) return geometry;
  const attrs = Object.entries(geometry.attributes).filter(([name]) => name !== 'normal');
  const arrays = attrs.map(() => []);
  const vertex = i => attrs.map(([,a]) => Array.from(a.array.slice(i*a.itemSize,(i+1)*a.itemSize)));
  const midpoint = (a,b) => a.map((values,k) => values.map((v,j)=>(v+b[k][j])/2));
  const split = (a,c,d,depth=0) => {
    const points = [a[0],c[0],d[0]];
    const near = Math.max(...points.map(p=>p[0])) >= b.minX-2 && Math.min(...points.map(p=>p[0])) <= b.maxX+2 && Math.max(...points.map(p=>p[2])) >= b.minZ-2 && Math.min(...points.map(p=>p[2])) <= b.maxZ+2;
    const longest = Math.max(...points.map((p,i)=>Math.hypot(p[0]-points[(i+1)%3][0],p[2]-points[(i+1)%3][2])));
    if (near && longest > maxEdge && depth < 15) {
      const ac=midpoint(a,c), cd=midpoint(c,d), da=midpoint(d,a);
      split(a,ac,da,depth+1); split(ac,c,cd,depth+1); split(da,cd,d,depth+1); split(ac,cd,da,depth+1);
    } else for (const v of [a,c,d]) v.forEach((values,k)=>arrays[k].push(...values));
  };
  const indices = geometry.index;
  const count = indices ? indices.count : p.count;
  for(let i=0;i<count;i+=3) split(...[0,1,2].map(k=>vertex(indices ? indices.getX(i+k) : i+k)));
  const dense = new THREE.BufferGeometry();
  attrs.forEach(([name,a],i)=>dense.setAttribute(name,new THREE.Float32BufferAttribute(arrays[i],a.itemSize)));
  dense.computeVertexNormals();
  geometry.dispose();
  return dense;
}
