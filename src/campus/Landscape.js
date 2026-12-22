import { crossings,addPedestrianDetails } from './Pedestrian.js';
import { planRoadside } from './RoadPlanting.js';
import * as THREE from 'three';
import data from './campusLandscape.js';
import greenData from '../../_ref/green-v2.json';
import buildingData from '../../_ref/buildings-v2.json';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { COLORS } from '../core/Config.js';
import { heightAt, drapeGeometry } from './Terrain.js';
import { stadiumBoundary } from './SiteLayout.js';
import { TrackFence } from './TrackFence.js';
import { addForecourts } from './Forecourts.js';
import { MingLake } from './MingLake.js';
import { getLakeLayout } from './Terrain.js';
import { MING_LAKE } from './LakeSite.js';
import { RoadNetwork } from './RoadNetwork.js';
import { Greenery } from './Greenery.js';
import { SportsCourts } from './SportsCourts.js';
import { getWallPath } from './WallPath.js';
import { gatePortals } from './CampusGates.js';

// 道路、水体、田径场、树木
function shapeFromXZ(points) {
  const shape = new THREE.Shape();
  points.forEach(([x, z], index) => {
    if (index === 0) shape.moveTo(x, -z);
    else shape.lineTo(x, -z);
  });
  shape.closePath();
  return shape;
}

function rectanglePath(cx, cz, width, depth) {
  const x = width / 2;
  const z = depth / 2;
  return [[cx - x, cz - z], [cx + x, cz - z], [cx + x, cz + z], [cx - x, cz + z]];
}

function arcPath(cx, cz, radius, start, end, segments = 48, mirrorX = false) {
  const points = [];
  for (let i = 0; i <= segments; i++) {
    const a = start + ((end - start) * i) / segments;
    const x = radius * Math.cos(a) * (mirrorX ? -1 : 1);
    points.push([cx + x, cz + radius * Math.sin(a)]);
  }
  return points;
}

function circlePath(cx, cz, radius, segments = 64) {
  return arcPath(cx, cz, radius, 0, Math.PI * 2, segments).slice(0, -1);
}


function ribbonGeometry(input, width, closed = false) {
  const points = input.filter((point, index) => index === 0 || Math.hypot(point[0] - input[index - 1][0], point[1] - input[index - 1][1]) > 1e-5);
  if (closed && points.length > 2 && Math.hypot(points[0][0] - points.at(-1)[0], points[0][1] - points.at(-1)[1]) < 1e-5) points.pop();
  if (points.length < 2) return new THREE.BufferGeometry();
  const half = width / 2;
  const edges = points.map((point, index) => {
    const previous = closed ? points[(index - 1 + points.length) % points.length] : points[Math.max(0, index - 1)];
    const next = closed ? points[(index + 1) % points.length] : points[Math.min(points.length - 1, index + 1)];
    const d0 = [point[0] - previous[0], point[1] - previous[1]];
    const d1 = [next[0] - point[0], next[1] - point[1]];
    const l0 = Math.hypot(...d0) || 1;
    const l1 = Math.hypot(...d1) || 1;
    const n0 = [-d0[1] / l0, d0[0] / l0];
    const n1 = [-d1[1] / l1, d1[0] / l1];
    let mx = n0[0] + n1[0];
    let mz = n0[1] + n1[1];
    const miter = Math.hypot(mx, mz);
    if (miter < 1e-5) {
      mx = n1[0] * half;
      mz = n1[1] * half;
    } else {
      mx /= miter;
      mz /= miter;
      const denominator = Math.max(0.25, mx * n1[0] + mz * n1[1]);
      const length = Math.min(half / denominator, half * 4);
      mx *= length;
      mz *= length;
    }
    return [[point[0] + mx, point[1] + mz], [point[0] - mx, point[1] - mz]];
  });
  const positions = [];
  const count = closed ? points.length : points.length - 1;
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % points.length;
    const [left0, right0] = edges[i];
    const [left1, right1] = edges[j];
    positions.push(
      left0[0], 0, left0[1], left1[0], 0, left1[1], right0[0], 0, right0[1],
      left1[0], 0, left1[1], right1[0], 0, right1[1], right0[0], 0, right0[1]
    );
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}
export class Landscape {
  constructor(scene, campus) {
    this.group = new THREE.Group();
    scene.add(this.group);

    this.addRoads();
    this.addWater();
    this.addTracks();
    this.addCourts();
    this.lake = new MingLake(this.group, getLakeLayout());
    this.forecourts = addForecourts(this.group, campus, data.roads, buildingData.buildings);
    const portals = this.forecourts.map(court => court.connection);
    for (const fence of this.trackFences) portals.push(fence.layout.gate.roadEnds);
    for (const stair of getLakeLayout()?.stairs || []) {
      const dx = stair.head[0] - stair.foot[0], dz = stair.head[1] - stair.foot[1], length = Math.hypot(dx, dz);
      const nx = -dz / length * stair.width / 2, nz = dx / length * stair.width / 2;
      portals.push([[stair.head[0] + nx, stair.head[1] + nz], [stair.head[0] - nx, stair.head[1] - nz]]);
    }
    const walks=crossings(data.roads,this.forecourts);
    portals.push(...walks.flatMap(w=>w.openings));
    // 校门门洞：断开路缘石与步道
    portals.push(...gatePortals(getWallPath(buildingData.meta.boundary_m),data.roads));
    // 北门门内广场南缘：铺装直接接到 2 号路车行道，路缘石与步道沿广场正面断开
    portals.push([[-9,-447.8],[42,-447.55]],[[42,-447.55],[87.5,-447.3]]);
    this.roadNetwork.addEdges(portals);
    addPedestrianDetails(this,walks);
    this.addLawns(campus);
    // 散点树抽稀：原数据成行成列密植（1187 株），按稳定哈希保留约 60% 并校验最小间距，避免遮天蔽日。
    this.scatterTrees = thinScatterTrees(data.trees, 0.6, 5.5);
    // 路侧绿化方案（行道树逐路树种 + 绿篱/灌木位置）：先定位置，再交给 Greenery 落树和灌木。
    this.roadside = planRoadside({ roads: data.roads, constraints: this.greenery.constraints, lawnLayout: this.greenery.layout, existing: this.scatterTrees, portals });
    this.addTrees();
  }

