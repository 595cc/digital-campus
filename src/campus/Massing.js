import * as THREE from 'three';

const FIVE = { floors: 5, floorH: 3.9 };
const THREE_FLOORS = { floors: 3, floorH: 4.8 };

// 其余主要楼栋：按各自多边形轮廓拉伸，统一补楼层线、女儿墙与屋面构件
const MAIN_POLYGON = {
  // 立美楼由 src/campus/Limei.js 统一处理，此处不再配置
  // 致知楼剩余四栋侧翼由 src/campus/Zhizhi.js 统一处理，此处不再配置
  // 琴房（U03/U04）由 src/campus/Dormitory.js 板楼标准统一处理，此处不再配置
  // 创新创业学院由 src/campus/Chuangxin.js 统一处理，此处不再配置
  // 青年教师公寓由 src/campus/YouthApartment.js 统一处理，此处不再配置
  // 二食堂由 src/campus/Canteen2.js 统一处理，此处不再配置
  // C10: {
  //   ...THREE_FLOORS,
  //   skylights: true,
  //   canopy: { w: 16, d: 5, y: 4.6 },
  //   equipment: [[0, -9, 3.6, 1.1, 2.2], [0, 9, 4.0, 1.2, 2.4]],
  // },
  // 技师学院两栋由 src/campus/Technician.js 统一处理，此处不再配置
  // D01: {
  //   ...SIX,
  //   stair: { w: 8, h: 3, d: 7 },
  //   canopy: { w: 14, d: 5, y: 4.2 },
  //   equipment: [[-8, 0, 4.0, 1.2, 2.4], [9, 4, 3.6, 1.1, 2.2]],
  // },
  // D02: {
  //   ...SIX,
  //   stair: { w: 8, h: 3, d: 7 },
  //   canopy: { w: 14, d: 5, y: 4.2 },
  //   equipment: [[-8, 0, 4.0, 1.2, 2.4], [9, 4, 3.6, 1.1, 2.2]],
  // },
};

// 其余楼栋沿用同一白模标准：按轮廓拉伸、补楼层线/女儿墙/屋面楼梯间与设备
function defaultPolygonConfig(building) {
  const floors = building.floors || 5;
  const height = building.height || floors * 3.3;
  return {
    floors,
    floorH: height / floors,
    stair: { w: 7, h: 3, d: 6 },
    equipment: [
      [-4, 0, 3.4, 1.1, 2.2],
      [5, 0, 3.0, 1.0, 2.0],
    ],
  };
}


// 主要楼栋的几何白模细化。
// 只校正轮廓、层数、体量与屋顶构件：不做立面材质、玻璃幕墙、贴图和字标，
// 所有体块沿用 Campus 的白模墙色 / 屋顶采样色 / 楼层线材质。
export function createMassing(building, materials) {
  switch (building.id) {
    // 体育馆由 src/campus/Tiyu.js 统一处理，此处不再配置
    // 培训中心（U05）由 src/campus/TrainingCenter.js 统一处理，此处不再配置
    // 一食堂由 src/campus/Canteen1.js 统一处理，此处不再配置
    // 三食堂由 src/campus/Canteen3.js 统一处理，此处不再配置
    default: {
      if (building.id === 'U14' || building.id === 'U15') return null;
      const config = MAIN_POLYGON[building.id] || defaultPolygonConfig(building);
      return new PolygonHall(building, materials, config);
    }
  }
}

class MassingBase {
  constructor(building, materials) {
    this.building = building;
    this.materials = materials;
    this.group = new THREE.Group();
    this.meshes = [];
    this.group.position.set(building.x, 0, building.z);
  }

