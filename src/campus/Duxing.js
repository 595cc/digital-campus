import * as THREE from 'three';
import {
  brickSurface, plasterSurface, windowGlassSurface, glassSurface,
} from './FacadeTextures.js';
import emblemUrl from '../assets/jjvu-emblem.png';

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
    this.fasciaRed = mat({ color: 0xc8202a, roughness: 0.58, metalness: 0.04, envMapIntensity: 0.7 }); // 入口大红门楣横带
    this.plaque = mat({ color: 0xa81d22, roughness: 0.62, metalness: 0.05, envMapIntensity: 0.6 }); // 墙垛红牌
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

// 中部通高玻璃门厅：按实拍正面照片重做——
  // 底层通宽落地玻璃+两侧红砖墙垛（左侧红牌）；上方通栏大红门楣横带+白色书法体“笃行楼”；
  // 横带上方为从横带直通屋面的整幅蓝玻璃幕墙（无校徽、无砖带）；门前 8 级通宽灰花岗岩台阶。
  buildAtrium() {
    const p = this.pointAt(this.inner, 0.5);
    const { x, z, ux, uz, nx, nz } = p;
    const rotY = Math.atan2(-uz, ux);
    const at = (u, n) => [x + ux * u + nx * n, z + uz * u + nz * n];

    const glassW = 9.2;                        // 中央玻璃幕墙/底层门厅宽
    const pierW = 2.3;                         // 两侧红砖墙垛宽
    const bandW = glassW + pierW * 2 + 0.4;    // 通栏红横带总宽（≈18.4m）
    const bandBottom = 4.9, bandH = 1.55, bandTop = bandBottom + bandH;
    const landingY = 1.2;                      // 8 级台阶后的入口平台标高
    const doorTop = 4.35;

    // 两侧红砖墙垛 + 浅灰石勒脚 + 左侧红色铭牌
    for (const s of [-1, 1]) {
      const u = s * (glassW / 2 + pierW / 2);
      const [px, pz] = at(u, 0.32);
      this.box(pierW, bandBottom, 0.64, this.wall, px, bandBottom / 2, pz, rotY);
      const [bx, bz] = at(u, 0.66);
      this.box(pierW + 0.04, 0.5, 0.06, this.base, bx, 0.25, bz, rotY);
    }
    {
      const [qx, qz] = at(-(glassW / 2 + pierW / 2), 0.68);
      this.box(0.62, 0.82, 0.05, this.plaque, qx, 2.35, qz, rotY);
    }

    // 底层入口：内凹 0.4m 的通宽落地玻璃 + 白框分格 + 双开玻璃门 + 门厅内衬
    const gfN = -0.42;
    const gfH = doorTop - landingY;
    const gfY = landingY + gfH / 2;
    {
      const [gx, gz] = at(0, gfN);
      this.box(glassW - 0.1, gfH, 0.12, this.darkGlass, gx, gfY, gz, rotY);
      const [ix, iz] = at(0, gfN - 0.55);
      this.box(glassW, gfH + 0.3, 0.1, this.dark, ix, gfY, iz, rotY);
    }
    for (const u of [-4.48, -2.3, -1.1, 1.1, 2.3, 4.48]) {
      const [mx, mz] = at(u, gfN + 0.07);
      this.box(0.11, gfH, 0.16, this.trim, mx, gfY, mz, rotY);
    }
    {
      const [tx, tz] = at(0, gfN + 0.07);
      this.box(glassW - 0.1, 0.12, 0.16, this.trim, tx, landingY + 2.75, tz, rotY);
      const [bx, bz] = at(0, gfN + 0.07);
      this.box(glassW - 0.1, 0.12, 0.16, this.trim, bx, landingY + 0.06, bz, rotY);
    }
    for (const u of [-0.1, 0.1]) {
      const [hx, hz] = at(u, gfN + 0.14);
      this.box(0.05, 0.95, 0.05, this.metal, hx, landingY + 1.45, hz, rotY);
    }

    // 红色通栏门楣横带（略出挑作雨棚）+ 上下细白收边线 + 白色书法体“笃行楼”
    const bandN = 0.62;
    {
      const [bx, bz] = at(0, bandN);
      this.box(bandW, bandH, 1.15, this.fasciaRed, bx, bandBottom + bandH / 2, bz, rotY);
      for (const dy of [bandBottom + 0.04, bandTop - 0.04]) {
        const [ex, ez] = at(0, bandN + 0.03);
        this.box(bandW + 0.04, 0.07, 1.2, this.trim, ex, dy, ez, rotY);
      }
      // 横带底部封板（把出挑部分底面收成一条整板）
      const [ux2, uz2] = at(0, 0.06);
      this.box(bandW, 0.08, 1.3, this.wallLight, ux2, bandBottom - 0.04, uz2, rotY);
    }
    {
      const [sx, sz] = at(0, bandN + 0.60);
      this.buildNameSign(sx, bandBottom + bandH / 2 - 0.02, sz, nx, nz);
    }
    // 横带以上：玻璃幕墙两侧的红砖墙垛（压住旧窗带，一直通到屋面），对应照片里玻璃两旁的砖柱
    for (const s of [-1, 1]) {
      const [px, pz] = at(s * (glassW / 2 + pierW / 2), 0.34);
      this.box(pierW, this.H - bandTop, 0.62, this.wall, px, (bandTop + this.H) / 2, pz, rotY);
    }
    // 雨棚下筒灯
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xf6efdc });
    for (const u of [-6.6, -2.2, 2.2, 6.6]) {
      const [lx, lz] = at(u, bandN - 0.32);
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.05, 18), lampMat);
      lamp.position.set(lx, bandBottom - 0.08, lz);
      this.add(lamp);
    }

    // 横带上方：整幅蓝玻璃幕墙，从横带顶直通屋面，银白细梃分格
    const curH = this.H - bandTop;
    const curN = 0.3;
    {
      const [cx, cz] = at(0, curN);
      this.box(glassW, curH, 0.34, this.curtain, cx, bandTop + curH / 2, cz, rotY);
      for (const u of [-glassW / 2 + 0.05, -glassW / 4, 0, glassW / 4, glassW / 2 - 0.05]) {
        const [mx, mz] = at(u, curN + 0.2);
        this.box(0.14, curH, 0.12, this.trim, mx, bandTop + curH / 2, mz, rotY);
      }
      for (let k = 1; k < 6; k++) {
        const [tx, tz] = at(0, curN + 0.2);
        this.box(glassW, 0.12, 0.14, this.trim, tx, bandTop + curH * k / 6, tz, rotY);
      }
      const [px, pz] = at(0, curN + 0.16);
      this.box(glassW + 0.5, 0.3, 0.5, this.wallLight, px, this.H + 0.1, pz, rotY);
    }

    // 中部高出屋面的玻璃塔（从横带幕墙后方升起）
    const boxN = -2.6;
    const boxH = 5.4;
    {
      const [boxX, boxZ] = at(0, boxN);
      this.box(10.5, boxH, 5, this.curtain, boxX, this.H + boxH / 2, boxZ, rotY);
      this.box(11.1, 0.32, 5.6, this.wallLight, boxX, this.H + boxH + 0.16, boxZ, rotY);
      for (let i = -2; i <= 2; i++) {
        const [mx, mz] = at(i * 2.3, boxN + 2.56);
        this.box(0.12, boxH - 0.2, 0.1, this.trim, mx, this.H + boxH / 2, mz, rotY);
      }
      for (const dy of [1.8, 3.6]) {
        const [tx, tz] = at(0, boxN + 2.56);
        this.box(10.5, 0.12, 0.1, this.trim, tx, this.H + dy, tz, rotY);
      }
    }

    // 入口平台（横带下方、门槛到首级踏步之间）
    {
      const [lx, lz] = at(0, -0.15);
      this.box(glassW + 1.2, 0.1, 0.95, this.base, lx, landingY - 0.05, lz, rotY);
    }

    // 门前 8 级通宽灰花岗岩台阶（18.5m 宽，踏面 0.46m，踢面 0.15m）
    const riser = 0.15, tread = 0.46;
    for (let k = 0; k < 8; k++) {
      const h = riser * (k + 1);
      const d = 0.22 + (8 - k) * tread;
      const [stx, stz] = at(0, 0.22 + d / 2);
      this.box(18.5 - k * 0.22, h, d, this.base, stx, h / 2, stz, rotY);
    }
  }

  // 入口门楣横匾“笃行楼”（实拍：红底横带上的白色书法体通栏大字，字距拉宽）
  buildNameSign(x, y, z, nx, nz) {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 240;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const font = 'normal 188px "STXingkai", "华文行楷", "STKaiti", "KaiTi", "楷体", "Kaiti SC", "Microsoft YaHei", serif';
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#fffdf8';
    const chars = ['笃', '行', '楼'];
    chars.forEach((ch, i) => {
      const cx = 240 + i * 360, cy = 128;
      ctx.fillStyle = 'rgba(110,10,16,0.42)';
      ctx.fillText(ch, cx + 5, cy + 6);
      ctx.fillStyle = '#fffdf8';
      ctx.fillText(ch, cx, cy);
      ctx.strokeText(ch, cx, cy);
    });

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(9.4, 1.88), material);
    plane.position.set(x, y, z);
    plane.rotation.y = Math.atan2(nx, nz);
    this.group.add(plane);
    this.meshes.push(plane);
    plane.userData = this.building;
  }

  // 门厅上方的圆形校徽（九江职业大学真实校徽：蓝白圆形，Z/S 变体 + 1902）
  buildEmblem(x, y, z, nx, nz) {
    const rotY = Math.atan2(nx, nz);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1.02, 40), this.trim);
    disc.position.set(x, y, z);
    disc.rotation.y = rotY;
    this.add(disc);

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
    const img = new Image();
    img.onload = () => {
      ctx.clearRect(0, 0, 256, 256);
      ctx.save();
      ctx.beginPath();
      ctx.arc(128, 128, 126, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, 256, 256);
      ctx.drawImage(img, 0, 0, 256, 256);
      ctx.restore();
      texture.needsUpdate = true;
    };
    img.src = emblemUrl;

    const glyph = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 2.0), material);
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
