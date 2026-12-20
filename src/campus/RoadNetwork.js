import * as THREE from 'three';
import { COLORS } from '../core/Config.js';
import { heightAt, isCampusSlope, reliefBounds } from './Terrain.js';
import { MING_LAKE } from './LakeSite.js';
import { createRoadLayout, openRoadBoundary, roadMix } from './RoadSite.js';
import { siteSurfaceGeometry } from './SiteSurface.js';

const CELL = 2;
export const ROAD_EDGE = Object.freeze({ width: 0.18, rise: 0.10, bottom: 0.12 });
export function roadSurfaceGeometry(layout, elevation = heightAt) {
  return siteSurfaceGeometry(layout.parts, (x, z) => elevation(x, z) + MING_LAKE.roadLift, CELL, elevation === heightAt && !isCampusSlope(), elevation === heightAt ? reliefBounds : null);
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
  constructor(parent, roads, { exclude = [] } = {}) {
    this.roads = roads;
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
    this.addMarkings();
  }

  // 车行道白色虚线中线：沿中心线每 2.6m 线段 + 4.4m 间隔，非环路段两端各让 9m 避开路口。
  addMarkings() {
    const positions = [];
    const dash = 2.6, gap = 4.4, trim = 9, halfW = 0.075;
    const y = i => heightAt(...i) + MING_LAKE.roadLift + 0.018;
    for (const road of this.roads) {
      if (!(road.width >= 6.5) || road.points.length < 2) continue;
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
      for (let s = closed ? 1 : trim; s + dash <= (closed ? total : total - trim); s += dash + gap) {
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
    const material = new THREE.MeshStandardMaterial({ color: 0xe9e7dc, roughness: 0.82, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'road-markings'; mesh.receiveShadow = true; this.group.add(mesh);
  }
}
