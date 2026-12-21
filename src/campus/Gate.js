import * as THREE from 'three';
import nameTextureUrl from './assets/gate-name.png';
import { heightAt, drapeGeometry, isTerrainEnabled } from './Terrain.js';

// ── 北门实测尺寸 ────────────────────────────────────────────────────────────
// 量测方法：gate-02.jpg（5184×3456）门楣上 20 个等距灯箱当"尺子"做射影标定
// （拟合最大残差 11.7px），以卫星图实测门楣宽 33m 锚定绝对尺度；竖向比例取自
// 近正面照（灯箱间距 46.4px、梁正面高 136px）。1 灯箱间距 = 1.036m。
// 坐标约定：门中心为原点，+X 东，-Z 北（门前广场一侧），Y 上，1 单位 = 1m。
const G = {
  opening: 20.4, //    门洞净宽（19.73 间距）
  pierW: 2.65, //      门柱正面宽（2.56 间距）
  cantilever: 3.65, // 门楣两端挑出（3.50 间距）
  beamH: 3.07, //      门楣正面高（2.93 间距）
  depth: 3.2, //       门楣 / 门柱进深
  top: 10.1, //        门楣顶标高（正面照：梁底高出勒脚顶 5.74m + 梁高 3.07m + 勒脚 1.2m）
  plinthH: 1.2, //     柱脚勒脚高
  grooveTop: 0.77, //  柱面凹槽顶端高出梁底
  grooves: [
    // 距柱外缘
    { off: 0.95, w: 0.3 },
    { off: 1.84, w: 0.18 },
  ],
  lamp: { w: 0.46, h: 0.7, d: 0.26, gap: 1.036, count: 20, inset: 0.63, bottom: 0.08 },
  // 校名贴图：自实景照片抠字并按实测比例拉正（2048×259px，16.18m × 2.05m）
  name: { w: 16.184, h: 2.049, cx: -0.1, cy: 1.926 },
  downlight: { r: 0.2, gap: 2.07, count: 16 },
};

const BEAM_BOTTOM = G.top - G.beamH;
const BEAM_LEN = G.opening + G.pierW * 2 + G.cantilever * 2; // 33.0m
const HALF_DEPTH = G.depth / 2;
const PIER_OUTER = G.opening / 2 + G.pierW;

export class Gate {
  constructor(scene, { x = 42, z = -482 } = {}) {
    this.group = new THREE.Group();
    // 门体保持水平：整体抬到门区（门楣两端 ±17m）地面最高点，低的一侧由 1.2m 勒脚吸收
    const base = isTerrainEnabled()
      ? Math.max(heightAt(x - 17, z - 2), heightAt(x + 17, z - 2), heightAt(x - 17, z + 2), heightAt(x + 17, z + 2))
      : 0;
    this.group.position.set(x, base, z);
    scene.add(this.group);

    this.stoneTexture = makeStoneTexture();
    this.metal = new THREE.MeshStandardMaterial({ color: 0x3d4347, roughness: 0.55, metalness: 0.3 });
    this.grooveMat = new THREE.MeshStandardMaterial({ color: 0x756058, roughness: 0.95 });
    this.lampMat = new THREE.MeshStandardMaterial({ color: 0x6b7a8c, roughness: 0.35, metalness: 0.25 });
    this.plinthMat = new THREE.MeshStandardMaterial({ color: 0x938c86, roughness: 0.9 });
    this.glassMat = new THREE.MeshStandardMaterial({ color: 0x5d7180, roughness: 0.25, metalness: 0.2 });
    this.paving = new THREE.MeshStandardMaterial({ color: 0xbdbab0, roughness: 1 });
    this.pavingDark = new THREE.MeshStandardMaterial({ color: 0x8f8c85, roughness: 1 });
    this.hedge = new THREE.MeshStandardMaterial({ color: 0x6b7a2e, roughness: 1 });
    this.lawn = new THREE.MeshStandardMaterial({ color: 0x6a8a3c, roughness: 1 });
    this.whiteStone = new THREE.MeshStandardMaterial({ color: 0xdcd9d2, roughness: 0.85 });

    this.loadNameTexture();

    this.buildPlaza();
    this.buildPortal();
    this.buildWings();
    this.buildInnerGate();
    this.buildStone();
    this.buildLions();
    this.buildPalms();
  }

