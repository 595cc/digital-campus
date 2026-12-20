import * as THREE from 'three';
import {
  tileSurface, brickSurface, glassSurface, pvTexture, makeSignTexture,
  drawSpacedText, measureSpacedText, roundRect,
} from './FacadeTextures.js';

// 二食堂（C10）还原版：依据校方 VR 全景「二食堂」实景 + 卫星影像重建。
// 实景为三层餐饮综合体：首层为深挑檐外廊（通高方柱 + 玻璃店面），
// 檐口上方是奶油色小方砖招牌带（mango 芒果青年餐厅），二层为通长蓝玻璃幕墙，
// 层间方砖带压红字「2F 汉鑫饮食风味餐厅」，三层为通长玻璃 + 顶部方砖带（芒果青年餐厅）；
// 首层外廊里的柱子是奶油色小方砖，转角与檐底是红棕清水砖；室外自动扶梯位于面向 B 区宿舍
// 的西南短墙，自北向南上行直达二层；扶梯口立红色导视牌。
// 屋面西北半区为成排光伏板，东南半区为长条天窗、楼梯间与设备。
// 材质：FacadeTextures 的程序化瓷砖/砖墙/光伏贴图 + 实景招牌文字（CanvasTexture）。
const PLINTH = 0.4;
const CANOPY = 4.72; // 首层柱顶 / 雨棚梁底
const CANOPY_TOP = 5.04; // 二层楼板顶
const FASCIA = 6.54; // 招牌带顶（二层玻璃起步）
const BAND2 = 10.25; // 二层幕墙顶（层间带下沿）
const BAND2_TOP = 11.05; // 层间带顶（三层玻璃起步）
const GLASS3 = 13.0; // 三层幕墙顶
const ROOF = 14.5;
const PARAPET = 0.6;

export class Canteen2 {
  constructor(building) {
    this.group = new THREE.Group();
    this.meshes = [];
    this.building = building;
    this.customFinish = true;

    // 程序化 PBR 贴图组（颜色 + 粗糙度 + 凹凸）；颜色取自实拍 review-vr-18 / canteen2-vr-far
    const tileSet = tileSurface({});
    const brickSet = brickSurface({});
    const slabSet = tileSurface({
      tiles: 3, seed: 31,
      colors: ['#b9b4aa', '#c1bcb2', '#b2ada3', '#c6c1b7'], grout: '#8f8a80', roughTile: 0.8,
    });
    const glassSet = glassSurface({});
    const mat = (opts) => new THREE.MeshStandardMaterial({
      roughness: 1, metalness: 0, side: THREE.DoubleSide, ...opts,
    });

    // 方砖/砖墙：roughness 交给 roughnessMap（砖面 0.5–0.75、砖缝 0.95），bumpMap 做砖缝凹陷
    this.wall = mat({ ...brickSet, bumpScale: 0.9, envMapIntensity: 0.45 }); // 首层内缩核心墙 / 幕墙背后的墙
    this.wallLight = mat({ ...tileSet, bumpScale: 0.7, envMapIntensity: 0.55 }); // 顶部方砖带
    this.trim = mat({ ...tileSet, bumpScale: 0.7, envMapIntensity: 0.55 }); // 雨棚板、招牌带、层间带
    this.pier = mat({ ...tileSet, bumpScale: 0.7, envMapIntensity: 0.55 }); // 外廊方柱：奶油小方砖
    this.brick = mat({ ...brickSet, bumpScale: 0.9, envMapIntensity: 0.45 }); // 转角砖柱、檐底
    for (const m of [this.wall, this.wallLight, this.trim, this.pier, this.brick]) m.userData.meterUV = 1;

    // 场景 environmentIntensity 白天只有 0.18，金属/玻璃必须按材质量级补偿 envMapIntensity 才有反射
    this.metal = mat({ color: 0xe9e7e1, roughness: 0.36, metalness: 0.4, envMapIntensity: 3.2 }); // 白色铝板 / 窗框 / 屋面设备
    this.steel = mat({ color: 0xd0d4d6, roughness: 0.34, metalness: 0.3, envMapIntensity: 3.2 }); // 扶梯拉丝不锈钢桁架
    this.steelDark = mat({ color: 0x686e72, roughness: 0.5, metalness: 0.3, envMapIntensity: 2.2 }); // 扶梯梯级
    this.handrail = mat({ color: 0xe2e5e7, roughness: 0.22, metalness: 0.35, envMapIntensity: 3.6 }); // 扶手带（实拍为亮银白）
    this.yellow = mat({ color: 0xd8b03c, roughness: 0.42, metalness: 0.3, envMapIntensity: 3.0 }); // 金色压条
    this.red = mat({ color: 0xb92c25, roughness: 0.5, metalness: 0, envMapIntensity: 1.2 }); // 导视牌红柱
    this.glass = new THREE.MeshStandardMaterial({
      ...glassSet, color: 0xffffff, roughness: 1.0, metalness: 0.55, envMapIntensity: 5.5,
      side: THREE.DoubleSide,
    });
    this.glass.userData.surface = 'glass';
    this.darkGlass = new THREE.MeshStandardMaterial({
      color: 0x223e4e, roughness: 0.06, metalness: 0.7, envMapIntensity: 4.8,
    });
    this.stepDark = mat({ color: 0x3b4448, roughness: 0.6, metalness: 0.3 });
    this.skyGlass = new THREE.MeshStandardMaterial({
      color: 0x3a6b88, roughness: 0.08, metalness: 0.55, envMapIntensity: 4.2,
    });
    this.panel = mat({ map: pvTexture({}), roughness: 0.28, metalness: 0.45, envMapIntensity: 3.2 });
    this.roof = mat({ color: 0xc7c4bb, roughness: 0.92, envMapIntensity: 0.3 });
    this.base = mat({ ...slabSet, bumpScale: 0.5, envMapIntensity: 0.4 });
    this.base.userData.meterUV = 1;
    // 扶梯栏板：通透带一点青绿（实拍玻璃反射行道树），不参与合批
    this.escGlass = new THREE.MeshStandardMaterial({
      color: 0xa9cfc9, transparent: true, opacity: 0.42, roughness: 0.06, metalness: 0.3,
      envMapIntensity: 5.0, side: THREE.DoubleSide, depthWrite: false,
    });
    // 扶梯雨棚：乳白半透明玻璃（实拍棚下是亮白色透光顶，加点自发光模拟透光）
    this.canopyGlass = new THREE.MeshStandardMaterial({
      color: 0xecf1f2, transparent: true, opacity: 0.96, roughness: 0.45, metalness: 0,
      envMapIntensity: 1.0, side: THREE.DoubleSide, depthWrite: false,
      emissive: 0x87949a, emissiveIntensity: 0.4,
    });

    this.group.position.set(building.x, 0, building.z);
    this.poly = dedupe(building.polygon.map(([x, z]) => [x - building.x, z - building.z]));
    this.c = centroid(this.poly);
    // 长短轴方向：u 沿长边（A→B），v 沿短边（B→C，指向东南）
    const [ax, az] = this.poly[0];
    const [bx, bz] = this.poly[1];
    const [cx, cz] = this.poly[2];
    const lu = Math.hypot(bx - ax, bz - az);
    const lv = Math.hypot(cx - bx, cz - bz);
    this.u = [(bx - ax) / lu, (bz - az) / lu];
    this.v = [(cx - bx) / lv, (cz - bz) / lv];

    this.build();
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
    // 瓷砖/砖墙贴图 1 张 = 1 m，BoxGeometry 的 UV 是 0..1/面，按面尺寸换算成米
    if (material.userData?.meterUV) scaleBoxUV(geo, w, h, d);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    return this.add(mesh);
  }

