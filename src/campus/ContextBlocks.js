// 校外远景房舍：把 context-osm 的 130 个实测建筑轮廓拉伸成简化低模体量，替代校外空旷的平面底图。
// 用顶点色区分墙面/屋顶，所有建筑合并为两张网格（墙 + 屋顶），不投影、只接收阴影，开销极小。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { blocks } from '../../_ref/context-osm.json';
import buildingData from '../../_ref/buildings-v2.json';
import { heightAt } from './Terrain.js';
import { pointInPolygon } from './SiteLayout.js';
import { campusRing } from './WallPath.js';

function hash(id) {
  let h = (id | 0) ^ 0x9e3779b9;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const distPoly = (p, pts) => {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2));
    best = Math.min(best, Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t));
  }
  return best;
};
const WALLS = [[0xd6cfc2, 0.45], [0xcbc3b6, 0.85], [0xdcd5c8, 0.2], [0xc3bcb1, 0.65], [0xbfc5c6, 0.6]];
const ROOFS = [0x8c8884, 0x9c5b4b, 0x7b8388, 0x8f8a80, 0xa46553];

export function addContextBlocks(scene, wall, outskirts = { corridors: [] }) {
  const ring = campusRing(buildingData.meta.boundary_m);
  const corridors = outskirts.corridors || [];
  const wallPts = wall.points;
  const walls = [], roofs = [];
  const color = new THREE.Color();
  for (const b of blocks) {
    const pts = b.points;
    if (!pts || pts.length < 3) continue;
    const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2;
    const c = [cx, cz];
    if (pointInPolygon(c, ring)) continue;
    let skip = false;
    for (const p of pts) if (pointInPolygon(p, ring)) { skip = true; break; }
    if (skip) continue;
    if (corridors.some((r) => distPoly(c, r.points) < r.half + 6)) continue;
    if (distPoly(c, wallPts) < 9) continue;
    const r = hash(b.id), r2 = hash(b.id + 7919);
    let area = 0;
    for (let i = 0; i < pts.length; i++) { const a = pts[i], d = pts[(i + 1) % pts.length]; area += a[0] * d[1] - d[0] * a[1]; }
    area = Math.abs(area) / 2;
    // 楼层估算：住宅 6–11 层、普通建筑 2–4 层、学校 4–5 层，层高 3m；超大占地（场院/大棚式轮廓）按 2 层封顶
    let floors = b.kind === 'apartments' ? 6 + Math.floor(r * 5.99) : b.kind === 'school' ? 4 + Math.floor(r * 1.99) : 2 + Math.floor(r * 2.99);
    if (area > 2600) floors = Math.min(floors, b.kind === 'school' ? 4 : 2);
    const h = floors * 3 + 0.9;
    let baseY = Infinity;
    for (const p of pts) baseY = Math.min(baseY, heightAt(p[0], p[1]));
    baseY -= 0.8;
    const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
    const extrude = (depth, y) => {
      const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, steps: 1, curveSegments: 1 });
      g.rotateX(-Math.PI / 2);
      g.translate(0, y, 0);
      g.deleteAttribute('uv');
      return g;
    };
    const wallColor = WALLS[Math.floor(r2 * WALLS.length)];
    const roofColor = b.kind === 'apartments' ? ROOFS[r2 < 0.55 ? 0 : 2] : b.kind === 'school' ? ROOFS[0] : ROOFS[Math.floor(r * ROOFS.length)];
    const wg = extrude(h, baseY);
    color.setHex(wallColor[0]);
    const wc = new Float32Array(wg.attributes.position.count * 3);
    for (let i = 0; i < wc.length; i += 3) { wc[i] = color.r; wc[i + 1] = color.g; wc[i + 2] = color.b; }
    wg.setAttribute('color', new THREE.BufferAttribute(wc, 3));
    walls.push(wg);
    const rg = extrude(0.7, baseY + h);
    color.setHex(roofColor).multiplyScalar(0.92 + 0.12 * r);
    const rc = new Float32Array(rg.attributes.position.count * 3);
    for (let i = 0; i < rc.length; i += 3) { rc[i] = color.r; rc[i + 1] = color.g; rc[i + 2] = color.b; }
    rg.setAttribute('color', new THREE.BufferAttribute(rc, 3));
    roofs.push(rg);
  }
  const group = new THREE.Group();
  group.name = 'context-blocks';
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
  if (walls.length) {
    const mesh = new THREE.Mesh(mergeGeometries(walls), mat);
    mesh.name = 'context-blocks-walls'; mesh.castShadow = false; mesh.receiveShadow = true;
    mesh.userData.keepGeometry = true;
    group.add(mesh);
  }
  if (roofs.length) {
    const mesh = new THREE.Mesh(mergeGeometries(roofs), mat);
    mesh.name = 'context-blocks-roofs'; mesh.castShadow = false; mesh.receiveShadow = true;
    mesh.userData.keepGeometry = true;
    group.add(mesh);
  }
  scene.add(group);
  return group;
}