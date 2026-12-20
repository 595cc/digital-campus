import * as THREE from 'three';
import {
  brickSurface, glassSurface, windowGlassSurface, plasterSurface, makeSignTexture, roundRect,
} from './FacadeTextures.js';

// 三食堂（U17）还原版：依据校方 VR 全景「三食堂」4 张实拍 + 卫星影像重建。
// 主立面（AB 长边，朝北偏西广场）：首层红砖方柱外廊 + 深挑檐（米白檐底、红棕口线、黄色线槽），
// 内退灰蓝玻璃店面 + 绿色「中乐餐饮 ZCT 第三食堂」入口横幅 + 蓝色水吧档口 + 灰钢门/绿垃圾桶；
// 二三层通长蓝反射玻璃幕墙，米白横竖梃，部分上悬窗外开。
// 其余三面：橙红清水砖墙 + 米白层间带 + 灰色竖向窗间条 + 白框蓝灰窗；侧面有不锈钢排烟立管、
// 白色落水管和黄色燃气管。屋面浅灰，两列长条天窗 + 检修带设备 + 东南角楼梯间。
const PLINTH = 0.5;
const ARCADE = 5.2; // 首层外廊顶 / 二层楼板底
const ROOF = 14.6;
const PARAPET = 0.85;
const G2 = [5.95, 9.55]; // 二层幕墙玻璃上下沿
const G3 = [10.3, 14.15]; // 三层幕墙玻璃上下沿

