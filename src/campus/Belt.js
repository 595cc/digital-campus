// 围墙外收口：沿整圈围墙外侧一条修剪草坪绿带 + 成系统的行道树；校外市政道路两侧也按间距排行道树。
// 绿带与树都沿墙线（WallPath 的 1m 采样点）向外偏移；避让校门门区、北门前广场与校门外新做的市政道路。
import * as THREE from 'three';
import { COLORS } from '../core/Config.js';
import buildingData from '../../_ref/buildings-v2.json';
import { heightAt } from './Terrain.js';
import { getTreeLibrary } from './TreeLibrary.js';
import { gateKeepOut } from './CampusGates.js';
import { pointInPolygon } from './SiteLayout.js';
import { NORTH_GATE, campusRing } from './WallPath.js';

const BELT_IN = 0.85; // 绿带内沿到墙中线的距离（墙基座半宽 0.17、砖柱半宽 0.28）
const BELT_OUT = 6.4; // 绿带外沿
const TREE_OFFSET = 3.9; // 墙外绿带行道树距墙中线
const TREE_SPACING = 9.8;

function randomSequence(seed) {
  return () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296);
}
const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function distToPolyline(p, points) {
  let best = Infinity;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2));
    best = Math.min(best, Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t));
  }
  return best;
}
function polyDistance(p, poly) {
  if (pointInPolygon(p, poly)) return 0;
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) best = Math.min(best, distToPolyline(p, [poly[i], poly[(i + 1) % poly.length]]));
  return best;
}
function stationsOf(points) {
  const out = [0];
  for (let i = 1; i < points.length; i++) out.push(out[i - 1] + dist2(points[i - 1], points[i]));
  return out;
}

// 墙线每点的外法线 + 斜接后的外扩点
function offsetFrame(wall) {
  const pts = wall.points, n = pts.length;
  const segN = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = pts[i + 1][0] - pts[i][0], dz = pts[i + 1][1] - pts[i][1], l = Math.hypot(dx, dz) || 1;
    segN.push([dz / l, -dx / l]);
  }
  const out = pts.map((_, i) => {
    const n0 = segN[Math.max(0, i - 1)], n1 = segN[Math.min(n - 2, i)];
    const den = Math.max(0.35, 1 + n0[0] * n1[0] + n0[1] * n1[1]);
    let mx = (n0[0] + n1[0]) / den, mz = (n0[1] + n1[1]) / den;
    const l = Math.hypot(mx, mz);
    if (l > 2.2) { mx *= 2.2 / l; mz *= 2.2 / l; }
    return [mx, mz];
  });
  return { pts, n, out, segN };
}
const offsetPoint = (frame, i, d) => [frame.pts[i][0] + frame.out[i][0] * d, frame.pts[i][1] + frame.out[i][1] * d];

// 行道树 / 墙外绿带只用圆冠、展开型的行道树种，不再混尖塔形雪松（雪松成排种在街边不真实）
const SPECIES = ['camphor', 'camphor', 'camphor', 'camphor', 'camphor', 'camphor', 'camphor', 'plane', 'plane', 'plane', 'ginkgo', 'osmanthus'];
// 与 Surroundings 的校外树同款：轻量变体（木质部 + 叶簇 + 实心内冠）按树种实例化
function instanceTrees(group, items, rand) {
  const lib = getTreeLibrary();
  const pose = new THREE.Object3D(), color = new THREE.Color();
  for (const sp of [...new Set(items.map((t) => t.species))]) {
    const list = items.filter((t) => t.species === sp);
    const geo = lib.lite[sp];
    const wood = new THREE.InstancedMesh(geo.wood, lib.matWood, list.length);
    const leaves = new THREE.InstancedMesh(geo.leaves, lib.matLeaf[sp], list.length);
    const core = geo.core ? new THREE.InstancedMesh(geo.core, lib.matCanopy[sp], list.length) : null;
    wood.name = `outer-tree-wood-${sp}`; leaves.name = `outer-tree-leaves-${sp}`;
    if (core) core.name = `outer-tree-core-${sp}`;
    list.forEach((it, k) => {
      const s = it.r / 7 * it.jitter;
      pose.position.set(it.x, heightAt(it.x, it.z) + 0.1, it.z);
      pose.scale.set(s, s * (0.94 + 0.14 * rand()), s);
      pose.rotation.y = it.rot;
      pose.updateMatrix();
      wood.setMatrixAt(k, pose.matrix); leaves.setMatrixAt(k, pose.matrix); if (core) core.setMatrixAt(k, pose.matrix);
      const v = it.tint; color.setRGB(v, 0.95 * v, 0.86 * v);
      leaves.setColorAt(k, color); if (core) core.setColorAt(k, color);
    });
    wood.instanceMatrix.needsUpdate = true; leaves.instanceMatrix.needsUpdate = true;
    if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
    wood.computeBoundingSphere(); leaves.computeBoundingSphere();
    group.add(wood, leaves);
    if (core) { core.instanceMatrix.needsUpdate = true; if (core.instanceColor) core.instanceColor.needsUpdate = true; core.computeBoundingSphere(); group.add(core); }
  }
}