  extrude(points, height, material, y0) {
    const shape = new THREE.Shape();
    const pts = ensureCCW(points.map(([x, z]) => [x, -z]));
    shape.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
    const mesh = new THREE.Mesh(geo, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = y0;
    return this.add(mesh);
  }

  // 环形拉伸：外轮廓 + 内孔，用于女儿墙
  extrudeRing(outer, inner, height, material, y0) {
    const shape = new THREE.Shape();
    const o = ensureCCW(outer.map(([x, z]) => [x, -z]));
    shape.moveTo(o[0][0], o[0][1]);
    for (let i = 1; i < o.length; i++) shape.lineTo(o[i][0], o[i][1]);
    shape.closePath();
    const hole = new THREE.Path();
    const h = ensureCCW(inner.map(([x, z]) => [x, -z]));
    hole.moveTo(h[0][0], h[0][1]);
    for (let i = 1; i < h.length; i++) hole.lineTo(h[i][0], h[i][1]);
    hole.closePath();
    shape.holes.push(hole);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
    const mesh = new THREE.Mesh(geo, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = y0;
    return this.add(mesh);
  }

  build() {
    const poly = this.poly;
    const c = this.c;

    // 台基（灰石板）
    this.extrude(scalePoly(poly, c, 1.03), PLINTH, this.base, 0);

    // 首层内缩核心（外廊内墙，红棕砖），上方主体整面挑出形成深檐口
    this.extrude(scalePoly(poly, c, 0.88), CANOPY - PLINTH, this.wall, PLINTH);
    // 二层主体墙（玻璃在墙外皮）
    this.extrude(scalePoly(poly, c, 0.99), BAND2 - FASCIA, this.wall, FASCIA);

    // 雨棚板 + 檐底砖层 + 白色招牌带（奶油小方砖）
    this.extrude(scalePoly(poly, c, 1.05), 0.05, this.brick, CANOPY - 0.05);
    this.extrude(scalePoly(poly, c, 1.06), 0.32, this.metal, CANOPY);
    this.extrude(scalePoly(poly, c, 1.06), FASCIA - CANOPY_TOP, this.trim, CANOPY_TOP);

    // 层间方砖带（2F 汉鑫饮食风味餐厅）——比白模阶段加高到 0.8 m 以压住招牌字
    this.extrude(scalePoly(poly, c, 1.015), BAND2_TOP - BAND2, this.trim, BAND2);
    // 三层主体墙（玻璃在墙外皮）
    this.extrude(scalePoly(poly, c, 0.99), ROOF - BAND2_TOP, this.wall, BAND2_TOP);
    // 顶部方砖带 + 屋面板压边
    this.extrude(scalePoly(poly, c, 1.005), ROOF - GLASS3, this.wallLight, GLASS3);
    this.extrude(scalePoly(poly, c, 1.01), 0.12, this.metal, ROOF - 0.02);

    // 女儿墙做成环形薄墙，避免实心板遮住屋面光伏与天窗
    this.extrudeRing(
      scalePoly(poly, c, 1.012),
      scalePoly(poly, c, 0.995),
      PARAPET,
      this.metal,
      ROOF
    );
    // 浅灰屋面板
    this.extrude(scalePoly(poly, c, 0.998), 0.14, this.roof, ROOF);

    this.buildColonnade();
    this.buildCurtain();
    this.buildCornerPiers();
    this.buildEntrances();
    this.buildRoof();
  }

  // 首层外廊：通高方柱（奶油小方砖 + 顶部金色压条） + 内退的玻璃店面 + 白色铝框
  buildColonnade() {
    const poly = this.poly;
    const c = this.c;

    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 4) continue;
      let nx = dz / len;
      let nz = -dx / len;
      const mx = (a[0] + b[0]) / 2;
      const mz = (a[1] + b[1]) / 2;
      if (nx * (mx - c[0]) + nz * (mz - c[1]) < 0) {
        nx = -nx;
        nz = -nz;
      }
      const rot = Math.atan2(-dz, dx);
      const dist = Math.abs((mx - c[0]) * nx + (mz - c[1]) * nz);

      // 外廊柱：约 7.2m 一跨
      const count = Math.max(1, Math.round(len / 7.2));
      for (let k = 1; k < count; k++) {
        const t = k / count;
        const px = a[0] + dx * t + nx * dist * 0.05;
        const pz = a[1] + dz * t + nz * dist * 0.05;
        this.box(1.2, CANOPY - PLINTH, 1.2, this.pier, px, PLINTH + (CANOPY - PLINTH) / 2, pz, rot);
        this.box(1.27, 0.12, 1.27, this.yellow, px, CANOPY - 0.32, pz, rot);
      }

      // 内墙玻璃店面：贴首层核心墙外皮
      if (len < 8) continue;
      const inset = dist * 0.12 - 0.05;
      const sx = mx - nx * inset;
      const sz = mz - nz * inset;
      this.box(len * 0.88 - 2.0, 3.6, 0.18, this.darkGlass, sx, PLINTH + 2.05, sz, rot);
      this.box(len * 0.88 - 1.8, 0.3, 0.26, this.metal, sx, PLINTH + 0.2, sz, rot);
      this.box(len * 0.88 - 1.8, 0.28, 0.26, this.metal, sx, PLINTH + 3.9, sz, rot);
      const cols = Math.max(2, Math.round((len * 0.88 - 2) / 3.6));
      for (let k = 1; k < cols; k++) {
        const t = k / cols;
        this.box(0.14, 3.6, 0.24, this.metal,
          a[0] + dx * t - nx * (inset - 0.05),
          PLINTH + 2.05,
          a[1] + dz * t - nz * (inset - 0.05),
          rot);
      }

      // 檐口白梁，压住柱列
      this.box(len - 0.4, 0.28, 0.42, this.metal, mx + nx * 0.04, CANOPY - 0.3, mz + nz * 0.04, rot);
    }
  }