export class Canteen3 {
  constructor(building) {
    this.group = new THREE.Group();
    this.meshes = [];
    this.building = building;
    this.customFinish = true;

    // 程序化 PBR 贴图组（颜色 + 粗糙度 + 凹凸）；色值取自 review-vr-19 / canteen3-vr-*
    const brickSet = brickSurface({
      cols: 5, rows: 15, seed: 83,
      colors: ['#a8553a', '#b25e42', '#9c4d33', '#b86648', '#a35238', '#ae5a3f'],
      mortar: '#c8b8a4',
    });
    const creamSet = plasterSurface({ base: '#e8e2d4', seed: 87 });
    const trimSet = plasterSurface({ base: '#f0ebdf', seed: 89, streak: 'rgba(90,78,60,0.05)' });
    const graySet = plasterSurface({ base: '#c4c2bd', seed: 93, rough: 0.86 });
    const roofSet = plasterSurface({ base: '#c9c9c5', seed: 91, rough: 0.92 });
    const baseSet = plasterSurface({ base: '#a9a6a0', seed: 95, rough: 0.9 });
    const glassSet = glassSurface({});
    const winSet = windowGlassSurface({ seed: 17 });
    const storeSet = windowGlassSurface({
      seed: 23, top: '#7b96ab', mid: '#4a6478', bottom: '#2e4254',
    });
    const mat = (opts) => new THREE.MeshStandardMaterial({
      roughness: 1, metalness: 0, side: THREE.DoubleSide, ...opts,
    });

    this.wall = mat({ ...brickSet, bumpScale: 0.9, envMapIntensity: 0.45 });
    this.wallLight = mat({ ...creamSet, envMapIntensity: 0.45 });
    this.pier = mat({ ...brickSet, bumpScale: 0.9, envMapIntensity: 0.45 });
    this.trim = mat({ ...trimSet, envMapIntensity: 0.55 });
    this.grayPane = mat({ ...graySet, envMapIntensity: 0.45 });
    this.redTrim = mat({ color: 0x9c4a34, roughness: 0.55, metalness: 0.1, envMapIntensity: 1.2 });
    this.glass = new THREE.MeshStandardMaterial({
      ...glassSet, roughness: 1.0, metalness: 0.55, envMapIntensity: 5.5, side: THREE.DoubleSide,
    });
    this.glass.userData.surface = 'glass';
    this.windowGlass = new THREE.MeshStandardMaterial({
      ...winSet, roughness: 1.0, metalness: 0.55, envMapIntensity: 5.2, side: THREE.DoubleSide,
    });
    this.windowGlass.userData.surface = 'glass';
    this.darkGlass = new THREE.MeshStandardMaterial({
      ...storeSet, roughness: 1.0, metalness: 0.55, envMapIntensity: 5.0, side: THREE.DoubleSide,
    }); // 首层店面玻璃（灰蓝反光 + surface=glass 分格明暗）
    this.darkGlass.userData.surface = 'glass';
    this.frame = mat({ color: 0x4b555c, roughness: 0.42, metalness: 0.5, envMapIntensity: 3.0 }); // 店面深灰铝框
    this.whiteFrame = mat({ color: 0xe9e9e4, roughness: 0.4, metalness: 0.35, envMapIntensity: 2.8 }); // 侧窗白框
    this.steel = mat({ color: 0xc6cbcd, roughness: 0.3, metalness: 0.35, envMapIntensity: 3.4 }); // 不锈钢排烟管/设备
    this.steelDark = mat({ color: 0x7d858a, roughness: 0.45, metalness: 0.35, envMapIntensity: 2.6 }); // 管节/钢门
    this.yellow = mat({ color: 0xd8b23a, roughness: 0.42, metalness: 0.3, envMapIntensity: 2.6 }); // 线槽/燃气管
    this.green = mat({ color: 0x2f9a4f, roughness: 0.5, metalness: 0.1, envMapIntensity: 1.5 }); // 垃圾桶
    this.awning = mat({ color: 0x466a85, roughness: 0.14, metalness: 0.5, envMapIntensity: 4.4 }); // 外开上悬窗扇
    this.ac = mat({ color: 0xe6e5e0, roughness: 0.5, metalness: 0.25, envMapIntensity: 2.0 });
    this.leaf = mat({ color: 0x3f8a3a, roughness: 0.7, metalness: 0, envMapIntensity: 0.6 }); // 盆栽散尾葵叶
    this.pot = mat({ color: 0x8a6a4a, roughness: 0.8, metalness: 0, envMapIntensity: 0.4 });
    this.kioskBlue = mat({ color: 0x24449a, roughness: 0.4, metalness: 0.3, envMapIntensity: 2.2 });
    this.skyGlass = new THREE.MeshStandardMaterial({
      color: 0x3a6b88, roughness: 0.08, metalness: 0.55, envMapIntensity: 4.2,
    });
    this.roof = mat({ ...roofSet, envMapIntensity: 0.35 });
    this.base = mat({ ...baseSet, envMapIntensity: 0.35 });
    for (const m of [this.wall, this.wallLight, this.pier, this.trim, this.grayPane, this.roof, this.base]) {
      m.userData.meterUV = 1;
    }

    this.group.position.set(building.x, 0, building.z);
    this.poly = dedupe(building.polygon.map(([x, z]) => [x - building.x, z - building.z]));
    this.c = centroid(this.poly);
    this.main = this.pickEdge(-0.36, -0.93); // AB 长边：主立面（朝北偏西）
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
    if (material.userData?.meterUV) scaleBoxUV(geo, w, h, d);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    return this.add(mesh);
  }

  // 沿墙边放的盒子：u 沿边距离，off 沿外法线偏移（负值向内）
  eb(edge, u, off, w, h, d, y, material) {
    const [x, z] = edge.at(u / edge.len, off);
    return this.box(w, h, d, material, x, y, z, edge.rot);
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

    // 台基
    this.extrude(scalePoly(poly, c, 1.02), PLINTH, this.base, 0);
    // 首层内缩核心（外廊内墙，红砖），二三层整面挑出形成深檐口
    this.extrude(scalePoly(poly, c, 0.85), ARCADE - PLINTH, this.wall, PLINTH);
    this.extrude(poly, ROOF - ARCADE, this.wall, ARCADE);

    // 米白层间横带：外廊顶、二三层之间、顶部檐带（四周通长，实拍侧面同样是米白层间带）
    this.extrude(scalePoly(poly, c, 1.012), 0.75, this.trim, ARCADE);
    this.extrude(scalePoly(poly, c, 1.012), 0.75, this.trim, 9.55);
    this.extrude(scalePoly(poly, c, 1.008), 0.45, this.trim, 14.15);

    // 女儿墙做成环形薄墙，避免实心板遮住屋面天窗与设备
    this.extrudeRing(
      scalePoly(poly, c, 1.012),
      scalePoly(poly, c, 0.994),
      PARAPET,
      this.trim,
      ROOF
    );
    // 浅灰屋面板
    this.extrude(scalePoly(poly, c, 0.998), 0.16, this.roof, ROOF);

    this.buildArcade();
    this.buildCurtain();
    this.buildSideFacades();
    this.buildRoof();
  }

