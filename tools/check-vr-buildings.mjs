import fs from 'node:fs';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Chuangxin } from '../src/campus/Chuangxin.js';
import { hallHeight,splitLimei } from '../src/campus/LimeiPlan.js';
import { Limei } from '../src/campus/Limei.js';
import { Xinnian } from '../src/campus/Xinnian.js';

// 验证实体之间的支撑与遮挡关系，不依赖浏览器绘制文字。
globalThis.document = { createElement: () => ({ width: 0, height: 0,
  getContext: () => ({ clearRect() {}, fillRect() {}, fillText() {} }) }) };
const data = JSON.parse(fs.readFileSync(new URL('../_ref/buildings-v2.json', import.meta.url), 'utf8'));
const ray = new THREE.Raycaster();
const down = new THREE.Vector3(0, -1, 0);
const up = new THREE.Vector3(0, 1, 0);
const reports = [];

function edgeDistance(x, z, poly) {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const length2 = dx * dx + dz * dz;
    const t = length2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / length2)) : 0;
    best = Math.min(best, Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz));
  }
  return best;
}
function inside(x, z, poly) {
  let result = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) result = !result;
  }
  return result;
}
function hitsAt(origin, direction, meshes, far = 200) {
  ray.set(origin, direction);
  ray.far = far;
  return ray.intersectObjects(meshes, false);
}
for (const [id, Model] of [['C07', Chuangxin], ['U02', Limei]]) {
  const b = data.buildings.find(b => b.id === id);
  const model = new Model(b);
  model.group.updateMatrixWorld(true);
  const minX = Math.min(...b.polygon.map(p => p[0])), maxX = Math.max(...b.polygon.map(p => p[0]));
  const minZ = Math.min(...b.polygon.map(p => p[1])), maxZ = Math.max(...b.polygon.map(p => p[1]));
  let probes = 0;
  for (let x = minX + 0.7; x < maxX; x += 2) for (let z = minZ + 0.7; z < maxZ; z += 2) {
    if (!inside(x, z, b.polygon) || edgeDistance(x, z, b.polygon) < 0.8) continue;
    const hits = hitsAt(new THREE.Vector3(x, 100, z), down, model.meshes);
    assert(hits.length, id + ': 屋面内部漏面');
    const object = hits[0].object;
    if (/roof-(equipment|skylight)|stair-tower/.test(object.name)) continue;
    const wings=id==='U02'?splitLimei(b.polygon):null;
    const low=wings && inside(x,z,wings.hall);
    if (wings && edgeDistance(x,z,wings.hall)<.35)continue;
    if (object.name==='U02-pv') {
      assert(!low && Math.abs(hits[0].point.y-(b.height+1.04))<.001);
      assert(hits.some(h=>h.object.name==='U02-roof-slab'), '光伏板下方必须有屋面');
    } else {
      assert(object.material === model.roof, id + ': 女儿墙或其他实体遮住屋面 ' + [x, z] + ' ' + object.name);
      assert(Math.abs(hits[0].point.y - ((low?hallHeight:b.height) + 0.8)) < 0.001, id + ': 屋面标高不一致');
    }
    probes++;
  }
  assert(probes > 100, id + ': 屋面采样覆盖不足');
  const roof = model.group.getObjectByName(id + '-roof-slab');
  let roofFeet = 0;
  for (const equipment of model.meshes.filter(m => /roof-(equipment|skylight)/.test(m.name))) {
    const bounds = new THREE.Box3().setFromObject(equipment);
    for (const x of [bounds.min.x + 0.05, bounds.max.x - 0.05]) for (const z of [bounds.min.z + 0.05, bounds.max.z - 0.05]) {
      const hits = hitsAt(new THREE.Vector3(x, bounds.min.y + 0.1, z), down, [roof], 0.25);
      assert(hits.length && Math.abs(hits[0].point.y - bounds.min.y) < 0.001,
        id + ': 屋面设备底部悬空、嵌入或超出屋面 ' + equipment.name);
      roofFeet++;
    }
  }
  let supports = 0;
  for (const post of model.meshes.filter(m => /canopy-post/.test(m.name))) {
    const bounds = new THREE.Box3().setFromObject(post), p = bounds.getCenter(new THREE.Vector3());
    const others = model.meshes.filter(m => m !== post);
    const feet = hitsAt(new THREE.Vector3(p.x, bounds.min.y + 0.05, p.z), down, others, 0.1);
    const heads = hitsAt(new THREE.Vector3(p.x, bounds.max.y - 0.05, p.z), up, others, 0.1);
    assert(feet.length && Math.abs(feet[0].point.y - bounds.min.y) < 0.001, id + ': 雨棚柱脚未落地');
    assert(heads.length && Math.abs(heads[0].point.y - bounds.max.y) < 0.001, id + ': 雨棚柱顶未接棚底');
    supports++;
  }
  for (const mesh of model.meshes) {
    assert.equal(mesh.userData.id, id, id + ': 丢失楼栋元数据');
    for (const value of mesh.geometry.attributes.position.array) assert(Number.isFinite(value));
  }
  reports.push({ id, roofProbes: probes, roofFeet, canopySupports: supports });
}

