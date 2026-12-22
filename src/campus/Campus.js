import * as THREE from 'three';
import landscapeData from './campusLandscape.js';
import { createLakeLayout, MING_LAKE } from './LakeSite.js';
import { PhotoDormitory } from './PhotoDormitory.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import data from '../../_ref/buildings-v2.json';
// 逐栋屋顶真实颜色：tools/sample-roof-colors.ps1 从卫星影像采样
import roofColors from '../../_ref/building-colors.json';
import { COLORS } from '../core/Config.js';
import { Library } from './Library.js';
import { Wenyuan } from './Wenyuan.js';
import { Duxing } from './Duxing.js';
import { Zhizhi } from './Zhizhi.js';
import { PracticeBuildings } from './PracticeBuildings.js';
import { Mingde } from './Mingde.js';
import { Dalitang } from './Dalitang.js';
import { Xinnian } from './Xinnian.js';
import { Limei } from './Limei.js';
import { Tiyu } from './Tiyu.js';
import { Chuangxin } from './Chuangxin.js';
import { YouthApartment } from './YouthApartment.js';
import { Canteen1 } from './Canteen1.js';
import { Canteen2 } from './Canteen2.js';
import { Canteen3 } from './Canteen3.js';
import { Technician } from './Technician.js';
import { TrainingCenter } from './TrainingCenter.js';
import { createMassing } from './Massing.js';
import { finishArchitecture, applyRoofColours } from './Finishes.js';
import { initTerrain, heightAt, drapeGeometry, footprintRange, isCampusSlope, campusRelief, reliefBounds } from './Terrain.js';
import { siteSurfaceGeometry } from './SiteSurface.js';

const ROOF_COLOR_BY_ID = new Map(roofColors.map((c) => [c.id, c.hex]));

// 致知楼为「日」字形双院落建筑群，由下列 7 栋体块共同组成，统一交给 Zhizhi 建模
const ZHIZHI_IDS = new Set(['U06', 'U07', 'U08', 'U09', 'U10', 'U11', 'U12']);

// 学生宿舍（D01/D02 为技师学院，由 Technician 处理）
const DORM_IDS = new Set(
  data.buildings
    .filter((b) => b.kind === 'dormitory' && b.id !== 'D01' && b.id !== 'D02')
    .map((b) => b.id)
);

// A1–A5、G1–G3 板楼与琴房均沿用宿舍的板楼标准建模
const BAR_IDS = new Set([...DORM_IDS, 'C03', 'C04', 'C05', 'C06', 'C08', 'C09', 'C11', 'U03', 'U04']);
// 琴房与 A 区板楼不做阳台，只做规则窗洞
const NO_BALCONY = new Set(['C03', 'C04', 'C05', 'C06', 'U03', 'U04']);

// 按 buildings-v2.json 的裁剪后轮廓生成白模建筑，并绘制校园边界
export class Campus {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.foundationParts = new Map();

    this.lakeLayout = createLakeLayout(landscapeData.water.find(pond => pond.id === MING_LAKE.id), landscapeData.roads, landscapeData.tracks, data.meta.boundary_m);
    initTerrain({ boundary: data.meta.boundary_m, lake: this.lakeLayout });

    this.addBoundaryFill();
    this.addBuildings();
    applyRoofColours(this.meshes, ROOF_COLOR_BY_ID);
    // No artificial outline on the ground. The boundary is shown in the locator map.
    this.applyTerrain();
    this.buildPickProxies();