  // 主立面首层：红砖方柱外廊 + 店面 + 入口横幅 + 水吧 + 黄线槽
  buildArcade() {
    const e = this.main;
    if (!e) return;
    const L = e.len;
    const H = ARCADE - PLINTH;

    // 外廊红砖方柱：6 根，前脸与上层幕墙齐平
    for (let k = 1; k <= 6; k++) {
      const u = (L * k) / 7;
      this.eb(e, u, -0.52, 1.05, H, 1.0, PLINTH + H / 2, this.pier);
    }

    // 檐口：米白封边梁 + 红棕口线（实拍檐口有一道红棕细线）
    this.eb(e, L / 2, 0.04, L - 0.3, 0.42, 0.42, ARCADE - 0.21, this.trim);
    this.eb(e, L / 2, 0.12, L - 0.3, 0.09, 0.36, ARCADE + 0.06, this.redTrim);

    // 黄色线槽：沿檐底通长两道（实拍最显眼的管线色）
    this.eb(e, L / 2, -0.35, L - 1.6, 0.08, 0.08, ARCADE - 0.52, this.yellow);
    this.eb(e, L / 2, -0.55, L - 1.6, 0.06, 0.06, ARCADE - 0.56, this.yellow);

    // 店面玻璃：内退到首层核心墙外皮（off≈-2.70）；实拍左段+入口+水吧为玻璃店面，右段露出红砖墙
    const gOff = -2.70;
    const gy0 = PLINTH + 0.08;
    const gy1 = 4.78;
    const gh = gy1 - gy0;
    const gyc = (gy0 + gy1) / 2;
    const gA = 1.0; // 店面向左起止
    const gB = L * 0.64; // 到水吧右侧为止，之后是红砖核心墙
    const gLen = gB - gA;
    const gMid = (gA + gB) / 2;
    this.eb(e, gMid, gOff, gLen, gh, 0.12, gyc, this.darkGlass);

    // 深灰铝框：上下横梁 + 两道横梃 + 每 1.55m 竖梃
    this.eb(e, gMid, gOff + 0.06, gLen, 0.14, 0.18, gy1, this.frame);
    this.eb(e, gMid, gOff + 0.06, gLen, 0.12, 0.18, gy0, this.frame);
    this.eb(e, gMid, gOff + 0.06, gLen, 0.08, 0.14, 4.15, this.frame);
    this.eb(e, gMid, gOff + 0.06, gLen, 0.08, 0.14, 2.55, this.frame);
    // 右端收边竖框
    this.eb(e, gB, gOff + 0.06, 0.14, gh, 0.2, gyc, this.frame);
    const cols = Math.round(gLen / 1.55);
    for (let k = 0; k <= cols; k++) {
      const u = gA + (gLen * k) / cols;
      this.eb(e, u, gOff + 0.06, 0.09, gh, 0.16, gyc, this.frame);
    }
    // 檐下米白封檐板（店面上沿到楼板）
    this.eb(e, gMid, gOff + 0.02, gLen, ARCADE - gy1, 0.2, (ARCADE + gy1) / 2, this.wallLight);

    // 主入口门联窗：加粗门框 + 双开门中缝（位于 3# 与 4# 柱正中的一跨，u=L/2）
    const du = L * 0.5;
    for (const s of [-1, 1]) this.eb(e, du + s * 2.25, gOff + 0.1, 0.16, gh, 0.22, gyc, this.frame);
    this.eb(e, du, gOff + 0.1, 0.12, gh, 0.22, gyc, this.frame);
    this.eb(e, du, gOff + 0.1, 4.7, 0.16, 0.22, 3.25, this.frame);

    // 绿色入口横幅：中乐餐饮 ZCT 第三食堂（实拍挂在门头上方，横跨约 8.6m）
    const banner = makeSignTexture(1024, 160, (ctx, w, h) => {
      // 整幅绿底，中间一块圆角浅灰白主板
      ctx.fillStyle = '#3d9b47';
      ctx.fillRect(0, 0, w, h);
      roundRect(ctx, 232, 6, 560, h - 12, 42);
      ctx.fillStyle = '#e9ebe8';
      ctx.fill();
      // 左翼三行白字
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = '700 34px "Microsoft YaHei", "Noto Sans SC", sans-serif';
      ctx.fillText('中乐餐饮', 116, 40);
      ctx.fillText('欢迎光临', 116, 80);
      ctx.fillText('第三食堂', 116, 120);
      // 右翼两行白字
      ctx.fillText('中乐餐饮', 912, 56);
      ctx.fillText('第三食堂', 912, 104);
      // 中间 ZCT 标识
      ctx.strokeStyle = '#3d9b47'; ctx.lineWidth = 8;
      ctx.beginPath(); ctx.arc(350, 76, 34, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#6d2f8f';
      ctx.font = '800 42px Arial, sans-serif';
      ctx.fillText('Z', 350, 78);
      ctx.fillStyle = '#3d9b47';
      ctx.font = '800 30px Arial, sans-serif';
      ctx.fillText('■', 314, 116);
      ctx.fillStyle = '#262b30';
      ctx.font = '800 76px Arial, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('CT', 396, 74);
      ctx.font = '600 22px "Microsoft YaHei", sans-serif';
      ctx.fillText('中乐餐饮', 500, 54);
      ctx.font = '400 16px "Microsoft YaHei", sans-serif';
      ctx.fillStyle = '#5a6066';
      ctx.fillText('Z H O N G L E', 500, 86);
    });
    const bMat = new THREE.MeshBasicMaterial({ map: banner, side: THREE.DoubleSide });
    const [bx, bz] = e.at(du / L, -2.52);
    const bMesh = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 1.24), bMat);
    bMesh.position.set(bx, 4.12, bz);
    bMesh.rotation.y = Math.atan2(e.nx, e.nz);
    this.add(bMesh);
    bMesh.castShadow = false;

