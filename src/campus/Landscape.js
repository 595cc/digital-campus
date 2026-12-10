import * as THREE from 'three';
import data from '../../_ref/landscape-v2.json';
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
    this.addTrees();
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

  // 西侧观众席：弧形大顶棚 + 蓝红分区阶梯坐席 + 中央主席台（参考校运会实景照片）
  addGrandstand() {
    const g = data.grandstand;
    if (!g) return;

    const seatsRed = new THREE.MeshStandardMaterial({ color: 0xa84a3f, roughness: 0.85 });
    const seatsBlue = new THREE.MeshStandardMaterial({ color: 0x3d6fa8, roughness: 0.85 });
    const backMaterial = new THREE.MeshStandardMaterial({ color: 0xb9bdb9, roughness: 0.95 });
    const podiumMaterial = new THREE.MeshStandardMaterial({ color: 0x8d3b31, roughness: 0.85 });
    const roofMaterial = new THREE.MeshStandardMaterial({
      color: 0xd7dad8,
      roughness: 0.55,
      metalness: 0.2,
      side: THREE.DoubleSide,
    });
    const trimMaterial = new THREE.MeshStandardMaterial({ color: 0x9aa0a0, roughness: 0.7 });

    const rise = 0.45;
    const tierDepth = g.depth / g.tiers;
    const frontX = g.depth / 2;
    const backX = -g.depth / 2;

    // 以看台中心为原点建组，便于整体平移/旋转。
    // 看台是 80m 长的刚性结构：基准高度取占地范围内的最高地形（只取中心会把低端埋进坡里），
    // 低端露出的空隙用一段混凝土基座封住。
    const rot = -THREE.MathUtils.degToRad(g.rotation || 0);
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    let top = -Infinity;
    let low = Infinity;
    for (const lx of [frontX, backX - 1.4]) {
      for (const lz of [-g.length / 2, 0, g.length / 2]) {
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

    if (top - low > 0.05) {
      const plinthHeight = top - (low - 0.6);
      const plinth = new THREE.Mesh(
        new THREE.BoxGeometry(frontX - (backX - 1.4), plinthHeight, g.length),
        backMaterial
      );
      plinth.position.set((frontX + backX - 1.4) / 2, -plinthHeight / 2, 0);
      plinth.castShadow = true;
      plinth.receiveShadow = true;
      group.add(plinth);
    }

    // 坐席分三段：两端蓝色、中间红色
    const sections = [
      { from: -0.5, to: -0.22, material: seatsBlue },
      { from: -0.22, to: 0.22, material: seatsRed },
      { from: 0.22, to: 0.5, material: seatsBlue },
    ];

    for (let i = 0; i < g.tiers; i++) {
      const h = rise * (i + 1);
      const x = frontX - (i + 0.5) * tierDepth;
      for (const section of sections) {
        const length = (section.to - section.from) * g.length;
        const step = new THREE.Mesh(new THREE.BoxGeometry(tierDepth, h, length), section.material);
        step.position.set(x, h / 2, ((section.from + section.to) / 2) * g.length);
        step.castShadow = true;
        step.receiveShadow = true;
        group.add(step);
      }
    }

    // 看台后墙（顶棚后支点）
    const backWall = new THREE.Mesh(
      new THREE.BoxGeometry(1.4, 8.4, g.length),
      backMaterial
    );
    backWall.position.set(backX - 0.7, 4.2, 0);
    backWall.castShadow = true;
    backWall.receiveShadow = true;
    group.add(backWall);

    // 中央主席台
    const podium = new THREE.Mesh(new THREE.BoxGeometry(5, 3.4, 14), podiumMaterial);
    podium.position.set(frontX - 2.5, 1.7, 0);
    podium.castShadow = true;
    podium.receiveShadow = true;
    group.add(podium);

    // 弧形顶棚：沿长度方向放样的拱面
    const roofBaseY = 8.6;
    const peak = 3.2;
    const x0 = backX - 2.2;
    const x1 = frontX + 3.5;
    const segmentsX = 18;
    const segmentsZ = 10;
    const positions = [];
    const indices = [];
    for (let j = 0; j <= segmentsZ; j++) {
      const z = -g.length / 2 + (g.length / segmentsZ) * j;
      for (let i = 0; i <= segmentsX; i++) {
        const u = i / segmentsX;
        const x = x0 + (x1 - x0) * u;
        const y = roofBaseY + peak * Math.sin(Math.PI * u);
        positions.push(x, y, z);
      }
    }
    for (let j = 0; j < segmentsZ; j++) {
      for (let i = 0; i < segmentsX; i++) {
        const a = j * (segmentsX + 1) + i;
        const b = a + 1;
        const c = a + segmentsX + 1;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
    const roofGeometry = new THREE.BufferGeometry();
    roofGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    roofGeometry.setIndex(indices);
    roofGeometry.computeVertexNormals();
    const roof = new THREE.Mesh(roofGeometry, roofMaterial);
    roof.castShadow = true;
    roof.receiveShadow = false;
    group.add(roof);

    // 顶棚前缘横梁
    const fascia = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.7, g.length), trimMaterial);
    fascia.position.set(x1, roofBaseY + 0.2, 0);
    fascia.castShadow = true;
    group.add(fascia);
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
    const geometry = new THREE.ConeGeometry(3.4, 9, 5);
    geometry.translate(0, 4.5, 0);

    const material = new THREE.MeshStandardMaterial({ roughness: 0.95 });
    const mesh = new THREE.InstancedMesh(geometry, material, trees.length);
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    const matrix = new THREE.Matrix4();
    const color = new THREE.Color();
    const position = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    const scale = new THREE.Vector3();

    trees.forEach(([x, z, radius], index) => {
      const s = (radius || 7) / 7;
      // 树冠底盘有半径：坡陡的地方只取中心高度会把底盘边缘埋进地里，
      // 取「中心 + 底盘圆周」的最高地形作树根高度。
      // 坡面模式下按 ConeGeometry 的 5 个分段角取点（圆周 10 点：5 个底盘顶点 + 5 条弦的中点），
      // 底盘每个顶点脚下的地形都被覆盖到；默认模式保持原来的 6 点取样，与改动前逐像素一致。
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
      mesh.setMatrixAt(index, matrix);

      const palette = COLORS.trees;
      color.setHex(palette[Math.abs(x * 13 + z * 7) % palette.length]);
      mesh.setColorAt(index, color);
    });

    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.group.add(mesh);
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