  // 二、三层蓝玻璃幕墙：白色铝竖梃（约 1.75m 一跨）+ 横梃 + 金色压条
  buildCurtain() {
    const poly = this.poly;
    const c = this.c;

    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 4) continue;
      let nx = dz / len;
      let nz = -dx / len;
      const mx = (a[0] + b[0]) / 2;
      const mz = (a[1] + b[1]) / 2;
      let dist = (mx - c[0]) * nx + (mz - c[1]) * nz;
      if (dist < 0) {
        nx = -nx;
        nz = -nz;
        dist = -dist;
      }
      const rot = Math.atan2(-dz, dx);

      // 二层通长幕墙（分三格）、三层通长幕墙（分两格）
      for (const [y0, y1, rows] of [[FASCIA, BAND2, 3], [BAND2_TOP, GLASS3, 2]]) {
        const h = y1 - y0;
        const yc = (y0 + y1) / 2;
        this.box(len - 0.7, h, 0.2, this.glass, mx + nx * 0.08, yc, mz + nz * 0.08, rot);
        for (let k = 1; k < rows; k++) {
          this.box(len - 0.7, 0.075, 0.26, this.metal, mx + nx * 0.1, y0 + (h * k) / rows, mz + nz * 0.1, rot);
        }
      }

      // 竖向分格
      const cols = Math.max(1, Math.round((len - 1.2) / 1.75));
      for (let k = 1; k < cols; k++) {
        const t = k / cols;
        const px = a[0] + dx * t + nx * 0.1;
        const pz = a[1] + dz * t + nz * 0.1;
        this.box(0.09, BAND2 - FASCIA, 0.26, this.metal, px, (FASCIA + BAND2) / 2, pz, rot);
        this.box(0.09, GLASS3 - BAND2_TOP, 0.26, this.metal, px, (BAND2_TOP + GLASS3) / 2, pz, rot);
      }