    this.bounds = this.computeBounds();
  }

  attachBlenderModel(root, id) {
    const building = data.buildings.find((candidate) => candidate.id === id);
    if (!building) throw new Error('未知建筑：' + id);
    const frame = buildingFrame(building);
    const lift = this.lifts.get(id)?.lift ?? this.baseOf(building).max;
    root.name = 'blender:' + id;
    root.position.set(building.x + frame.cx, lift, building.z + frame.cz);
    root.rotation.y = frame.angle - Math.PI / 2;
    root.traverse((object) => {
      if (!object.isMesh) return;
      if (object.material?.name.includes('glass')) object.material.userData.surface = 'glass';
      object.castShadow = true;
      object.receiveShadow = true;
      object.userData = { ...object.userData, ...building };
    });
    this.group.add(root);
    this.blenderBuildings ||= new Map();
    this.blenderBuildings.set(id, root);
    return { building, lift, frame };
  }

  releaseBlenderFallback(id) {
    if (id !== 'C02' || !this.blenderC02Fallback) return;
    const fallback = this.blenderC02Fallback;
    fallback.group.visible = false;
    for (const mesh of fallback.meshes) {
      mesh.geometry?.dispose();
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) {
        material?.map?.dispose();
        material?.dispose();
      }
    }
    fallback.group.removeFromParent();
    this.meshes = this.meshes.filter((mesh) => !fallback.meshes.includes(mesh));
    this.blenderC02Fallback = null;
  }

  showBlenderFallback(id) {
    if (id === 'C02' && this.blenderC02Fallback) this.blenderC02Fallback.group.visible = true;
  }

  // 拾取代理：每栋楼一个不可见的「轮廓 × 层高」棱柱。全场景合批后场景里不再有逐栋网格，
  // 点击命中代理即取该楼信息；代理不参与渲染（visible = false），但射线检测依然生效。
  buildPickProxies() {
    this.pickProxies = [];
    const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    const baseY = b => this.lifts.get(b.id)?.lift ?? this.baseOf(b).max;

    for (const building of data.buildings) {
      const height = building.id === 'U14' ? 32 : building.height || (building.floors || 1) * 3.3;
      const parts = building.parts || (building.polygon ? [[building.polygon]] : []);

      for (const part of parts) {
        const [outer, ...holes] = part;
        if (!outer || outer.length < 3) continue;

        const shape = new THREE.Shape();
        outer.forEach(([x, z], index) => {
          if (index === 0) shape.moveTo(x, -z);
          else shape.lineTo(x, -z);
        });
        shape.closePath();

        for (const hole of holes) {
          const path = new THREE.Path();
          hole.forEach(([x, z], index) => {
            if (index === 0) path.moveTo(x, -z);
            else path.lineTo(x, -z);
          });
          path.closePath();
          shape.holes.push(path);
        }

        const geometry = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
        geometry.rotateX(-Math.PI / 2);
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.y = baseY(building);
        mesh.visible = false;
        mesh.userData = building;
        this.group.add(mesh);
        this.pickProxies.push(mesh);
      }
    }
  }

  addBuildings() {
    this.materials = new Map();
    this.meshes = [];
    this.roofMaterials = new Map();
    this.parapetMaterials = new Map();
    this.equipmentMaterial = new THREE.MeshStandardMaterial({ color: 0x8f969a, roughness: 1 });
    this.floorLineMaterial = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.22,
    });

    const models = {
      U01: Tiyu, U02: Limei, U05: TrainingCenter, U13: Duxing, U14: Library,
      U15: Wenyuan, U16: Mingde, U17: Canteen3, C01: Dalitang, C02: Xinnian,
      C07: Chuangxin, C10: Canteen2, C12: YouthApartment, C20: Canteen1,
    };
    const add = (model, id) => {
      finishArchitecture(model, id);
      this.group.add(model.group);
      this.meshes.push(...model.meshes);
      return model;
    };
    const groupFor = ids => data.buildings.filter(b => ids.has(b.id));
    const techIds = new Set(['D01','D02']);
    this.zhizhi = add(new Zhizhi(groupFor(ZHIZHI_IDS)), 'U06');
    this.dormitory = add(new PhotoDormitory(groupFor(BAR_IDS), { noBalcony: NO_BALCONY }), 'dorm');
    add(new Technician(groupFor(techIds)), 'D01');

    for (const building of data.buildings) {
      const {id} = building;
      if (ZHIZHI_IDS.has(id) || BAR_IDS.has(id) || techIds.has(id)) continue;
      const Model = id.startsWith('S') ? PracticeBuildings : models[id];
      if (Model) {
        const model = add(new Model(building), id);
        if (id === 'U01') this.foundationParts.set(id, model.getFoundationParts());
        if (id === 'C02') {
          this.blenderC02Fallback = model;
          model.group.visible = false;
        }
        continue;
      }

      const height = building.height || building.floors * 3.3;
      const floors = building.floors || Math.max(1, Math.round(height / 3.3));
      const color = COLORS.buildings[building.kind] ?? COLORS.buildings.custom;

      // 已按实景照片 / 卫星影像细化体量的楼栋
      const detailed = createMassing(building, {
        wall: this.wallMaterial(color),
        roof: this.roofMaterial(building),
        parapet: this.parapetMaterial(color),
        line: this.floorLineMaterial,
      });
      if (detailed) {
        this.group.add(detailed.group);
        this.meshes.push(...detailed.meshes);
        continue;
      }

      const wallMaterial = this.wallMaterial(color);

      for (const part of building.parts || []) {
        const [outer, ...holes] = part;
        const shape = new THREE.Shape();
        outer.forEach(([x, z], index) => {
          // Shape 平面为 XY，旋转后 y -> 世界 z（取反以保持 z 向南为正）
          if (index === 0) shape.moveTo(x, -z);
          else shape.lineTo(x, -z);
        });
        shape.closePath();

        for (const hole of holes) {
          const path = new THREE.Path();
          hole.forEach(([x, z], index) => {
            if (index === 0) path.moveTo(x, -z);
            else path.lineTo(x, -z);
          });
          path.closePath();
          shape.holes.push(path);
        }

        const geometry = new THREE.ExtrudeGeometry(shape, {
          depth: height,
          bevelEnabled: false,
        });
        // 令拉伸方向由 +Z 变为 +Y，建筑底部落在 y=0
        geometry.rotateX(-Math.PI / 2);

        // 屋顶（封盖面 materialIndex 0）用卫星采样色，立面（侧面 materialIndex 1）用墙色
        const mesh = new THREE.Mesh(geometry, [this.roofMaterial(building), wallMaterial]);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData = building;
        this.group.add(mesh);
        this.meshes.push(mesh);

        this.addParapet(shape, color, height);
        this.addFloorLines(outer, height, floors);
      }

      this.addRoofEquipment(building, height);
    }
  }

  // 白模墙色：按用途类型共用材质
  wallMaterial(color) {
    if (!this.materials.has(color)) {
      this.materials.set(
        color,
        new THREE.MeshStandardMaterial({
          color,
          roughness: 0.88,
          metalness: 0,
        })
      );
    }
    return this.materials.get(color);
  }

  // 屋顶女儿墙压顶 / 台基等略深的同色材质
  parapetMaterial(color) {
    const key = `p${color}`;
    if (!this.parapetMaterials.has(key)) {
      const c = new THREE.Color(color).multiplyScalar(0.82);
      this.parapetMaterials.set(
        key,
        new THREE.MeshStandardMaterial({ color: c, roughness: 0.95 })
      );
    }
    return this.parapetMaterials.get(key);
  }

  // 逐栋屋顶颜色：卫星影像采样结果，缺省退回中性灰
  roofMaterial(building) {
    const hex = ROOF_COLOR_BY_ID.get(building.id) || '#8f969a';
    if (!this.roofMaterials.has(hex)) {
      const mat = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.9, metalness: 0.04 });
      mat.userData.surface = 'roof';
      this.roofMaterials.set(hex, mat);
    }
    return this.roofMaterials.get(hex);
  }

  // 屋顶女儿墙：顶部一圈略深的压顶带
  addParapet(shape, color, height) {
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.6, bevelEnabled: false });
    geometry.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geometry, this.parapetMaterial(color));
    mesh.position.y = height;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  // 楼层腰线：每层一圈浅色细线，补足尺度感
  addFloorLines(outer, height, floors) {
    for (let f = 1; f < floors; f++) {
      const y = (height / floors) * f;
      const points = outer.map(([x, z]) => new THREE.Vector3(x, y, z));
      points.push(points[0].clone());
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(points),
        this.floorLineMaterial
      );
      this.group.add(line);
    }
  }

  // 屋顶设备：按面积在屋顶放 1–3 个小体块
  addRoofEquipment(building, height) {
    const outer = building.polygon;
    if (!outer || outer.length < 3) return;
    const area = Math.abs(polygonArea(outer));
    if (area < 600) return;

    const count = area > 2500 ? 3 : area > 1200 ? 2 : 1;
    const [minX, maxX, minZ, maxZ] = polygonBounds(outer);
    const width = maxX - minX;
    const depth = maxZ - minZ;
    let seed = 0;
    for (const ch of building.id) seed = (seed * 31 + ch.charCodeAt(0)) % 9973;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };

    const roofY = height + 0.6;
    for (let i = 0; i < count; i++) {
      for (let attempt = 0; attempt < 8; attempt++) {
        const x = minX + width * (0.2 + rand() * 0.6);
        const z = minZ + depth * (0.2 + rand() * 0.6);
        if (!pointInPolygon(x, z, outer) || edgeDistance(x, z, outer) < 5) continue;

        const w = 3 + rand() * 2.5;
        const d = 3 + rand() * 2.5;
        const h = 2 + rand() * 1.2;
        const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.equipmentMaterial);
        box.position.set(x, roofY + h / 2, z);
        box.rotation.y = rand() * Math.PI;
        box.castShadow = true;
        box.receiveShadow = true;
        this.group.add(box);
        break;
      }
    }
  }

  // 建筑贴地：每栋楼取轮廓上的最高地形点作地坪，把该楼所有网格整体抬到地坪高度；
  // 跨坡的楼再补一段勒脚，向下延伸到最低地形点以下，避免悬空。地形关闭时整段跳过。
  //
  // 两条铁律（之前楼被埋 / 楼体各部分错位都是栽在这两条上）：
  //  1. 网格归属按 userData 认楼，不按包围盒中心猜。模块用 group 偏移定位时，
  //     中心会落到局部原点，buildingAt 就认成原点附近的另一栋楼。
  //  2. 同一栋楼的所有网格必须用同一个抬升量，否则窗、墙、屋顶会错开。
  applyTerrain() {
    // 关闭校外 DEM 时，建筑仍需跟随已确认的南北场地高差。
    const t0 = performance.now();
    // 模块用 group 偏移定位（如立美楼 group.position = 楼中心），而此时场景还没渲染过，
    // 父级 matrixWorld 还是单位阵：不先刷新，setFromObject 拿到的是网格的局部中心。
    this.group.updateMatrixWorld(true);

    const box = new THREE.Box3();
    const center = new THREE.Vector3();
    const v = new THREE.Vector3();
    const groups = new Map(); // building.id -> { building, meshes, top, bottom }

    for (const mesh of this.meshes) {
      let building = mesh.userData && mesh.userData.id ? mesh.userData : null;
      if (!building) {
        box.setFromObject(mesh);
        box.getCenter(center);
        building = this.buildingAt(center.x, center.z);
      }
      if (!building) continue;

      let g = groups.get(building.id);
      if (!g) {
        g = { building, meshes: [], top: -Infinity, bottom: Infinity };
        groups.set(building.id, g);
      }
      g.meshes.push(mesh);

      // 网格自己的顶点脚下就是地形：地坪不能低于它（外挑雨棚、连廊、台阶这类超出轮廓的部分也算），
      // 否则那部分会被地面埋掉。按楼取最高点，不是按网格 —— 同一栋楼各部分必须一起抬。
      const pos = mesh.geometry && mesh.geometry.attributes.position;
      if (pos) {
        if (mesh.isInstancedMesh) {
          // 实例化网格（致知楼的窗、柱等重复构件）：逐实例取包围盒角点
          const corners = [
            [-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [-0.5, -0.5, 0.5], [0.5, -0.5, 0.5],
            [-0.5, 0.5, -0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, 0.5], [0.5, 0.5, 0.5],
          ];
          const local = new THREE.Matrix4();
          const world = new THREE.Matrix4();
          const step = Math.max(1, Math.floor(mesh.count / 200));
          for (let i = 0; i < mesh.count; i += step) {
            mesh.getMatrixAt(i, local);
            world.multiplyMatrices(mesh.matrixWorld, local);
            for (const c of corners) {
              v.set(c[0], c[1], c[2]).applyMatrix4(world);
              const h = heightAt(v.x, v.z);
              if (h > g.top) g.top = h;
              if (h < g.bottom) g.bottom = h;
            }
          }
        } else {
          const step = Math.max(1, Math.floor(pos.count / 60));
          for (let i = 0; i < pos.count; i += step) {
            v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
            const h = heightAt(v.x, v.z);
            if (h > g.top) g.top = h;
            if (h < g.bottom) g.bottom = h;
          }
        }
      }
    }

    this.lifts = new Map(); // building.id -> { lift, bottom }
    this.audit = [];
    for (const g of groups.values()) {
      const range = this.baseOf(g.building);
      const lift = Math.max(range.max, g.top);
      const bottom = Math.min(range.min, g.bottom);
      for (const mesh of g.meshes) mesh.position.y += lift;
      this.lifts.set(g.building.id, { lift, bottom });
      this.audit.push({
        id: g.building.id,
        meshes: g.meshes.length,
        lift,
        bottom,
        range,
        meshTop: g.top,
        meshBottom: g.bottom,
      });
    }
    this.buildPlinths();
    this.auditMs = Math.round(performance.now() - t0);
  }

  // 每栋楼的地形高差范围（按 id 缓存）
  baseOf(building) {
    if (!this.baseCache) this.baseCache = new Map();
    let range = this.baseCache.get(building.id);
    if (!range) {
      const rings = [];
      const parts = this.foundationParts.get(building.id) || building.parts || (building.polygon ? [[building.polygon]] : []);
      for (const part of parts) {
        if (part[0] && part[0].length >= 3) rings.push(part[0]);
      }
      range = footprintRange(rings);
      this.baseCache.set(building.id, range);
    }
    return range;
  }

  // 点落在哪栋楼的轮廓里；都不在就取最近的
  buildingAt(x, z) {
    let best = null;
    let bestDistance = Infinity;
    for (const building of data.buildings) {
      for (const part of building.parts || (building.polygon ? [[building.polygon]] : [])) {
        const outer = part[0];
        if (!outer || outer.length < 3) continue;
        if (pointInPolygon(x, z, outer)) return building;
        const d = distanceToPolygon(x, z, outer);
        if (d < bestDistance) {
          bestDistance = d;
          best = building;
        }
      }
    }
    return best;
  }

  buildPlinths() {
    const material = new THREE.MeshStandardMaterial({ color: 0x9a9f9c, roughness: 0.95 });
    for (const building of data.buildings) {
      const range = this.baseOf(building);
      // 勒脚顶面必须等于楼板实际抬到的高度（applyTerrain 算出的 lift），
      // 底面延伸到最低地形点以下 0.6m，否则勒脚和楼板对不上、楼板下会露缝。
      const info = this.lifts && this.lifts.get(building.id);
      const top = info ? info.lift : range.max;
      const low = info ? info.bottom : range.min;
      if (top - low < 0.05) continue;

      const parts = this.foundationParts.get(building.id) || building.parts || (building.polygon ? [[building.polygon]] : []);
      for (const part of parts) {
        const [outer, ...holes] = part;
        if (!outer || outer.length < 3) continue;

        const shape = new THREE.Shape();
        outer.forEach(([x, z], index) => {
          if (index === 0) shape.moveTo(x, -z);
          else shape.lineTo(x, -z);
        });
        shape.closePath();
        for (const hole of holes) {
          const path = new THREE.Path();
          hole.forEach(([x, z], index) => {
            if (index === 0) path.moveTo(x, -z);
            else path.lineTo(x, -z);
          });
          path.closePath();
          shape.holes.push(path);
        }

        const bottom = low - 0.6;
        const geometry = new THREE.ExtrudeGeometry(shape, { depth: top - bottom, bevelEnabled: false });
        geometry.rotateX(-Math.PI / 2);
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.y = bottom;
        mesh.name = 'building-foundation-' + building.id;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.group.add(mesh);
      }
    }
  }

  addBoundaryFill() {
    // 4 m cells follow the same grid as the terrain sampler. In flat mode
    // only the north-south transition strip needs subdivision.
    let geometry=siteSurfaceGeometry([{
      outer:data.meta.boundary_m,
      holes:this.lakeLayout ? [this.lakeLayout.rim] : []
    }],()=>0,isCampusSlope()?4:2,!isCampusSlope(),reliefBounds);
    if(isCampusSlope()){
      geometry.deleteAttribute('normal');
      geometry=mergeVertices(geometry,1e-5);
    }
    const material = new THREE.MeshStandardMaterial({ color: COLORS.campusGround, roughness: 1 });
    if (isCampusSlope()) {
      // 两处绿山：地面按抬升量染成草绿，否则 11m 的山丘在俯视下看不出来
      const position = geometry.attributes.position;
      const colors = new Float32Array(position.count * 3);
      const ground = new THREE.Color(COLORS.campusGround);
      const grass = new THREE.Color(COLORS.hillGrass);
      const c = new THREE.Color();
      for (let i = 0; i < position.count; i++) {
        const lift = campusRelief(position.getX(i), position.getZ(i));
        // Keep the raised teaching and training platforms paved.
        const x=position.getX(i),z=position.getZ(i);
        const apron = Math.max(0,Math.min(1,Math.max(
          Math.min(x-280,506-x,z+236,-19-z),Math.min(x-422,-94-z)
        )/16));
        const t = (1-apron)*Math.min(1, Math.max(0, (lift - 0.3) / 3.4));
        c.copy(ground).lerp(grass, t * t * (3 - 2 * t));
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;
      }
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      material.vertexColors = true;
      material.color.setHex(0xffffff);
    }
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.y = 0.15;
    mesh.name = 'campus-ground';
    material.userData.surface = 'paving';
    if (isCampusSlope()) {
      // 两处绿山的草绿在顶点色里，保留独立网格并标记，供 Season.js 给山体做枯黄/积雪
      material.userData.hillGround = true;
      mesh.userData.keepGeometry = true;
    }
    this.ground = mesh;
    mesh.receiveShadow = true;
    drapeGeometry(geometry, mesh);
    this.group.add(mesh);
  }

  computeBounds() {
    const box = new THREE.Box3();
    for (const [x, z] of data.meta.boundary_m) {
      box.expandByPoint(new THREE.Vector3(x, 0, z));
    }
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    center.y = 0;
    return {
      center,
      distance: Math.max(size.x, size.z) * 1.18,
    };
  }
}