  add(mesh) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = this.building;
    this.group.add(mesh);
    this.meshes.push(mesh);
    return mesh;
  }

  // y 为体块底面高度
  box(w, h, d, material, x = 0, y = 0, z = 0) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y + h / 2, z);
    return this.add(mesh);
  }

  // 女儿墙：屋顶四周一圈薄墙
  parapet(w, d, y, thickness = 0.4, height = 0.8, x = 0, z = 0) {
    const mat = this.materials.parapet;
    this.box(w, height, thickness, mat, x, y, z + d / 2 - thickness / 2);
    this.box(w, height, thickness, mat, x, y, z - d / 2 + thickness / 2);
    this.box(thickness, height, d, mat, x + w / 2 - thickness / 2, y, z);
    this.box(thickness, height, d, mat, x - w / 2 + thickness / 2, y, z);
  }

  // 每层一圈细线，只补尺度感，不形成材质带
  floorLines(w, d, floors, floorH, y0 = 0, x = 0, z = 0) {
    for (let f = 1; f < floors; f++) {
      const y = y0 + floorH * f;
      const hw = w / 2 + 0.06;
      const hd = d / 2 + 0.06;
      const points = [
        new THREE.Vector3(x - hw, y, z - hd),
        new THREE.Vector3(x + hw, y, z - hd),
        new THREE.Vector3(x + hw, y, z + hd),
        new THREE.Vector3(x - hw, y, z + hd),
      ];
      const line = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(points),
        this.materials.line
      );
      this.group.add(line);
    }
  }

  // 四坡屋顶（脊线沿本地 X 轴）
  hipRoof(length, depth, rise, y, material) {
    const hx = length / 2;
    const hz = depth / 2;
    const rx = Math.max(0, (length - depth) / 2);
    const v = [];
    const tri = (a, b, c) => v.push(...a, ...b, ...c);
    // 南坡
    tri([-hx, 0, hz], [hx, 0, hz], [rx, rise, 0]);
    tri([-hx, 0, hz], [rx, rise, 0], [-rx, rise, 0]);
    // 北坡
    tri([rx, rise, 0], [hx, 0, -hz], [-hx, 0, -hz]);
    tri([rx, rise, 0], [-hx, 0, -hz], [-rx, rise, 0]);
    // 两端坡
    tri([hx, 0, hz], [hx, 0, -hz], [rx, rise, 0]);
    tri([-hx, 0, -hz], [-hx, 0, hz], [-rx, rise, 0]);
    this.roofSurface(v, y, material);
  }

  // 双坡屋顶（脊线沿本地 X 轴），带两端山墙三角
  gableRoof(length, depth, rise, y, material, x = 0, z = 0) {
    const hx = length / 2;
    const hz = depth / 2;
    const v = [];
    const tri = (a, b, c) => v.push(...a, ...b, ...c);
    tri([-hx, 0, hz], [hx, 0, hz], [hx, rise, 0]);
    tri([-hx, 0, hz], [hx, rise, 0], [-hx, rise, 0]);
    tri([hx, 0, -hz], [-hx, 0, -hz], [-hx, rise, 0]);
    tri([hx, 0, -hz], [-hx, rise, 0], [hx, rise, 0]);
    tri([hx, 0, hz], [hx, 0, -hz], [hx, rise, 0]);
    tri([-hx, 0, -hz], [-hx, 0, hz], [-hx, rise, 0]);
    this.roofSurface(v, y, material, x, z);
  }

  roofSurface(vertices, y, material, x = 0, z = 0) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.computeVertexNormals();
    // 屋面上、下两侧都可能被看到（檐口、剖切视角），用双面材质
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({
        color: material.color,
        roughness: 0.9,
        metalness: 0.03,
        side: THREE.DoubleSide,
      })
    );
    mesh.position.set(x, y, z);
    return this.add(mesh);
  }
}

// 弧形 / 多边形平面楼栋：按轮廓直接拉伸，补楼层线、女儿墙、平屋面构件
class PolygonHall extends MassingBase {
  constructor(building, materials, config) {
    super(building, materials);
    this.config = config;
    this.floors = config.floors;
    this.floorH = config.floorH;
    this.height = this.floors * this.floorH;
    // 局部坐标（相对楼栋中心），便于拉伸、女儿墙与屋面构件定位
    this.points = building.polygon.map(([x, z]) => [x - building.x, z - building.z]);
    this.center = interiorPoint(this.points);
    this.build();
  }

