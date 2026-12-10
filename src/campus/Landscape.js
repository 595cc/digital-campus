import * as THREE from 'three';
import data from '../../_ref/landscape-v2.json';
import greenData from '../../_ref/green-v2.json';
import buildingData from '../../_ref/buildings-v2.json';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { COLORS } from '../core/Config.js';
import { heightAt, drapeGeometry, isCampusSlope } from './Terrain.js';

// 道路、水体、田径场、树木
export class Landscape {
  constructor(scene) {
    this.group = new THREE.Group();
    scene.add(this.group);

    this.addRoads();
    this.addWater();
    this.addTracks();
    this.addCourts();
    this.addLawns();
    this.addTrees();
  }

  // 草坪/林下地面：卫星植被掩膜矢量化（tools/build-green.py → _ref/green-v2.json），白模阶段平涂。
  // 默认模式用全部绿地（山上是平的林下地面）；坡面模式只用山外平地部分，山上由地形 hillGrass 着色，
  // 平面草坪留在那里会被山体地形盖住。平面放在 0.19：地面 0.15 之上、路面 0.22 之下。
  addLawns() {
    const patches = isCampusSlope() ? greenData.lawnsFlat : greenData.lawns;
    const geometries = [];
    for (const patch of patches) {
      const shape = new THREE.Shape(patch.outer.map(([x, z]) => new THREE.Vector2(x, -z)));
      for (const hole of patch.holes) {
        shape.holes.push(new THREE.Path(hole.map(([x, z]) => new THREE.Vector2(x, -z))));
      }
      const geometry = new THREE.ShapeGeometry(shape);
      geometry.rotateX(-Math.PI / 2);
      geometries.push(geometry);
    }
    if (!geometries.length) return;
    const material = new THREE.MeshStandardMaterial({ color: COLORS.lawn, roughness: 1 });
    const mesh = new THREE.Mesh(mergeGeometries(geometries), material);
    mesh.position.y = 0.19;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  addRoads() {
    const material = new THREE.MeshStandardMaterial({
      color: COLORS.roads,
      roughness: 0.95,
    });

    for (const road of data.roads) {
      const half = road.width / 2;
      const positions = [];
      const points = road.points;

      for (let i = 0; i < points.length - 1; i++) {
        const [ax, az] = points[i];
        const [bx, bz] = points[i + 1];
        const dx = bx - ax;
        const dz = bz - az;
        const len = Math.hypot(dx, dz) || 1;
        const nx = (-dz / len) * half;
        const nz = (dx / len) * half;

        // 坡面模式下按 6m 细分：否则长路段只抬两端，中间一段会切进山丘里被地面盖住。
        // 横向也要细分：路面只有两条边取高，地面在路中间拱起来时路面会被盖住。
        const steps = isCampusSlope() ? Math.max(1, Math.ceil(len / 6)) : 1;
        const wsteps = isCampusSlope() ? Math.max(1, Math.ceil(road.width / 6)) : 1;
        for (let s = 0; s < steps; s++) {
          const x0 = ax + (dx * s) / steps;
          const z0 = az + (dz * s) / steps;
          const x1 = ax + (dx * (s + 1)) / steps;
          const z1 = az + (dz * (s + 1)) / steps;
          for (let t = 0; t < wsteps; t++) {
            // 横向第 t 条带：t=0 是 +n 侧，t=wsteps 是 -n 侧（wsteps=1 时与默认模式顶点顺序一致）
            const f0 = 1 - (2 * t) / wsteps;
            const f1 = 1 - (2 * (t + 1)) / wsteps;
            positions.push(
              x0 + nx * f0, 0, z0 + nz * f0,
              x1 + nx * f0, 0, z1 + nz * f0,
              x0 + nx * f1, 0, z0 + nz * f1,
              x1 + nx * f0, 0, z1 + nz * f0,
              x1 + nx * f1, 0, z1 + nz * f1,
              x0 + nx * f1, 0, z0 + nz * f1
            );
          }
        }
      }

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.computeVertexNormals();
      const mesh = new THREE.Mesh(geometry, material);
      // 坡面模式下再抬 6cm：地面是 6m 三角面线性插值，路面按顶点取高，贴合留点余量
      mesh.position.y = isCampusSlope() ? 0.28 : 0.22;
      mesh.receiveShadow = true;
      drapeGeometry(geometry, mesh);
      this.group.add(mesh);
    }
  }

  addWater() {
    const material = new THREE.MeshStandardMaterial({
      color: COLORS.water,
      roughness: 0.22,
      metalness: 0.08,
    });

    for (const pond of data.water) {
      const shape = new THREE.Shape();
      shape.absellipse(0, 0, pond.width / 2, pond.depth / 2, 0, Math.PI * 2);
      const geometry = new THREE.ShapeGeometry(shape, 48);
      geometry.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(pond.x, 0.26, pond.z);
      mesh.rotation.y = -(pond.rotation || 0) * (Math.PI / 180);
      mesh.receiveShadow = true;
      drapeGeometry(geometry, mesh);
      this.group.add(mesh);
    }
  }

  addTracks() {
    // 缓冲带为混凝土外沿，面层为橡胶颗粒，粗糙度按材质区分
    const apronMaterial = new THREE.MeshStandardMaterial({ color: COLORS.trackApron, roughness: 0.9 });
    const surfaceMaterial = new THREE.MeshStandardMaterial({ color: COLORS.trackSurface, roughness: 0.94 });
    const infieldMaterial = new THREE.MeshStandardMaterial({ color: COLORS.trackInfield, roughness: 1 });

    for (const track of data.tracks) {
      // 跑道为“两直道 + 两半圆”的体育场形，不再是椭圆
      const layers = [
        { width: track.width + 8, depth: track.depth + 8, material: apronMaterial, y: 0.1 },
        { width: track.width, depth: track.depth, material: surfaceMaterial, y: 0.38 },
        { width: track.width - 22, depth: track.depth - 22, material: infieldMaterial, y: 0.6 },
      ];

      for (const layer of layers) {
        const shape = stadiumShape(layer.width, layer.depth);
        const geometry = new THREE.ShapeGeometry(shape, 24);
        geometry.rotateX(-Math.PI / 2);
        const mesh = new THREE.Mesh(geometry, layer.material);
        mesh.position.set(track.x, layer.y, track.z);
        mesh.rotation.y = -THREE.MathUtils.degToRad(track.rotation || 0);
        mesh.receiveShadow = true;
        drapeGeometry(geometry, mesh);
        this.group.add(mesh);
      }
    }

    this.addGrandstand();
  }

  // 西侧观众席：拱形大顶棚 + 蓝/红分区阶梯坐席 + 中央主席台 + 前排栏板与横幅
  // 依据实景照片（校运会正面全景、2020 校运会侧前方近景、2025 运动会侧前方、五四仪式正面、招生航拍俯视、新校区航拍斜视）：
  //   - 顶棚是沿看台长度方向的浅拱：拱脚落在两端立柱，中部比两端高约 5m；前缘比后缘高约 1.2m，后缘平面略向外凸
  //   - 棚顶浅灰白、棚底深灰，棚下能看到沿进深方向的钢梁和沿长度方向的拱形檩条；看台背面封到棚底
  //   - 坐席是混凝土台阶上的一把把座椅：两端蓝色、中间红色（红区约占全长 30%），红蓝之间是混凝土台阶通道
  //   - 中央主席台在前排，红色台体；前排栏板上挂红底横幅；后墙背面有门洞和高窗
  addGrandstand() {
    const g = data.grandstand;
    if (!g) return;

    const seatsRed = new THREE.MeshStandardMaterial({ color: 0xa84a3f, roughness: 0.85 });
    const seatsBlue = new THREE.MeshStandardMaterial({ color: 0x4580b0, roughness: 0.85 });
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
    const palette = {
      tennis: { base: 0x4f7d57, cell: 0x4a6fa0 },
      basketball: { base: 0xa8664e, cell: 0x8f9d86 },
    };
    const lineMaterial = new THREE.LineBasicMaterial({ color: 0xf2f4f0 });

    for (const court of data.courts || []) {
      const colors = palette[court.kind] || palette.basketball;

      // 场地底板（人工标记轮廓）
      const shape = new THREE.Shape();
      court.polygon.forEach(([x, z], index) => {
        if (index === 0) shape.moveTo(x, -z);
        else shape.lineTo(x, -z);
      });
      shape.closePath();
      const baseGeometry = new THREE.ShapeGeometry(shape);
      baseGeometry.rotateX(-Math.PI / 2);
      const base = new THREE.Mesh(
        baseGeometry,
        new THREE.MeshStandardMaterial({ color: colors.base, roughness: 1 })
      );
      base.position.y = 0.3;
      base.receiveShadow = true;
      drapeGeometry(baseGeometry, base);
      this.group.add(base);

      // 每块球场 + 白色边线
      const cellMaterial = new THREE.MeshStandardMaterial({ color: colors.cell, roughness: 0.95 });
      for (const cell of court.cells) {
        const plane = new THREE.Mesh(
          new THREE.PlaneGeometry(cell.w, cell.d).rotateX(-Math.PI / 2),
          cellMaterial
        );
        plane.position.set(cell.x, 0.44, cell.z);
        plane.rotation.y = -cell.rot;
        plane.receiveShadow = true;
        drapeGeometry(plane.geometry, plane);
        this.group.add(plane);

        const hw = cell.w / 2;
        const hd = cell.d / 2;
        const points = [
          [-hw, 0, -hd],
          [hw, 0, -hd],
          [hw, 0, hd],
          [-hw, 0, hd],
          [-hw, 0, -hd],
        ].map(([x, y, z]) => new THREE.Vector3(x, y, z));
        const line = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(points),
          lineMaterial
        );
        line.position.set(cell.x, 0.48, cell.z);
        line.rotation.y = -cell.rot;
        drapeGeometry(line.geometry, line);
        this.group.add(line);
      }
    }
  }