  addLawns(campus) {
    this.greenery = new Greenery(this.group, { land: data, buildingData, greenData, campus,
      roadNetwork: this.roadNetwork, forecourts: this.forecourts, lake: getLakeLayout() });
  }

  addRoads() {
    this.roadNetwork = new RoadNetwork(this.group, data.roads, {
      exclude: getLakeLayout() ? [MING_LAKE.promenadeRoad] : [],
    });
  }

  addRibbon(points, width, material, { x = 0, z = 0, y = 0, rotation = 0, closed = false } = {}) {
    const geometry = ribbonGeometry(points, width, closed);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotation;
    this.group.add(mesh);
    drapeGeometry(geometry, mesh);
    return mesh;
  }

  addWater() {
    const material = new THREE.MeshStandardMaterial({ color: COLORS.water, roughness: 0.88, metalness: 0, side: THREE.DoubleSide });
    material.userData.surface = 'water';
    const bankMaterial = new THREE.MeshStandardMaterial({ color: 0x9ca19a, roughness: 0.94, side: THREE.DoubleSide });

    for (const pond of data.water) {
      if (getLakeLayout() && pond.id === MING_LAKE.id) continue;
      const points = pond.polygon || Array.from({ length: 64 }, (_, i) => {
        const a = (i / 64) * Math.PI * 2;
        return [Math.cos(a) * pond.width / 2, Math.sin(a) * pond.depth / 2];
      });
      const geometry = new THREE.ShapeGeometry(shapeFromXZ(points), 1);
      geometry.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(pond.x || 0, 0.26, pond.z || 0);
      mesh.name='library-water';
      this.mirrorShore=points;
      mesh.userData.keepGeometry=true;
      mesh.rotation.y = -THREE.MathUtils.degToRad(pond.rotation || 0);
      mesh.receiveShadow = true;
      drapeGeometry(geometry, mesh);
      this.group.add(mesh);
      if (pond.polygon) this.addRibbon(points, 0.65, bankMaterial, { y: 0.29, closed: true });
    }
  }

