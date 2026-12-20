import * as THREE from 'three';
import {
  brickSurface, plasterSurface, windowGlassSurface, glassSurface,
} from './FacadeTextures.js';

// 笃行楼（U13）还原版：按校方 VR「笃行楼」湖面视角实拍 + 卫星轮廓重建。
// 平面为绕镜湖西侧的月牙形长楼，湖侧为凹面长立面，6 层；
// 红砖外墙 + 米白贯穿窗台线脚/窗框 + 蓝灰玻璃窗；两端为加高的红砖端塔：
// 一端通高蓝玻璃转角，另一端砖墙立竖标；中部为通高蓝玻璃门厅，门厅上方为高出屋面的玻璃塔，
// 门厅上部嵌圆形校徽盘；屋顶女儿墙两侧对称立“博学多能 / 厚德笃行”八个白色立体字；
// 入口门楣挂黑底白字 LED 屏“综合布线实训室”。材质用 FacadeTextures 程序化 PBR 贴图组。
export class Duxing {
  constructor(building) {
    this.group = new THREE.Group();
    this.meshes = [];
    this.building = building;
    this.customFinish = true; // 自带写实材质，跳过统一调色板

    this.H = 20.4; // 主体檐口高度，与 OSM 高度 20.5 一致
    this.towerH = 23.6; // 两端端塔
    this.floorH = 3.1;
    this.rowBase = 3.35; // 首排窗中心高度

    const mat = (o) => new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, ...o });
    const brickSet = brickSurface({
      cols: 4, rows: 14, seed: 191,
      colors: ['#9a4532', '#a44e3a', '#8f3d2c', '#ab5642', '#873827', '#9f4936'],
      mortar: '#c9b6a3',
    });
    const creamSet = plasterSurface({ base: '#efe8d8', seed: 193, rough: 0.82 });
    const trimSet = plasterSurface({ base: '#f5efe1', seed: 195, rough: 0.78 });
    const baseSet = plasterSurface({ base: '#a9a59c', seed: 197, rough: 0.88 });
    const roofSet = plasterSurface({ base: '#9d9c98', seed: 199, rough: 0.93 });
    const winSet = windowGlassSurface({
      seed: 91, top: '#a9c2d2', mid: '#6d8fa6', bottom: '#3f5d72',
    });
    const darkSet = windowGlassSurface({
      seed: 95, top: '#5a6e7a', mid: '#33434d', bottom: '#1f2c34',
    });
    const curtainSet = glassSurface({ seed: 93 });
    for (const t of [curtainSet.map, curtainSet.roughnessMap]) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(2, 6);
    }

    this.wall = mat({ ...brickSet, bumpScale: 0.9, envMapIntensity: 0.45 }); // 红砖外墙
    this.wall.userData.meterUV = 1;
    this.wallLight = mat({ ...creamSet, envMapIntensity: 0.45 }); // 米白女儿墙/线脚
    this.wallLight.userData.meterUV = 1;
    this.trim = mat({ ...trimSet, envMapIntensity: 0.5 }); // 米白窗框/明框/窗台带
    this.trim.userData.meterUV = 1;
    this.base = mat({ ...baseSet, envMapIntensity: 0.35 }); // 浅灰花岗岩基座/台阶
    this.base.userData.meterUV = 1;
    this.roof = mat({ ...roofSet, envMapIntensity: 0.35 }); // 屋面
    this.roof.userData.meterUV = 1;
    this.glass = new THREE.MeshStandardMaterial({
      ...winSet, roughness: 1.0, metalness: 0.55, envMapIntensity: 5.4, side: THREE.DoubleSide,
    }); // 外墙窗玻璃
    this.glass.userData.surface = 'glass';
    this.curtain = new THREE.MeshStandardMaterial({
      ...curtainSet, roughness: 1.0, metalness: 0.55, envMapIntensity: 5.4, side: THREE.DoubleSide,
    }); // 门厅/端塔/玻璃塔幕墙
    this.curtain.userData.surface = 'glass';
    this.darkGlass = new THREE.MeshStandardMaterial({
      ...darkSet, roughness: 1.0, metalness: 0.55, envMapIntensity: 4.8, side: THREE.DoubleSide,
    }); // 门厅内衬/玻璃门
    this.darkGlass.userData.surface = 'glass';
    this.dark = mat({ color: 0x3f4648, roughness: 0.5, metalness: 0.4, envMapIntensity: 2.2 }); // 深色钢件
    this.metal = mat({ color: 0xc9cdcc, roughness: 0.3, metalness: 0.55, envMapIntensity: 3.2 }); // 不锈钢拉手
    this.hedge = mat({ color: 0x4b6a3f, roughness: 0.95, envMapIntensity: 0.3 }); // 绿篱

    const poly = building.polygon;
    // 湖侧（凹面）边界：索引 1..9；背侧边界：索引 10..19 + 0
    this.innerSrc = poly.slice(1, 10).map(([x, z]) => new THREE.Vector3(x, 0, z));
    this.outerSrc = poly
      .slice(10)
      .concat([poly[0]])
      .map(([x, z]) => new THREE.Vector3(x, 0, z));

    // 平滑重采样，避免轮廓折线在弧面上出现明显棱角
    this.inner = this.resample(this.innerSrc, 200);
    this.outer = this.resample(this.outerSrc, 200);

    this.buildBody();
    this.buildFacade(this.inner);
    this.buildFacade(this.outer);
    this.buildParapet();
    // 两端端塔：照片中右端（湖面视角）玻璃靠内侧并带竖排楼名，左端玻璃朝外侧
    this.buildTower(this.inner, false, { glassSide: -1, sign: true });
    this.buildTower(this.inner, true, { glassSide: 1, sign: false });
    this.buildAtrium();
    this.buildRooftopSlogan();
  }

  add(mesh) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = this.building;
    this.group.add(mesh);
    this.meshes.push(mesh);
    return mesh;
  }

  box(w, h, d, material, x, y, z, rotY = 0) {
    const geo = new THREE.BoxGeometry(w, h, d);
    if (material?.userData?.meterUV) scaleBoxUV(geo, w, h, d);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    return this.add(mesh);
  }

  resample(points, segments) {
    const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
    return curve.getPoints(segments);
  }

  // 主体：月牙形平面拉伸
  buildBody() {
    const shape = new THREE.Shape();
    [...this.inner, ...this.outer].forEach((p, index) => {
      if (index === 0) shape.moveTo(p.x, -p.z);
      else shape.lineTo(p.x, -p.z);
    });
    shape.closePath();

    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth: this.H,
      bevelEnabled: false,
    });
    geometry.rotateX(-Math.PI / 2);

    const mesh = new THREE.Mesh(geometry, [this.roof, this.wall]);
    this.add(mesh);
  }

  // 沿一条边界均匀划分窗跨，返回每个窗跨的中心、朝向与外法线
  bays(chain, bayLength) {
    const cumulative = [0];
    for (let i = 1; i < chain.length; i++) {
      cumulative.push(cumulative[i - 1] + chain[i].distanceTo(chain[i - 1]));
    }
    const total = cumulative[cumulative.length - 1];
    const count = Math.max(1, Math.round(total / bayLength));
    const step = total / count;
    const result = [];
    let seg = 0;

    for (let k = 0; k < count; k++) {
      const target = (k + 0.5) * step;
      while (seg < cumulative.length - 2 && cumulative[seg + 1] < target) seg++;
      const a = chain[seg];
      const b = chain[seg + 1];
      const segLength = cumulative[seg + 1] - cumulative[seg] || 1;
      const t = (target - cumulative[seg]) / segLength;
      const x = a.x + (b.x - a.x) * t;
      const z = a.z + (b.z - a.z) * t;
      const ux = (b.x - a.x) / segLength;
      const uz = (b.z - a.z) / segLength;
      result.push({
        x,
        z,
        w: step + 0.05,
        rotY: Math.atan2(-uz, ux),
        nx: uz,
        nz: -ux,
      });
    }
    return result;
  }

  // 立面：底部基座 + 每层白色窗框/窗台线 + 灰玻璃 + 白色中梃 + 檐口线
  buildFacade(chain) {
    const bayList = this.bays(chain, 3.3);

    const frames = [];
    const panes = [];
    const mullions = [];
    const sills = [];
    const bases = [];

    for (const bay of bayList) {
      const { x, z, nx, nz, w, rotY } = bay;

      bases.push({
        x: x + nx * 0.06,
        z: z + nz * 0.06,
        y: 0.85,
        w: w,
        h: 1.7,
        d: 0.18,
        rotY,
      });

      for (let f = 0; f < 6; f++) {
        const y = this.rowBase + f * this.floorH;
        frames.push({
          x: x + nx * 0.05,
          z: z + nz * 0.05,
          y,
          w: Math.max(1.2, w - 0.55),
          h: 2.0,
          d: 0.14,
          rotY,
        });
        panes.push({
          x: x + nx * 0.13,
          z: z + nz * 0.13,
          y,
          w: Math.max(0.8, w - 1.05),
          h: 1.7,
          d: 0.08,
          rotY,
        });
        mullions.push({
          x: x + nx * 0.2,
          z: z + nz * 0.2,
          y,
          w: 0.1,
          h: 1.75,
          d: 0.07,
          rotY,
        });
        sills.push({
          x: x + nx * 0.07,
          z: z + nz * 0.07,
          y: y - 1.18,
          w: w,
          h: 0.3,
          d: 0.2,
          rotY,
        });
      }

      sills.push({
        x: x + nx * 0.07,
        z: z + nz * 0.07,
        y: this.H - 0.28,
        w: w,
        h: 0.26,
        d: 0.2,
        rotY,
      });
    }

    this.addInstances(bases, this.base);
    this.addInstances(frames, this.trim);
    this.addInstances(panes, this.glass);
    this.addInstances(mullions, this.trim);
    this.addInstances(sills, this.trim);
  }

  addInstances(items, material) {
    if (!items.length) return;
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const mesh = new THREE.InstancedMesh(geometry, material, items.length);
    const dummy = new THREE.Object3D();
    items.forEach((item, index) => {
      dummy.position.set(item.x, item.y, item.z);
      dummy.rotation.set(0, item.rotY, 0);
      dummy.scale.set(item.w, item.h, item.d);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = this.building;
    this.group.add(mesh);
    this.meshes.push(mesh);
  }

  // 女儿墙
  buildParapet() {
    const loop = [...this.inner, ...this.outer];
    const items = [];
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i];
      const b = loop[(i + 1) % loop.length];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 0.01) continue;
      items.push({
        x: (a.x + b.x) / 2,
        z: (a.z + b.z) / 2,
        y: this.H + 0.35,
        w: len + 0.06,
        h: 0.7,
        d: 0.36,
        rotY: Math.atan2(-dz / len, dx / len),
      });
    }
    this.addInstances(items, this.wallLight);
  }

  // 端塔：前脸齐平立面，一侧通高玻璃转角，另一侧砖墙窗格（可带竖排楼名）
  buildTower(chain, atEnd, { glassSide, sign }) {
    const index = atEnd ? chain.length - 1 : 0;
    const p = chain[index];
    const q = chain[atEnd ? index - 1 : index + 1];
    const dx = p.x - q.x;
    const dz = p.z - q.z;
    const len = Math.hypot(dx, dz) || 1;
    const ux = dx / len; // 沿立面指向端外
    const uz = dz / len;
    // 湖侧外法线：用同一端背侧边界点做参照
    const backPoint = atEnd ? this.outer[0] : this.outer[this.outer.length - 1];
    let nx = -uz;
    let nz = ux;
    if (nx * (p.x - backPoint.x) + nz * (p.z - backPoint.z) < 0) {
      nx = -nx;
      nz = -nz;
    }

    const width = 16;
    const depth = 20;
    // 窗带的端点是端塔外缘。原先将塔心放在这里，南端外挑了半塔宽。
    const cx = p.x - nx * 9.4 - ux * (width / 2 - .35);
    const cz = p.z - nz * 9.4 - uz * (width / 2 - .35);
    const rotY = Math.atan2(-uz, ux);
    const faceN = depth / 2;

    this.box(width, this.towerH, depth, this.wall, cx, this.towerH / 2, cz, rotY);
    this.box(width + 0.6, 0.6, depth + 0.6, this.wallLight, cx, this.towerH + 0.3, cz, rotY);
    this.box(width + 0.3, 0.26, depth + 0.3, this.trim, cx, this.towerH - 0.5, cz, rotY);

    // 通高玻璃转角（前脸一侧 + 侧脸包裹，对应照片端塔的玻璃角）
    const glassWidth = 6.2;
    const glassU = glassSide * (width / 2 - glassWidth / 2);
    const glassHeight = this.towerH - 2.4;
    const glassY = 1.2 + glassHeight / 2;

    this.box(
      glassWidth,
      glassHeight,
      0.26,
      this.curtain,
      cx + ux * glassU + nx * (faceN + 0.02),
      glassY,
      cz + uz * glassU + nz * (faceN + 0.02),
      rotY
    );

    // 玻璃幕墙竖梃与层间横带
    for (let i = 0; i <= 5; i++) {
      const offset = glassU - glassWidth / 2 + (glassWidth * i) / 5;
      this.box(
        0.1,
        glassHeight,
        0.1,
        this.trim,
        cx + ux * offset + nx * (faceN + 0.1),
        glassY,
        cz + uz * offset + nz * (faceN + 0.1),
        rotY
      );
    }
    for (let f = 1; f < 6; f++) {
      this.box(
        glassWidth,
        0.12,
        0.1,
        this.trim,
        cx + ux * glassU + nx * (faceN + 0.1),
        this.rowBase + f * this.floorH,
        cz + uz * glassU + nz * (faceN + 0.1),
        rotY
      );
    }

    // 玻璃转角包裹相邻侧脸
    const sideRotY = rotY + Math.PI / 2;
    const sideU = glassSide * (width / 2 + 0.02);
    this.box(
      13,
      glassHeight,
      0.26,
      this.curtain,
      cx + ux * sideU + nx * 3.5,
      glassY,
      cz + uz * sideU + nz * 3.5,
      sideRotY
    );
    // 侧脸玻璃的层间横带与竖梃
    for (let f = 1; f < 6; f++) {
      this.box(
        13,
        0.12,
        0.08,
        this.trim,
        cx + ux * (sideU + glassSide * 0.14) + nx * 3.5,
        this.rowBase + f * this.floorH,
        cz + uz * (sideU + glassSide * 0.14) + nz * 3.5,
        sideRotY
      );
    }
    for (const offset of [-1.5, 1.6, 4.7, 7.8, 9.6]) {
      this.box(
        0.1,
        glassHeight - 0.3,
        0.08,
        this.trim,
        cx + ux * (sideU + glassSide * 0.14) + nx * offset,
        glassY,
        cz + uz * (sideU + glassSide * 0.14) + nz * offset,
        sideRotY
      );
    }

    // 砖墙窗格（两列 × 六层）
    const firstColumn = glassSide === -1 ? 0.2 : -5.8;
    for (const offset of [firstColumn, firstColumn + 3]) {
      for (let f = 0; f < 6; f++) {
        const y = this.rowBase + f * this.floorH;
        this.box(
          2.6,
          2.0,
          0.12,
          this.trim,
          cx + ux * offset + nx * (faceN - 0.04),
          y,
          cz + uz * offset + nz * (faceN - 0.04),
          rotY
        );
        this.box(
          2.2,
          1.7,
          0.08,
          this.glass,
          cx + ux * offset + nx * (faceN + 0.04),
          y,
          cz + uz * offset + nz * (faceN + 0.04),
          rotY
        );
      }
    }

    if (sign) {
      this.buildVerticalSign(
        cx + ux * (glassSide * -6.4) + nx * (faceN + 0.06),
        cz + uz * (glassSide * -6.4) + nz * (faceN + 0.06),
        nx,
        nz,
        '实训中心',
        { width: 1.7, height: 6.6, y: 17.2, fontSize: 104 }
      );
    }
  }

  // 弧线取点
  pointAt(chain, fraction) {
    const cumulative = [0];
    for (let i = 1; i < chain.length; i++) {
      cumulative.push(cumulative[i - 1] + chain[i].distanceTo(chain[i - 1]));
    }
    const total = cumulative[cumulative.length - 1];
    const target = total * fraction;
    let seg = 0;
    while (seg < cumulative.length - 2 && cumulative[seg + 1] < target) seg++;
    const a = chain[seg];
    const b = chain[seg + 1];
    const segLength = cumulative[seg + 1] - cumulative[seg] || 1;
    const t = Math.min(1, Math.max(0, (target - cumulative[seg]) / segLength));
    const x = a.x + (b.x - a.x) * t;
    const z = a.z + (b.z - a.z) * t;
    const ux = (b.x - a.x) / segLength;
    const uz = (b.z - a.z) / segLength;
    return { x, z, ux, uz, nx: uz, nz: -ux };
  }

  // 弧线长度
  arcLength(chain) {
    let total = 0;
    for (let i = 1; i < chain.length; i++) total += chain[i].distanceTo(chain[i - 1]);
    return total;
  }

  // 中部通高玻璃门厅 + 入口楼名横匾 + 校徽 + 高出屋面的玻璃塔
  buildAtrium() {
    const p = this.pointAt(this.inner, 0.5);
    const { x, z, ux, uz, nx, nz } = p;
    const rotY = Math.atan2(-uz, ux);

    const width = 9;
    const depth = 3;
    const off = 0.6;
    const cx = x + nx * off;
    const cz = z + nz * off;
    const top = 17.2; // 门厅玻璃顶（第 5 层上沿），上方砖带放校徽
    const baseTop = 4.5; // 底层为入口门斗，玻璃从门斗上方开始
    const glassH = top - baseTop;
    const glassY = baseTop + glassH / 2;

    // 上部玻璃幕墙（底层入口单独建模）
    this.box(width, glassH, depth, this.curtain, cx, glassY, cz, rotY);
    const front = off + depth / 2;

    // 每层白色横带（底层让给入口）
    for (let f = 1; f < 5; f++) {
      const y = this.rowBase + f * this.floorH;
      this.box(width + 0.1, 0.16, 0.14, this.trim, x + nx * (front + 0.03), y, z + nz * (front + 0.03), rotY);
    }
    // 玻璃顶收边
    this.box(width + 0.14, 0.22, 0.16, this.trim, x + nx * (front + 0.03), top - 0.11, z + nz * (front + 0.03), rotY);
    // 竖向明框
    for (let i = -1; i <= 1; i++) {
      this.box(
        0.12,
        glassH - 0.4,
        0.1,
        this.trim,
        x + ux * (i * 3.0) + nx * (front + 0.05),
        glassY,
        z + uz * (i * 3.0) + nz * (front + 0.05),
        rotY
      );
    }

    // 门厅上沿砖带（玻璃顶到屋面），中部嵌校徽
    this.box(width + 0.5, this.H - top, depth + 0.2, this.wall, cx, (top + this.H) / 2, cz, rotY);
    this.buildEmblem(x + nx * (front + 0.3), (top + this.H) / 2 + 0.1, z + nz * (front + 0.3), nx, nz);

    // 中部高出屋面的玻璃塔（照片中门厅正上方的玻璃体量）
    const boxN = -2.6;
    const boxX = x + nx * boxN;
    const boxZ = z + nz * boxN;
    const boxH = 5.4;
    this.box(12, boxH, 5, this.curtain, boxX, this.H + boxH / 2, boxZ, rotY);
    this.box(12.6, 0.32, 5.6, this.wallLight, boxX, this.H + boxH + 0.16, boxZ, rotY);
    // 幕墙分格
    for (let i = -2; i <= 2; i++) {
      this.box(
        0.12,
        boxH - 0.2,
        0.1,
        this.trim,
        boxX + ux * (i * 2.3) + nx * 2.56,
        this.H + boxH / 2,
        boxZ + uz * (i * 2.3) + nz * 2.56,
        rotY
      );
    }
    for (const dy of [1.8, 3.6]) {
      this.box(12, 0.12, 0.1, this.trim, boxX + nx * 2.56, this.H + dy, boxZ + nz * 2.56, rotY);
    }

    // 入口门斗：内凹门厅 + 玻璃门扇 + 门楣横匾 + 雨棚 + 台阶
    const baseY = 0.9;
    const doorTop = 4.3;
    const recess = 1.5;
    const doorN = front - 0.55;
    const backN = front - recess;

    // 门斗侧壁
    for (const s of [-1, 1]) {
      this.box(
        0.24,
        doorTop - baseY,
        recess + 0.6,
        this.wallLight,
        x + ux * s * (width / 2 + 0.12) + nx * (front - 0.9),
        (doorTop + baseY) / 2,
        z + uz * s * (width / 2 + 0.12) + nz * (front - 0.9),
        rotY
      );
    }
    // 门斗顶板与地面
    this.box(width + 0.6, 0.2, recess + 0.5, this.trim, x + nx * (front - recess / 2), doorTop + 0.1, z + nz * (front - recess / 2), rotY);
    this.box(width, 0.14, recess + 0.4, this.base, x + nx * (front - recess / 2), baseY + 0.02, z + nz * (front - recess / 2), rotY);

    // 门厅内衬玻璃
    this.box(width + 0.2, doorTop - baseY - 0.1, 0.16, this.darkGlass, x + nx * backN, (doorTop + baseY) / 2, z + nz * backN, rotY);

    // 玻璃门墙：四扇门 + 两侧固定玻璃，细白框分格
    const leafH = 2.55;
    const leafY = baseY + leafH / 2;
    this.box(width - 0.12, leafH, 0.08, this.darkGlass, x + nx * doorN, leafY, z + nz * doorN, rotY);
    this.box(width - 0.3, leafH - 0.24, 0.05, this.darkGlass, x + nx * (doorN + 0.03), leafY, z + nz * (doorN + 0.03), rotY);
    // 竖梃
    for (const u of [-4.42, -2.3, -1.15, 0, 1.15, 2.3, 4.42]) {
      this.box(0.09, leafH + 0.04, 0.16, this.trim, x + ux * u + nx * (doorN + 0.04), leafY, z + uz * u + nz * (doorN + 0.04), rotY);
    }
    // 上下横框
    this.box(width, 0.1, 0.16, this.trim, x + nx * (doorN + 0.04), baseY + 0.05, z + nz * (doorN + 0.04), rotY);
    this.box(width, 0.1, 0.16, this.trim, x + nx * (doorN + 0.04), baseY + leafH, z + nz * (doorN + 0.04), rotY);
    // 上亮子
    this.box(width, doorTop - baseY - leafH, 0.06, this.curtain, x + nx * doorN, (doorTop + baseY + leafH) / 2, z + nz * doorN, rotY);
    // 拉手
    for (const u of [-0.16, 0.16]) {
      this.box(0.05, 0.95, 0.05, this.metal, x + ux * u + nx * (doorN + 0.1), 1.95, z + uz * u + nz * (doorN + 0.1), rotY);
    }
    // 门扇底槛
    this.box(4.7, 0.12, 0.18, this.trim, x + nx * (doorN + 0.05), baseY + 0.11, z + nz * (doorN + 0.05), rotY);

    // 雨棚与门楣横匾（楼名在入口正上方）
    this.box(16, 0.2, 2.0, this.trim, x + nx * (front + 0.8), 4.4, z + nz * (front + 0.8), rotY);
    this.box(16, 1.05, 0.3, this.wallLight, x + nx * (front + 1.65), 4.98, z + nz * (front + 1.65), rotY);
    this.box(16.3, 0.12, 0.42, this.trim, x + nx * (front + 1.66), 5.57, z + nz * (front + 1.66), rotY);
    this.buildNameSign(x + nx * (front + 1.83), 4.98, z + nz * (front + 1.83), nx, nz);
    // 雨棚下筒灯
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xf6efdc });
    for (const u of [-5.4, -1.8, 1.8, 5.4]) {
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.06, 20), lampMat);
      lamp.position.set(x + ux * u + nx * (front + 1.15), 4.28, z + uz * u + nz * (front + 1.15));
      this.add(lamp);
    }

    // 六级台阶
    for (let k = 0; k < 6; k++) {
      const h = 0.15 * (k + 1);
      const d = 2.0 + (5 - k) * 0.48;
      this.box(
        13.2 - k * 0.25,
        h,
        d,
        this.base,
        x + nx * (front + 0.1 + d / 2),
        h / 2,
        z + nz * (front + 0.1 + d / 2),
        rotY
      );
    }

    // 门斗两侧绿植花池
    const total = this.arcLength(this.inner);
    for (const s of [-1, 1]) {
      const q = this.pointAt(this.inner, 0.5 + (s * 8.7) / total);
      const rot = Math.atan2(q.nx, q.nz);
      const px = q.x + q.nx * 2.3;
      const pz = q.z + q.nz * 2.3;
      this.box(3.4, 0.5, 1.2, this.wallLight, px, 0.25, pz, rot);
      this.box(3.2, 0.6, 1.0, this.hedge, px, 0.8, pz, rot);
    }
  }

  // 入口门楣上的黑底白字 LED 横幅屏（实拍显示“综合布线实训室”）
  buildNameSign(x, y, z, nx, nz) {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#0b0d0f';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    // LED 点阵底纹
    ctx.fillStyle = 'rgba(255,255,255,0.045)';
    for (let yy = 4; yy < canvas.height; yy += 8) ctx.fillRect(0, yy, canvas.width, 1);
    ctx.fillStyle = '#f4f1e6';
    ctx.font = 'bold 82px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('综合布线实训室', canvas.width / 2, canvas.height / 2 + 5);
    ctx.fillStyle = '#d9b23c';
    ctx.fillRect(26, 30, 10, canvas.height - 60);
    ctx.fillRect(canvas.width - 36, 30, 10, canvas.height - 60);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    const material = new THREE.MeshBasicMaterial({ map: texture });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 1.02), material);
    plane.position.set(x + nx * 0.0, y, z + nz * 0.0);
    plane.rotation.y = Math.atan2(nx, nz);
    this.group.add(plane);
    this.meshes.push(plane);
    plane.userData = this.building;
  }

  // 门厅上方的圆形校徽
  buildEmblem(x, y, z, nx, nz) {
    const rotY = Math.atan2(nx, nz);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1.1, 40), this.trim);
    disc.position.set(x, y, z);
    disc.rotation.y = rotY;
    this.add(disc);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.14, 0.07, 8, 44), this.glass);
    ring.position.set(x + nx * 0.02, y, z + nz * 0.02);
    ring.rotation.y = rotY;
    this.add(ring);

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    // 圆形白底盘 + 深蓝刻度环 + 指针（校徽/时钟样式）
    const cg = ctx.createRadialGradient(128, 128, 10, 128, 128, 128);
    cg.addColorStop(0, '#fbf8ee');
    cg.addColorStop(0.82, '#f1ead8');
    cg.addColorStop(1, '#d9d0b9');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(128, 128, 126, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#2c5f8a';
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.arc(128, 128, 110, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#c9a050';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(128, 128, 92, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#2c5f8a';
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.lineWidth = i % 3 === 0 ? 6 : 3;
      ctx.beginPath();
      ctx.moveTo(128 + Math.cos(a) * 82, 128 + Math.sin(a) * 82);
      ctx.lineTo(128 + Math.cos(a) * 98, 128 + Math.sin(a) * 98);
      ctx.stroke();
    }
    ctx.strokeStyle = '#23415c';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(128, 128);
    ctx.lineTo(128, 62);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(128, 128);
    ctx.lineTo(170, 150);
    ctx.stroke();
    ctx.fillStyle = '#c9a050';
    ctx.beginPath();
    ctx.arc(128, 128, 10, 0, Math.PI * 2);
    ctx.fill();
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
    const glyph = new THREE.Mesh(new THREE.CircleGeometry(0.86, 36), material);
    glyph.position.set(x + nx * 0.06, y, z + nz * 0.06);
    glyph.rotation.y = rotY;
    this.group.add(glyph);
    this.meshes.push(glyph);
    glyph.userData = this.building;
  }

  // 屋顶校训：八字分列女儿墙两侧，逐字立在屋顶边缘
  buildRooftopSlogan() {
    const total = this.arcLength(this.inner);

    const charH = 2.8;
    const legH = 0.65;
    const baseY = this.H + 0.7; // 女儿墙顶
    const d0 = 9.2;
    const step = 6.1;
    // 湖面视角：左侧“博学多能”、右侧“厚德笃行”，由近中心向外依次排列
    const groups = [
      { side: 1, chars: ['能', '多', '学', '博'] },
      { side: -1, chars: ['厚', '德', '笃', '行'] },
    ];

    for (const group of groups) {
      group.chars.forEach((char, i) => {
        const f = 0.5 + (group.side * (d0 + i * step)) / total;
        if (f <= 0.02 || f >= 0.98) return;
        const q = this.pointAt(this.inner, f);
        const rotY = Math.atan2(q.nx, q.nz);
        const cx = q.x + q.nx * 0.3;
        const cz = q.z + q.nz * 0.3;

        this.buildChar(char, cx, baseY + legH + charH / 2, cz, q.nx, q.nz);
        // 支腿
        for (const s of [-1, 1]) {
          this.box(
            0.07,
            legH,
            0.07,
            this.dark,
            cx + q.ux * (s * 0.7),
            baseY + legH / 2,
            cz + q.uz * (s * 0.7),
            rotY
          );
        }
      });
    }
  }

  // 屋顶校训单字
  buildChar(char, x, y, z, nx, nz) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 256, 256);
    ctx.font = 'bold 210px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 10;
    ctx.strokeStyle = 'rgba(72,82,88,0.85)';
    ctx.strokeText(char, 128, 132);
    ctx.fillStyle = '#f2f4f1';
    ctx.fillText(char, 128, 132);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    const material = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.8), material);
    plane.position.set(x, y, z);
    plane.rotation.y = Math.atan2(nx, nz);
    this.group.add(plane);
    this.meshes.push(plane);
    plane.userData = this.building;
  }

  // 竖排楼名
  buildVerticalSign(x, z, nx, nz, text, options) {
    const { width, height, y, fontSize } = options;
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 640;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = `bold ${fontSize}px "Microsoft YaHei", "PingFang SC", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(50,44,40,0.8)';
    ctx.fillStyle = '#f3efe3';
    const chars = [...text];
    const step = canvas.height / (chars.length + 0.4);
    chars.forEach((char, index) => {
      ctx.strokeText(char, canvas.width / 2, step * (index + 0.7));
      ctx.fillText(char, canvas.width / 2, step * (index + 0.7));
    });

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    const material = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
    });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
    plane.position.set(x, y, z);
    plane.rotation.y = Math.atan2(nx, nz);
    this.group.add(plane);
    this.meshes.push(plane);
    plane.userData = this.building;
  }
}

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
