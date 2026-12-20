import * as THREE from 'three';
import {
  glassSurface, windowGlassSurface, plasterSurface, meshScreenSurface, pvTexture, makeSignTexture,
} from './FacadeTextures.js';

// 图书馆（U14）还原版：依据官方 3 张实景照片 + 校方 VR「图书馆」视角重建。
// 平面：西侧为近 150° 的深月牙弧形阅览体量（5 层），外层为银灰竖肋金属网幕墙（细密格栅 +
// 水平楼层带），正面北段为通高蓝色反射玻璃幕墙（白色横带/明框），顶部一圈深蓝玻璃带；
// 正面中部 2–4 层为金色竖向格栅发光幕墙；东侧为两栋近似平行、端部拼接的 8 层矩形楼（暖褐/浅米石材），
// 拼接处嵌圆形玻璃中庭（陶土色鼓身 + 金色百叶环带 + 放射肋玻璃穹顶）；弧形底层深凹玻璃幕墙 + 立柱，
// 主入口门头挂黑底金字「党建展馆」匾。材质：FacadeTextures 程序化 PBR 贴图组。
export class Library {
  constructor(building) {
    this.group = new THREE.Group();
    this.meshes = [];
    this.building = building;
    this.customFinish = true; // 自带写实材质，跳过统一调色板

    // 弧形主体：按 OSM 西侧轮廓拟合（圆心在东，弧面朝西南，深月牙）
    this.cx = 152.6;
    this.cz = -379.8;
    this.rOuter = 50;
    this.rInner = 32;
    this.angleStart = (122 * Math.PI) / 180;
    this.angleEnd = (269 * Math.PI) / 180;

    // 程序化 PBR 贴图组（颜色 + 粗糙度 + 凹凸）
    const stoneSet = plasterSurface({ base: '#c9b294', seed: 103, rough: 0.86 });
    const stoneLightSet = plasterSurface({ base: '#d4c8b6', seed: 105, rough: 0.86 });
    const lightSet = plasterSurface({ base: '#e9e6df', seed: 107, rough: 0.8, streak: 'rgba(80,74,62,0.05)' });
    const roofSet = plasterSurface({ base: '#b9b8b2', seed: 109, rough: 0.92 });
    const screenSet = meshScreenSurface({});
    const curtainSet = glassSurface({});
    const big = (set, rx, ry) => {
      for (const t of [set.map, set.roughnessMap]) {
        if (!t) continue;
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.repeat.set(rx, ry);
      }
      return set;
    };
    const winSet = windowGlassSurface({ seed: 31, top: '#8ea6bc', mid: '#56738b', bottom: '#334b5e' });
    // 弧形大面（挤出体 UV 以米计）用低重复率的大尺度玻璃贴图，避免每米一小块重复花纹
    const bigCurtain = big(glassSurface({ seed: 51 }), 1 / 26, 1 / 14);
    const bigDark = big(glassSurface({ seed: 55 }), 1 / 44, 1 / 6);
    const bigLow = big(windowGlassSurface({ seed: 29, top: '#7b96ab', mid: '#4a6478', bottom: '#2e4254' }), 1 / 32, 1 / 7);
    const mat = (o) => new THREE.MeshStandardMaterial({
      roughness: 1, metalness: 0, side: THREE.DoubleSide, ...o,
    });

    this.screen = mat({ ...screenSet, metalness: 0.5, envMapIntensity: 2.8 }); // 弧形主体金属网幕墙
    this.fin = mat({ color: 0xb6b9ba, roughness: 0.32, metalness: 0.55, envMapIntensity: 3.2 }); // 外层细竖肋
    this.white = mat({ ...lightSet, envMapIntensity: 0.45 }); // 立柱、连接体
    this.light = mat({ ...lightSet, envMapIntensity: 0.5 }); // 白色横带 / 边框 / 台阶 / 塔楼
    this.glass = new THREE.MeshStandardMaterial({
      ...curtainSet, roughness: 1.0, metalness: 0.55, envMapIntensity: 5.2, side: THREE.DoubleSide,
    }); // 穹顶玻璃
    this.glass.userData.surface = 'glass';
    this.darkGlass = new THREE.MeshStandardMaterial({
      ...bigDark, color: 0x9db6cc, roughness: 1.0, metalness: 0.6, envMapIntensity: 5.8, side: THREE.DoubleSide,
    }); // 顶部深蓝玻璃带
    this.darkGlass.userData.surface = 'glass';
    this.lowGlass = new THREE.MeshStandardMaterial({
      ...bigLow, roughness: 1.0, metalness: 0.55, envMapIntensity: 5.0, side: THREE.DoubleSide,
    }); // 首层内退玻璃幕墙
    this.lowGlass.userData.surface = 'glass';
    this.coreGlass = new THREE.MeshStandardMaterial({
      ...curtainSet, roughness: 1.0, metalness: 0.55, envMapIntensity: 5.2, side: THREE.DoubleSide,
    }); // 竖井蓝玻璃
    this.coreGlass.userData.surface = 'glass';
    this.curtainGlass = new THREE.MeshStandardMaterial({
      ...bigCurtain, roughness: 1.0, metalness: 0.55, envMapIntensity: 5.5, side: THREE.DoubleSide,
    }); // 正面左侧大面蓝色玻璃幕墙
    this.curtainGlass.userData.surface = 'glass';
    this.dark = mat({ color: 0x5a6166, roughness: 0.5, metalness: 0.3, envMapIntensity: 2.2 });
    this.warm = mat({ ...lightSet, color: 0xd9cdbb, envMapIntensity: 0.45 });
    this.brick = mat({ ...stoneSet, color: 0xcf9e7e, envMapIntensity: 0.45 }); // 陶土色鼓身
    this.gold = mat({ color: 0xd4ae66, roughness: 0.32, metalness: 0.65, envMapIntensity: 3.6 }); // 金色格栅/百叶
    this.window = new THREE.MeshStandardMaterial({
      ...winSet, roughness: 1.0, metalness: 0.5, envMapIntensity: 4.6, side: THREE.DoubleSide,
    });
    this.window.userData.surface = 'glass';
    this.solar = mat({ map: pvTexture({}), roughness: 0.28, metalness: 0.45, envMapIntensity: 3.2 });
    // 幕墙金属接缝、深色竖梃
    this.meshSeam = mat({ ...lightSet, envMapIntensity: 0.5 });
    this.seam = mat({ color: 0x8a8d8c, roughness: 0.5, metalness: 0.35, envMapIntensity: 2.4 });
    // 两栋矩形楼：北楼暖褐色石材，南楼浅米色石材
    this.stone = mat({ ...stoneSet, envMapIntensity: 0.45 });
    this.stoneLight = mat({ ...stoneLightSet, envMapIntensity: 0.45 });
    this.roofMat = mat({ ...roofSet, envMapIntensity: 0.35 });
    // 金色格栅背后的暖光衬板
    this.glow = new THREE.MeshStandardMaterial({
      color: 0xd8a75c,
      emissive: 0x9a5f1c,
      emissiveIntensity: 0.55,
      roughness: 0.85,
      side: THREE.DoubleSide,
    });

    this.buildPlinth();
    this.buildArc();
    this.buildFins();
    this.buildArcGlassBay();
    this.buildNorthTower();
    this.buildCourtyardInfill();
    this.buildDome();
    this.buildBackBlocks();
    this.buildEntrance();
    this.buildFacadeSign();
    this.buildRoofEquipment();
  }