  addTracks() {
    const apronMaterial = new THREE.MeshStandardMaterial({ color: COLORS.trackApron, roughness: 0.9 });
    const surfaceMaterial = new THREE.MeshStandardMaterial({ color: COLORS.trackSurface, roughness: 0.94 });
    const infieldMaterial = new THREE.MeshStandardMaterial({ color: COLORS.trackInfield, roughness: 1 });
    infieldMaterial.userData.surface = 'field';
    const laneMaterial = new THREE.MeshStandardMaterial({ color: 0xe8e5db, roughness: 0.95, side: THREE.DoubleSide });
    const fieldLineMaterial = new THREE.MeshStandardMaterial({ color: 0xe9ebe2, roughness: 0.95, side: THREE.DoubleSide });
    const goalMaterial = new THREE.MeshStandardMaterial({ color: 0xe3e5df, roughness: 0.8, metalness: 0.1 });
    const laneWidth = 1.22;

    for (const track of data.tracks) {
      const layers = [
        { width: track.width + 8, depth: track.depth + 8, material: apronMaterial, y: 0.3 },
        { width: track.width, depth: track.depth, material: surfaceMaterial, y: 0.38 },
        { width: track.width - 22, depth: track.depth - 22, material: infieldMaterial, y: 0.6 },
      ];
      for (const layer of layers) {
        const geometry = new THREE.ShapeGeometry(stadiumShape(layer.width, layer.depth), 24);
        geometry.rotateX(-Math.PI / 2);
        const mesh = new THREE.Mesh(geometry, layer.material);
        mesh.position.set(track.x, layer.y, track.z);
        mesh.rotation.y = -THREE.MathUtils.degToRad(track.rotation || 0);
        mesh.receiveShadow = true;
        drapeGeometry(geometry, mesh);
        this.group.add(mesh);
      }

      const rotation = -THREE.MathUtils.degToRad(track.rotation || 0);
      for (let lane = 0; lane <= 8; lane++) {
        const width = track.width - 22 + lane * laneWidth * 2;
        const depth = track.depth - 22 + lane * laneWidth * 2;
        this.addRibbon(stadiumBoundary(width, depth, 40), 0.12, laneMaterial, {
          x: track.x, z: track.z, y: 0.405, rotation, closed: true,
        });
      }

      // 足球场、边线、半场线、罚球区和球门均按南北向主轴布置。
      const fieldWidth = 64;
      const fieldLength = 100;
      const halfW = fieldWidth / 2;
      const halfL = fieldLength / 2;
      const line = (points, closed = false, width = 0.14) => this.addRibbon(points, width, fieldLineMaterial, {
        x: track.x, z: track.z, y: 0.64, rotation, closed,
      });
      line(rectanglePath(0, 0, fieldWidth, fieldLength), true);
      line([[-halfW, 0], [halfW, 0]]);
      line(circlePath(0, 0, 9.15, 72), true);
      for (const side of [-1, 1]) {
        line(rectanglePath(0, side * (halfL - 16.5 / 2), 40.32, 16.5), true);
        line(rectanglePath(0, side * (halfL - 5.5 / 2), 18.32, 5.5), true);
        line(circlePath(0, side * (halfL - 11), 0.22, 24), true, 0.18);
        const arc = side < 0
          ? arcPath(0, side * (halfL - 11), 9.15, Math.PI * 0.205, Math.PI * 0.795, 28)
          : arcPath(0, side * (halfL - 11), 9.15, Math.PI * 1.205, Math.PI * 1.795, 28);
        line(arc, false, 0.14);

        const goalGroup = new THREE.Group();
        goalGroup.position.set(track.x, 0.62, track.z);
        goalGroup.rotation.y = rotation;
        this.group.add(goalGroup);
        for (const postX of [-3.66, 3.66]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.44, 0.12), goalMaterial);
          post.position.set(postX, 1.22, side * (halfL + 0.12));
          goalGroup.add(post);
        }
        const crossbar = new THREE.Mesh(new THREE.BoxGeometry(7.44, 0.12, 0.12), goalMaterial);
        crossbar.position.set(0, 2.44, side * (halfL + 0.12));
        goalGroup.add(crossbar);
      }
    }
    this.addGrandstand();
    this.trackFences = data.tracks.map(track => new TrackFence(this.group, track, data.grandstand, data.roads));
  }

  addGrandstand() {
    const g = data.grandstand;
    if (!g) return;

    const seatsRed = new THREE.MeshStandardMaterial({ color: 0xac4038, roughness: 0.85 });
    const seatsBlue = new THREE.MeshStandardMaterial({ color: 0x2c8a96, roughness: 0.85 });
    const concrete = new THREE.MeshStandardMaterial({ color: 0xc4c5be, roughness: 0.95, side: THREE.DoubleSide });
    const aisleMaterial = new THREE.MeshStandardMaterial({ color: 0x9b9d98, roughness: 0.95 });
    const podiumMaterial = new THREE.MeshStandardMaterial({ color: 0x8f3c33, roughness: 0.85 });
    const bannerMaterial = new THREE.MeshStandardMaterial({ color: 0xc23a2e, roughness: 0.8 });
    const darkMaterial = new THREE.MeshStandardMaterial({ color: 0x34383a, roughness: 0.9 });
    const roofTop = new THREE.MeshStandardMaterial({ color: 0xcfd3d2, roughness: 0.52, metalness: 0.18, side: THREE.DoubleSide });
    const roofUnder = new THREE.MeshStandardMaterial({ color: 0x484d50, roughness: 0.92, side: THREE.DoubleSide });
    const steel = new THREE.MeshStandardMaterial({ color: 0xd4d8d6, roughness: 0.62, metalness: 0.22 });
    const trimMaterial = new THREE.MeshStandardMaterial({ color: 0xeceeed, roughness: 0.55, side: THREE.DoubleSide });

    const rise = 0.45;
    const tierDepth = g.depth / g.tiers;
    const frontX = g.depth / 2;
    const backX = -g.depth / 2;
    const L = g.length;

    // 以看台中心为原点建组，便于整体平移/旋转。
    // 看台是 80m 长的刚性结构：基准高度取占地范围内的最高地形（只取中心会把低端埋进坡里），
    // 低端露出的空隙用一段混凝土基座封住。
    const rot = -THREE.MathUtils.degToRad(g.rotation || 0);
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    let top = -Infinity;
    let low = Infinity;
    for (const lx of [frontX, backX - 1.4]) {
      for (const lz of [-L / 2, 0, L / 2]) {
        // 组内局部坐标 → 世界坐标（绕 y 旋转 rot）
        const wx = g.x + lx * cos + lz * sin;
        const wz = g.z - lx * sin + lz * cos;
        const h = heightAt(wx, wz);
        if (h > top) top = h;
        if (h < low) low = h;
      }
    }
    const group = new THREE.Group();
    group.position.set(g.x, top, g.z);
    group.rotation.y = rot;
    this.group.add(group);

    const add = (geometry, material, x = 0, y = 0, z = 0, cast = true) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      group.add(mesh);
      return mesh;
    };
    const box = (w, h, d, material, x, y, z, cast = true) =>
      add(new THREE.BoxGeometry(w, h, d), material, x, y, z, cast);
    const strip = (positions, material, cast = false) => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.computeVertexNormals();
      return add(geometry, material, 0, 0, 0, cast);
    };
    // 一堆盒子烘成一个网格（[cx, cy, cz, w, h, d] 列表），座椅这种上千个的小件用它
    const unit = new THREE.BoxGeometry(1, 1, 1).toNonIndexed().attributes.position.array;
    const bakeBoxes = (list, material, cast = false) => {
      const positions = new Float32Array(list.length * unit.length);
      let k = 0;
      for (const [cx, cy, cz, w, h, d] of list) {
        for (let i = 0; i < unit.length; i += 3) {
          positions[k++] = cx + unit[i] * w;
          positions[k++] = cy + unit[i + 1] * h;
          positions[k++] = cz + unit[i + 2] * d;
        }
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.computeVertexNormals();
      return add(geometry, material, 0, 0, 0, cast);
    };
    // 任意两点间的方管杆件烘成一个网格（钢桁架用）：[x1,y1,z1, x2,y2,z2, 截面边长]
    const bakeStruts = (list, material, cast = false) => {
      const unitPos = new THREE.BoxGeometry(1, 1, 1).toNonIndexed().attributes.position.array;
      const positions = new Float32Array(list.length * unitPos.length);
      const va = new THREE.Vector3(), vb = new THREE.Vector3(), dir = new THREE.Vector3();
      const mid = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), quat = new THREE.Quaternion();
      const mat = new THREE.Matrix4(), scale = new THREE.Vector3(), p = new THREE.Vector3();
      let k = 0;
      for (const [sx, sy, sz, ex, ey, ez, t = 0.14] of list) {
        va.set(sx, sy, sz);
        vb.set(ex, ey, ez);
        dir.subVectors(vb, va);
        const len = dir.length();
        if (len < 1e-4) continue;
        mid.addVectors(va, vb).multiplyScalar(0.5);
        quat.setFromUnitVectors(up, dir.normalize());
        mat.compose(mid, quat, scale.set(t, len, t));
        for (let i = 0; i < unitPos.length; i += 3) {
          p.set(unitPos[i], unitPos[i + 1], unitPos[i + 2]).applyMatrix4(mat);
          positions[k++] = p.x;
          positions[k++] = p.y;
          positions[k++] = p.z;
        }
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions.subarray(0, k), 3));
      geometry.computeVertexNormals();
      return add(geometry, material, 0, 0, 0, cast);
    };

    if (top - low > 0.05) {
      const plinthHeight = top - (low - 0.6);
      box(frontX - (backX - 1.4), plinthHeight, L, concrete, (frontX + backX - 1.4) / 2, -plinthHeight / 2, 0);
    }

    // 坐席：两端蓝、中间红（红区约 30%），红蓝之间留 1.6m 混凝土台阶通道
    const redHalf = 0.16 * L;
    const aisleHalf = 0.8;
    const bands = [
      { from: -L / 2, to: -redHalf - aisleHalf, material: seatsBlue },
      { from: -redHalf - aisleHalf, to: -redHalf + aisleHalf, material: null },
      { from: -redHalf + aisleHalf, to: redHalf - aisleHalf, material: seatsRed },
      { from: redHalf - aisleHalf, to: redHalf + aisleHalf, material: null },
      { from: redHalf + aisleHalf, to: L / 2, material: seatsBlue },
    ];
    const seatPitch = 0.52;
    const seatLists = new Map([
      [seatsBlue, []],
      [seatsRed, []],
    ]);
    for (let i = 0; i < g.tiers; i++) {
      const h = rise * (i + 1);
      const x = frontX - (i + 0.5) * tierDepth;
      for (const band of bands) {
        const length = band.to - band.from;
        const zc = (band.from + band.to) / 2;
        if (!band.material) {
          // 台阶通道：混凝土踏步 + 每级前面加半级
          box(tierDepth, h, length, aisleMaterial, x, h / 2, zc, false);
          const hs = rise * (i + 0.5);
          box(tierDepth / 2, hs, length, aisleMaterial, frontX - i * tierDepth - tierDepth / 4, hs / 2, zc, false);
          continue;
        }
        // 混凝土台阶 + 台阶后半部的一把把座椅（0.46m 宽，间距 0.52m）
        box(tierDepth, h, length, concrete, x, h / 2, zc);
        const n = Math.floor((length - 0.3) / seatPitch);
        const start = zc - ((n - 1) * seatPitch) / 2;
        for (let k = 0; k < n; k++) {
          seatLists.get(band.material).push([frontX - (i + 1) * tierDepth + 0.42, h + 0.19, start + k * seatPitch, 0.46, 0.38, 0.46]);
        }
      }
    }
    for (const [material, list] of seatLists) bakeBoxes(list, material);

    // 前沿深红矮墙（全通长，实拍前沿为红褐色墙裙 + 白色标语板）+ 中央红横幅
    box(0.34, 1.3, L, podiumMaterial, frontX + 0.17, 0.65, 0);
    for (const z of [-L * 0.3, L * 0.3]) {
      box(0.06, 0.62, 9.5, new THREE.MeshStandardMaterial({ color: 0xe9e6de, roughness: 0.8 }), frontX + 0.37, 0.78, z, false);
    }
    box(0.1, 0.85, redHalf * 2 - 1.2, bannerMaterial, frontX + 0.4, 0.72, 0, false);

    // 中央主席台
    box(4.6, 2.6, 12, podiumMaterial, frontX - 2.3, 1.3, 0);

    // 看台后墙：下部实体墙（高至最高排 + 栏板），上部为镂空柱廊——白色方柱 + 通长横梁，柱间透出后方绿树
    const wallH = rise * g.tiers + 0.9;
    const wallX = backX - 0.6;
    box(1.2, wallH, L, concrete, wallX, wallH / 2, 0);
    box(0.8, 0.62, L, concrete, wallX, wallH + 0.31, 0);
    // 背面一层门洞
    const openings = [];
    for (let k = 0; k < 10; k++) {
      const z = -L / 2 + 4 + k * 8;
      openings.push([backX - 1.22, 1.25, z, 0.08, 2.5, 2.2]);
    }
    bakeBoxes(openings, darkMaterial);

    // 拱形大顶棚：参照实拍——大跨度弧形棚，中线高挑、两端低垂，前檐向场地大挑出
    const halfL = L / 2 + 4.2;
    const x1 = frontX + 4.8;
    const x0At = (u) => backX - 2.4 - 1.6 * (1 - (2 * u - 1) ** 2);
    const roofBaseY = 9.4;
    const roofRise = 8.0;
    const tilt = 1.6;
    const camber = 0.55;
    const thick = 0.55;
    const NU = 32;
    const NV = 10;
    const roofY = (u, v) => roofBaseY + roofRise * (1 - (2 * u - 1) ** 2) + tilt * v + camber * Math.sin(Math.PI * v);
    const pt = (i, j, dy) => {
      const u = i / NU;
      const v = j / NV;
      const xa = x0At(u);
      return [xa + (x1 - xa) * v, roofY(u, v) + dy, -halfL + 2 * halfL * u];
    };
    const surface = (dy) => {
      const positions = [];
      const indices = [];
      for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) positions.push(...pt(i, j, dy));
      for (let j = 0; j < NV; j++) {
        for (let i = 0; i < NU; i++) {
          const a = j * (NU + 1) + i;
          const b = a + 1;
          const c = a + NU + 1;
          const d = c + 1;
          indices.push(a, b, c, b, d, c);
        }
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setIndex(indices);
      geometry.computeVertexNormals();
      return geometry;
    };
    add(surface(0), roofTop);
    add(surface(-thick), roofUnder, 0, 0, 0, false);

    const bandPositions = [];
    const quad = (a, b, c, d) => bandPositions.push(...a, ...b, ...c, ...a, ...c, ...d);
    // 前檐做加厚白色封边（实拍前缘为一条醒目的白色弧形檐口）
    const eaveDrop = thick + 0.28;
    for (let i = 0; i < NU; i++) {
      quad(pt(i, NV, 0), pt(i + 1, NV, 0), pt(i + 1, NV, -eaveDrop), pt(i, NV, -eaveDrop));
      quad(pt(i, 0, 0), pt(i + 1, 0, 0), pt(i + 1, 0, -thick), pt(i, 0, -thick));
    }
    for (let j = 0; j < NV; j++) {
      const d0 = j === NV - 1 ? eaveDrop : thick;
      quad(pt(0, j, 0), pt(0, j + 1, 0), pt(0, j + 1, -d0), pt(0, j, -thick));
      quad(pt(NU, j, 0), pt(NU, j + 1, 0), pt(NU, j + 1, -d0), pt(NU, j, -thick));
    }
    strip(bandPositions, trimMaterial);

    // 柱廊立柱：沿后墙等距布置，从横梁顶直抵棚底
    const bays = 15;
    for (let k = 0; k <= bays; k++) {
      const z = -L / 2 + (L * k) / bays;
      const uC = (z + halfL) / (2 * halfL);
      const xa = x0At(uC);
      const yb = roofY(uC, (wallX - xa) / (x1 - xa)) - thick;
      const h = Math.max(0.7, yb - (wallH + 0.62));
      box(0.62, h, 0.62, concrete, wallX, wallH + 0.62 + h / 2, z);
    }

    // 棚下钢桁架：浅色钢管空间桁架（3 道纵向拱形主桁架 + 横向三角桁架肋 + 纵向细檩条），贴在深灰棚底下方
    const truss = [];
    const seg = 32;
    const zAt = (u) => -halfL + 2 * halfL * u;
    // 纵向拱形主桁架：上弦贴棚底、下弦低 0.95m，竖杆 + 交替斜腹杆
    for (const v of [0.2, 0.5, 0.8]) {
      const xAt = (u) => { const xa = x0At(u); return xa + (x1 - xa) * v; };
      const yTop = (u) => roofY(u, v) - thick - 0.09;
      for (let i = 0; i < seg; i++) {
        const ua = i / seg, ub = (i + 1) / seg;
        const xa = xAt(ua), xb = xAt(ub), ya = yTop(ua), yb = yTop(ub), za = zAt(ua), zb = zAt(ub);
        truss.push([xa, ya, za, xb, yb, zb, 0.18]);
        truss.push([xa, ya - 0.95, za, xb, yb - 0.95, zb, 0.15]);
        truss.push([xa, ya - 0.06, za, xa, ya - 0.92, za, 0.12]);
        if (i % 2 === 0) truss.push([xa, ya - 0.9, za, xb, yb - 0.1, zb, 0.11]);
        else truss.push([xa, ya - 0.1, za, xb, yb - 0.9, zb, 0.11]);
      }
    }
    // 横向（进深方向）三角桁架肋：每 ~4.6m 一道，随弧面起伏，上下弦 + 交叉腹杆
    const nRibs = 19;
    for (let r = 0; r <= nRibs; r++) {
      const u = r / nRibs;
      const xa = x0At(u);
      const z = zAt(u);
      const yT = (x) => roofY(u, (x - xa) / (x1 - xa)) - thick - 0.08;
      const nBay = 5;
      const drop = 0.55;
      for (let b = 0; b < nBay; b++) {
        const x0b = xa + ((x1 - xa) * b) / nBay;
        const x1b = xa + ((x1 - xa) * (b + 1)) / nBay;
        const y0 = yT(x0b), y1 = yT(x1b);
        truss.push([x0b, y0, z, x1b, y1, z, 0.12]);
        truss.push([x0b, y0 - drop, z, x1b, y1 - drop, z, 0.11]);
        if (b === 0) truss.push([x0b, y0 - 0.05, z, x0b, y0 - drop, z, 0.11]);
        if (b % 2 === 0) truss.push([x0b, y0 - drop, z, x1b, y1 - 0.06, z, 0.1]);
        else truss.push([x0b, y0 - 0.06, z, x1b, y1 - drop, z, 0.1]);
      }
      const xe = x1, ye = yT(xe);
      truss.push([xe, ye - 0.05, z, xe, ye - drop, z, 0.11]);
    }
    // 纵向细檩条
    for (const v of [0.08, 0.35, 0.65, 0.92]) {
      const xAt = (u) => { const xa = x0At(u); return xa + (x1 - xa) * v; };
      for (let i = 0; i < seg; i++) {
        const ua = i / seg, ub = (i + 1) / seg;
        truss.push([xAt(ua), roofY(ua, v) - thick - 0.04, zAt(ua), xAt(ub), roofY(ub, v) - thick - 0.04, zAt(ub), 0.1]);
      }
    }
    bakeStruts(truss, steel);

    // 两端棚脚立柱（前后各一根，撑住挑出的棚角）
    for (const s of [-1, 1]) {
      const z = s * (L / 2 + 2.0);
      const u = (z + halfL) / (2 * halfL);
      const xa = x0At(u);
      for (const x of [wallX, frontX - 0.5]) {
        const h = roofY(u, (x - xa) / (x1 - xa)) - thick;
        box(0.68, h, 0.68, concrete, x, h / 2, z);
      }
    }
  }

  addCourts() {
    this.courts = new SportsCourts(this.group, data.courts || []);
  }

  addTrees() {
    this.greenery.addTrees(this.scatterTrees, this.roadside);
    this.greenery.addShrubs(this.roadside?.shrubs);
    this.greenery.addTreePits(this.roadside?.streetTrees);
  }
}

// 散点树抽稀：稳定哈希决定保留（同输入结果一致），并保证保留树之间不小于 minDist。
function thinScatterTrees(trees, keep = 0.6, minDist = 5.5) {
  const kept = [];
  trees.forEach((t, i) => {
    const h = (Math.imul(i + 17, 2654435761) >>> 0) / 4294967296;
    if (h >= keep) return;
    if (kept.some(k => Math.hypot(k[0] - t[0], k[1] - t[1]) < minDist)) return;
    kept.push(t);
  });
  return kept;
}

// 体育场形轮廓：长轴沿 z，两端半圆、两侧直道
function stadiumShape(width, depth) {
  return shapeFromXZ(stadiumBoundary(width, depth));
}