      // 金色压条：招牌带上沿、层间带下沿、顶部方砖带下沿
      this.box(len - 0.3, 0.085, 0.07, this.yellow, mx + nx * (dist * 0.06 + 0.03), FASCIA - 0.055, mz + nz * (dist * 0.06 + 0.03), rot);
      this.box(len - 0.3, 0.085, 0.07, this.yellow, mx + nx * (dist * 0.015 + 0.03), BAND2 + 0.05, mz + nz * (dist * 0.015 + 0.03), rot);
      this.box(len - 0.3, 0.085, 0.07, this.yellow, mx + nx * (dist * 0.005 + 0.03), GLASS3 + 0.055, mz + nz * (dist * 0.005 + 0.03), rot);
    }
  }

  // 四角通高红棕砖柱
  buildCornerPiers() {
    for (const [x, z] of this.poly) {
      this.box(1.25, ROOF - PLINTH, 1.25, this.brick, x, PLINTH + (ROOF - PLINTH) / 2, z);
    }
  }

  // 两个入口：西北门正对篮球场、东南门正对青年教师公寓；
  // 室外自动扶梯位于面向 B 区宿舍的西南短墙
  buildEntrances() {
    // 正门：西北长立面，正对篮球场
    const front = this.pickEdge(-0.55, -0.84);
    if (front) {
      this.buildDoor(front, 0.55, 8.6);
      this.buildSigns(front);
    }
    // 后门：东南长立面，正对青年教师公寓
    const back = this.pickEdge(0.55, 0.84);
    if (back) this.buildDoor(back, 0.68, 7.4);
    // 室外自动扶梯：面向 B 区宿舍的西南短墙，自北向南上行至二层
    const west = this.pickEdge(-0.8, 0.59);
    if (west) this.buildEscalator(west);
  }

  // 入口门洞 + 门套 + 台阶
  buildDoor(edge, t0, width) {
    const { len, rot, nx, nz, at } = edge;
    const dist = Math.abs(nx * (at(0.5, 0)[0] - this.c[0]) + nz * (at(0.5, 0)[1] - this.c[1]));
    const inset = dist * 0.12 - 0.06;
    const [gx, gz] = at(t0, -inset);
    this.box(width, 3.6, 0.22, this.darkGlass, gx, PLINTH + 1.95, gz, rot);
    for (const tx of [-0.3, 0, 0.3]) {
      const [px, pz] = at(t0 + (tx * width) / len, -inset + 0.05);
      this.box(tx === 0 ? 0.14 : 0.26, 3.6, 0.34, this.metal, px, PLINTH + 1.95, pz, rot);
    }
    // 门套
    for (const s of [-1, 1]) {
      const [px, pz] = at(t0 + (s * (width / 2 + 0.4)) / len, -inset + 0.02);
      this.box(0.5, 3.9, 0.45, this.metal, px, PLINTH + 1.95, pz, rot);
    }
    const [hx, hz] = at(t0, -inset + 0.02);
    this.box(width + 1.3, 0.5, 0.45, this.metal, hx, PLINTH + 4.0, hz, rot);

    // 门前台阶
    for (const [off, h] of [[0.35, 0.3], [1.05, 0.16]]) {
      const [sx, sz] = at(t0, off);
      this.box(width + 1.6, h, 1.0, this.base, sx, h / 2, sz, rot);
    }
  }

  // 实景招牌：檐口「mango 芒果青年餐厅」、层间带「2F 汉鑫饮食风味餐厅」、
  // 顶部「芒果青年餐厅」、首层店面招牌/海报、扶梯口红牌
  buildSigns(edge) {
    const { len, rot, nx, nz, at } = edge;
    const dist = Math.abs(nx * (at(0.5, 0)[0] - this.c[0]) + nz * (at(0.5, 0)[1] - this.c[1]));
    const put = (texture, width, height, t, y, off) => {
      const [x, z] = at(t, off);
      const material = new THREE.MeshStandardMaterial({
        map: texture, transparent: true, depthWrite: false, roughness: 0.6, metalness: 0.05,
        side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
      mesh.position.set(x, y, z);
      mesh.rotation.y = rot;
      mesh.renderOrder = 4;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.userData = this.building;
      this.group.add(mesh);
      this.meshes.push(mesh);
      return mesh;
    };

    // 1F 檐口奶油砖招牌带
    const mainW = Math.min(len * 0.36, 17);
    put(makeSignTexture(2400, 160, paintMangoSign), mainW, (mainW * 160) / 2400,
      0.46, (CANOPY_TOP + FASCIA) / 2 + 0.02, dist * 0.06 + 0.07);
    // 2F/3F 层间带
    const bandW = Math.min(len * 0.26, 10.5);
    put(makeSignTexture(2000, 160, paint2FSign), bandW, (bandW * 160) / 2000,
      0.47, (BAND2 + BAND2_TOP) / 2, dist * 0.015 + 0.07);
    // 顶部女儿墙带
    const topW = Math.min(len * 0.24, 9.5);
    put(makeSignTexture(1600, 200, paintTopSign), topW, (topW * 200) / 1600,
      0.47, (GLASS3 + ROOF) / 2 + 0.04, dist * 0.005 + 0.07);

    // 首层店面：招牌 + 海报（贴在店面玻璃前，对准柱间开间中心）
    const shopOff = -dist * 0.12 + 0.24;
    put(makeSignTexture(900, 210, paintYellowBoard), 4.2, (4.2 * 210) / 900, 0.1875, 3.72, shopOff);
    put(makeSignTexture(900, 190, paintTastien), 4.6, (4.6 * 190) / 900, 0.6875, 3.78, shopOff);
    put(makeSignTexture(220, 330, (c) => paintPoster(c, 'welcome')), 0.95, 1.42, 0.29, 1.85, shopOff + 0.01);
    put(makeSignTexture(220, 330, (c) => paintPoster(c, 'menu')), 0.95, 1.42, 0.313, 1.85, shopOff + 0.01);
    put(makeSignTexture(220, 330, (c) => paintPoster(c, 'promo')), 0.95, 1.42, 0.336, 1.85, shopOff + 0.01);

    // 扶梯口红色立式导视牌（立在外廊边）
    const pylonOff = 0.55;
    const [px, pz] = at(0.94, pylonOff);
    this.box(0.7, 3.6, 0.7, this.red, px, 1.8, pz, rot);
    put(makeSignTexture(180, 620, paintPylon), 0.62, 2.75, 0.94, 2.2, pylonOff + 0.37);
  }

  // 室外自动扶梯：依据实拍（review-vr-18 扶梯口 + canteen2-vr-far）重建。
  // 实景：两台并排（一上一下），拉丝不锈钢桁架侧板、通透玻璃栏板、亮银扶手带，30° 倾角；
  // 下端为不锈钢台面 + 梳齿板，入口旁立红色海报牌和白色告示牌；上端穿入二层门洞（奶油砖招牌带开口）；
  // 上方是白色钢桁架 + 乳白半透明玻璃雨棚，外沿两根白色钢柱落地。
  buildEscalator(edge) {
    const { len, rot, nx, nz, dx, dz, at } = edge;
    const rise = CANOPY_TOP - PLINTH; // 4.64 m
    const theta = Math.PI / 6; // 室外扶梯国标 30°
    const run = rise / Math.tan(theta); // 8.04 m
    const slopeLen = rise / Math.sin(theta); // 9.28 m
    const off = 2.85; // 扶梯中线离短墙外皮（留出檐口挑出）
    const tLow = 0.555; // 下端：靠近西南转角（红色导视牌旁）
    const [bx0, bz0] = at(tLow, off);
    const e = new THREE.Vector3(dx / len, 0, dz / len); // 沿墙向南
    const n = new THREE.Vector3(nx, 0, nz); // 朝外法线
    const up = new THREE.Vector3(0, 1, 0);
    const P0 = new THREE.Vector3(bx0, PLINTH, bz0);
    const SL = e.clone().multiplyScalar(Math.cos(theta)).addScaledVector(up, Math.sin(theta)); // 沿坡向上
    const NR = up.clone().multiplyScalar(Math.cos(theta)).addScaledVector(e, -Math.sin(theta)); // 垂直斜面
    const quat = new THREE.Quaternion()
      .setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot)
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), theta));
    const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot);

    const sp = (u, yOff = 0, zOff = 0) => P0.clone()
      .addScaledVector(SL, u).addScaledVector(NR, yOff).addScaledVector(n, zOff);
    const hp = (s, y, zOff = 0) => P0.clone()
      .addScaledVector(e, s).addScaledVector(up, y - PLINTH).addScaledVector(n, zOff);

    // 沿斜面的构件（局部 x 沿坡、y 垂直斜面、z 朝外）
    const sloped = (mat, w, h, d, u, yOff, zOff) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.position.copy(sp(u, yOff, zOff));
      mesh.quaternion.copy(quat);
      return this.add(mesh);
    };
    // 水平构件（局部 x 沿墙）
    const level = (mat, w, h, d, s, y, zOff, q = qYaw) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.position.copy(hp(s, y, zOff));
      mesh.quaternion.copy(q);
      return this.add(mesh);
    };
    // 沿局部 x 的圆柱（扶手带圆顶）
    const railCyl = (mat, length, r, sOrU, y, zOff, slopedPart) => {
      const geo = new THREE.CylinderGeometry(r, r, length, 12);
      geo.rotateZ(Math.PI / 2); // 轴从 y 转到 x
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(slopedPart ? sp(sOrU, y, zOff) : hp(sOrU, y, zOff));
      mesh.quaternion.copy(slopedPart ? quat : qYaw);
      return this.add(mesh);
    };
    const ballCap = (s, y, zOff) => {
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.062, 12, 8), this.handrail);
      mesh.position.copy(hp(s, y, zOff));
      return this.add(mesh);
    };

    const W = 1.0; // 单台梯级净宽
    const units = [-0.62, 0.62]; // 两台并排中心
    const N = 20;
    const tread = run / N;
    const tanT = Math.tan(theta);

    for (const zc of units) {
      // ── 桁架：两侧不锈钢侧板 + 底板 ──
      for (const s of [-1, 1]) {
        const zSide = zc + s * (W / 2 + 0.07);
        sloped(this.steel, slopeLen, 0.66, 0.14, slopeLen / 2, -0.19, zSide);
      }
      sloped(this.steel, slopeLen, 0.1, W + 0.28, slopeLen / 2, -0.6, zc);

      // ── 梯级：踏面水平、每级带前后黄色警示边 ──
      for (let i = 0; i < N; i++) {
        const s = (i + 0.5) * tread;
        const y = PLINTH + s * tanT;
        level(this.steelDark, 0.42, 0.2, W - 0.16, s, y - 0.1, zc);
        level(this.yellow, 0.05, 0.016, W - 0.22, s - tread / 2 + 0.035, y + 0.01, zc);
        level(this.yellow, 0.05, 0.016, W - 0.22, s + tread / 2 - 0.035, y + 0.01, zc);
      }

      // ── 栏板：玻璃 + 不锈钢裙板/盖板 + 亮银扶手带 ──
      for (const s of [-1, 1]) {
        const zSide = zc + s * (W / 2 - 0.02);
        sloped(this.steel, slopeLen, 0.34, 0.16, slopeLen / 2, 0.19, zSide); // 裙板/内盖板
        sloped(this.escGlass, slopeLen - 0.3, 0.62, 0.035, slopeLen / 2, 0.67, zSide); // 玻璃栏板
        sloped(this.steel, slopeLen, 0.06, 0.13, slopeLen / 2, 0.99, zSide); // 扶手底座
        sloped(this.handrail, slopeLen, 0.07, 0.15, slopeLen / 2, 1.06, zSide); // 扶手带
        railCyl(this.handrail, slopeLen, 0.062, slopeLen / 2, 1.105, zSide, true); // 圆顶

        // 下端水平段（入口候梯段 s: -2.25 → 0）
        level(this.steel, 2.25, 0.34, 0.16, -1.125, PLINTH + 0.19, zSide);
        level(this.escGlass, 2.2, 0.62, 0.035, -1.15, PLINTH + 0.67, zSide);
        level(this.steel, 2.25, 0.06, 0.13, -1.125, PLINTH + 0.99, zSide);
        level(this.handrail, 2.25, 0.07, 0.15, -1.125, PLINTH + 1.06, zSide);
        railCyl(this.handrail, 2.25, 0.062, -1.125, PLINTH + 1.105, zSide, false);
        ballCap(-2.25, PLINTH + 1.105, zSide);

        // 上端水平段（二层平台 s: run → run + 1.5）
        level(this.steel, 1.5, 0.34, 0.16, run + 0.75, CANOPY_TOP + 0.19, zSide);
        level(this.escGlass, 1.5, 0.62, 0.035, run + 0.75, CANOPY_TOP + 0.67, zSide);
        level(this.steel, 1.5, 0.06, 0.13, run + 0.75, CANOPY_TOP + 0.99, zSide);
        level(this.handrail, 1.5, 0.07, 0.15, run + 0.75, CANOPY_TOP + 1.06, zSide);
        railCyl(this.handrail, 1.5, 0.062, run + 0.75, CANOPY_TOP + 1.105, zSide, false);
        ballCap(run + 1.5, CANOPY_TOP + 1.105, zSide);
      }

      // ── 下端机舱围板（盖住桁架入土处）+ 梳齿板 ──
      level(this.steel, 2.5, 0.52, W + 0.28, -1.1, PLINTH - 0.2, zc);
      level(this.yellow, 0.16, 0.03, W - 0.24, 0.06, PLINTH + 0.055, zc); // 梳齿警示条
    }

    // 入口地台（不锈钢台面，覆盖两台）
    level(this.steel, 2.35, 0.08, 2.74, -1.2, PLINTH + 0.03, 0);

    // ── 桁架下支撑钢柱（外沿一排两根）──
    for (const zOff of [-1.19, 1.19]) {
      const base = sp(slopeLen * 0.6, -0.66, zOff);
      const h = Math.max(0.2, base.y);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.16, h, 0.16), this.metal);
      mesh.position.set(base.x, h / 2, base.z);
      mesh.rotation.y = rot;
      this.add(mesh);
    }

    // ── 上端二层平台（从墙面到梯外沿）──
    level(this.base, 2.3, 0.16, 4.5, run + 1.15, CANOPY_TOP - 0.08, -0.62);
    // 平台外沿玻璃栏板 + 扶手
    level(this.escGlass, 2.1, 0.75, 0.035, run + 1.1, CANOPY_TOP + 0.55, 1.55);
    level(this.handrail, 2.1, 0.07, 0.15, run + 1.1, CANOPY_TOP + 0.99, 1.55);
    railCyl(this.handrail, 2.1, 0.062, run + 1.1, CANOPY_TOP + 1.035, 1.55, false);
    // 平台下方立柱（外沿两根）
    for (const s of [run + 0.3, run + 1.9]) {
      const p = hp(s, 0, 1.42);
      const h = CANOPY_TOP - 0.12;
      this.box(0.18, h, 0.18, this.metal, p.x, h / 2, p.z);
    }

    // ── 二层门洞（开在奶油砖招牌带上）──
    const dist = Math.abs((edge.at(0.5, 0)[0] - this.c[0]) * nx + (edge.at(0.5, 0)[1] - this.c[1]) * nz);
    const tPortal = tLow + (run + 1.15) / len;
    const portalOff = dist * 0.06 + 0.05;
    const doorW = 2.4;
    const doorH = 2.35;
    const [pxp, pzp] = at(tPortal, portalOff);
    this.box(doorW, doorH, 0.2, this.darkGlass, pxp, CANOPY_TOP + doorH / 2, pzp, rot);
    this.box(doorW + 0.55, 0.26, 0.32, this.metal, pxp, CANOPY_TOP + doorH + 0.13, pzp, rot);
    for (const s of [-1, 1]) {
      const [jx, jz] = at(tPortal + s * (doorW / 2 + 0.14) / len, portalOff);
      this.box(0.28, doorH + 0.26, 0.32, this.metal, jx, CANOPY_TOP + doorH / 2 + 0.13, jz, rot);
    }

    // ── 雨棚：白色钢桁架 + 乳白半透明玻璃，朝外约 12° 找坡（实拍棚顶外低内高、挂在檐口下）──
    const tilt = 0.2;
    const sA = run * 0.34;
    const sB = run + 2.5;
    const Lc = sB - sA;
    const sC = (sA + sB) / 2;
    const zIn = -1.05; // 靠墙侧（檐口招牌带外皮之外）
    const zOut = 2.75; // 外挑超过扶梯外沿，实拍棚檐伸到梯外侧
    const zRoofC = (zIn + zOut) / 2;
    const depthRoof = zOut - zIn;
    const yRoofC = 6.13;
    const yRoof = (z) => yRoofC - (z - zRoofC) * Math.tan(tilt);
    const qRoof = qYaw.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), tilt));
    // 玻璃面
    {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(Lc, 0.04, depthRoof), this.canopyGlass);
      mesh.position.copy(hp(sC, yRoofC, zRoofC));
      mesh.quaternion.copy(qRoof);
      this.add(mesh);
    }
    // 纵向次梁（3 道）+ 横向椽条（每 1.3 m 一道）
    for (const z of [zIn + 0.15, zRoofC, zOut - 0.15]) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(Lc, 0.08, 0.1), this.metal);
      mesh.position.copy(hp(sC, yRoof(z) - 0.09, z));
      mesh.quaternion.copy(qRoof);
      this.add(mesh);
    }
    for (let s = sA + 0.1; s <= sB; s += 1.3) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.11, depthRoof + 0.12), this.metal);
      mesh.position.copy(hp(s, yRoofC - 0.115, zRoofC));
      mesh.quaternion.copy(qRoof);
      this.add(mesh);
    }
    // 外沿三角桁架（下弦 + 上弦 + 竖杆 + 斜腹杆），实拍白色人字桁架
    {
      const zT = zOut - 0.05;
      const yLow = yRoof(zT) - 0.12;
      const hTr = 0.55;
      level(this.metal, Lc, 0.1, 0.1, sC, yLow, zT);
      level(this.metal, Lc, 0.1, 0.1, sC, yLow + hTr, zT);
      const panels = Math.round(Lc / 1.3);
      const pw = Lc / panels;
      for (let i = 0; i <= panels; i++) {
        const s = sA + i * pw;
        level(this.metal, 0.07, hTr, 0.07, s, yLow + hTr / 2, zT);
        if (i < panels) {
          const ang = Math.atan2(hTr, pw) * (i % 2 ? -1 : 1);
          const dq = qYaw.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), ang));
          const mesh = new THREE.Mesh(new THREE.BoxGeometry(Math.hypot(pw, hTr), 0.06, 0.06), this.metal);
          mesh.position.copy(hp(s + pw / 2, yLow + hTr / 2, zT));
          mesh.quaternion.copy(dq);
          this.add(mesh);
        }
      }
    }
    // 雨棚外沿两根白色钢柱落地
    for (const s of [sA + 0.55, sB - 0.35]) {
      const p = hp(s, 0, zOut - 0.05);
      const h = yRoof(zOut - 0.05) - 0.15;
      this.box(0.16, h, 0.16, this.metal, p.x, h / 2, p.z);
    }

    // ── 入口围挡：外沿矮墙 + 红色海报牌 + 两块立式告示牌（实拍扶梯口）──
    level(this.base, 2.5, 0.52, 0.3, -1.2, PLINTH + 0.26, 1.62);
    level(this.metal, 2.6, 0.06, 0.38, -1.2, PLINTH + 0.55, 1.62);
    level(this.red, 0.85, 0.6, 0.05, -1.6, PLINTH + 1.05, 1.12);
    level(this.red, 0.85, 0.6, 0.05, -0.55, PLINTH + 1.05, 1.12);
    for (const z of [-0.55, 0.55]) {
      const p = hp(-2.75, 0, z);
      this.box(0.55, 0.78, 0.05, this.metal, p.x, PLINTH + 0.39, p.z, rot + Math.PI / 2 + z * 0.3);
      this.box(0.45, 0.3, 0.06, this.yellow, p.x, PLINTH + 0.52, p.z, rot + Math.PI / 2 + z * 0.3);
    }
  }

  buildRoof() {
    const c = this.c;
    const u = this.u;
    const v = this.v;
    const axis = Math.atan2(-u[1], u[0]);
    const y = ROOF + 0.14;

    // 西北半区：成排光伏板（实景卫星可见整片深色阵列）
    for (let r = 0; r < 6; r++) {
      const off = -17.0 + r * 2.7;
      for (let s = -3; s <= 3; s++) {
        const along = s * 6.9;
        const px = c[0] + u[0] * along + v[0] * off;
        const pz = c[1] + u[1] * along + v[1] * off;
        this.box(6.4, 0.1, 2.05, this.panel, px, y + 0.62, pz, axis);
        for (const e of [-1, 1]) {
          const sx = px + u[0] * e * 2.9;
          const sz = pz + u[1] * e * 2.9;
          this.box(0.16, 0.6, 0.16, this.metal, sx, y + 0.3, sz);
        }
      }
    }

    // 东南半区：长条天窗（三条，长短不一）
    for (const [off, along, w] of [[6.2, -4, 26.0], [10.8, 1, 20.0], [14.6, 6, 12.0]]) {
      const px = c[0] + u[0] * along + v[0] * off;
      const pz = c[1] + u[1] * along + v[1] * off;
      this.box(w, 0.26, 1.7, this.metal, px, y + 0.13, pz, axis);
      this.box(w - 0.5, 0.16, 1.36, this.skyGlass, px, y + 0.31, pz, axis);
    }

    // 屋面设备
    for (const [along, off, w, d, h] of [[-6, 2.6, 2.2, 1.6, 1.1], [1, 3.4, 1.8, 1.5, 1.0], [7, 2.2, 2.6, 1.7, 1.2]]) {
      const px = c[0] + u[0] * along + v[0] * off;
      const pz = c[1] + u[1] * along + v[1] * off;
      this.box(w, h, d, this.metal, px, y + h / 2, pz, axis);
      this.box(w * 0.66, 0.14, d * 0.66, this.darkGlass, px, y + h + 0.07, pz, axis);
    }

    // 南角楼梯间
    {
      const along = 17.0;
      const off = 13.0;
      const px = c[0] + u[0] * along + v[0] * off;
      const pz = c[1] + u[1] * along + v[1] * off;
      this.box(5.4, 2.9, 3.6, this.metal, px, y + 1.45, pz, axis);
      this.box(5.8, 0.24, 4.0, this.metal, px, y + 2.95, pz, axis);
      this.box(1.0, 2.1, 0.18, this.darkGlass, px + v[0] * 1.82, y + 1.05, pz + v[1] * 1.82, axis);
    }
  }

  pickEdge(dirX, dirZ) {
    const poly = this.poly;
    const c = this.c;
    let best = null;
    let bestDot = -Infinity;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 10) continue;
      const mx = (a[0] + b[0]) / 2;
      const mz = (a[1] + b[1]) / 2;
      let nx = dz / len;
      let nz = -dx / len;
      if (nx * (mx - c[0]) + nz * (mz - c[1]) < 0) {
        nx = -nx;
        nz = -nz;
      }
      const dot = nx * dirX + nz * dirZ;
      if (dot > bestDot) {
        bestDot = dot;
        best = {
          a, b, len, dx, dz, nx, nz,
          rot: Math.atan2(nx, nz),
          at: (t, off = 0) => [a[0] + dx * t + nx * off, a[1] + dz * t + nz * off],
        };
      }
    }
    return best;
  }
}