export function addWallBelt(scene, wall, outskirts = { corridors: [] }) {
  const frame = offsetFrame(wall);
  const { pts, n, out } = frame;
  const stations = wall.stations;
  const gateZones = gateKeepOut(wall);
  const plaza = [NORTH_GATE.plaza.nw, NORTH_GATE.plaza.sw, NORTH_GATE.plaza.se, NORTH_GATE.plaza.ne];
  const corridors = (outskirts.corridors || []).map((c) => ({ points: c.points, half: c.half + 1.0 }));
  // 绿带/树是否被门区、广场、校外道路占掉
  const blocked = (p, margin = 0) => {
    if (gateZones.some((zone) => polyDistance(p, zone) < 1.4 + margin)) return true;
    if (polyDistance(p, plaza) < 0.6 + margin) return true;
    for (const c of corridors) if (distToPolyline(p, c.points) < c.half + 0.6 + margin) return true;
    return false;
  };
  const inRun = (i) => wall.runs.some((r) => stations[i] >= r.from - 1e-6 && stations[i + 1] <= r.to + 1e-6);

  // ── 绿带网格：每个墙段一条外扩四边形，带外沿裙边（落到地面，避免悬空边） ──
  const top = [], skirt = [];
  const quad = (arr, a, b, c, d) => arr.push(...a, ...b, ...c, ...a, ...c, ...d);
  const yTop = (p) => heightAt(p[0], p[1]) + 0.12;
  const yBot = (p) => heightAt(p[0], p[1]) - 0.08;
  for (let i = 0; i < n - 1; i++) {
    if (!inRun(i)) continue;
    const a0 = offsetPoint(frame, i, BELT_IN), b0 = offsetPoint(frame, i + 1, BELT_IN);
    const a1 = offsetPoint(frame, i, BELT_OUT), b1 = offsetPoint(frame, i + 1, BELT_OUT);
    const mid = [(a1[0] + b1[0]) / 2, (a1[1] + b1[1]) / 2];
    const midIn = [(a0[0] + b0[0]) / 2, (a0[1] + b0[1]) / 2];
    if (blocked(mid) || blocked(midIn) || blocked([(mid[0] + midIn[0]) / 2, (mid[1] + midIn[1]) / 2])) continue;
    const tA = [a1[0], yTop(a1), a1[1]], tB = [b1[0], yTop(b1), b1[1]];
    const tC = [b0[0], yTop(b0), b0[1]], tD = [a0[0], yTop(a0), a0[1]];
    quad(top, tA, tB, tC, tD);
    quad(skirt, tA, tB, [b1[0], yBot(b1), b1[1]], [a1[0], yBot(a1), a1[1]]);
  }
  const group = new THREE.Group();
  group.name = 'wall-belt';
  scene.add(group);
  const make = (name, positions, material, receive = true) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.receiveShadow = receive;
    mesh.userData.keepGeometry = true;
    group.add(mesh);
    return mesh;
  };
  if (top.length) {
    const grass = new THREE.MeshStandardMaterial({ color: COLORS.lawn, roughness: 1, side: THREE.DoubleSide });
    grass.userData.surface = 'grass';
    make('wall-belt-lawn', top, grass);
    const skirtMat = new THREE.MeshStandardMaterial({ color: 0x7e9550, roughness: 1, side: THREE.DoubleSide });
    skirtMat.userData.surface = 'grass';
    make('wall-belt-skirt', skirt, skirtMat);
  }

  // ── 墙外绿带行道树：沿每条墙段等距排一列 ──
  const rand = randomSequence(3701);
  const planted = [];
  const trees = [];
  const normalAt = (i) => {
    const a = frame.segN[Math.max(0, i - 1)], b = frame.segN[Math.min(n - 2, i)];
    const l = Math.hypot(a[0] + b[0], a[1] + b[1]) || 1;
    return [(a[0] + b[0]) / l, (a[1] + b[1]) / l];
  };
  for (const run of wall.runs) {
    for (let s = run.from + 5; s < run.to - 3; s += TREE_SPACING + (rand() - 0.5) * 2.4) {
      let i = 1;
      while (i < n - 1 && stations[i] < s) i++;
      const t = (s - stations[i - 1]) / (stations[i] - stations[i - 1] || 1);
      const p = [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t];
      const nm = normalAt(i - 1);
      const d = TREE_OFFSET + (rand() - 0.5) * 0.6;
      const at = [p[0] + nm[0] * d, p[1] + nm[1] * d];
      if (blocked(at, 1.6)) continue;
      if (planted.some((q) => dist2(q, at) < 5.2)) continue;
      planted.push(at);
      trees.push({ species: SPECIES[Math.floor(rand() * SPECIES.length)], x: at[0], z: at[1], r: 4.5 + rand() * 1.5, rot: rand() * 6.28, jitter: 0.92 + rand() * 0.22, tint: 0.86 + rand() * 0.2 });
    }
  }
  instanceTrees(group, trees, rand);
  return { group, trees };
}