const b = data.buildings.find(b => b.id === 'C02'), model = new Xinnian(b);
const OUTER_OPENING_HEIGHT = 12;
const INNER_PORTAL_HEIGHT = 10.3;
model.group.updateMatrixWorld(true);
const front = model.Dp / 2;
const openingW = model.W * 0.60;
const direction = new THREE.Vector3(0, 0, -1).transformDirection(model.body.matrixWorld);
const frontSolids = [
  model.group.getObjectByName('C02-front-left-pier'),
  model.group.getObjectByName('C02-front-right-pier'),
  model.group.getObjectByName('C02-front-head-beam'),
];
assert(frontSolids.every(Boolean), 'C02: continuous front mass is incomplete');
function xEdgesAtHeight(mesh, height) {
  const positions = mesh.geometry.attributes.position;
  const xs = [];
  for (let i = 0; i < positions.count; i++) {
    if (Math.abs(positions.getY(i) - height) < 1e-4) xs.push(positions.getX(i));
  }
  assert(xs.length, 'C02: entrance profile is missing vertices at height ' + height);
  return [Math.min(...xs), Math.max(...xs)];
}
const leftPier = model.group.getObjectByName('C02-front-left-pier');
const rightPier = model.group.getObjectByName('C02-front-right-pier');
assert(xEdgesAtHeight(leftPier, 0)[1] > xEdgesAtHeight(leftPier, OUTER_OPENING_HEIGHT)[1] + 0.5,
  'C02: left outer entrance edge must rake inward toward the ground');
assert(xEdgesAtHeight(rightPier, 0)[0] < xEdgesAtHeight(rightPier, OUTER_OPENING_HEIGHT)[0] - 0.5,
  'C02: right outer entrance edge must rake inward toward the ground');
const leftJamb = model.group.getObjectByName('C02-inner-left-jamb');
const rightJamb = model.group.getObjectByName('C02-inner-right-jamb');
assert(xEdgesAtHeight(leftJamb, 0)[1] > xEdgesAtHeight(leftJamb, INNER_PORTAL_HEIGHT)[1] + 0.1,
  'C02: left white portal jamb must be slanted');
assert(xEdgesAtHeight(rightJamb, 0)[0] < xEdgesAtHeight(rightJamb, INNER_PORTAL_HEIGHT)[0] - 0.1,
  'C02: right white portal jamb must be slanted');
let openProbes = 0;
for (const x of [-openingW*.38, 0, openingW*.38]) for (const y of [1, 4, 8, 11]) {
  const origin = model.body.localToWorld(new THREE.Vector3(x, y + 0.5, front + 1));
  assert.equal(hitsAt(origin, direction, frontSolids).length, 0, 'C02: outer piers or head beam block the centered entrance');
  openProbes++;
}
frontSolids[2].geometry.computeBoundingBox();
const headSize = frontSolids[2].geometry.boundingBox.getSize(new THREE.Vector3());
assert(Math.abs(headSize.x-model.W)<1e-4, 'C02: head beam must span the whole frontage');
const innerPortal = model.group.getObjectByName('C02-inner-portal-lintel');
const glassWall = model.group.getObjectByName('C02-recess-curtain-wall');
const roof = model.group.getObjectByName('C02-main-roof-slab');
const equipment = model.group.getObjectByName('C02-roof-equipment');
assert(innerPortal && glassWall && roof && equipment,
  'C02: nested entrance or roof parts are missing');
assert(!model.meshes.some(mesh => mesh.name.startsWith('C02-entrance-marker')), 'C02: removed entrance stone or base returned');
assert(!model.group.getObjectByName('C02-wing-recessed-volume'), 'C02: obsolete wing mass returned');
assert(!model.group.getObjectByName('C02-name-plinth'), 'C02: oversized foreground title plaque returned');
assert(model.meshes.filter(m => /C02-side-window-/.test(m.name)).length === 7, 'C02: sparse side openings changed');
const roofBounds = new THREE.Box3().setFromObject(roof);
const equipmentBounds = new THREE.Box3().setFromObject(equipment);
assert(Math.abs(roofBounds.max.y-equipmentBounds.min.y)<1e-4, 'C02: roof equipment does not rest on the roof');
const modelBounds = new THREE.Box3().setFromObject(model.group);
assert(Math.abs(modelBounds.min.y)<1e-4 && Math.abs(modelBounds.max.y-20.5)<1e-3, 'C02: overall height or ground datum changed');
for (const mesh of model.meshes) {
  assert.equal(mesh.userData.id, 'C02', 'C02: lost building metadata');
  for (const value of mesh.geometry.attributes.position.array) assert(Number.isFinite(value));
}
reports.push({ id: 'C02', openProbes, sideWindows: 7, overallHeight: modelBounds.max.y,
  openingTaper: [xEdgesAtHeight(leftPier, OUTER_OPENING_HEIGHT), xEdgesAtHeight(leftPier, 0)],
  innerPortalSlope: [xEdgesAtHeight(leftJamb, INNER_PORTAL_HEIGHT), xEdgesAtHeight(leftJamb, 0)], meshes: model.meshes.length });
console.log(JSON.stringify({ ok: true, reports }, null, 2));