// ── 招牌/海报的 Canvas 绘制 ────────────────────────────────────────────────
// 红底立体字：先在右下画深色投影，再画亮红字面，最后加一道顶部高光
function redLetters(ctx, x, y, text, font, gap, shadow = '#7a1418') {
  ctx.save();
  ctx.font = font;
  ctx.fillStyle = shadow;
  if (gap > 0) drawSpacedText(ctx, text, x + 4, y + 6, gap);
  else ctx.fillText(text, x + 4, y + 6);
  ctx.fillStyle = '#cf1f2b';
  if (gap > 0) drawSpacedText(ctx, text, x, y, gap);
  else ctx.fillText(text, x, y);
  ctx.restore();
}

function paintMangoSign(ctx, w, h) {
  ctx.clearRect(0, 0, w, h);
  ctx.textBaseline = 'middle';
  const y = h / 2 + 8;
  const latinFont = 'italic 900 118px "Arial Black", "Segoe UI Black", "Arial", sans-serif';
  const cnFont = '900 112px "Microsoft YaHei", "SimHei", "Noto Sans SC", sans-serif';
  ctx.font = latinFont;
  const latinW = ctx.measureText('mango').width;
  ctx.font = cnFont;
  const cnW = measureSpacedText(ctx, '芒果青年餐厅', 14);
  const gap = 46;
  const total = latinW + gap + cnW;
  let x = (w - total) / 2;
  // 投影
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(70,14,14,.45)';
  ctx.font = latinFont;
  ctx.fillText('mango', x + 5, y + 7);
  ctx.font = cnFont;
  drawSpacedText(ctx, '芒果青年餐厅', x + latinW + gap + 5, y + 7, 14);
  // 字面
  ctx.fillStyle = '#c9232e';
  ctx.font = latinFont;
  ctx.fillText('mango', x, y);
  ctx.fillStyle = '#bf1f2a';
  ctx.font = cnFont;
  x += latinW + gap;
  x = drawSpacedText(ctx, '芒果青年餐厅', x, y, 14);
  // 字面顶部高光
  ctx.fillStyle = 'rgba(255,150,130,.35)';
  ctx.fillRect((w - total) / 2, y - 52, total, 6);
}

