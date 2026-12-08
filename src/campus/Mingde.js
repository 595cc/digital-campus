import * as THREE from 'three';

// 明德楼（U16）白模：图书馆西侧的长条教学楼。
// 实景为红砖竖向壁柱 + 白色水平楼板带 + 局部玻璃幕墙，5 层平屋顶。
// 白模只用白/浅灰墙体与灰玻璃，靠楼板带出挑与壁柱明度形成立面节奏。
// 直接按 OSM 四边形轮廓（111.4m × 20.6m 的斜置长条）拉伸，主入口朝南（尚义路一侧）。
const HEIGHT = 20.5;
const FLOORS = 5;
const FH = HEIGHT / FLOORS; // 每层 4.1m

export class Mingde {
  constructor(building) {
    this.group = new THREE.Group();
    this.meshes = [];
    this.building = building;

    // 白模材质
    this.wall = new THREE.MeshStandardMaterial({ color: 0xe7e4dd, roughness: 0.92 });
    this.wallLight = new THREE.MeshStandardMaterial({ color: 0xf2f0ea, roughness: 0.9 });
    this.trim = new THREE.MeshStandardMaterial({ color: 0xf9f8f5, roughness: 0.85 });
    this.glass = new THREE.MeshStandardMaterial({ color: 0x8a969d, roughness: 0.32, metalness: 0.18 });
    this.darkGlass = new THREE.MeshStandardMaterial({ color: 0x59666d, roughness: 0.38, metalness: 0.16 });
    this.pillar = new THREE.MeshStandardMaterial({ color: 0xcfccc5, roughness: 0.92 });
    this.roof = new THREE.MeshStandardMaterial({ color: 0xa9adad, roughness: 0.95 });
    this.base = new THREE.MeshStandardMaterial({ color: 0xb8b7b2, roughness: 0.95 });

    this.mats = {
      trim: this.trim,
      glass: this.glass,
      pillar: this.pillar,
      base: this.base,
    };
    this.batch = new Map();

    this.pts = this.uniquePoints(building.polygon);
    this.cx = this.pts.reduce((s, p) => s + p[0], 0) / this.pts.length;
    this.cz = this.pts.reduce((s, p) => s + p[1], 0) / this.pts.length;

    this.buildBody();
    this.buildFacade();
    this.buildParapet();
    this.flush();
    this.buildEntrance();
    this.buildRoof();
  }

