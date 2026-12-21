import * as THREE from 'three';
import { COLORS } from '../core/Config.js';
import { heightAt, isCampusSlope, reliefBounds } from './Terrain.js';
import { MING_LAKE } from './LakeSite.js';
import { createRoadLayout, openRoadBoundary, roadMix } from './RoadSite.js';
import { siteSurfaceGeometry } from './SiteSurface.js';
import { SIDEWALK } from './RoadPrep.js';

const CELL = 2;
export const ROAD_EDGE = Object.freeze({ width: 0.18, rise: SIDEWALK.rise, bottom: 0.12 });
export function roadSurfaceGeometry(layout, elevation = heightAt) {
  return siteSurfaceGeometry(layout.parts, (x, z) => elevation(x, z) + MING_LAKE.roadLift, CELL, elevation === heightAt && !isCampusSlope(), elevation === heightAt ? reliefBounds : null);
}

const distance2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function closestOnSegment(p, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], length2 = dx * dx + dz * dz;
  const t = length2 > 1e-12 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / length2)) : 0;
  const point = [a[0] + dx * t, a[1] + dz * t];
  return { point, t, distance: distance2(p, point) };
}
function distanceToPolyline(p, points, closed = false) {
  let best = Infinity;
  const count = closed ? points.length : points.length - 1;
  for (let k = 0; k < count; k++) {
    const hit = closestOnSegment(p, points[k], points[(k + 1) % points.length]);
    if (hit.distance < best) best = hit.distance;
  }
  return best;
}
function densify(points, step) {
  const out = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], length = distance2(a, b);
    const count = Math.max(1, Math.ceil(length / step));
    for (let k = 1; k <= count; k++) out.push([a[0] + (b[0] - a[0]) * k / count, a[1] + (b[1] - a[1]) * k / count]);
  }
  return out;
}
function polylineStations(points) {
  const stations = [0];
  for (let i = 1; i < points.length; i++) stations.push(stations[i - 1] + distance2(points[i - 1], points[i]));
  return stations;
}
function pointAtStation(points, stations, s) {
  const total = stations.at(-1);
  const clamped = Math.max(0, Math.min(total, s));
  let i = 1;
  while (i < points.length - 1 && stations[i] < clamped) i++;
  const a = points[i - 1], b = points[i], span = stations[i] - stations[i - 1] || 1, t = (clamped - stations[i - 1]) / span;
  const dir = [(b[0] - a[0]) / span, (b[1] - a[1]) / span];
  return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], dir };
}
function segmentIntersection(a, b, c, d) {
  const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]];
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den;
  const u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
  if (t < -1e-6 || t > 1 + 1e-6 || u < -1e-6 || u > 1 + 1e-6) return null;
  return [a[0] + r[0] * t, a[1] + r[1] * t];
}

function edgeCuts(a, b) {
  const cuts = [0, 1];
  for (const axis of [0, 1]) {
    const delta = b[axis] - a[axis];
    if (Math.abs(delta) < 1e-8) continue;
    for (let n = Math.ceil(Math.min(a[axis], b[axis]) / CELL); n <= Math.floor(Math.max(a[axis], b[axis]) / CELL); n++) {
      const t = (n * CELL - a[axis]) / delta;
      if (t > 1e-8 && t < 1 - 1e-8) cuts.push(t);
    }
  }
  return [...new Set(cuts)].sort((x, y) => x - y);
}

export class RoadNetwork {
  constructor(parent, roads, { exclude = [], extraCrossings = [] } = {}) {
    this.roads = roads;
    this.exclude = exclude;
    this.extraCrossings = extraCrossings;
    this.layout = createRoadLayout(roads, { exclude });
    this.group = new THREE.Group(); this.group.name = 'road-network'; parent.add(this.group);
    const material = new THREE.MeshStandardMaterial({ color: COLORS.roads, roughness: 0.95 });
    material.userData.surface = 'asphalt';
    const mesh = new THREE.Mesh(roadSurfaceGeometry(this.layout), material);
    mesh.name = 'road-surface'; mesh.receiveShadow = true; this.group.add(mesh); this.surface = mesh;
  }