function paint2FSign(ctx, w, h) {
  ctx.clearRect(0, 0, w, h);
  ctx.textBaseline = 'middle';
  const y = h / 2 + 6;
  const f1 = '900 108px "Arial Black", "Arial", sans-serif';
  const f2 = '900 104px "Microsoft YaHei", "SimHei", sans-serif';
  ctx.font = f1;
  const w1 = ctx.measureText('2F').width;
  ctx.font = f2;
  const w2 = measureSpacedText(ctx, '汉鑫饮食风味餐厅', 10);
  const gap = 32;
  const total = w1 + gap + w2;
  let x = (w - total) / 2;
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(70,14,14,.45)';
  ctx.font = f1;
  ctx.fillText('2F', x + 4, y + 6);
  ctx.font = f2;
  drawSpacedText(ctx, '汉鑫饮食风味餐厅', x + w1 + gap + 4, y + 6, 10);
  ctx.fillStyle = '#c9232e';
  ctx.font = f1;
  ctx.fillText('2F', x, y);
  ctx.fillStyle = '#bf1f2a';
  ctx.font = f2;
  drawSpacedText(ctx, '汉鑫饮食风味餐厅', x + w1 + gap, y, 10);
}

function paintTopSign(ctx, w, h) {
  ctx.clearRect(0, 0, w, h);
  ctx.textBaseline = 'middle';
  const y = h / 2 + 8;
  const font = '900 132px "Microsoft YaHei", "SimHei", sans-serif';
  ctx.font = font;
  const tw = measureSpacedText(ctx, '芒果青年餐厅', 18);
  const x = (w - tw) / 2;
  ctx.fillStyle = 'rgba(70,14,14,.45)';
  drawSpacedText(ctx, '芒果青年餐厅', x + 5, y + 7, 18);
  ctx.fillStyle = '#c9232e';
  drawSpacedText(ctx, '芒果青年餐厅', x, y, 18);
}

