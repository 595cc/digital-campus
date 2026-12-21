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

    const seatsRed = new THREE.MeshStandardMaterial({ color: 0xa84a3f, roughness: 0.85 });
    const seatsBlue = new THREE.MeshStandardMaterial({ color: 0x328578, roughness: 0.85 });
    const concrete = new THREE.MeshStandardMaterial({ color: 0xb9bdb9, roughness: 0.95, side: THREE.DoubleSide });
    const aisleMaterial = new THREE.MeshStandardMaterial({ color: 0x979c99, roughness: 0.95 });
    const podiumMaterial = new THREE.MeshStandardMaterial({ color: 0x8d3b31, roughness: 0.85 });
    const bannerMaterial = new THREE.MeshStandardMaterial({ color: 0xc23a2e, roughness: 0.8 });
    const darkMaterial = new THREE.MeshStandardMaterial({ color: 0x3c4043, roughness: 0.9 });
    const roofTop = new THREE.MeshStandardMaterial({ color: 0xdfe2e0, roughness: 0.5, metalness: 0.15, side: THREE.DoubleSide });
    const roofUnder = new THREE.MeshStandardMaterial({ color: 0x5a6063, roughness: 0.9, side: THREE.DoubleSide });
    const steel = new THREE.MeshStandardMaterial({ color: 0xb4b9b8, roughness: 0.7, metalness: 0.2, side: THREE.DoubleSide });
    const trimMaterial = new THREE.MeshStandardMaterial({ color: 0xd2d6d4, roughness: 0.6, side: THREE.DoubleSide });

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

    // 前排栏板 + 中央横幅
    box(0.3, 1.1, L, concrete, frontX + 0.15, 0.55, 0);
    box(0.1, 0.8, redHalf * 2 - 1.6, bannerMaterial, frontX + 0.35, 0.6, 0, false);

    // 中央主席台
    box(4.6, 2.6, 12, podiumMaterial, frontX - 2.3, 1.3, 0);

    // 看台后墙（顶棚后支点）+ 背面门洞/高窗 + 内侧（最高排后面）门洞
    box(1.4, 8.4, L, concrete, backX - 0.7, 4.2, 0);
    const openings = [];
    for (let k = 0; k < 10; k++) {
      const z = -L / 2 + 4 + k * 8;
      openings.push([backX - 1.45, 1.2, z, 0.1, 2.4, 2.0]);
      openings.push([backX - 1.45, 5.7, z, 0.1, 1.3, 2.4]);
      openings.push([backX + 0.05, 6.6, z, 0.1, 2.2, 3.0]);
    }
    bakeBoxes(openings, darkMaterial);

    // 拱形顶棚：拱跨全长（两端各挑出 3.5m），前缘比后缘高 1.2m，后缘平面向外凸 1.4m；棚顶/棚底两层 + 四周封边
    const halfL = L / 2 + 3.5;
    const x1 = frontX + 3.6;
    const x0At = (u) => backX - 2.6 - 1.4 * (1 - (2 * u - 1) ** 2);
    const roofBaseY = 8.8;
    const roofRise = 5.0;
    const tilt = 1.2;
    const thick = 0.6;
    const NU = 24;
    const NV = 6;
    const roofY = (u, v) => roofBaseY + roofRise * (1 - (2 * u - 1) ** 2) + tilt * v;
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
    for (let i = 0; i < NU; i++) {
      quad(pt(i, NV, 0), pt(i + 1, NV, 0), pt(i + 1, NV, -thick), pt(i, NV, -thick));
      quad(pt(i, 0, 0), pt(i + 1, 0, 0), pt(i + 1, 0, -thick), pt(i, 0, -thick));
    }
    for (let j = 0; j < NV; j++) {
      quad(pt(0, j, 0), pt(0, j + 1, 0), pt(0, j + 1, -thick), pt(0, j, -thick));
      quad(pt(NU, j, 0), pt(NU, j + 1, 0), pt(NU, j + 1, -thick), pt(NU, j, -thick));
    }
    strip(bandPositions, trimMaterial);

    // 棚下钢梁：沿进深方向 9 道，跟着棚面倾斜
    const ribAngle = Math.atan2(tilt, x1 - (backX - 2.6 - 1.4));
    for (let k = 0; k <= 8; k++) {
      const u = k / 8;
      const xa = x0At(u);
      const rib = box(Math.hypot(x1 - xa, tilt), 0.55, 0.4, steel, (xa + x1) / 2, roofY(u, 0.5) - thick - 0.3, -halfL + 2 * halfL * u, false);
      rib.rotation.z = ribAngle;
    }

    // 沿长度方向的两道拱形檩条（竖向薄板，跟随拱线）
    for (const v of [0.3, 0.7]) {
      const positions = [];
      for (let i = 0; i < NU; i++) {
        const xa = x0At(i / NU);
        const xb = x0At((i + 1) / NU);
        const x = [xa + (x1 - xa) * v, xb + (x1 - xb) * v];
        const ya = roofY(i / NU, v) - thick - 0.05;
        const yb = roofY((i + 1) / NU, v) - thick - 0.05;
        const za = -halfL + (2 * halfL * i) / NU;
        const zb = -halfL + (2 * halfL * (i + 1)) / NU;
        positions.push(x[0], ya, za, x[1], yb, zb, x[1], yb - 0.5, zb, x[0], ya, za, x[1], yb - 0.5, zb, x[0], ya - 0.5, za);
      }
      strip(positions, steel);
    }

    // 后墙上部封到棚底（跟随拱线）
    const wallX = backX - 0.7;
    const infill = [];
    for (let i = 0; i < NU; i++) {
      const ua = i / NU;
      const ub = (i + 1) / NU;
      const za = -halfL + 2 * halfL * ua;
      const zb = -halfL + 2 * halfL * ub;
      if (Math.abs(za) >= L / 2 && Math.abs(zb) >= L / 2) continue;
      const xa = x0At(ua);
      const xb = x0At(ub);
      const ya = roofY(ua, (wallX - xa) / (x1 - xa)) - thick;
      const yb = roofY(ub, (wallX - xb) / (x1 - xb)) - thick;
      infill.push(wallX, 8.4, za, wallX, yb, zb, wallX, 8.4, zb, wallX, 8.4, za, wallX, ya, za, wallX, yb, zb);
    }
    strip(infill, concrete);

    // 两端立柱（棚脚）
    for (const s of [-1, 1]) {
      const z = s * (L / 2 + 1.6);
      const u = (z + halfL) / (2 * halfL);
      const xa = x0At(u);
      for (const x of [backX - 0.7, frontX - 0.6]) {
        const h = roofY(u, (x - xa) / (x1 - xa)) - thick;
        box(0.7, h, 0.7, concrete, x, h / 2, z);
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