  build() {
    const H = this.height;

    // 主体：按真实轮廓拉伸
    const shape = this.makeShape(this.points);
    const bodyGeo = new THREE.ExtrudeGeometry(shape, {
      depth: H,
      bevelEnabled: false,
      curveSegments: 12,
    });
    bodyGeo.rotateX(-Math.PI / 2);
    this.add(new THREE.Mesh(bodyGeo, this.materials.wall));

    // 平屋面
    const roofGeo = new THREE.ShapeGeometry(shape);
    roofGeo.rotateX(-Math.PI / 2);
    const roof = new THREE.Mesh(roofGeo, this.materials.roof);
    roof.position.y = H + 0.02;
    this.add(roof);

    this.buildParapet(H + 0.02);
    this.buildFloorLines();

    const { stair, atrium, skylights, equipment, canopy } = this.config;
    if (stair) {
      this.roofBlock(stair.w, stair.h, stair.d, this.center.x, H + 0.02, this.center.z);
      this.box(stair.w + 0.4, 0.3, stair.d + 0.4, this.materials.roof,
        this.center.x, H + 0.02 + stair.h, this.center.z);
    }
    if (atrium) {
      this.roofBlock(atrium.w, atrium.h, atrium.d, this.center.x, H + 0.02, this.center.z);
      this.box(atrium.w + 0.6, 0.3, atrium.d + 0.6, this.materials.roof,
        this.center.x, H + 0.02 + atrium.h, this.center.z);
    }
    if (skylights) {
      for (const side of [-1, 1]) {
        this.box(11, 1.5, 8, this.materials.wall, this.center.x, H + 0.02,
          this.center.z + side * 9);
        this.box(11.4, 0.25, 8.4, this.materials.roof, this.center.x, H + 1.52,
          this.center.z + side * 9);
      }
    }
    for (const [ox, oz, w, d, h] of equipment) {
      this.box(w, h, d, this.materials.parapet,
        this.center.x + ox, H + 0.02, this.center.z + oz);
    }
    if (this.config.endTowers) this.buildEndTowers(this.config.endTowers);
    if (canopy) this.buildEntranceCanopy(canopy);
  }

  makeShape(points) {
    const shape = new THREE.Shape();
    points.forEach(([x, z], i) => {
      if (i === 0) shape.moveTo(x, -z);
      else shape.lineTo(x, -z);
    });
    shape.closePath();
    return shape;
  }

  // 沿每条轮廓边放一段女儿墙，适配弧形与多边形
  buildParapet(y) {
    const pts = this.points;
    for (let i = 0; i < pts.length; i++) {
      const [x0, z0] = pts[i];
      const [x1, z1] = pts[(i + 1) % pts.length];
      const dx = x1 - x0;
      const dz = z1 - z0;
      const len = Math.hypot(dx, dz);
      if (len < 0.2) continue;
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(len + 0.3, 0.8, 0.4),
        this.materials.parapet
      );
      mesh.position.set((x0 + x1) / 2, y + 0.4, (z0 + z1) / 2);
      mesh.rotation.y = Math.atan2(-dz, dx);
      this.add(mesh);
    }
  }

  buildFloorLines() {
    for (let f = 1; f < this.floors; f++) {
      const y = f * this.floorH;
      const pts = this.points.map(([x, z]) =>
        new THREE.Vector3(x * 1.002, y, z * 1.002)
      );
      const line = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(pts),
        this.materials.line
      );
      this.group.add(line);
    }
  }

  roofBlock(w, h, d, x, y, z) {
    this.box(w, h, d, this.materials.wall, x, y, z);
  }

  // 端部塔楼：取轮廓东西两端，按相邻长边方向略高出屋面
  buildEndTowers({ w, d, h }) {
    const pts = this.points;
    let west = null;
    let east = null;
    for (let i = 0; i < pts.length; i++) {
      const [x, z] = pts[i];
      const prev = pts[(i - 1 + pts.length) % pts.length];
      const next = pts[(i + 1) % pts.length];
      const d1 = Math.hypot(x - prev[0], z - prev[1]);
      const d2 = Math.hypot(next[0] - x, next[1] - z);
      const edge = d1 >= d2 ? [prev, [x, z]] : [[x, z], next];
      const angle = Math.atan2(-(edge[1][1] - edge[0][1]), edge[1][0] - edge[0][0]);
      const item = { x, z, angle };
      if (!west || x < west.x) west = item;
      if (!east || x > east.x) east = item;
    }
    for (const t of [west, east]) {
      this.boxRot(w, this.height + h, d, this.materials.wall,
        t.x, 0, t.z, t.angle);
      this.boxRot(w + 0.4, 0.3, d + 0.4, this.materials.roof,
        t.x, this.height + h, t.z, t.angle);
    }
  }

  // 入口雨棚：取最南侧长边，向外出挑
  buildEntranceCanopy({ w, d, y }) {
    let best = null;
    const pts = this.points;
    for (let i = 0; i < pts.length; i++) {
      const [x0, z0] = pts[i];
      const [x1, z1] = pts[(i + 1) % pts.length];
      const mz = (z0 + z1) / 2;
      if (!best || mz > best.mz) {
        best = { x0, z0, x1, z1, mz };
      }
    }
    if (!best) return;
    const dx = best.x1 - best.x0;
    const dz = best.z1 - best.z0;
    const len = Math.hypot(dx, dz);
    const angle = Math.atan2(-dz, dx);
    const mx = (best.x0 + best.x1) / 2;
    const mz = (best.z0 + best.z1) / 2;
    // 外法线：从楼栋内部点指向边中点
    let nx = mx - this.center.x;
    let nz = mz - this.center.z;
    const nl = Math.hypot(nx, nz) || 1;
    nx /= nl;
    nz /= nl;
    const width = Math.min(len * 0.55, w);
    const px = mx + nx * (d / 2 + 0.4);
    const pz = mz + nz * (d / 2 + 0.4);

    this.boxRot(width, 0.55, d, this.materials.parapet, px, y, pz, angle);
    // 两根支柱
    const sx = Math.cos(angle);
    const sz = -Math.sin(angle);
    for (const side of [-1, 1]) {
      this.boxRot(0.45, y, 0.45, this.materials.wall,
        px + sx * (width / 2 - 0.8) * side + nx * (d / 2 - 0.6),
        0,
        pz + sz * (width / 2 - 0.8) * side + nz * (d / 2 - 0.6),
        angle);
    }
  }

  boxRot(w, h, d, material, x, y, z, angle) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y + h / 2, z);
    mesh.rotation.y = angle;
    return this.add(mesh);
  }
}