  // 石材：贴图一块 = 2.0m × 1.22m（两层 0.61m 横向长条 + 错缝竖缝）
  stoneMaterial(width, height) {
    const texture = this.stoneTexture.clone();
    texture.needsUpdate = true;
    texture.repeat.set(width / 2.0, height / 1.22);
    return new THREE.MeshStandardMaterial({ map: texture, roughness: 0.85, metalness: 0 });
  }

  addBox(width, height, depth, material, x, y, z, { cast = true, receive = true } = {}) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
    mesh.position.set(x, y, z);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    this.group.add(mesh);
    return mesh;
  }

  // 校名贴图（实景抠字）异步加载；加载完成后合成景观石刻字
  loadNameTexture() {
    const loader = new THREE.TextureLoader();
    this.nameTexture = loader.load(nameTextureUrl, (texture) => {
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 8;
      this.buildStoneText(texture.image);
      this.onReady?.();
    });
    this.nameTexture.colorSpace = THREE.SRGBColorSpace;
    this.nameTexture.anisotropy = 8;
  }

  // ── 门体：门柱 + 门楣 + 灯箱 + 筒灯 + 校名 ────────────────────────────────
  buildPortal() {
    // 门柱
    for (const side of [-1, 1]) {
      const cx = side * (G.opening / 2 + G.pierW / 2);
      this.addBox(G.pierW, BEAM_BOTTOM, G.depth, this.stoneMaterial(G.pierW, BEAM_BOTTOM), cx, BEAM_BOTTOM / 2, 0);

      // 柱脚勒脚（深色石材，略外凸）
      this.addBox(G.pierW + 0.14, G.plinthH, G.depth + 0.14, this.plinthMat, cx, G.plinthH / 2, 0);

      // 柱面竖向凹槽：自勒脚顶一直延伸到梁面内，正反两面都有
      const grooveH = BEAM_BOTTOM + G.grooveTop - G.plinthH;
      for (const groove of G.grooves) {
        const gx = side * (PIER_OUTER - groove.off);
        for (const face of [-1, 1]) {
          this.addBox(groove.w, grooveH, 0.06, this.grooveMat, gx, G.plinthH + grooveH / 2, face * (HALF_DEPTH + 0.01), {
            cast: false,
          });
        }
      }
    }

    // 门楣
    this.addBox(BEAM_LEN, G.beamH, G.depth, this.stoneMaterial(BEAM_LEN, G.beamH), 0, BEAM_BOTTOM + G.beamH / 2, 0);

    // 门楣压顶
    this.addBox(
      BEAM_LEN + 0.5,
      0.28,
      G.depth + 0.5,
      new THREE.MeshStandardMaterial({ color: 0xd9b3a4, roughness: 0.85 }),
      0,
      G.top + 0.14,
      0
    );

    // 门楣正面下沿一排深色灯箱（20 个，间距 1.036m，自门洞左缘内 0.63m 起）
    // 照片里"左"= 观察者左侧 = 世界 +X，故灯箱自 +X 向 -X 排布
    const lampGeometry = new THREE.BoxGeometry(G.lamp.w, G.lamp.h, G.lamp.d);
    for (let i = 0; i < G.lamp.count; i++) {
      const lx = G.opening / 2 - G.lamp.inset - i * G.lamp.gap;
      const lamp = new THREE.Mesh(lampGeometry, this.lampMat);
      lamp.position.set(lx, BEAM_BOTTOM + G.lamp.bottom + G.lamp.h / 2, -(HALF_DEPTH + G.lamp.d / 2));
      lamp.castShadow = true;
      this.group.add(lamp);
    }

    // 梁底嵌入式筒灯
    const downGeometry = new THREE.CylinderGeometry(G.downlight.r, G.downlight.r, 0.06, 20);
    const downMat = new THREE.MeshBasicMaterial({ color: 0xfff6e0, toneMapped: false });
    const span = (G.downlight.count - 1) * G.downlight.gap;
    for (let i = 0; i < G.downlight.count; i++) {
      const light = new THREE.Mesh(downGeometry, downMat);
      light.position.set(-span / 2 + i * G.downlight.gap, BEAM_BOTTOM - 0.02, 0);
      this.group.add(light);
    }

    // 校名：实景抠字贴图，正反两面
    const nameMaterial = new THREE.MeshBasicMaterial({
      map: this.nameTexture,
      transparent: true,
      toneMapped: false,
      depthWrite: false,
    });
    const depthMaterial = new THREE.MeshBasicMaterial({
      map: this.nameTexture,
      transparent: true,
      toneMapped: false,
      depthWrite: false,
      color: 0x5a1512,
    });
    for (const side of [-1, 1]) {
      // 立体字的侧面：用一层暗红贴图向内错位 0.07m 模拟
      const shadow = new THREE.Mesh(new THREE.PlaneGeometry(G.name.w, G.name.h), depthMaterial);
      shadow.position.set(G.name.cx + side * 0.05, BEAM_BOTTOM + G.name.cy - 0.05, side * (HALF_DEPTH + 0.015));
      if (side < 0) shadow.rotation.y = Math.PI;
      this.group.add(shadow);

      const plane = new THREE.Mesh(new THREE.PlaneGeometry(G.name.w, G.name.h), nameMaterial);
      plane.position.set(G.name.cx, BEAM_BOTTOM + G.name.cy, side * (HALF_DEPTH + 0.03));
      if (side < 0) plane.rotation.y = Math.PI;
      this.group.add(plane);
    }
  }

  // ── 侧翼：石材过渡墙 + 玻璃门卫室 + 深色大挑檐雨棚 + 矮墙栏杆 ─────────────
  buildWings() {
    const wallW = 0.75;
    const houseW = 4.2;
    const houseD = 3.6;
    const houseH = 4.8;
    const houseZ = 0.6; // 门卫室中心相对门轴线（略靠门内）
    const canopyW = 5.6;
    const canopyD = 5.8;
    const canopyT = 0.5;

    for (const side of [-1, 1]) {
      // 柱外侧石材过渡墙
      const wallX = side * (PIER_OUTER + wallW / 2);
      this.addBox(wallW, houseH, G.depth, this.stoneMaterial(wallW, houseH), wallX, houseH / 2, 0);

      // 门卫室：石材勒脚 + 玻璃幕墙 + 深色窗框
      const houseX = side * (PIER_OUTER + wallW + houseW / 2);
      this.addBox(houseW, 0.9, houseD, this.plinthMat, houseX, 0.45, houseZ);
      this.addBox(houseW - 0.1, houseH - 0.9, houseD - 0.1, this.glassMat, houseX, 0.9 + (houseH - 0.9) / 2, houseZ);

      // 竖向窗框（正面 4 根 + 外侧面 2 根）
      for (let i = 0; i <= 4; i++) {
        const fx = houseX - houseW / 2 + (houseW * i) / 4;
        this.addBox(0.09, houseH - 0.9, 0.09, this.metal, fx, 0.9 + (houseH - 0.9) / 2, houseZ - houseD / 2 - 0.02, {
          cast: false,
        });
      }
      const outerX = houseX + side * (houseW / 2 + 0.02);
      for (const fz of [-0.9, 0.9]) {
        this.addBox(0.09, houseH - 0.9, 0.09, this.metal, outerX, 0.9 + (houseH - 0.9) / 2, houseZ + fz, { cast: false });
      }
      // 门卫室门（朝门洞一侧的深色门扇）
      this.addBox(0.06, 2.2, 1.0, this.metal, houseX - side * (houseW / 2 - 0.03), 1.1, houseZ - 0.6, { cast: false });

      // 深色大挑檐雨棚：自柱外缘挑出，正面外挑 1.4m
      const canopyX = side * (PIER_OUTER + canopyW / 2);
      this.addBox(canopyW, canopyT, canopyD, this.metal, canopyX, houseH + canopyT / 2, houseZ - 0.5);

      // 门卫室外端起由整圈围墙接续（PerimeterWall，墙线起点 = 门卫室外端）
    }
  }

  // ── 广场铺装：浅色石材 + 深灰分格带（轮廓取自卫星图实测）──────────────────
  buildPlaza() {
    // 校园地面在 y=0.15、道路在 y=0.22，铺装取两者之间
    // 门前广场是梯形：北缘 142m（局部 z=-39.2），向南收到门体处 100m
    this.addPaving([
      [-74.8, -39.2],
      [67.2, -39.2],
      [48.4, 0],
      [-51.6, 0],
    ]);

    // 门内广场：局部 x -51~45.5（96.5m），南接道路 #2 北缘（局部 z=34.5，铺装再压进路缘 0.5m 防露缝）
    this.addPaving([
      [-51, 0],
      [45.5, 0],
      [45.5, 35],
      [-51, 35],
    ]);

    // 门前广场北缘接濂溪大道南缘（铺装顺接）：道路中心线过 (-35.7,-533.0)→(60.9,-537.7)，半宽 7m
    this.addPaving([
      [-74.8, -44.1],
      [67.2, -51.05],
      [67.2, -39.2],
      [-74.8, -39.2],
    ]);
    this.addDarkPaving([
      [-74.8, -44.1],
      [67.2, -51.05],
      [67.2, -50.7],
      [-74.8, -43.75],
    ]);

    // 深灰分格带：纵向、横向各每 5m 一道（正面实景照：带距 ≈ 景观石长 / 2.7），
    // 中央轴线那一道明显更宽（0.65m），按广场轮廓裁剪
    const H = 0.175; // 带宽 0.35m 的一半
    const HC = 0.325; // 中央轴线带宽 0.65m 的一半
    const xw = (z) => -51.6 + 0.5918 * z; // 门前广场西缘（z 越北越偏西）
    const xe = (z) => 48.4 - 0.4786 * z; // 门前广场东缘（z 越北越偏东）
    const zRoad = (x) => -44.1 - 0.04894 * (x + 74.8); // 门前广场北缘（濂溪大道南缘）
    for (let x = -70; x <= 65; x += 5) {
      const h = x === 0 ? HC : H;
      let z1 = 0;
      if (x < -51.6) z1 = Math.min(z1, (x + 51.6) / 0.5918);
      if (x > 48.4) z1 = Math.min(z1, (48.4 - x) / 0.4786);
      if (z1 > -39.2) this.addStrip(x - h, -39.2, x + h, z1);
      this.addStrip(x - h, zRoad(x) + 0.02, x + h, -39.2); // 向北接到道路
    }
    for (const z of [-5, -10, -15, -20, -25, -30, -35]) this.addStrip(xw(z), z - H, xe(z), z + H);
    this.addStrip(-74.8, -40 - H, 67.2, -40 + H);
    for (let x = -50; x <= 45; x += 5) {
      const h = x === 0 ? HC : H;
      this.addStrip(x - h, 0, x + h, 35);
    }
    for (const z of [5, 10, 15, 20, 25, 30]) this.addStrip(-51, z - H, 45.5, z + H);

    // 绿化带：卫星实测 25×8m 草坪（中心 (42.5,-505.5) → 局部 (-0.5,-23.5)），
    // 草坪中间是修剪绿篱（正面照：绿篱长 ≈ 景观石长 × 1.47 ≈ 20m），景观石坐落其中
    this.addBox(25, 0.06, 8, this.lawn, -0.5, 0.21, -23.5, { cast: false });
    this.addBox(20, 0.9, 2.5, this.hedge, -0.5, 0.45, -24.25);
    for (const object of this.group.children.slice(-2)) {
      drapeGeometry(object.geometry, object, this.group.position.y);
    }
  }

  // 门区局部坐标 (x,z) 处相对门体基准的地面高差
  groundAt(x, z) {
    if (!isTerrainEnabled()) return 0;
    return heightAt(this.group.position.x + x, this.group.position.z + z) - this.group.position.y;
  }

  // 铺装面：按局部 (x,z) 轮廓生成水平面
  addPaving(points) {
    const shape = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)));
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), this.paving);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.18;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    drapeGeometry(mesh.geometry, mesh, this.group.position.y);
  }

  // 分格带：轴对齐矩形，x0<x1、z0<z1
  addStrip(x0, z0, x1, z1) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), this.pavingDark);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set((x0 + x1) / 2, 0.2, (z0 + z1) / 2);
    mesh.receiveShadow = true;
    this.group.add(mesh);
    drapeGeometry(mesh.geometry, mesh, this.group.position.y);
  }

  // 深灰收边带：任意四边形轮廓
  addDarkPaving(points) {
    const shape = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)));
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), this.pavingDark);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.2;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    drapeGeometry(mesh.geometry, mesh, this.group.position.y);
  }

  // ── 门内红色伸缩门（两侧各一段，中间留车行道）────────────────────────────
  buildInnerGate() {
    const barTexture = makeBarTexture();
    const gateMaterial = new THREE.MeshStandardMaterial({
      map: barTexture,
      transparent: true,
      alphaTest: 0.4,
      side: THREE.DoubleSide,
      roughness: 0.55,
      metalness: 0.3,
    });
    for (const side of [-1, 1]) {
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(7.4, 1.5), gateMaterial);
      panel.position.set(side * 6.7, 0.85, 2.6);
      this.group.add(panel);
    }
  }

  // ── 景观石：长条天然花岗岩（顶面近乎水平、左端略外撇）+ 校徽 + 繁体校名 ──
  // 实测（正面照，按分格带 8m 定标尺）：石长约 13.6m、露出绿篱约 1.8m、石顶约 2.7m
  buildStone() {
    const stone = new THREE.Group();
    stone.position.set(-0.5, this.groundAt(-0.5, -24.15), -24.15); // 石面（朝北）位于此，与绿化带同轴
    this.group.add(stone);
    this.stone = stone;

    const shape = new THREE.Shape();
    shape.moveTo(-6.85, 0);
    shape.lineTo(-6.59, 2.69);
    shape.quadraticCurveTo(-6.43, 2.79, -5.86, 2.73);
    shape.lineTo(-2.62, 2.7);
    shape.lineTo(0.84, 2.66);
    shape.lineTo(3.77, 2.62);
    shape.lineTo(6.28, 2.57);
    shape.quadraticCurveTo(6.72, 2.54, 6.75, 2.03);
    shape.lineTo(6.75, 0);
    shape.closePath();

    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth: 1.3,
      bevelEnabled: true,
      bevelSize: 0.08,
      bevelThickness: 0.08,
      bevelSegments: 2,
    });
    const rock = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map: makeGraniteTexture(), roughness: 1 }));
    rock.castShadow = true;
    rock.receiveShadow = true;
    stone.add(rock);
  }

  // 景观石刻字：校徽 + 校名（复用实景抠字贴图）
  // 画布 200px/m，覆盖石面 x -6.4~5.6、y 0.95~2.45；刻字自石顶下 0.4m 排到绿篱上沿
  buildStoneText(nameImage) {
    const ppm = 200;
    const x0 = -6.4;
    const yTop = 2.45;
    const planeW = 12;
    const planeH = 1.5;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(planeW * ppm);
    canvas.height = Math.round(planeH * ppm);
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const X = (x) => (x - x0) * ppm; // 石面坐标 → 画布像素
    const Y = (y) => (yTop - y) * ppm;

    // 校徽：蓝圈 + 白色内盘 + 蓝色帆形（实测圆心 (-5.75, 1.79)、半径 0.52m）
    const ex = X(-5.75);
    const ey = Y(1.79);
    const er = 0.52 * ppm;
    ctx.fillStyle = '#1f4f9c';
    ctx.beginPath();
    ctx.arc(ex, ey, er, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f2f2ee';
    ctx.beginPath();
    ctx.arc(ex, ey, er * 0.82, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1f4f9c';
    ctx.beginPath();
    ctx.moveTo(ex - er * 0.46, ey + er * 0.4);
    ctx.quadraticCurveTo(ex - er * 0.07, ey - er * 0.62, ex + er * 0.52, ey - er * 0.3);
    ctx.quadraticCurveTo(ex + er * 0.05, ey - er * 0.09, ex + er * 0.36, ey + er * 0.4);
    ctx.closePath();
    ctx.fill();

    // 校名：实测字框 x -4.6~5.2（9.8m）、高 1.2m（y 2.3~1.1），按框等比铺满
    const boxX0 = X(-4.6);
    const boxX1 = X(5.2);
    const boxY0 = Y(2.3);
    const boxY1 = Y(1.1);
    const boxW = boxX1 - boxX0;
    const boxH = boxY1 - boxY0;
    ctx.drawImage(nameImage, boxX0, boxY0, boxW, boxH);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    const text = new THREE.Mesh(
      new THREE.PlaneGeometry(planeW, planeH),
      new THREE.MeshBasicMaterial({ map: texture, transparent: true, toneMapped: false, depthWrite: false })
    );
    text.position.set(x0 + planeW / 2, yTop - planeH / 2, -0.1);
    text.rotation.y = Math.PI;
    this.stone.add(text);
  }

  // ── 柱脚白色石狮（门柱正前方各一尊）──────────────────────────────────────
  buildLions() {
    for (const side of [-1, 1]) {
      const lion = makeLion(this.whiteStone);
      const lx = side * (G.opening / 2 + G.pierW / 2);
      const lz = -(HALF_DEPTH + 1.5);
      lion.position.set(lx, 0.1 + this.groundAt(lx, lz), lz);
      this.group.add(lion);
    }
  }

  // ── 绿化带两端苏铁（实景：位于绿篱左右端，与绿篱同深）────────────────────
  buildPalms() {
    for (const side of [-1, 1]) {
      const palm = makeSago();
      const px = -0.5 + side * 10.6;
      palm.position.set(px, 0.1 + this.groundAt(px, -24.6), -24.6);
      this.group.add(palm);
    }
  }
}

// 石材底色 + 细密横向长条错缝（贴图一块 = 2.0m × 1.22m，两层各 0.61m）
function makeStoneTexture() {
  const ppm = 128;
  const width = 2.0 * ppm;
  const height = 1.22 * ppm;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#c6a096';
  ctx.fillRect(0, 0, width, height);

  // 花岗岩细纹
  for (let i = 0; i < 2600; i++) {
    const shade = Math.random() > 0.5 ? 255 : 0;
    ctx.fillStyle = `rgba(${shade},${shade},${shade},${Math.random() * 0.055})`;
    ctx.fillRect(Math.random() * width, Math.random() * height, 1.5, 1.5);
  }

  // 横向分缝（每层 0.61m）+ 竖向错缝（每块 1.0m，上下层错开 0.5m）
  ctx.strokeStyle = 'rgba(60, 35, 28, 0.24)';
  ctx.lineWidth = 2;
  const course = height / 2;
  for (const y of [1, course, height - 1]) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
  for (const [y0, y1, xs] of [
    [0, course, [1, width / 2]],
    [course, height, [width / 4, (width * 3) / 4]],
  ]) {
    for (const x of xs) {
      ctx.beginPath();
      ctx.moveTo(x, y0);
      ctx.lineTo(x, y1);
      ctx.stroke();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

// 景观石：粗糙花岗岩（灰底 + 黑白麻点 + 竖向凿痕），贴图一块约 2.5m
function makeGraniteTexture() {
  const width = 512;
  const height = 128;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#9d9b96';
  ctx.fillRect(0, 0, width, height);

  for (let i = 0; i < 9000; i++) {
    const shade = Math.random() > 0.45 ? 255 : 0;
    ctx.fillStyle = `rgba(${shade},${shade},${shade},${Math.random() * 0.16})`;
    const size = 1 + Math.random() * 3;
    ctx.fillRect(Math.random() * width, Math.random() * height, size, size);
  }
  for (let i = 0; i < 180; i++) {
    ctx.fillStyle = `rgba(0,0,0,${Math.random() * 0.03})`;
    ctx.fillRect(Math.random() * width, 0, 1 + Math.random() * 2, height);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(0.4, 0.4);
  return texture;
}

// 红色伸缩门：透明底，红色竖杆 + 上下横梁
function makeBarTexture() {
  const width = 256;
  const height = 64;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#b02a22';
  ctx.fillRect(0, 4, width, 6);
  ctx.fillRect(0, height - 10, width, 6);
  for (let x = 4; x < width; x += 16) {
    ctx.fillRect(x, 4, 4, height - 8);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

// 石狮：须弥座 + 蹲坐狮身 + 头部（简化造型）
function makeLion(material) {
  const group = new THREE.Group();
  const add = (geometry, x, y, z) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  add(new THREE.BoxGeometry(1.15, 0.28, 1.7), 0, 0.14, 0); // 底座
  add(new THREE.BoxGeometry(0.95, 0.42, 1.45), 0, 0.49, 0); // 须弥座
  add(new THREE.BoxGeometry(0.78, 0.95, 1.15), 0, 1.17, 0.08); // 狮身
  add(new THREE.SphereGeometry(0.42, 16, 12), 0, 1.82, -0.28); // 狮头
  add(new THREE.BoxGeometry(0.5, 0.3, 0.3), 0, 1.5, -0.45); // 前胸
  add(new THREE.SphereGeometry(0.16, 10, 8), -0.24, 2.16, -0.2); // 耳
  add(new THREE.SphereGeometry(0.16, 10, 8), 0.24, 2.16, -0.2);
  return group;
}

// 苏铁：短干 + 一圈放射状叶片
function makeSago() {
  const group = new THREE.Group();
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.26, 0.3, 0.55, 10),
    new THREE.MeshStandardMaterial({ color: 0x5c4a36, roughness: 1 })
  );
  trunk.position.y = 0.275;
  trunk.castShadow = true;
  group.add(trunk);

  const leafMat = new THREE.MeshStandardMaterial({ color: 0x3f6b33, roughness: 0.9, side: THREE.DoubleSide });
  const frondGeometry = new THREE.ConeGeometry(0.16, 1.7, 4, 1, true);
  frondGeometry.translate(0, 0.85, 0);
  frondGeometry.scale(1, 1, 0.25);
  for (let ring = 0; ring < 2; ring++) {
    const count = ring === 0 ? 9 : 7;
    const tilt = ring === 0 ? 1.15 : 0.62;
    for (let i = 0; i < count; i++) {
      const frond = new THREE.Mesh(frondGeometry, leafMat);
      frond.position.y = 0.5;
      frond.rotation.order = 'YXZ';
      frond.rotation.y = (i / count) * Math.PI * 2 + ring * 0.35;
      frond.rotation.x = tilt;
      frond.castShadow = true;
      group.add(frond);
    }
  }
  return group;
}