// 校外市政道路两侧行道树：种在步道外沿外侧 1.5m 的土带里，路口、斑马线、校门和围墙边自动留空
export function addStreetTrees(scene, wall, plan) {
  const boundary = buildingData.meta.boundary_m;
  const ring = campusRing(boundary);
  const gateZones = gateKeepOut(wall);
  const plaza = [NORTH_GATE.plaza.nw, NORTH_GATE.plaza.sw, NORTH_GATE.plaza.se, NORTH_GATE.plaza.ne];
  const wallPts = wall.points;
  const nearWall = (x, z, r) => {
    for (const p of wallPts) if (Math.abs(p[0] - x) < r && Math.abs(p[1] - z) < r && (p[0] - x) ** 2 + (p[1] - z) ** 2 < r * r) return true;
    return false;
  };
  const rand = randomSequence(5219);
  const group = new THREE.Group();
  group.name = 'street-trees';
  scene.add(group);
  const planted = [];
  const trees = [];
  const corridors = plan.corridors || [];
  for (const [roadIndex, road] of plan.roads.entries()) {
    if (road.name?.endsWith('-approach')) continue;
    const st = stationsOf(road.points);
    const total = st.at(-1);
    const at = (s) => {
      let i = 1;
      while (i < road.points.length - 1 && st[i] < s) i++;
      const a = road.points[i - 1], b = road.points[i], len = st[i] - st[i - 1] || 1;
      const t = (s - st[i - 1]) / len;
      return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], dir: [(b[0] - a[0]) / len, (b[1] - a[1]) / len] };
    };
    const offset = road.width / 2 + 3.35; // 步道外沿（半宽 + 0.18 + 1.5）再外 1.67m
    for (let s = 5; s < total - 4; s += 10.4 + (rand() - 0.5) * 2.2) {
      for (const side of [1, -1]) {
        const { p, dir } = at(s + (side > 0 ? 0 : 5.2));
        const x = p[0] - dir[1] * offset * side, z = p[1] + dir[0] * offset * side;
        const pt = [x, z];
        if (pointInPolygon(pt, ring)) continue;
        if (nearWall(x, z, 9.5)) continue;
        if (gateZones.some((zone) => polyDistance(pt, zone) < 3)) continue;
        if (polyDistance(pt, plaza) < 3) continue;
        let clash = false;
        for (let j = 0; j < corridors.length && !clash; j++) {
          if (j === roadIndex) continue;
          if (distToPolyline(pt, corridors[j].points) < corridors[j].half + 0.5) clash = true;
        }
        if (clash) continue;
        if (planted.some((q) => dist2(q, pt) < 6.5)) continue;
        planted.push(pt);
        trees.push({ species: SPECIES[Math.floor(rand() * SPECIES.length)], x, z, r: 4.4 + rand() * 1.5, rot: rand() * 6.28, jitter: 0.92 + rand() * 0.22, tint: 0.86 + rand() * 0.2 });
      }
    }
  }
  instanceTrees(group, trees, rand);
  return { group, trees };
}