// 多边形内部点：网格采样后取离轮廓最远的点，避免弧形庭院导致构件悬空
function interiorPoint(points) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of points) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  }
  let best = { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2, d: -1 };
  const steps = 32;
  for (let i = 1; i < steps; i++) {
    for (let j = 1; j < steps; j++) {
      const x = minX + ((maxX - minX) * i) / steps;
      const z = minZ + ((maxZ - minZ) * j) / steps;
      if (!pointInPolygon(x, z, points)) continue;
      const d = distanceToEdges(x, z, points);
      if (d > best.d) best = { x, z, d };
    }
  }
  return best;
}

function pointInPolygon(x, z, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, zi] = points[i];
    const [xj, zj] = points[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function distanceToEdges(x, z, points) {
  let min = Infinity;
  for (let i = 0; i < points.length; i++) {
    const [x0, z0] = points[i];
    const [x1, z1] = points[(i + 1) % points.length];
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len2 = dx * dx + dz * dz || 1;
    let t = ((x - x0) * dx + (z - z0) * dz) / len2;
    t = Math.max(0, Math.min(1, t));
    const px = x0 + dx * t;
    const pz = z0 + dz * t;
    min = Math.min(min, Math.hypot(x - px, z - pz));
  }
  return min;
}

// 用轮廓最长边拟合本地坐标：返回长、进深、朝向及中心偏移
function fitFootprint(polygon, building) {
  let bestLen2 = 0;
  let angle = 0;
  let cos = 1;
  let sin = 0;
  for (let i = 0; i < polygon.length; i++) {
    const [x1, z1] = polygon[i];
    const [x2, z2] = polygon[(i + 1) % polygon.length];
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len2 = dx * dx + dz * dz;
    if (len2 > bestLen2) {
      bestLen2 = len2;
      const len = Math.sqrt(len2);
      cos = dx / len;
      sin = -dz / len;
      angle = Math.atan2(-dz, dx);
    }
  }

  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const [x, z] of polygon) {
    const dx = x - building.x;
    const dz = z - building.z;
    const u = dx * cos - dz * sin;
    const v = dx * sin + dz * cos;
    minU = Math.min(minU, u);
    maxU = Math.max(maxU, u);
    minV = Math.min(minV, v);
    maxV = Math.max(maxV, v);
  }

  const cu = (minU + maxU) / 2;
  const cv = (minV + maxV) / 2;
  return {
    length: maxU - minU,
    depth: maxV - minV,
    angle,
    // 本地中心 -> 世界坐标的偏移
    cx: cu * cos + cv * sin,
    cz: -cu * sin + cv * cos,
  };
}