  add(mesh) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = this.building;
    this.group.add(mesh);
    this.meshes.push(mesh);
  }

  // 加入子组（矩形楼内部构件），仍需登记拾取
  track(mesh) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = this.building;
    this.meshes.push(mesh);
    return mesh;
  }

  // 环形扇区（相对圆心），y0 到 y1
  ring(innerRadius, outerRadius, y0, y1, material, segments = 96, a0 = this.angleStart, a1 = this.angleEnd) {
    const shape = new THREE.Shape();

    for (let i = 0; i <= segments; i++) {
      const angle = a0 + (a1 - a0) * (i / segments);
      const x = Math.cos(angle) * outerRadius;
      const z = Math.sin(angle) * outerRadius;
      if (i === 0) shape.moveTo(x, -z);
      else shape.lineTo(x, -z);
    }
    for (let i = segments; i >= 0; i--) {
      const angle = a0 + (a1 - a0) * (i / segments);
      shape.lineTo(Math.cos(angle) * innerRadius, -Math.sin(angle) * innerRadius);
    }
    shape.closePath();

    const geometry = new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false });
    geometry.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(this.cx, y0, this.cz);
    this.add(mesh);
    return mesh;
  }

  // 基座：按 OSM 轮廓的低平台
  buildPlinth() {
    const shape = new THREE.Shape();
    this.building.polygon.forEach(([x, z], index) => {
      if (index === 0) shape.moveTo(x, -z);
      else shape.lineTo(x, -z);
    });
    shape.closePath();

    const geometry = new THREE.ExtrudeGeometry(shape, { depth: 1.2, bevelEnabled: false });
    geometry.rotateX(-Math.PI / 2);
    this.add(new THREE.Mesh(geometry, this.light));
  }

  buildArc() {
    const { rOuter, rInner } = this;

    // 底层通高玻璃幕墙（实景中入口层接近两层高，退进 3.6m）
    this.ring(rInner + 0.5, rOuter - 3.6, 1.2, 7.8, this.lowGlass);

    // 玻璃幕墙竖梃与中横带
    const mullionCount = 34;
    const mullionGeometry = new THREE.BoxGeometry(0.12, 6.6, 0.2);
    const mullions = new THREE.InstancedMesh(mullionGeometry, this.seam, mullionCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < mullionCount; i++) {
      const angle = this.angleStart + ((this.angleEnd - this.angleStart) * i) / (mullionCount - 1);
      dummy.position.set(
        this.cx + Math.cos(angle) * (rOuter - 3.52),
        1.2 + 3.3,
        this.cz + Math.sin(angle) * (rOuter - 3.52)
      );
      dummy.rotation.set(0, Math.PI / 2 - angle, 0);
      dummy.updateMatrix();
      mullions.setMatrixAt(i, dummy.matrix);
    }
    mullions.castShadow = true;
    mullions.receiveShadow = true;
    mullions.userData = this.building;
    this.group.add(mullions);
    this.meshes.push(mullions);

    this.ring(rOuter - 3.82, rOuter - 3.5, 4.44, 4.6, this.seam);

    // 少量接地立柱
    const columnGeometry = new THREE.CylinderGeometry(0.4, 0.4, 6.6, 12);
    const count = 9;
    for (let i = 0; i <= count; i++) {
      const angle = this.angleStart + ((this.angleEnd - this.angleStart) * i) / count;
      const column = new THREE.Mesh(columnGeometry, this.white);
      column.position.set(
        this.cx + Math.cos(angle) * (rOuter - 1.1),
        1.2 + 3.3,
        this.cz + Math.sin(angle) * (rOuter - 1.1)
      );
      this.add(column);
    }

    // 底部白色收边带
    this.ring(rInner, rOuter + 0.15, 7.55, 7.8, this.light);

    // 主体（竖肋金属网幕墙段）
    this.ring(rInner, rOuter, 7.8, 20.6, this.screen);

    // 顶层通高玻璃带
    this.ring(rInner, rOuter - 0.5, 20.6, 23.6, this.darkGlass);

    // 屋面 + 女儿墙（外缘深色收边对应照片中的幕墙顶边）
    this.ring(rInner, rOuter, 23.6, 23.8, this.light);
    this.ring(rOuter, rOuter + 0.18, 23.6, 24.0, this.dark);
    this.ring(rOuter - 0.6, rOuter + 0.1, 24.0, 24.6, this.light);

    this.buildArcSkin();
    this.buildArcSolar();
  }

  // 弧形立面细部：楼层分缝、竖向大分格、顶部玻璃带竖梃
  buildArcSkin() {
    // 楼层横向分缝（细而微凸，补足金属网幕墙的水平节奏）
    for (const y of [10.36, 12.92, 15.48, 18.04]) {
      this.ring(this.rInner, this.rOuter + 0.47, y, y + 0.12, this.meshSeam);
      this.ring(this.rInner, this.rOuter + 0.02, y - 0.16, y - 0.02, this.seam);
    }

    // 竖向大分格（约 8m 一跨）
    const bayCount = 18;
    const bayGeometry = new THREE.BoxGeometry(0.18, 12.8, 0.26);
    const bays = new THREE.InstancedMesh(bayGeometry, this.seam, bayCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < bayCount; i++) {
      const angle = this.angleStart + ((this.angleEnd - this.angleStart) * (i + 0.5)) / bayCount;
      dummy.position.set(
        this.cx + Math.cos(angle) * (this.rOuter + 0.46),
        7.8 + 6.4,
        this.cz + Math.sin(angle) * (this.rOuter + 0.46)
      );
      dummy.rotation.set(0, Math.PI / 2 - angle, 0);
      dummy.updateMatrix();
      bays.setMatrixAt(i, dummy.matrix);
    }
    bays.castShadow = true;
    bays.receiveShadow = true;
    bays.userData = this.building;
    this.group.add(bays);
    this.meshes.push(bays);

    // 顶部玻璃带的竖梃与中横带
    const topCount = 34;
    const topGeometry = new THREE.BoxGeometry(0.1, 3.0, 0.16);
    const topMullions = new THREE.InstancedMesh(topGeometry, this.seam, topCount);
    for (let i = 0; i < topCount; i++) {
      const angle = this.angleStart + ((this.angleEnd - this.angleStart) * i) / (topCount - 1);
      dummy.position.set(
        this.cx + Math.cos(angle) * (this.rOuter - 0.44),
        22.1,
        this.cz + Math.sin(angle) * (this.rOuter - 0.44)
      );
      dummy.rotation.set(0, Math.PI / 2 - angle, 0);
      dummy.updateMatrix();
      topMullions.setMatrixAt(i, dummy.matrix);
    }
    topMullions.castShadow = true;
    topMullions.receiveShadow = true;
    topMullions.userData = this.building;
    this.group.add(topMullions);
    this.meshes.push(topMullions);

    this.ring(this.rOuter - 0.62, this.rOuter - 0.4, 22.02, 22.16, this.seam);
  }

  // 弧形屋面太阳能板：两圈，沿放射向排布（对应东北航拍图）
  buildArcSolar() {
    const rows = [36.5, 41.5, 46.5];
    const perRow = 28;
    const geometry = new THREE.BoxGeometry(4.6, 0.16, 3.0);
    const instance = new THREE.InstancedMesh(geometry, this.solar, rows.length * perRow);
    const dummy = new THREE.Object3D();
    let index = 0;

    for (const radius of rows) {
      for (let i = 0; i < perRow; i++) {
        const angle = this.angleStart + (this.angleEnd - this.angleStart) * ((i + 0.5) / perRow);
        dummy.position.set(this.cx + Math.cos(angle) * radius, 23.75, this.cz + Math.sin(angle) * radius);
        dummy.rotation.set(0, -angle, 0);
        dummy.updateMatrix();
        instance.setMatrixAt(index++, dummy.matrix);
      }
    }
    instance.castShadow = true;
    instance.receiveShadow = true;
    instance.userData = this.building;
    this.group.add(instance);
    this.meshes.push(instance);
  }

  // 外立面细密竖向格栅
  buildFins() {
    const length = (this.angleEnd - this.angleStart) * (this.rOuter + 0.3);
    const count = Math.round(length / 0.5);
    const geometry = new THREE.BoxGeometry(0.14, 12.8, 0.14);
    const instance = new THREE.InstancedMesh(geometry, this.fin, count);
    const dummy = new THREE.Object3D();

    const bay0 = (204 * Math.PI) / 180;
    const bay1 = (239 * Math.PI) / 180;
    for (let i = 0; i < count; i++) {
      const angle = this.angleStart + (this.angleEnd - this.angleStart) * (i / (count - 1));
      // 正面蓝色玻璃幕墙段（已由 buildArcGlassBay 盖面）不布细肋
      if (angle > bay0 && angle < bay1) {
        dummy.scale.set(0.0001, 0.0001, 0.0001);
        dummy.position.set(this.cx, -50, this.cz);
        dummy.updateMatrix();
        instance.setMatrixAt(i, dummy.matrix);
        continue;
      }
      dummy.scale.set(1, 1, 1);
      dummy.position.set(
        this.cx + Math.cos(angle) * (this.rOuter + 0.32),
        7.8 + 6.4,
        this.cz + Math.sin(angle) * (this.rOuter + 0.32)
      );
      dummy.rotation.y = Math.PI / 2 - angle;
      dummy.updateMatrix();
      instance.setMatrixAt(i, dummy.matrix);
    }
    instance.castShadow = true;
    instance.receiveShadow = true;
    instance.userData = this.building;
    this.group.add(instance);
    this.meshes.push(instance);
  }

  // 正面左侧（北段）大面蓝色玻璃幕墙：与右侧金属格栅幕墙形成实景中的明显分界
  buildArcGlassBay() {
    const a0 = (205 * Math.PI) / 180;
    const a1 = (238 * Math.PI) / 180;
    const { rOuter } = this;

    // 玻璃面：盖住该段的白色竖格栅
    this.ring(rOuter - 0.1, rOuter + 0.56, 7.8, 20.6, this.curtainGlass, 72, a0, a1);

    // 白色楼层横带
    for (const y of [10.36, 12.92, 15.48, 18.04]) {
      this.ring(rOuter - 0.1, rOuter + 0.7, y - 0.04, y + 0.22, this.light, 72, a0, a1);
    }

    // 上下白框
    this.ring(rOuter - 0.1, rOuter + 0.7, 7.8, 8.1, this.light, 72, a0, a1);
    this.ring(rOuter - 0.1, rOuter + 0.7, 20.3, 20.6, this.light, 72, a0, a1);

    // 竖向明框（约 3.5m 一档）
    const count = 10;
    const geometry = new THREE.BoxGeometry(0.16, 12.8, 0.34);
    const mullions = new THREE.InstancedMesh(geometry, this.light, count);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const angle = a0 + ((a1 - a0) * i) / (count - 1);
      dummy.position.set(
        this.cx + Math.cos(angle) * (rOuter + 0.66),
        14.2,
        this.cz + Math.sin(angle) * (rOuter + 0.66)
      );
      dummy.rotation.set(0, Math.PI / 2 - angle, 0);
      dummy.updateMatrix();
      mullions.setMatrixAt(i, dummy.matrix);
    }
    mullions.castShadow = true;
    mullions.receiveShadow = true;
    mullions.userData = this.building;
    this.group.add(mullions);
    this.meshes.push(mullions);
  }

  // 正面左端（北端）通高蓝玻璃竖井塔：实景正面最左侧的窄塔
  buildNorthTower() {
    const x = 129;
    const z = -424;

    const towerGeo = new THREE.BoxGeometry(10, 26, 9);
    scaleBoxUV(towerGeo, 10, 26, 9);
    const tower = new THREE.Mesh(towerGeo, this.light);
    tower.position.set(x, 1.2 + 13, z);
    this.add(tower);

    const capGeo = new THREE.BoxGeometry(10.6, 0.5, 9.6);
    scaleBoxUV(capGeo, 10.6, 0.5, 9.6);
    const cap = new THREE.Mesh(capGeo, this.light);
    cap.position.set(x, 27.45, z);
    this.add(cap);

    // 西立面的通高蓝色玻璃竖条
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.16, 24.4, 3.4), this.curtainGlass);
    strip.position.set(x - 5.08, 1.2 + 12.2, z);
    this.add(strip);

    // 竖条两侧白色边框与横向分格
    for (const dz of [-1.85, 1.85]) {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.22, 24.8, 0.24), this.light);
      frame.position.set(x - 5.1, 1.2 + 12.4, z + dz);
      this.add(frame);
    }
    for (const y of [9.4, 13.4, 17.4]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.2, 3.7), this.light);
      bar.position.set(x - 5.1, y, z);
      this.add(bar);
    }

    // 塔下小平台，衔接基座
    const pad = new THREE.Mesh(new THREE.BoxGeometry(12, 0.6, 11), this.light);
    pad.position.set(x, 0.3, z);
    this.add(pad);
  }

  // 中部庭院填实：月牙内圈与两栋矩形楼之间不是空地，用三层高的低屋面连接成整栋
  buildCourtyardInfill() {
    const deck = this.roofMat;
    const shape = new THREE.Shape();
    const segments = 96;

    for (let i = 0; i <= segments; i++) {
      const angle = this.angleStart + (this.angleEnd - this.angleStart) * (i / segments);
      const x = Math.cos(angle) * this.rInner;
      const z = Math.sin(angle) * this.rInner;
      if (i === 0) shape.moveTo(x, -z);
      else shape.lineTo(x, -z);
    }
    shape.closePath();

    const geometry = new THREE.ExtrudeGeometry(shape, { depth: 18.8, bevelEnabled: false });
    geometry.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geometry, deck);
    mesh.position.set(this.cx, 1.2, this.cz);
    this.add(mesh);
  }

  // 中部圆形玻璃中庭：陶土色鼓身 + 金色百叶环带 + 放射肋玻璃穹顶
  buildDome() {
    const x = 140;
    const z = -384;
    const radius = 18;
    const drumTop = 26.0;
    const bandTop = 29.4;

    // 鼓身（陶土色，对应航拍图中的砖红色圆筒）
    const drum = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, drumTop - 1.2, 64),
      this.brick
    );
    drum.position.set(x, (1.2 + drumTop) / 2, z);
    this.add(drum);

    // 鼓身竖向分肋
    const ribGeometry = new THREE.BoxGeometry(0.22, drumTop - 1.2, 0.34);
    const ribCount = 56;
    const ribs = new THREE.InstancedMesh(ribGeometry, this.warm, ribCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < ribCount; i++) {
      const angle = (i / ribCount) * Math.PI * 2;
      dummy.position.set(
        x + Math.cos(angle) * (radius + 0.08),
        (1.2 + drumTop) / 2,
        z + Math.sin(angle) * (radius + 0.08)
      );
      dummy.rotation.set(0, -angle, 0);
      dummy.updateMatrix();
      ribs.setMatrixAt(i, dummy.matrix);
    }
    ribs.castShadow = true;
    ribs.receiveShadow = true;
    ribs.userData = this.building;
    this.group.add(ribs);
    this.meshes.push(ribs);

    // 金色百叶环带
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(radius + 0.35, radius + 0.35, bandTop - drumTop, 64),
      this.gold
    );
    band.position.set(x, (drumTop + bandTop) / 2, z);
    this.add(band);

    // 环带竖向百叶
    const louverGeometry = new THREE.BoxGeometry(0.18, bandTop - drumTop, 0.42);
    const louverCount = 72;
    const louvers = new THREE.InstancedMesh(louverGeometry, this.gold, louverCount);
    for (let i = 0; i < louverCount; i++) {
      const angle = (i / louverCount) * Math.PI * 2;
      dummy.position.set(
        x + Math.cos(angle) * (radius + 0.55),
        (drumTop + bandTop) / 2,
        z + Math.sin(angle) * (radius + 0.55)
      );
      dummy.rotation.set(0, -angle, 0);
      dummy.updateMatrix();
      louvers.setMatrixAt(i, dummy.matrix);
    }
    louvers.castShadow = true;
    louvers.receiveShadow = true;
    louvers.userData = this.building;
    this.group.add(louvers);
    this.meshes.push(louvers);

    // 玻璃穹顶：浅球冠（半径 18、矢高约 5.4m）
    const sphereRadius = 33;
    const capAngle = 0.578;
    const centerY = bandTop - sphereRadius * Math.cos(capAngle);
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(sphereRadius, 64, 24, 0, Math.PI * 2, 0, capAngle),
      this.glass
    );
    dome.position.set(x, centerY, z);
    this.add(dome);

    // 放射肋：32 条，沿球面分三段
    const meridianCount = 32;
    const segments = 3;
    const ribGeom = new THREE.BoxGeometry(1, 0.16, 0.3);
    const meridians = new THREE.InstancedMesh(ribGeom, this.dark, meridianCount * segments);

    const surfaceY = (r) => centerY + Math.sqrt(Math.max(0, sphereRadius * sphereRadius - r * r));
    let ribIndex = 0;

    for (let i = 0; i < meridianCount; i++) {
      const angle = (i / meridianCount) * Math.PI * 2;
      for (let s = 0; s < segments; s++) {
        const r0 = (radius * s) / segments;
        const r1 = (radius * (s + 1)) / segments;
        const y0 = surfaceY(r0) + 0.12;
        const y1 = surfaceY(r1) + 0.12;
        const rm = (r0 + r1) / 2;
        const ym = (y0 + y1) / 2;
        const length = Math.hypot(r1 - r0, y1 - y0);

        dummy.position.set(x + Math.cos(angle) * rm, ym, z + Math.sin(angle) * rm);
        dummy.rotation.set(0, -angle, Math.atan2(y1 - y0, r1 - r0));
        dummy.scale.set(length, 1, 1);
        dummy.updateMatrix();
        meridians.setMatrixAt(ribIndex++, dummy.matrix);
      }
    }
    meridians.castShadow = true;
    meridians.receiveShadow = true;
    meridians.userData = this.building;
    this.group.add(meridians);
    this.meshes.push(meridians);

    // 三道同心环肋
    for (const ringRadius of [6, 11, 15.5]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(ringRadius, 0.14, 8, 72), this.dark);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(x, surfaceY(ringRadius) + 0.12, z);
      this.add(ring);
    }

    // 鼓身底/顶与穹顶下沿的深色收边圈
    for (const [radius, y, tube] of [
      [18.2, 1.42, 0.22],
      [18.35, 25.95, 0.2],
      [18.35, 29.35, 0.16],
    ]) {
      const collar = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 8, 72), this.dark);
      collar.rotation.x = Math.PI / 2;
      collar.position.set(x, y, z);
      this.add(collar);
    }

    // 穹顶顶部采光帽
    const apex = centerY + sphereRadius;
    const oculus = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.35, 0.5, 24), this.dark);
    oculus.position.set(x, apex - 0.12, z);
    this.add(oculus);

    const oculusRing = new THREE.Mesh(new THREE.TorusGeometry(2.35, 0.12, 8, 40), this.gold);
    oculusRing.rotation.x = Math.PI / 2;
    oculusRing.position.set(x, apex + 0.12, z);
    this.add(oculusRing);
  }

  // 后部两栋矩形楼：后移至中庭之后，端部靠后侧连接体拼成一体，均 30m（8 层）
  buildBackBlocks() {
    // 北楼：南北向，暖褐色石材，西南角带通高玻璃竖井
    this.makeBlock({
      x: 143.75, z: -408.5, w: 19.5, d: 25, rotation: 0,
      height: 30, floors: 8, solarAlong: 'z',
      body: this.stone, cap: this.light,
      windowSize: [1.8, 1.8], windowGap: 5.0,
      sides: { xNeg: false },
      glassCore: { z: 8.2, width: 4.8 },
    });
    // 南楼：西北—东南向，浅米色石材，端墙为实墙仅留小窗
    this.makeBlock({
      x: 152, z: -366, w: 58, d: 18, rotation: 1.225,
      height: 30, floors: 8, solarAlong: 'x',
      body: this.stoneLight, cap: this.light,
      windowSize: [1.6, 1.7], windowGap: 4.2,
      sides: { xNeg: false, xPos: false },
      endWindows: 4,
    });

    // 两楼后侧连接体：沿 OSM 东侧斜边，避开中庭，把两栋楼拼成一体
    const joint = new THREE.Group();
    joint.position.set(160.5, 0, -387.4);
    joint.rotation.y = -0.42;
    const jointGeo = new THREE.BoxGeometry(16, 30, 8);
    scaleBoxUV(jointGeo, 16, 30, 8);
    const jointBody = new THREE.Mesh(jointGeo, this.stoneLight);
    jointBody.position.y = 1.2 + 15;
    joint.add(this.track(jointBody));
    const jointCapGeo = new THREE.BoxGeometry(16.6, 0.5, 8.6);
    scaleBoxUV(jointCapGeo, 16.6, 0.5, 8.6);
    const jointCap = new THREE.Mesh(jointCapGeo, this.light);
    jointCap.position.y = 1.2 + 30.25;
    joint.add(this.track(jointCap));
    this.group.add(joint);

    // 弧形南端与南楼的连接体
    const linkGeo = new THREE.BoxGeometry(8, 23, 10);
    scaleBoxUV(linkGeo, 8, 23, 10);
    const link = new THREE.Mesh(linkGeo, this.white);
    link.position.set(132, 1.2 + 11.5, -347);
    link.rotation.y = 0.15;
    this.add(link);
  }

  makeBlock({
    x, z, w, d, rotation, solarAlong, height = 30, floors = 8,
    body = this.white, cap = this.light,
    windowSize = [2.4, 2.2], windowGap = 5.5,
    sides = {}, glassCore = null, endWindows = 0,
  }) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.rotation.y = rotation;

    const shellGeo = new THREE.BoxGeometry(w, height, d);
    scaleBoxUV(shellGeo, w, height, d);
    const shell = new THREE.Mesh(shellGeo, body);
    shell.position.y = 1.2 + height / 2;
    group.add(this.track(shell));

    const roofGeo = new THREE.BoxGeometry(w + 0.6, 0.5, d + 0.6);
    scaleBoxUV(roofGeo, w + 0.6, 0.5, d + 0.6);
    const roofCap = new THREE.Mesh(roofGeo, cap);
    roofCap.position.y = 1.2 + height + 0.25;
    group.add(this.track(roofCap));

    // 规则窗洞：每层一排，可按立面开关
    const [winW, winH] = windowSize;
    const windowGeometryZ = new THREE.BoxGeometry(winW, winH, 0.12);
    const windowGeometryX = new THREE.BoxGeometry(0.12, winH, winW);
    const floorHeight = height / floors;

    for (let f = 0; f < floors; f++) {
      const y = 1.2 + floorHeight * (f + 0.55);

      const columnsZ = Math.max(2, Math.round((w - 4) / windowGap));
      for (let c = 0; c < columnsZ; c++) {
        const px = columnsZ === 1 ? 0 : -w / 2 + 2 + ((w - 4) * c) / (columnsZ - 1);
        for (const [side, key] of [[-1, 'zNeg'], [1, 'zPos']]) {
          if (sides[key] === false) continue;
          const win = new THREE.Mesh(windowGeometryZ, this.window);
          win.position.set(px, y, side * (d / 2 + 0.06));
          group.add(this.track(win));
        }
      }

      const columnsX = Math.max(2, Math.round((d - 4) / windowGap));
      for (let c = 0; c < columnsX; c++) {
        const pz = columnsX === 1 ? 0 : -d / 2 + 2 + ((d - 4) * c) / (columnsX - 1);
        for (const [side, key] of [[-1, 'xNeg'], [1, 'xPos']]) {
          if (sides[key] === false) continue;
          const win = new THREE.Mesh(windowGeometryX, this.window);
          win.position.set(side * (w / 2 + 0.06), y, pz);
          group.add(this.track(win));
        }
      }
    }

    // 端墙小窗：实景中端墙只留零星小窗
    if (endWindows > 0) {
      const endGeometry = new THREE.BoxGeometry(0.12, 1.25, 1.25);
      for (let i = 0; i < endWindows; i++) {
        const y = 1.2 + (height * (i + 1)) / (endWindows + 1);
        for (const side of [-1, 1]) {
          const win = new THREE.Mesh(endGeometry, this.window);
          win.position.set(side * (w / 2 + 0.06), y, -d / 2 + 2.4);
          group.add(this.track(win));
        }
      }
    }

    // 通高玻璃竖井：西立面靠弧形一侧的蓝色玻璃条
    if (glassCore) {
      const { z: coreZ, width } = glassCore;
      const coreH = height - 1.6;
      const coreY = 1.2 + 0.4 + coreH / 2;

      const pane = new THREE.Mesh(new THREE.BoxGeometry(0.18, coreH, width), this.coreGlass);
      pane.position.set(-w / 2 - 0.1, coreY, coreZ);
      group.add(this.track(pane));

      for (const yEdge of [coreY - coreH / 2 - 0.15, coreY + coreH / 2 + 0.15]) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.3, width + 0.5), this.dark);
        bar.position.set(-w / 2 - 0.12, yEdge, coreZ);
        group.add(this.track(bar));
      }
      for (const zEdge of [coreZ - width / 2 - 0.15, coreZ + width / 2 + 0.15]) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.34, coreH + 0.6, 0.3), this.dark);
        bar.position.set(-w / 2 - 0.12, coreY, zEdge);
        group.add(this.track(bar));
      }
      for (let i = 1; i <= 3; i++) {
        const zz = coreZ - width / 2 + (width * i) / 4;
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.24, coreH, 0.12), this.dark);
        bar.position.set(-w / 2 - 0.2, coreY, zz);
        group.add(this.track(bar));
      }
      for (let f = 1; f < floors; f++) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, width), this.meshSeam);
        bar.position.set(-w / 2 - 0.18, 1.2 + floorHeight * f, coreZ);
        group.add(this.track(bar));
      }
    }

    // 屋面太阳能板：成排铺设
    if (solarAlong === 'x') {
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 8; c++) {
          const panel = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.14, 2.2), this.solar);
          panel.position.set(-w / 2 + 4.5 + c * 6.6, 1.2 + height + 0.55, (r === 0 ? -1 : 1) * 3.4);
          group.add(this.track(panel));
        }
      }
    } else {
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 5; c++) {
          const panel = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.14, 4.4), this.solar);
          panel.position.set((r === 0 ? -1 : 1) * 4, 1.2 + height + 0.55, -d / 2 + 5 + c * 5.2);
          group.add(this.track(panel));
        }
      }
    }

    this.group.add(group);
  }

  // 主入口：金色穿孔格栅墙 + 深色玻璃门厅 + 雨棚与台阶
  buildEntrance() {
    // 2–4 层金色竖向格栅发光幕墙（实拍在主入口正上方一整片，宽约 28m，高 7.8–20.6）
    const a0 = (166 * Math.PI) / 180;
    const a1 = (198 * Math.PI) / 180;
    const gy0 = 7.8;
    const gy1 = 20.6;
    const { rOuter } = this;

    // 暖光衬板：透过金色格栅形成实景中的橙金光晕
    this.ring(rOuter + 0.02, rOuter + 0.12, gy0, gy1, this.glow, 48, a0, a1);

    // 竖向金色扁钢（约 0.55m 一根）
    const arcLen = (a1 - a0) * (rOuter + 0.48);
    const barCount = Math.round(arcLen / 0.55);
    const barGeometry = new THREE.BoxGeometry(0.1, gy1 - gy0, 0.3);
    const bars = new THREE.InstancedMesh(barGeometry, this.gold, barCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < barCount; i++) {
      const angle = a0 + ((a1 - a0) * (i + 0.5)) / barCount;
      dummy.position.set(
        this.cx + Math.cos(angle) * (rOuter + 0.5),
        (gy0 + gy1) / 2,
        this.cz + Math.sin(angle) * (rOuter + 0.5)
      );
      dummy.rotation.set(0, Math.PI / 2 - angle, 0);
      dummy.updateMatrix();
      bars.setMatrixAt(i, dummy.matrix);
    }
    bars.castShadow = true;
    bars.receiveShadow = true;
    bars.userData = this.building;
    this.group.add(bars);
    this.meshes.push(bars);

    // 两端立杆与各层横向扁钢
    for (const angle of [a0 + 0.015, a1 - 0.015]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, gy1 - gy0, 0.6), this.gold);
      post.position.set(
        this.cx + Math.cos(angle) * (rOuter + 0.5),
        (gy0 + gy1) / 2,
        this.cz + Math.sin(angle) * (rOuter + 0.5)
      );
      post.rotation.y = Math.PI / 2 - angle;
      this.add(post);
    }
    for (const y of [gy0 + 0.14, 10.36, 12.92, 15.48, 18.04, gy1 - 0.14]) {
      this.ring(rOuter + 0.36, rOuter + 0.64, y - 0.11, y + 0.12, this.gold, 48, a0, a1);
    }

    // 中部入口：与首层玻璃幕墙同一平面（r=46.4）的深色门洞 + 玻璃门，不再凸出在幕墙外
    const pa0 = (180.6 * Math.PI) / 180;
    const pa1 = (189.4 * Math.PI) / 180;
    this.ring(46.26, 46.44, 1.2, 5.6, this.dark, 18, pa0, pa1);
    this.ring(46.44, 46.52, 1.2, 5.3, this.lowGlass, 18, pa0, pa1);
    for (const angle of [(183.5 * Math.PI) / 180, (186.5 * Math.PI) / 180]) {
      const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.12, 4.1, 0.14), this.dark);
      mullion.position.set(
        this.cx + Math.cos(angle) * 46.56,
        1.2 + 2.05,
        this.cz + Math.sin(angle) * 46.56
      );
      mullion.rotation.y = Math.PI / 2 - angle;
      this.add(mullion);
    }

    // 门头黑底金字匾「党建展馆」
    const plaque = makeSignTexture(768, 176, (ctx, w, h) => {
      ctx.fillStyle = '#1c1d1f';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#b99a58';
      ctx.lineWidth = 6;
      ctx.strokeRect(9, 9, w - 18, h - 18);
      ctx.fillStyle = '#e3c681';
      ctx.font = '800 112px "Microsoft YaHei", "Noto Sans SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('党建展馆', w / 2, h / 2 + 6);
    });
    const pMat = new THREE.MeshBasicMaterial({ map: plaque, side: THREE.DoubleSide });
    const pAngle = (185 * Math.PI) / 180;
    const pMesh = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 1.1), pMat);
    pMesh.position.set(
      this.cx + Math.cos(pAngle) * 46.78,
      6.25,
      this.cz + Math.sin(pAngle) * 46.78
    );
    pMesh.rotation.y = Math.PI / 2 - pAngle;
    this.add(pMesh);
    pMesh.castShadow = false;

    // 台阶：由基座顶面逐级降至广场
    this.ring(50.0, 51.6, 0, 1.2, this.light, 24, a0 + 0.03, a1 - 0.03);
    this.ring(51.6, 52.8, 0, 0.62, this.light, 24, a0 + 0.05, a1 - 0.05);
    this.ring(52.8, 54.0, 0, 0.28, this.light, 24, a0 + 0.07, a1 - 0.07);
  }

  // 弧形幕墙上的“圖書館”竖排字标（Canvas 贴图）
  buildFacadeSign() {
    const angle = (202 * Math.PI) / 180;
    const canvas = document.createElement('canvas');
    canvas.width = 300;
    canvas.height = 900;
    const ctx = canvas.getContext('2d');
    ctx.font = '800 250px "Microsoft YaHei", "Noto Serif SC", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(40, 48, 54, 0.62)';
    ctx.fillStyle = '#d3d8d9';
    ['圖', '書', '館'].forEach((ch, i) => {
      ctx.strokeText(ch, 150, 160 + i * 290);
      ctx.fillText(ch, 150, 160 + i * 290);
    });

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;

    const material = new THREE.MeshStandardMaterial({
      map: texture,
      transparent: true,
      roughness: 0.55,
      metalness: 0.15,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 12.2), material);
    sign.position.set(
      this.cx + Math.cos(angle) * 50.62,
      17.9,
      this.cz + Math.sin(angle) * 50.62
    );
    sign.rotation.y = Math.PI / 2 - angle;
    sign.renderOrder = 2;
    this.add(sign);
    sign.castShadow = false;
  }

  // 屋面设备：楼梯间与空调机组
  buildRoofEquipment() {
    const radius = 41;

    const stairAngle = (238 * Math.PI) / 180;
    const stair = new THREE.Mesh(new THREE.BoxGeometry(8, 3.4, 6), this.light);
    stair.position.set(
      this.cx + Math.cos(stairAngle) * radius,
      23.8 + 1.7,
      this.cz + Math.sin(stairAngle) * radius
    );
    stair.rotation.y = Math.PI / 2 - stairAngle;
    this.add(stair);

    for (let i = 0; i < 2; i++) {
      const angle = (250 + i * 7) * Math.PI / 180;
      const unit = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.3, 2.2), this.light);
      unit.position.set(
        this.cx + Math.cos(angle) * (radius + 4),
        23.8 + 0.65,
        this.cz + Math.sin(angle) * (radius + 4)
      );
      unit.rotation.y = Math.PI / 2 - angle;
      this.add(unit);
    }
  }
}

// BoxGeometry 每面 UV 0..1 换算成米（贴图为 1m 一铺），避免大墙面贴图被整面拉伸
function scaleBoxUV(geo, w, h, d) {
  const uv = geo.attributes.uv;
  const faces = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]; // +x -x +y -y +z -z
  for (let f = 0; f < 6; f++) {
    const [du, dv] = faces[f];
    for (let k = 0; k < 4; k++) {
      const i = f * 4 + k;
      uv.setXY(i, uv.getX(i) * du, uv.getY(i) * dv);
    }
  }
  uv.needsUpdate = true;
}