    // 蓝色水吧档口（入口右侧，实拍为深蓝灯箱 + 蓝色金属货架）
    const ku = du + 5.6;
    const kioskTex = makeSignTexture(256, 256, (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#16327f'); g.addColorStop(1, '#0c235f');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#39c6ff';
      for (let i = 0; i < 4; i++) ctx.fillRect(26, 26 + i * 48, 204, 20);
      ctx.fillStyle = '#7ef2ff';
      ctx.fillRect(40, 34, 90, 10);
      ctx.fillStyle = '#ffd84a';
      ctx.fillRect(150, 84, 64, 34);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(40, 180, 160, 26);
    });
    const kMat = new THREE.MeshBasicMaterial({ map: kioskTex, side: THREE.DoubleSide });
    const [kx, kz] = e.at(ku / L, -2.60);
    const kMeshes = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.9), kMat);
    kMeshes.position.set(kx, 3.55, kz);
    kMeshes.rotation.y = Math.atan2(e.nx, e.nz);
    this.add(kMeshes);
    kMeshes.castShadow = false;
    // 货架
    for (let i = 0; i < 4; i++) this.eb(e, ku, -2.05, 1.8, 0.05, 0.42, 0.7 + i * 0.52, this.kioskBlue);
    for (const s of [-0.88, 0.88]) this.eb(e, ku + s, -1.86, 0.06, 2.3, 0.06, 1.55, this.kioskBlue);

    // 右侧砖墙上的灰钢门 + 两个绿色垃圾桶
    this.eb(e, L * 0.80, -2.66, 1.0, 2.15, 0.1, PLINTH + 1.08, this.steelDark);
    for (const s of [0, 1]) {
      this.eb(e, L * 0.735 + s * 0.66, -2.1, 0.6, 0.86, 0.56, PLINTH + 0.43, this.green);
      this.eb(e, L * 0.735 + s * 0.66, -2.1, 0.64, 0.07, 0.6, PLINTH + 0.9, this.green);
    }

    // 左侧大盆栽散尾葵（花盆 + 放射叶）
    {
      const pu = L * 0.405;
      const [px, pz] = e.at(pu / L, -2.1);
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.28, 0.6, 14), this.pot);
      pot.position.set(px, PLINTH + 0.3, pz);
      this.add(pot);
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2;
        const tilt = 0.55 + (i % 3) * 0.18;
        const leaf = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 1.15), this.leaf);
        leaf.position.set(px + Math.cos(a) * 0.3, PLINTH + 1.15, pz + Math.sin(a) * 0.3);
        leaf.rotation.order = 'YXZ';
        leaf.rotation.y = -a + Math.PI / 2;
        leaf.rotation.x = -tilt;
        this.add(leaf);
        leaf.castShadow = false;
      }
    }

    // 门前三级台阶
    for (const [off, h, w] of [[-1.35, 0.17, 9.6], [-1.75, 0.12, 10.4], [-2.15, 0.06, 11.2]]) {
      this.eb(e, du, off, w, h, 0.55, PLINTH - 0.3 + h / 2 + 0.15, this.base);
    }
  }

  // 主立面二三层：通长蓝反射玻璃幕墙 + 米白横竖梃 + 外开上悬窗
  buildCurtain() {
    const e = this.main;
    if (!e) return;
    const L = e.len;

    // 四角：主立面两端为米白转角柱（幕墙收边），其余角见 buildSideFacades
    for (const t of [0, 1]) {
      const [x, z] = e.at(t, 0.06);
      this.box(1.05, ROOF - PLINTH + 0.05, 1.05, this.wallLight, x, PLINTH + (ROOF - PLINTH) / 2, z, e.rot);
    }

    const bands = [G2, G3];
    for (const [y0, y1] of bands) {
      const h = y1 - y0;
      const yc = (y0 + y1) / 2;
      this.eb(e, L / 2, 0.05, L - 0.9, h, 0.16, yc, this.glass);
      // 横梃：每层一道主横梃（下排高、上排矮）
      const yt = y0 + h * 0.58;
      this.eb(e, L / 2, 0.1, L - 0.85, 0.11, 0.24, yt, this.trim);
      // 竖梃
      const cols = Math.round((L - 1.0) / 1.55);
      for (let k = 1; k < cols; k++) {
        const u = 0.5 + ((L - 1.0) * k) / cols;
        this.eb(e, u, 0.1, 0.12, h + 0.02, 0.24, yc, this.trim);
      }
    }

    // 外开上悬窗：挑几扇上排窗的下沿向外推开（实拍三层、二层各有多扇）
    const rowH = (y1, y0) => y1 - (y0 + (y1 - y0) * 0.58) - 0.04;
    const opens = [
      [G2, [5, 11, 18, 26, 31]],
      [G3, [3, 9, 14, 22, 29]],
    ];
    for (const [[y0, y1], ks] of opens) {
      const cols = Math.round((L - 1.0) / 1.55);
      const pw = (L - 1.0) / cols;
      const hRow = y1 - (y0 + (y1 - y0) * 0.58) - 0.06;
      for (const k of ks) {
        const u = 0.5 + pw * (k + 0.5);
        const tilt = 0.4;
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(pw - 0.16, hRow, 0.045), this.awning);
        mesh.rotation.order = 'YXZ';
        mesh.rotation.y = e.rot;
        mesh.rotation.x = -tilt;
        const [px, pz] = e.at(u / L, 0.12 + Math.sin(tilt) * hRow * 0.5);
        mesh.position.set(px, y1 - 0.03 - Math.cos(tilt) * hRow * 0.5, pz);
        this.add(mesh);
      }
    }
    void rowH;
  }

  // 其余三面：红砖墙 + 灰色竖向窗间条 + 白框窗 + 排烟立管/落水管/黄色燃气管
  buildSideFacades() {
    const eMain = this.main;
    const poly = this.poly;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      if (eMain && a === eMain.a && b === eMain.b) continue;
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 4) continue;
      const edge = this.makeEdge(a, b);
      const L = edge.len;

      // 首层外墙补齐到轮廓线（主体 1F 为内缩核心，这里补砖墙皮）
      this.eb(edge, L / 2, -0.23, L, ARCADE - PLINTH, 0.46, PLINTH + (ARCADE - PLINTH) / 2, this.wall);

      // 开间：每约 4.4m 一跨，跨中灰色竖条通高 + 上下窗
      const bays = Math.max(2, Math.round(L / 4.4));
      const pitch = L / bays;
      for (let k = 0; k < bays; k++) {
        const u = pitch * (k + 0.5);
        // 灰色竖向窗间条（略凸出砖面）
        this.eb(edge, u, 0.07, Math.min(1.75, pitch * 0.4), ROOF - PLINTH - 0.35, 0.1, PLINTH + (ROOF - PLINTH) / 2 - 0.1, this.grayPane);
        // 1F 窗
        this.win(edge, u, PLINTH + 1.65, 1.25, 1.7, 0.2);
        // 2F / 3F：每层上大窗 + 下小窗
        for (const [yBase] of [[6.0], [10.35]]) {
          this.win(edge, u, yBase + 1.32, 1.25, 1.42, 0.2);
          this.win(edge, u, yBase + 0.42, 1.25, 0.85, 0.2);
        }
      }

      // 黄色燃气管：1F 顶部横管 + 两端立管落地
      this.eb(edge, L / 2, 0.2, L - 0.8, 0.085, 0.085, 4.72, this.yellow);
      for (const u of [0.8, L - 0.8]) this.eb(edge, u, 0.2, 0.085, 4.7, 0.085, 2.4, this.yellow);
    }

    // 其余三个角：红砖角柱
    const c = this.c;
    for (const [x, z] of poly) {
      const isMainEnd = eMain && ((x === eMain.a[0] && z === eMain.a[1]) || (x === eMain.b[0] && z === eMain.b[1]));
      if (isMainEnd) continue;
      if (Math.hypot(x - c[0], z - c[1]) < 1) continue;
      this.box(1.1, ROOF - PLINTH, 1.1, this.pier, x, PLINTH + (ROOF - PLINTH) / 2, z);
    }

    // 侧立面（BC，主立面右手边）特征：不锈钢排烟立管 ×2 + 白色落水管 + 空调外机
    const edges = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 10) continue;
      if (eMain && a === eMain.a && b === eMain.b) continue;
      edges.push(this.makeEdge(a, b));
    }
    // 主立面顺时针下一条长边（朝东偏北 0.93,-0.36）就是实拍里的排烟管侧墙
    const side = edges.find((ed) => ed.nx * 0.93 + ed.nz * -0.36 > 0.8) || edges[0];
    if (side) {
      const L = side.len;
      const ductH = ROOF + 1.6 - 0.4;
      for (const [t, w] of [[0.235, 0.56], [0.275, 0.42]]) {
        this.eb(side, L * t, 0.34, w, ductH, 0.36, 0.4 + ductH / 2, this.steel);
        // 管节箍
        for (let j = 1; j <= 5; j++) {
          this.eb(side, L * t, 0.36, w + 0.05, 0.09, 0.4, 0.4 + (ductH * j) / 6, this.steelDark);
        }
        // 顶部弯头
        this.eb(side, L * t, 0.42, w + 0.04, 0.55, 0.62, ROOF + 1.5, this.steel);
      }
      // 白色落水管
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, ROOF + 0.6, 10), this.whiteFrame);
      const [px, pz] = side.at(0.33, 0.2);
      pipe.position.set(px, (ROOF + 0.6) / 2, pz);
      this.add(pipe);
      // 空调外机若干（2F/3F 窗下）
      const bays = Math.max(2, Math.round(L / 4.4));
      const pitch = L / bays;
      for (const [k, y] of [[1, 7.0], [4, 11.3], [6, 7.0], [2, 11.3]]) {
        if (k >= bays) continue;
        this.eb(side, pitch * (k + 0.12), 0.3, 0.82, 0.6, 0.36, y, this.ac);
      }
    }
  }

  // 白框窗：窗玻璃 + 白色四边框 + 中横梃（外开扇下沿留缝）
  win(edge, u, yc, w, h, off) {
    this.eb(edge, u, off, w, h, 0.07, yc, this.windowGlass);
    for (const s of [-1, 1]) {
      this.eb(edge, u + s * (w / 2 + 0.02), off + 0.04, 0.07, h + 0.14, 0.14, yc, this.whiteFrame);
    }
    for (const yy of [yc - h / 2 - 0.02, yc + h * 0.18, yc + h / 2 + 0.02]) {
      this.eb(edge, u, off + 0.04, w + 0.11, 0.075, 0.14, yy, this.whiteFrame);
    }
  }

  makeEdge(a, b) {
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    let nx = dz / len;
    let nz = -dx / len;
    const mx = (a[0] + b[0]) / 2;
    const mz = (a[1] + b[1]) / 2;
    if (nx * (mx - this.c[0]) + nz * (mz - this.c[1]) < 0) {
      nx = -nx;
      nz = -nz;
    }
    return {
      a, b, dx, dz, len, nx, nz,
      rot: Math.atan2(-dz, dx),
      at: (t, off = 0) => [a[0] + dx * t + nx * off, a[1] + dz * t + nz * off],
    };
  }

  buildRoof() {
    const c = this.c;
    const u = new THREE.Vector2(0.9322, -0.3616); // 长轴方向（A→B）
    const v = new THREE.Vector2(0.3616, 0.9322); // 短轴方向（指向东南）
    const axis = Math.atan2(-u.y, u.x);
    const y = ROOF + 0.2;

    // 两列长条天窗：每列 6 道，沿长轴错开半格
    for (const [side, shift] of [[-1, 0], [1, 4.1]]) {
      for (let i = 0; i < 6; i++) {
        const along = -20.5 + i * 8.2 + shift;
        const off = side * 6.6;
        const px = c[0] + u.x * along + v.x * off;
        const pz = c[1] + u.y * along + v.y * off;
        this.box(6.2, 0.3, 1.5, this.trim, px, y + 0.15, pz, axis);
        this.box(5.8, 0.18, 1.24, this.skyGlass, px, y + 0.37, pz, axis);
      }
    }

    // 东南侧靠女儿墙的通长天窗
    {
      const along = 6;
      const off = 13.4;
      const px = c[0] + u.x * along + v.x * off;
      const pz = c[1] + u.y * along + v.y * off;
      this.box(16.0, 0.3, 1.55, this.trim, px, y + 0.15, pz, axis);
      this.box(15.5, 0.18, 1.3, this.skyGlass, px, y + 0.37, pz, axis);
    }

    // 中部检修带上的屋面设备
    for (const [along, off, w, d] of [[-8, -0.2, 2.0, 1.6], [-2, 0.6, 1.6, 1.4], [4, -0.4, 1.8, 1.5], [10, 0.3, 1.5, 1.3]]) {
      const px = c[0] + u.x * along + v.x * off;
      const pz = c[1] + u.y * along + v.y * off;
      this.box(w, 1.1, d, this.trim, px, y + 0.55, pz, axis);
      this.box(w * 0.7, 0.14, d * 0.7, this.darkGlass, px, y + 1.15, pz, axis);
    }

    // 东端白色楼梯间
    {
      const along = 17.2;
      const off = -2.4;
      const px = c[0] + u.x * along + v.x * off;
      const pz = c[1] + u.y * along + v.y * off;
      this.box(6.4, 2.9, 3.6, this.wallLight, px, y + 1.45, pz, axis);
      this.box(6.8, 0.25, 4.0, this.trim, px, y + 2.95, pz, axis);
      this.box(0.9, 2.1, 0.18, this.windowGlass, px + u.x * 0.001 + v.x * 1.8, y + 1.05, pz + u.y * 0.001 + v.y * 1.8, axis);
    }
  }

  // 按朝向挑选外墙边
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
      const edge = this.makeEdge(a, b);
      const dot = edge.nx * dirX + edge.nz * dirZ;
      if (dot > bestDot) {
        bestDot = dot;
        best = edge;
      }
    }
    return best;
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