function buildingFrame(building) {
  let bestLen2 = 0;
  let angle = 0;
  let cos = 1;
  let sin = 0;
  for (let i = 0; i < building.polygon.length; i++) {
    const [x1, z1] = building.polygon[i];
    const [x2, z2] = building.polygon[(i + 1) % building.polygon.length];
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
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  for (const [x, z] of building.polygon) {
    const dx = x - building.x, dz = z - building.z;
    const u = dx * cos - dz * sin, v = dx * sin + dz * cos;
    minU = Math.min(minU, u); maxU = Math.max(maxU, u);
    minV = Math.min(minV, v); maxV = Math.max(maxV, v);
  }
  const cu = (minU + maxU) / 2, cv = (minV + maxV) / 2;
  return { angle, cx: cu * cos + cv * sin, cz: -cu * sin + cv * cos };
}

function pointInPolygon(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const zi = poly[i][1];
    const xj = poly[j][0];
    const zj = poly[j][1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function distanceToPolygon(x, z, poly) {
  let min = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const zi = poly[i][1];
    const dx = poly[j][0] - xi;
    const dz = poly[j][1] - zi;
    const t = Math.max(0, Math.min(1, ((x - xi) * dx + (z - zi) * dz) / (dx * dx + dz * dz || 1)));
    const d = Math.hypot(x - (xi + t * dx), z - (zi + t * dz));
    if (d < min) min = d;
  }
  return min;
}

function polygonArea(poly) {
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, z1] = poly[i];
    const [x2, z2] = poly[(i + 1) % poly.length];
    area += x1 * z2 - x2 * z1;
  }
  return area / 2;
}

function polygonBounds(poly) {
  const xs = poly.map((p) => p[0]);
  const zs = poly.map((p) => p[1]);
  return [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
}

function edgeDistance(x, z, poly) {
  let min = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [ax, az] = poly[i];
    const [bx, bz] = poly[(i + 1) % poly.length];
    const dx = bx - ax;
    const dz = bz - az;
    const len2 = dx * dx + dz * dz || 1;
    let t = ((x - ax) * dx + (z - az) * dz) / len2;
    t = Math.max(0, Math.min(1, t));
    min = Math.min(min, Math.hypot(x - (ax + t * dx), z - (az + t * dz)));
  }
  return min;
}