function paintYellowBoard(ctx, w, h) {
  ctx.fillStyle = '#e6b61d';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#a97d0e';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, w - 8, h - 8);
  ctx.fillStyle = '#3a2a12';
  ctx.textBaseline = 'middle';
  ctx.font = '900 92px "KaiTi", "STKaiti", "Microsoft YaHei", serif';
  const tw = measureSpacedText(ctx, '汉鑫风味餐厅', 8);
  drawSpacedText(ctx, '汉鑫风味餐厅', (w - tw) / 2, h / 2 + 6, 8);
  ctx.font = '700 34px "Microsoft YaHei", sans-serif';
  ctx.fillText('二楼', 26, 44);
}

function paintTastien(ctx, w, h) {
  roundRect(ctx, 4, 4, w - 8, h - 8, 18);
  ctx.fillStyle = '#b9221d';
  ctx.fill();
  ctx.strokeStyle = '#e8b339';
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.font = '900 96px "Microsoft YaHei", "SimHei", sans-serif';
  ctx.fillText('塔斯汀  中国汉堡', w / 2, h / 2 + 4);
}

function paintPylon(ctx, w, h) {
  ctx.fillStyle = '#bf2a22';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 50px "Microsoft YaHei", sans-serif';
  // 实拍（review-vr-18 扶梯口红色立柱）：手擀现烤中国汉堡开创者
  const chars = '手擀现烤中国汉堡开创者';
  for (let i = 0; i < chars.length; i++) {
    ctx.fillText(chars[i], w / 2, 48 + i * 52);
  }
}