  addEdges(portals = []) {
    this.portals = portals;
    // 相邻路缘共用斜接角点，转弯处不留楔形缝隙。
    const corners = new Map(), pointKey = p => p.join(',');
    for (const ring of this.layout.rings) for (let i = 0; i < ring.length; i++) {
      const previous = ring[(i - 1 + ring.length) % ring.length], p = ring[i], next = ring[(i + 1) % ring.length];
      const normal = (a, b) => { const length = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[1] - a[1]) / length, -(b[0] - a[0]) / length]; };
      const a = normal(previous, p), b = normal(p, next), denominator = Math.max(0.2, 1 + a[0] * b[0] + a[1] * b[1]);
      let dx = (a[0] + b[0]) / denominator, dz = (a[1] + b[1]) / denominator;
      const scale = Math.min(1, 2.2 / (Math.hypot(dx, dz) || 1));
      corners.set(pointKey(p), [p[0] + dx * scale * ROAD_EDGE.width, p[1] + dz * scale * ROAD_EDGE.width]);
    }
    const boundaries = this.layout.boundary.map(e => ({ ...e, originalA: e.a, originalB: e.b, outerA: corners.get(pointKey(e.a)), outerB: corners.get(pointKey(e.b)) }));
    this.curbSegments = openRoadBoundary(boundaries, portals).filter(e => this.roads[e.roadIndex].width >= 6);
    const sides = [], curbs = [], gutter = [];
    const quad = (array, a, b, c, d) => array.push(...a, ...b, ...c, ...a, ...c, ...d);
    const point = (p, y) => [p[0], heightAt(...p) + y, p[1]];
    const top = MING_LAKE.roadLift, high = top + ROAD_EDGE.rise;
    const split = (edges, visit) => { for (const edge of edges) { const cuts = edgeCuts(edge.a, edge.b); for (let i = 1; i < cuts.length; i++) visit(roadMix(edge.a, edge.b, cuts[i - 1]), roadMix(edge.a, edge.b, cuts[i]), edge, i === 1, i === cuts.length - 1); } };
    split(this.layout.boundary, (a, b) => quad(sides, point(a, top), point(b, top), point(b, ROAD_EDGE.bottom), point(a, ROAD_EDGE.bottom)));
    split(this.curbSegments, (a, b, edge, first, last) => {
      const delta = edge.originalB.map((v, i) => v - edge.originalA[i]), length2 = delta[0] ** 2 + delta[1] ** 2;
      const outer = p => roadMix(edge.outerA, edge.outerB, ((p[0] - edge.originalA[0]) * delta[0] + (p[1] - edge.originalA[1]) * delta[1]) / length2);
      const c = outer(b), d = outer(a);
      const inset = p => roadMix(p, outer(p), -1.28);
      // The drainage band follows the actual road envelope and stops at every opening.
      const y=top+.012;
      quad(gutter,point(a,y),point(b,y),point(inset(b),y),point(inset(a),y));
      quad(curbs, point(a, high), point(b, high), point(c, high), point(d, high));
      quad(curbs, point(a, top), point(b, top), point(b, high), point(a, high));
      quad(curbs, point(d, ROAD_EDGE.bottom), point(c, ROAD_EDGE.bottom), point(c, high), point(d, high));
      if (first) quad(curbs, point(a, top), point(a, high), point(d, high), point(d, ROAD_EDGE.bottom));
      if (last) quad(curbs, point(b, high), point(b, top), point(c, ROAD_EDGE.bottom), point(c, high));
    });
    for (const [name, positions, color] of [['road-sides', sides, COLORS.roads], ['road-curbs', curbs, 0xc9c8bd], ['road-gutter', gutter, 0x555e62]]) {
      const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)); geometry.computeVertexNormals();
      const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: 0.96, side: THREE.DoubleSide }));
      mesh.name = name; mesh.receiveShadow = true; this.group.add(mesh);
    }
    this.crossings = [...this.findCrossings(), ...this.extraCrossings.map(({ roadIndex, s }) => this.crossingSite(roadIndex, s))];
    this.addMarkings();
    this.addSidewalks(portals);
    this.addZebraCrossings();
  }

  // 车行道白色虚线中线：沿中心线每 2.6m 线段 + 4.4m 间隔，非环路段两端各让 9m；
  // 凡压进其他道路车行道（路口）或落在斑马线上的虚线一律跳过。
  addMarkings() {
    const positions = [];
    const dash = 2.6, gap = 4.4, trim = 9, halfW = 0.075;
    const y = i => heightAt(...i) + MING_LAKE.roadLift + 0.018;
    for (const [roadIndex, road] of this.roads.entries()) {
      if (!(road.width >= 6.5) || road.noMarkings || road.points.length < 2) continue;
      const pts = road.points;
      const closed = pts.length > 2 && Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]) < 0.5;
      const poly = closed ? pts.slice(0, -1) : pts;
      const segs = [];
      let total = 0;
      const n = closed ? poly.length : poly.length - 1;
      for (let i = 0; i < n; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (len < 1e-6) continue;
        segs.push({ a, b, len, s0: total, ux: (b[0] - a[0]) / len, uz: (b[1] - a[1]) / len });
        total += len;
      }
      if (total < 2 * trim + 6) continue;
      const at = s => {
        const g = segs.find(g => s <= g.s0 + g.len) || segs.at(-1);
        const t = s - g.s0;
        return { x: g.a[0] + g.ux * t, z: g.a[1] + g.uz * t, ux: g.ux, uz: g.uz };
      };
      const blocked = s => {
        if (this.crossings.some(site => site.roadIndex === roadIndex && Math.abs(site.s - s) < 3.4)) return true;
        const p = at(s);
        for (let j = 0; j < this.roads.length; j++) {
          if (j === roadIndex || this.exclude.includes(j)) continue;
          if (distanceToPolyline([p.x, p.z], this.roads[j].points) < this.roads[j].width / 2 + 1.0) return true;
        }
        return false;
      };
      for (let s = closed ? 1 : trim; s + dash <= (closed ? total : total - trim); s += dash + gap) {
        if (blocked(s) || blocked(s + dash) || blocked(s + dash / 2)) continue;
        const p = at(s), q = at(s + dash);
        // 取起终点法线平均（虚线仅 2.6m，弯道内近似平行）
        const nx = -(p.uz + q.uz), nz = p.ux + q.ux;
        const nl = Math.hypot(nx, nz) || 1;
        const ox = nx / nl * halfW, oz = nz / nl * halfW;
        const v = [
          [p.x + ox, p.z + oz], [q.x + ox, q.z + oz], [q.x - ox, q.z - oz],
          [p.x + ox, p.z + oz], [q.x - ox, q.z - oz], [p.x - ox, p.z - oz],
        ];
        for (const [px, pz] of v) positions.push(px, y([px, pz]), pz);
      }
    }
    if (!positions.length) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    // 实景照片里路中线是黄色虚线（旧漆偏暖黄、有磨损）
    const material = new THREE.MeshStandardMaterial({ color: 0xd2ad4a, roughness: 0.85, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'road-markings'; mesh.receiveShadow = true; this.group.add(mesh);
  }

  // 两侧人行步道：从路缘石外沿（半宽 + 0.18m）向外 1.5m，面层高出车行道 0.20m。
  // 沿整理后的道路中线逐段生成；遇到其他道路车行道或路缘开口（广场、斑马线口）自动断开并封端。
  // 面层几何带 aWalk 属性（x = 自路缘起的横向距离 m，y = 沿路里程 m），供 Finishes 的席纹步道砖着色器对齐路向；
  // 靠草坪的外沿 0.10m 为浅灰花岗岩平石收边带。
  addSidewalks(portals = []) {
    const W = SIDEWALK.width, EDGE = 0.10, RATIO = (W - EDGE) / W;
    const tops = [], walks = [], edges = [], bands = [];
    const quad = (array, a, b, c, d) => array.push(...a, ...b, ...c, ...a, ...c, ...d);
    const yTop = (x, z) => heightAt(x, z) + MING_LAKE.roadLift + SIDEWALK.rise;
    const yBottom = (x, z) => heightAt(x, z) + MING_LAKE.roadLift - 0.08;
    const top3 = p => [p[0], yTop(p[0], p[1]), p[1]];
    const bottom3 = p => [p[0], yBottom(p[0], p[1]), p[1]];
    const lerp2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const openings = portals.filter(p => p?.length === 2 && distance2(p[0], p[1]) > 0.01);
    const bounds = this.roads.map(road => road.points.reduce((b, p) => [
      Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1]),
    ], [Infinity, Infinity, -Infinity, -Infinity]));
    const blocked = (p, self) => {
      for (let j = 0; j < this.roads.length; j++) {
        if (j === self || this.exclude.includes(j)) continue;
        const margin = this.roads[j].width / 2 + 1.8, b = bounds[j];
        if (p[0] < b[0] - margin || p[0] > b[2] + margin || p[1] < b[1] - margin || p[1] > b[3] + margin) continue;
        if (distanceToPolyline(p, this.roads[j].points) < margin) return true;
      }
      for (const seg of openings) {
        if (closestOnSegment(p, seg[0], seg[1]).distance < 0.75) return true;
      }
      return false;
    };
    for (const [index, road] of this.roads.entries()) {
      if (this.exclude.includes(index) || road.width < 6 || index === MING_LAKE.promenadeRoad) continue;
      // 长直段加密到 ≤1m 一站，步道才能随路口逐段断开、逐段封端。
      const pts = densify(road.points, 1.0), n = pts.length;
      if (n < 2) continue;
      const stations = polylineStations(pts);
      const half = road.width / 2, innerOffset = half + ROAD_EDGE.width, outerOffset = innerOffset + SIDEWALK.width;
      // 与 roadFootprint 相同的转角斜接，保证步道内沿紧贴路缘石外沿。
      const normal = (a, b) => { const d = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(d[0], d[1]) || 1; return [-d[1] / l, d[0] / l]; };
      const miters = pts.map((p, i) => {
        const prev = i > 0 ? pts[i - 1] : null, next = i < n - 1 ? pts[i + 1] : null;
        const n0 = prev ? normal(prev, p) : normal(p, next), n1 = next ? normal(p, next) : n0;
        const den = Math.max(0.2, 1 + n0[0] * n1[0] + n0[1] * n1[1]);
        let mx = (n0[0] + n1[0]) / den, mz = (n0[1] + n1[1]) / den;
        const len = Math.hypot(mx, mz);
        if (len < 1e-6) { mx = n1[0]; mz = n1[1]; } else if (len > 2.2) { mx *= 2.2 / len; mz *= 2.2 / len; }
        return [mx, mz];
      });
      const midpoint = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      for (const side of [1, -1]) {
        const inner = pts.map((p, i) => [p[0] + miters[i][0] * side * innerOffset, p[1] + miters[i][1] * side * innerOffset]);
        const outer = pts.map((p, i) => [p[0] + miters[i][0] * side * outerOffset, p[1] + miters[i][1] * side * outerOffset]);
        const drawn = [];
        for (let k = 0; k < n - 1; k++) {
          const midInner = midpoint(inner[k], inner[k + 1]), midOuter = midpoint(outer[k], outer[k + 1]);
          const ok = !(blocked(midInner, index) || blocked(midOuter, index) || blocked(midpoint(midInner, midOuter), index));
          drawn.push(ok);
          if (!ok) continue;
          const [a3, b3, c3, d3] = [top3(inner[k]), top3(inner[k + 1]), top3(outer[k + 1]), top3(outer[k])];
          tops.push(...a3, ...b3, ...c3, ...a3, ...c3, ...d3);
          const s0 = stations[k], s1 = stations[k + 1];
          walks.push(0, s0, 0, s1, W, s1, 0, s0, W, s1, W, s0);
          // 花岗岩收边带（压在步道外沿 0.10m 上，略高 4mm 防闪面）
          const ba = lerp2(inner[k], outer[k], RATIO), bb = lerp2(inner[k + 1], outer[k + 1], RATIO);
          const band3 = p => [p[0], yTop(p[0], p[1]) + 0.005, p[1]];
          quad(bands, band3(ba), band3(bb), band3(outer[k + 1]), band3(outer[k]));
          quad(edges, top3(outer[k]), top3(outer[k + 1]), bottom3(outer[k + 1]), bottom3(outer[k]));
        }
        const cap = j => quad(edges, top3(inner[j]), top3(outer[j]), bottom3(outer[j]), bottom3(inner[j]));
        for (let k = 0; k < n - 1; k++) {
          if (!drawn[k]) continue;
          if (k === 0 || !drawn[k - 1]) cap(k);
          if (k === n - 2 || !drawn[k + 1]) cap(k + 1);
        }
      }
    }
    if (!tops.length) return;
    const make = (name, positions, material) => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.computeVertexNormals();
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = name; mesh.receiveShadow = true; this.group.add(mesh); return mesh;
    };
    // 面层颜色全部交给 'sidewalk' 着色器（白底材质），几何带自定义属性 aWalk，不能被 mergeStatic 合批吃掉。
    const topMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, side: THREE.DoubleSide });
    topMaterial.userData.surface = 'sidewalk';
    const top = make('sidewalk', tops, topMaterial);
    top.geometry.setAttribute('aWalk', new THREE.Float32BufferAttribute(walks, 2));
    top.userData.keepGeometry = true;
    make('sidewalk-edge', edges, new THREE.MeshStandardMaterial({ color: 0xa9a599, roughness: 0.96, side: THREE.DoubleSide }));
    make('sidewalk-band', bands, new THREE.MeshStandardMaterial({ color: 0xa5a39a, roughness: 0.9, side: THREE.DoubleSide }));
  }

  // 指定道路里程处的一条斑马线（供给校外道路在门口/广场前手工补过街用）
  crossingSite(roadIndex, s) {
    const road = this.roads[roadIndex];
    const stations = polylineStations(road.points);
    const { p, dir } = pointAtStation(road.points, stations, s);
    const nx = -dir[1], nz = dir[0];
    const at = (along, across) => [p[0] + dir[0] * along + nx * across, p[1] + dir[1] * along + nz * across];
    return { roadIndex, s, p, dir, at, half: road.width / 2 };
  }

  // 路口斑马线位置：在主要道路（宽 ≥ 6m）的每个平交/丁字路口，各进口道退让出路口后各画一条。
  // 两端贯通的道路接续点（如 0/1 号首尾相接成环）不算路口，不画。
  findCrossings() {
    const roads = this.roads;
    const main = i => !this.exclude.includes(i) && roads[i].width >= 6 && i !== MING_LAKE.promenadeRoad;
    const stations = roads.map(road => polylineStations(road.points));
    const sites = [];
    const take = (roadIndex, s) => {
      const total = stations[roadIndex].at(-1);
      if (s < 2 || s > total - 2) return;
      const { p, dir } = pointAtStation(roads[roadIndex].points, stations[roadIndex], s);
      const nx = -dir[1], nz = dir[0];
      const at = (along, across) => [p[0] + dir[0] * along + nx * across, p[1] + dir[1] * along + nz * across];
      // 斑马线整条带必须落在本路上，且不能压在别的道路车行道上。
      const half = roads[roadIndex].width / 2;
      for (const d of [-2.1, 0, 2.1]) for (const w of [-half + 0.3, half - 0.3]) {
        const probe = [p[0] + dir[0] * d + nx * w, p[1] + dir[1] * d + nz * w];
        for (let j = 0; j < roads.length; j++) {
          if (j === roadIndex || this.exclude.includes(j)) continue;
          if (distanceToPolyline(probe, roads[j].points) < roads[j].width / 2 + 1.4) return;
        }
      }
      if (sites.some(site => site.roadIndex === roadIndex && Math.abs(site.s - s) < 12)) return;
      sites.push({ roadIndex, s, p, dir, at, half });
    };
    for (let i = 0; i < roads.length; i++) {
      if (!main(i)) continue;
      for (let j = i + 1; j < roads.length; j++) {
        if (!main(j)) continue;
        const A = roads[i].points, B = roads[j].points;
        const hits = [];
        for (let a = 0; a < A.length - 1; a++) for (let b = 0; b < B.length - 1; b++) {
          const hit = segmentIntersection(A[a], A[a + 1], B[b], B[b + 1]);
          if (hit && !hits.some(h => distance2(h, hit) < 12)) hits.push(hit);
        }
        for (const P of hits) {
          // 两条路只是首尾相接并沿同一方向延续（成环），不是路口。
          const endA = Math.min(distance2(P, A[0]), distance2(P, A.at(-1))) < 1.2;
          const endB = Math.min(distance2(P, B[0]), distance2(P, B.at(-1))) < 1.2;
          if (endA && endB) {
            const dirAt = (pts) => {
              const iEnd = distance2(P, pts[0]) < distance2(P, pts.at(-1)) ? 0 : pts.length - 1;
              const a = pts[iEnd], b = pts[iEnd === 0 ? 1 : pts.length - 2];
              const l = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
              return [(a[0] - b[0]) / l, (a[1] - b[1]) / l]; // 指向路口外的方向
            };
            const dA = dirAt(A), dB = dirAt(B);
            if (dA[0] * dB[0] + dA[1] * dB[1] > 0.9) continue;
          }
          for (const [r, other] of [[i, j], [j, i]]) {
            const pts = roads[r].points, st = stations[r];
            let s0 = 0, best = Infinity;
            for (let k = 0; k < pts.length - 1; k++) {
              const c = closestOnSegment(P, pts[k], pts[k + 1]);
              if (c.distance < best) { best = c.distance; s0 = st[k] + (st[k + 1] - st[k]) * c.t; }
            }
            const offset = roads[other].width / 2 + 4.5;
            take(r, s0 - offset);
            take(r, s0 + offset);
          }
        }
      }
    }
    return sites;
  }

  addZebraCrossings() {
    const sites = this.crossings || [];
    if (!sites.length) return;
    const positions = [];
    const y = (x, z) => heightAt(x, z) + MING_LAKE.roadLift + 0.017;
    const push = (x, z) => positions.push(x, y(x, z), z);
    for (const { at, half } of sites) {
      // 条纹平行于行车方向，每条 0.44m 宽、间隔 0.85m，沿过街方向铺满车行道。
      for (let b = -half + 0.55; b < half - 0.35; b += 0.85) {
        const ring = [at(-2.1, b - 0.22), at(2.1, b - 0.22), at(2.1, b + 0.22), at(-2.1, b + 0.22)];
        for (const i of [0, 1, 2, 0, 2, 3]) push(ring[i][0], ring[i][1]);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    const material = new THREE.MeshStandardMaterial({ color: 0xf1edda, roughness: 0.88, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'road-crossings'; mesh.receiveShadow = true; this.group.add(mesh);
  }
}