  addMesh(mesh) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = this.building;
    this.group.add(mesh);
    this.meshes.push(mesh);
    return mesh;
  }

  box(w, h, d, material, x, y, z, rotY = 0) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    return this.addMesh(mesh);
  }

  item(kind, x, y, z, w, h, d, rotY) {
    let items = this.batch.get(kind);
    if (!items) {
      items = [];
      this.batch.set(kind, items);
    }
    items.push({ x, y, z, w, h, d, rotY });
  }

  flush() {
    for (const [kind, items] of this.batch) {
      if (!items.length) continue;
      const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this.mats[kind], items.length);
      const dummy = new THREE.Object3D();
      items.forEach((it, index) => {
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(0, it.rotY, 0);
        dummy.scale.set(it.w, it.h, it.d);
        dummy.updateMatrix();
        mesh.setMatrixAt(index, dummy.matrix);
      });
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData = this.building;
      this.group.add(mesh);
      this.meshes.push(mesh);
    }
  }

  uniquePoints(polygon) {
    const pts = [];
    for (const p of polygon) {
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 0.01) {
        pts.push([p[0], p[1]]);
      }
    }
    if (pts.length > 1) {
      const a = pts[0];
      const b = pts[pts.length - 1];
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.01) pts.pop();
    }
    return pts;
  }

  edges() {
    const list = [];
    for (let i = 0; i < this.pts.length; i++) {
      const a = this.pts[i];
      const b = this.pts[(i + 1) % this.pts.length];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 0.3) continue;
      const mx = (a[0] + b[0]) / 2;
      const mz = (a[1] + b[1]) / 2;
      // 外法线：由中心指向边外侧
      let nx = -dz / len;
      let nz = dx / len;
      if (nx * (mx - this.cx) + nz * (mz - this.cz) < 0) {
        nx = -nx;
        nz = -nz;
      }
      list.push({ ax: a[0], az: a[1], dx, dz, len, mx, mz, nx, nz, rotY: Math.atan2(-dz, dx) });
    }
    return list;
  }

  // 主体：按真实四边形轮廓拉伸，顶面屋面、侧面墙色
  buildBody() {
    const shape = new THREE.Shape();
    this.pts.forEach(([x, z], index) => {
      if (index === 0) shape.moveTo(x, -z);
      else shape.lineTo(x, -z);
    });
    shape.closePath();
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: HEIGHT, bevelEnabled: false });
    geometry.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geometry, [this.roof, this.wall]);
    this.addMesh(mesh);
  }

  // 立面：每层白色楼板带 + 灰玻璃窗带 + 窗台/窗楣白线；竖向壁柱按约 6.6m 间隔
  buildFacade() {
    for (const e of this.edges()) {
      for (let f = 0; f < FLOORS; f++) {
        const y = f * FH;
        // 玻璃窗带（贴墙外皮）
        this.item('glass', e.mx + e.nx * 0.06, y + 2.05, e.mz + e.nz * 0.06, e.len - 1.2, 2.2, 0.12, e.rotY);
        // 窗下白台
        this.item('trim', e.mx + e.nx * 0.12, y + 0.95, e.mz + e.nz * 0.12, e.len, 0.28, 0.26, e.rotY);
        // 楼板白带
        this.item('trim', e.mx + e.nx * 0.1, y, e.mz + e.nz * 0.1, e.len + 0.1, 0.8, 0.55, e.rotY);
      }
      // 檐口白带
      this.item('trim', e.mx + e.nx * 0.1, HEIGHT, e.mz + e.nz * 0.1, e.len + 0.1, 0.9, 0.6, e.rotY);
      // 基座
      this.item('base', e.mx + e.nx * 0.14, 0.35, e.mz + e.nz * 0.14, e.len, 0.7, 0.3, e.rotY);

      // 竖向壁柱
      for (let d = 1.0; d < e.len - 0.6; d += 6.6) {
        const t = d / e.len;
        const px = e.ax + e.dx * t + e.nx * 0.3;
        const pz = e.az + e.dz * t + e.nz * 0.3;
        this.item('pillar', px, HEIGHT / 2, pz, 1.0, HEIGHT, 0.6, e.rotY);
      }
    }
  }

  // 女儿墙压顶
  buildParapet() {
    for (const e of this.edges()) {
      this.item('trim', e.mx, HEIGHT + 0.42, e.mz, e.len + 0.1, 0.84, 0.42, e.rotY);
    }
  }

  // 主入口：北侧长边中部（面向文远楼一侧），玻璃门厅 + 雨棚 + 上部两层通高玻璃幕墙
  buildEntrance() {
    const longEdges = this.edges().filter((e) => e.len > 30);
    if (!longEdges.length) return;
    const e = longEdges.reduce((a, b) => (b.mz < a.mz ? b : a));
    const { mx, mz, nx, nz, rotY } = e;
    const at = (u, off) => [mx + (e.dx / e.len) * u + nx * off, mz + (e.dz / e.len) * u + nz * off];

    // 门厅深色玻璃
    let p = at(0, 0.12);
    this.box(12, 4.9, 0.3, this.darkGlass, p[0], 2.75, p[1], rotY);
    // 门厅白色门框
    p = at(0, 0.35);
    this.box(13.2, 0.5, 0.6, this.trim, p[0], 5.35, p[1], rotY);
    for (const u of [-6.1, 6.1]) {
      p = at(u, 0.35);
      this.box(0.5, 5.4, 0.6, this.trim, p[0], 2.7, p[1], rotY);
    }

    // 雨棚
    p = at(0, 3.2);
    this.box(15, 0.4, 4.6, this.wallLight, p[0], 5.85, p[1], rotY);
    // 雨棚支柱
    for (const u of [-6.4, 6.4]) {
      p = at(u, 4.6);
      this.box(0.45, 5.65, 0.45, this.trim, p[0], 2.83, p[1], rotY);
    }

    // 入口上部通高玻璃幕墙（两层半）
    p = at(0, 0.16);
    this.box(9.4, 9.5, 0.24, this.glass, p[0], 10.45, p[1], rotY);
    for (let i = -2; i <= 2; i++) {
      p = at(i * 2.35, 0.3);
      this.box(0.14, 9.5, 0.3, this.trim, p[0], 10.45, p[1], rotY);
    }
    for (const y of [FH + 0.05, 2 * FH + 0.05]) {
      p = at(0, 0.3);
      this.box(9.4, 0.16, 0.3, this.trim, p[0], y, p[1], rotY);
    }

    // 台阶：四级降至广场
    for (let k = 0; k < 4; k++) {
      p = at(0, 2.2 + k * 1.1);
      this.box(14 - k * 0.4, 0.22, 1.2, this.base, p[0], 0.9 - k * 0.22, p[1], rotY);
    }
  }

  // 平屋面：楼梯间与空调机组（浅灰体块，均落在屋顶）
  buildRoof() {
    const longEdge = this.edges().reduce((a, b) => (b.len > a.len ? b : a));
    const ux = longEdge.dx / longEdge.len;
    const uz = longEdge.dz / longEdge.len;
    const vx = -uz;
    const vz = ux;
    const rotY = Math.atan2(-uz, ux);
    // 以楼栋中心为原点、沿长轴 / 短轴偏移，换算到世界坐标
    const place = (u, v) => [this.cx + ux * u + vx * v, this.cz + uz * u + vz * v];

    let p = place(-24, -2);
    this.box(9, 3.0, 6.5, this.wallLight, p[0], HEIGHT + 1.5, p[1], rotY);
    this.box(9.6, 0.35, 7.1, this.trim, p[0], HEIGHT + 3.15, p[1], rotY);
    p = place(18, 2);
    this.box(4.4, 1.3, 2.6, this.roof, p[0], HEIGHT + 0.65, p[1], rotY);
    p = place(34, -3);
    this.box(3.6, 1.1, 2.2, this.roof, p[0], HEIGHT + 0.55, p[1], rotY);
  }
}