  addTrees() {
    const trees = data.trees;
    const boundary = buildingData.meta.boundary_m;
    const insideCampus = (x, z) => {
      let inside = false;
      for (let i = 0, j = boundary.length - 1; i < boundary.length; j = i++) {
        const [xi, zi] = boundary[i];
        const [xj, zj] = boundary[j];
        if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
      }
      return inside;
    };
    // 两处绿山范围（与 tools/build-campus-hills.py 的 HILLS 一致）：山上和校外的树按针叶林处理，
    // 校内的行道树/庭院树按阔叶处理（实景里校内是圆冠阔叶树，山上是密林）
    const HILL_BOXES = [
      [288, 600, -181, 200],
      [120, 361, -390, -181],
    ];
    const onHill = (x, z) => HILL_BOXES.some(([x0, x1, z0, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1);

    // 针叶：两层锥形树冠 + 矮树干；阔叶：两团圆冠 + 高树干（白模阶段，只做造型，平涂色）
    const coniferCrown = mergeGeometries([
      new THREE.ConeGeometry(3.4, 6, 6).translate(0, 4.8, 0),
      new THREE.ConeGeometry(2.3, 5, 6).translate(0, 7.1, 0),
    ]);
    const coniferTrunk = new THREE.CylinderGeometry(0.3, 0.42, 2.4, 5).translate(0, 1.2, 0);
    const broadleafCrown = mergeGeometries([
      new THREE.IcosahedronGeometry(3.4, 1).scale(1, 0.82, 1).translate(0, 6, 0),
      new THREE.IcosahedronGeometry(2.1, 1).translate(1.7, 5, 0.9),
    ]);
    const broadleafTrunk = new THREE.CylinderGeometry(0.3, 0.45, 4.4, 5).translate(0, 2.2, 0);

    const conifers = [];
    const broadleafs = [];
    for (const tree of trees) {
      (insideCampus(tree[0], tree[1]) && !onHill(tree[0], tree[1]) ? broadleafs : conifers).push(tree);
    }

    const crownMaterial = new THREE.MeshStandardMaterial({ roughness: 0.95 });
    const trunkMaterial = new THREE.MeshStandardMaterial({ color: 0x6e6257, roughness: 0.95 });
    const matrix = new THREE.Matrix4();
    const color = new THREE.Color();
    const position = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const palette = COLORS.trees;

    const build = (list, crown, trunk) => {
      if (!list.length) return;
      const crownMesh = new THREE.InstancedMesh(crown, crownMaterial, list.length);
      const trunkMesh = new THREE.InstancedMesh(trunk, trunkMaterial, list.length);
      crownMesh.castShadow = true;
      crownMesh.receiveShadow = true;
      trunkMesh.castShadow = true;

      list.forEach(([x, z, radius], index) => {
        const s = (radius || 7) / 7;
        // 树冠底盘有半径：坡陡的地方只取中心高度会把底盘边缘埋进地里，
        // 取「中心 + 底盘圆周」的最高地形作树根高度。
        // 坡面模式下按树冠底盘的 5/6 个分段角取点（圆周 10 点），默认模式保持原来的 6 点取样。
        let ground = heightAt(x, z);
        const r = 3.4 * s;
        if (isCampusSlope()) {
          for (let k = 0; k < 10; k++) {
            const a = (k / 10) * Math.PI * 2;
            const h = heightAt(x + Math.sin(a) * r, z + Math.cos(a) * r);
            if (h > ground) ground = h;
          }
        } else {
          for (let k = 0; k < 6; k++) {
            const a = (k / 6) * Math.PI * 2;
            const h = heightAt(x + Math.cos(a) * r, z + Math.sin(a) * r);
            if (h > ground) ground = h;
          }
        }
        position.set(x, 0.15 + ground, z);
        scale.set(s, s * (0.9 + ((x * 7 + z * 3) % 10) / 40), s);
        matrix.compose(position, quaternion, scale);
        crownMesh.setMatrixAt(index, matrix);
        trunkMesh.setMatrixAt(index, matrix);
        color.setHex(palette[Math.abs(x * 13 + z * 7) % palette.length]);
        crownMesh.setColorAt(index, color);
      });

      crownMesh.instanceMatrix.needsUpdate = true;
      trunkMesh.instanceMatrix.needsUpdate = true;
      if (crownMesh.instanceColor) crownMesh.instanceColor.needsUpdate = true;
      this.group.add(crownMesh, trunkMesh);
    };

    build(conifers, coniferCrown, coniferTrunk);
    build(broadleafs, broadleafCrown, broadleafTrunk);
  }
}

// 体育场形轮廓：长轴沿 z，两端半圆、两侧直道
function stadiumShape(width, depth) {
  const r = width / 2;
  const straight = Math.max(depth / 2 - r, 0);
  const shape = new THREE.Shape();
  const segments = 24;

  shape.moveTo(r, -straight);
  for (let i = 1; i <= segments; i++) {
    const angle = -Math.PI * (i / segments);
    shape.lineTo(r * Math.cos(angle), -straight + r * Math.sin(angle));
  }
  for (let i = 0; i <= segments; i++) {
    const angle = Math.PI - Math.PI * (i / segments);
    shape.lineTo(r * Math.cos(angle), straight + r * Math.sin(angle));
  }
  shape.closePath();
  return shape;
}