function paintPoster(ctx, kind) {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  if (kind === 'welcome') {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#2e7dd1');
    g.addColorStop(1, '#8fd0ff');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.font = '900 54px "Microsoft YaHei", sans-serif';
    ctx.fillText('欢迎', w / 2, 96);
    ctx.fillText('光临', w / 2, 160);
    ctx.fillStyle = '#ffd94a';
    ctx.fillRect(26, 208, w - 52, 50);
    ctx.fillStyle = '#144a8a';
    ctx.font = '700 26px "Microsoft YaHei", sans-serif';
    ctx.fillText('WELCOME', w / 2, 243);
  } else if (kind === 'menu') {
    ctx.fillStyle = '#f4c623';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#b9221d';
    ctx.textAlign = 'center';
    ctx.font = '900 44px "Microsoft YaHei", sans-serif';
    ctx.fillText('今日特价', w / 2, 70);
    ctx.fillStyle = '#43331a';
    for (let i = 0; i < 6; i++) {
      const y = 112 + i * 34;
      ctx.fillRect(26, y, 118, 10);
      ctx.fillStyle = '#b9221d';
      ctx.fillRect(158, y, 38, 10);
      ctx.fillStyle = '#43331a';
    }
  } else {
    ctx.fillStyle = '#f7f4ec';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#c9232e';
    ctx.fillRect(0, 0, w, 82);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.font = '900 40px "Microsoft YaHei", sans-serif';
    ctx.fillText('新品上市', w / 2, 54);
    const cols = ['#e8a02c', '#8cc14e', '#d9543a'];
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = cols[i];
      ctx.beginPath();
      ctx.arc(w / 2, 140 + i * 68, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#5b5147';
      ctx.fillRect(136, 130 + i * 68, 60, 12);
    }
  }
}

function centroid(pts) {
  let x = 0;
  let z = 0;
  for (const [px, pz] of pts) {
    x += px;
    z += pz;
  }
  return [x / pts.length, z / pts.length];
}

function scalePoly(pts, c, s) {
  return pts.map(([x, z]) => [c[0] + (x - c[0]) * s, c[1] + (z - c[1]) * s]);
}

function ensureCCW(pts) {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    area += x1 * y2 - x2 * y1;
  }
  return area < 0 ? pts.slice().reverse() : pts;
}

// BoxGeometry 每面 UV 0..1 → 按面尺寸换算成米（贴图 1 张 = 1 m）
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

// 去掉闭合多边形末尾重复的首点，避免零长度边
function dedupe(pts) {
  const out = pts.slice();
  if (out.length > 1) {
    const [x0, z0] = out[0];
    const [x1, z1] = out[out.length - 1];
    if (Math.hypot(x1 - x0, z1 - z0) < 0.01) out.pop();
  }
  return out;
}