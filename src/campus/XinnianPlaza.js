import * as THREE from 'three';
import emblemUrl from '../assets/jjvu-emblem.png';
import { getTreeLibrary } from './TreeLibrary.js';

// 理想信念教育基地（C02）实景补建：按 2026-12 实拍照片
// 1) 矫正 GLB 材质：铁锈红陶板（压暗、去橙）、暖白门廊、灰屋面；并在屋面上加一块干净平屋面盖板，
//    遮掉 GLB 里多余的光伏阵列/蓝色设备箱（照片中屋面为素平屋面）。
// 2) 门前广场补建：花岗岩花池矮墙 + 深红褐波浪顶景墙（金色“理想信念教育基地”大字 + 校徽圆盘）
//    + 造型罗汉松、红枫、灌木球、橙红花境、题字景石、庭院灯、花岗岩球形挡车石。
// 全部挂在 C02 GLB 根节点下，沿用其局部坐标：+x 面向建筑时的右手侧，+z 朝建筑前方广场，y 向上。

// 透明底叶簇贴图：给红枫、橙红花境用的专用图集（现有 Foliage 图集是绿色系，直接乘色会发黑）
function makeClusterTexture(palette, rx, ry, count, seed) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  let s = seed >>> 0;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < count; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 18 + Math.pow(rnd(), 0.62) * 92;
    const x = 128 + Math.cos(a) * r, y = 128 + Math.sin(a) * r * 0.94;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rnd() * Math.PI);
    ctx.fillStyle = palette[Math.floor(rnd() * palette.length)];
    ctx.globalAlpha = 0.82 + rnd() * 0.18;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx * (0.7 + rnd() * 0.55), ry * (0.7 + rnd() * 0.55), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function tuneXinnianModel(root) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      if (!m) continue;
      if (m.name === 'terracotta-cladding') {
        m.color.setHex(0x8a4136);
        m.roughness = 0.9;
        m.metalness = 0.02;
        m.envMapIntensity = 0.6;
        m.needsUpdate = true;
      } else if (m.name === 'porcelain-portal') {
        m.color.setHex(0xeeeae1);
        m.roughness = 0.74;
        m.needsUpdate = true;
      } else if (m.name === 'gray-roof') {
        m.color.setHex(0xbab7ae);
        m.roughness = 0.95;
        m.needsUpdate = true;
      }
    }
  });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xc0bdb4, roughness: 0.95, metalness: 0 });
  const roof = new THREE.Mesh(new THREE.PlaneGeometry(82.6, 42.4), roofMat);
  roof.rotation.x = -Math.PI / 2;
  roof.position.set(0, 20.37, 20.2);
  roof.receiveShadow = true;
  roof.name = 'C02-clean-roof';
  root.add(roof);
}

export function addXinnianPlaza(root) {
  const group = new THREE.Group();
  group.name = 'C02-plaza';
  root.add(group);

  const std = (color, roughness = 0.9, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, ...extra });
  const mats = {
    granite: std(0xc9c6bd, 0.9),
    graniteDark: std(0xa9a69d, 0.92),
    soil: std(0x5c4938, 1),
    wallRed: std(0x6f2a25, 0.82),
    rock: std(0x8d877b, 0.95, { flatShading: true }),
    trunk: std(0x5a4533, 0.95),
    cloud: std(0x2e5a37, 0.92),
    dark: std(0x26282a, 0.6, { metalness: 0.3 }),
    lamp: new THREE.MeshBasicMaterial({ color: 0xf3efe2 }),
  };

  const box = (w, h, d, mat, x, y, z, ry = 0, cast = true) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.rotation.y = ry;
    m.castShadow = cast;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };

  // ── 花池：浅灰花岗岩矮墙（外沿 19.6 × 8.0m，位于建筑正门前方 11–18m 处）+ 种植土 ──
  const X0 = -9.8, X1 = 9.8, ZB = 53.2, ZF = 61.2, WALL_H = 0.55, Y0 = -0.2;
  const wh = WALL_H - Y0;
  box(0.42, wh, ZF - ZB, mats.granite, X0, Y0 + wh / 2, (ZB + ZF) / 2);          // 西端墙
  box(0.42, wh, ZF - ZB, mats.granite, X1, Y0 + wh / 2, (ZB + ZF) / 2);          // 东端墙
  box(X1 - X0 + 0.42, wh, 0.42, mats.granite, 0, Y0 + wh / 2, ZB);                // 后沿墙
  box(X1 - X0 + 0.42, wh, 0.36, mats.granite, 0, Y0 + wh / 2, ZF);                // 前沿墙（压条）
  box(X1 - X0 - 0.44, 0.06, 0.5, mats.graniteDark, 0, WALL_H + 0.03, ZB, 0, false); // 后沿压顶
  const soil = new THREE.Mesh(new THREE.PlaneGeometry(X1 - X0 - 0.42, ZF - ZB - 0.42), mats.soil);
  soil.rotation.x = -Math.PI / 2;
  soil.position.set(0, WALL_H - 0.04, (ZB + ZF) / 2);
  soil.receiveShadow = true;
  group.add(soil);
  const soilY = WALL_H - 0.04;

  // ── 景墙：花岗岩基座 + 深红褐波浪顶墙身 ──
  const WX = 9.9, Z_WALL = 61.45;
  box(WX * 2 + 0.5, 0.78, 0.82, mats.granite, 0, -0.2 + 0.39, Z_WALL + 0.28);      // 基座（顶 0.58）
  const baseTop = 0.58;
  const topProfile = [
    [9.9, 1.54], [7.2, 1.92], [4.0, 2.05], [0.6, 1.82], [-3.2, 1.62], [-6.4, 1.76], [-9.9, 1.62],
  ];
  {
    const shape = new THREE.Shape();
    shape.moveTo(-WX, 0);
    shape.lineTo(WX, 0);
    for (const [x, y] of topProfile) shape.lineTo(x, y);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.5, bevelEnabled: false, curveSegments: 1 });
    const wall = new THREE.Mesh(geo, mats.wallRed);
    wall.position.set(0, baseTop, Z_WALL);
    wall.castShadow = true;
    wall.receiveShadow = true;
    wall.name = 'C02-plaza-signwall';
    group.add(wall);
  }
  const wallFrontZ = Z_WALL + 0.5;

  // 金色立体字“理想信念教育基地”
  const textCanvas = document.createElement('canvas');
  textCanvas.width = 1400;
  textCanvas.height = 150;
  {
    const ctx = textCanvas.getContext('2d');
    ctx.clearRect(0, 0, 1400, 150);
    const txt = '理想信念教育基地';
    const step = 132, startX = 92, cy = 80;
    ctx.font = 'bold 128px "STKaiti", "KaiTi", "楷体", "Microsoft YaHei", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const grad = ctx.createLinearGradient(0, 14, 0, 138);
    grad.addColorStop(0, '#f8e4a4');
    grad.addColorStop(0.45, '#dcb35a');
    grad.addColorStop(1, '#a3762c');
    [...txt].forEach((ch, i) => {
      const cx = startX + i * step;
      ctx.fillStyle = 'rgba(40,14,8,0.55)';
      ctx.fillText(ch, cx + 4, cy + 5);
      ctx.fillStyle = grad;
      ctx.fillText(ch, cx, cy);
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(110,78,26,0.85)';
      ctx.strokeText(ch, cx, cy);
    });
  }
  {
    const tex = new THREE.CanvasTexture(textCanvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(11.8, 1.26), mat);
    plane.position.set(1.55, baseTop + 1.36, wallFrontZ + 0.025);
    plane.name = 'C02-plaza-signwall-text';
    group.add(plane);
  }

  // 校徽圆盘（左侧）
  {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d');
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(1.04, 1.04), mat);
    plane.position.set(-7.55, baseTop + 1.34, wallFrontZ + 0.03);
    plane.name = 'C02-plaza-emblem';
    group.add(plane);
    const img = new Image();
    img.onload = () => {
      ctx.clearRect(0, 0, 256, 256);
      ctx.save();
      ctx.beginPath(); ctx.arc(128, 128, 124, 0, Math.PI * 2); ctx.clip();
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 256, 256);
      ctx.drawImage(img, 6, 6, 244, 244);
      ctx.restore();
      ctx.strokeStyle = '#e9e6dc'; ctx.lineWidth = 7;
      ctx.beginPath(); ctx.arc(128, 128, 122, 0, Math.PI * 2); ctx.stroke();
      tex.needsUpdate = true;
    };
    img.src = emblemUrl;
  }

  // ── 造型罗汉松（左侧偏中，5 层云片）──
  {
    const px = -1.3, pz = 57.5;
    const pts = [[0, 0, 0], [0.18, 1.25, 0.06], [-0.12, 2.35, -0.04], [0.12, 3.4, 0.02], [0.2, 4.35, 0]];
    const limb = (a, b, r1, r2) => {
      const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
      const len = va.distanceTo(vb);
      const geo = new THREE.CylinderGeometry(r2, r1, len, 7);
      const m = new THREE.Mesh(geo, mats.trunk);
      m.position.copy(va).add(vb).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
      m.castShadow = true; m.receiveShadow = true;
      group.add(m);
    };
    for (let i = 0; i < pts.length - 1; i++) {
      const r1 = 0.13 - i * 0.024, r2 = 0.13 - (i + 1) * 0.024;
      limb([px + pts[i][0], soilY + pts[i][1], pz + pts[i][2]], [px + pts[i + 1][0], soilY + pts[i + 1][1], pz + pts[i + 1][2]], r1, r2);
    }
    const pads = [
      [0.2, 4.32, 0.0, 1.05, 0.40, 0.95],
      [0.72, 3.62, 0.25, 1.0, 0.38, 0.9], [0.05, 3.68, -0.5, 0.66, 0.32, 0.6],
      [-0.6, 3.05, 0.08, 1.08, 0.40, 1.0],
      [0.58, 2.42, -0.12, 1.05, 0.40, 0.92],
      [-0.5, 1.82, 0.28, 0.98, 0.38, 0.9],
      [0.18, 1.3, 0.02, 0.62, 0.32, 0.58],
    ];
    const lobe = new THREE.IcosahedronGeometry(1, 1);
    pads.forEach(([dx, y, dz, rx, ry, rz], i) => {
      const m = new THREE.Mesh(lobe, mats.cloud);
      m.position.set(px + dx, soilY + y, pz + dz);
      m.scale.set(rx, ry, rz);
      m.rotation.y = i * 1.3;
      m.castShadow = true; m.receiveShadow = true;
      group.add(m);
      // 每层再压一小块，让云片边缘不规则
      const m2 = new THREE.Mesh(lobe, mats.cloud);
      m2.position.set(px + dx + 0.45 * (i % 2 ? 1 : -1), soilY + y + 0.14, pz + dz + 0.2);
      m2.scale.set(rx * 0.55, ry * 0.75, rz * 0.55);
      m2.rotation.y = i * 0.7;
      m2.castShadow = true; m2.receiveShadow = true;
      group.add(m2);
    });
  }

  // ── 红枫（右侧，细枝红叶簇）──
  {
    const lib = getTreeLibrary();
    const redLeaf = new THREE.MeshStandardMaterial({
      map: makeClusterTexture(['#cf4a27', '#e0652d', '#b93a20', '#ef8a3c', '#c7421c'], 18, 8, 150, 11),
      alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.9, metalness: 0,
    });
    const woodMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, side: THREE.DoubleSide, color: 0x9a7d63 });
    const wood = new THREE.Mesh(lib.lite.camphor.wood, woodMat);
    const leaves = new THREE.Mesh(lib.lite.camphor.leaves, redLeaf);
    const k = 0.44;
    wood.position.set(3.5, soilY, 58.5); wood.scale.setScalar(k); wood.rotation.y = 0.8;
    leaves.position.copy(wood.position); leaves.scale.setScalar(k); leaves.rotation.y = 0.8;
    wood.castShadow = wood.receiveShadow = leaves.castShadow = leaves.receiveShadow = true;
    group.add(wood, leaves);
  }

  // ── 灌木球（绿）──
  {
    const lib = getTreeLibrary();
    const spots = [
      [-8.3, 55.6, 1.35], [-6.1, 54.6, 1.5], [-8.7, 58.8, 1.2], [-5.0, 56.6, 1.15],
      [6.0, 54.6, 1.45], [8.3, 56.1, 1.5], [8.6, 59.0, 1.15], [5.4, 59.9, 1.05], [-2.2, 54.7, 1.2],
    ];
    spots.forEach(([x, z, k], i) => {
      const m = new THREE.Mesh(lib.shrub.hero[i % 2].leaves, lib.matLeaf.shrub);
      m.position.set(x, soilY, z);
      m.scale.set(k, k * 1.02, k);
      m.rotation.y = i * 1.7;
      m.castShadow = true; m.receiveShadow = true;
      group.add(m);
    });
  }

  // ── 橙红花境（景墙两端墙外 + 花池左侧与右后成片，对应照片里的橙红花草）──
  {
    const lib = getTreeLibrary();
    const orangeMat = new THREE.MeshStandardMaterial({
      map: makeClusterTexture(['#f26a2a', '#ff8534', '#e54a1f', '#ffa040', '#e85a25'], 12, 7, 230, 17),
      alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.95, metalness: 0,
    });
    const posList = [];
    // 墙外左侧花带（广场地面）
    for (let i = 0; i < 10; i++) posList.push([-8.6 + i * 0.56, 62.25 + Math.sin(i * 1.2) * 0.12, 0.95 + 0.3 * ((i * 37) % 10) / 10, 0]);
    // 墙外右侧花带
    for (let i = 0; i < 7; i++) posList.push([6.0 + i * 0.56, 62.25 + Math.sin(i * 1.5) * 0.12, 0.9 + 0.3 * ((i * 53) % 10) / 10, 0]);
    // 左侧转角 → 花池内左前片
    for (let i = 0; i < 6; i++) posList.push([-10.35, 55.2 + i * 1.15, 0.9 + 0.2 * (i % 3) / 3, 0]);
    for (let i = 0; i < 12; i++) posList.push([-8.5 + (i % 4) * 0.62 + ((i * 7) % 3) * 0.1, 58.6 + Math.floor(i / 4) * 0.72, 0.95 + 0.25 * ((i * 29) % 10) / 10, soilY]);
    // 右侧红枫脚下一片
    for (let i = 0; i < 9; i++) posList.push([7.5 + (i % 3) * 0.52, 56.4 + Math.floor(i / 3) * 0.82, 0.85 + 0.22 * ((i * 13) % 7) / 7, soilY]);
    const inst = new THREE.InstancedMesh(lib.shrub.lite.leaves, orangeMat, posList.length);
    const dummy = new THREE.Object3D();
    posList.forEach(([x, z, k, y], i) => {
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, i * 1.31, 0);
      dummy.scale.set(k * 0.9, k * 0.7, k * 0.9);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.castShadow = true; inst.receiveShadow = true;
    inst.computeBoundingSphere();
    inst.name = 'C02-plaza-flowers';
    group.add(inst);
  }

  // ── 题字景石（花池后部中央，红字“理想信念”）──
  {
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1.1, 1), mats.rock);
    rock.position.set(0.3, soilY + 0.72, 56.3);
    rock.scale.set(1.35, 0.85, 0.82);
    rock.rotation.set(0.2, 0.5, 0.08);
    rock.castShadow = true; rock.receiveShadow = true;
    group.add(rock);
    const rock2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.62, 1), mats.rock);
    rock2.position.set(1.65, soilY + 0.34, 56.1);
    rock2.scale.set(1.05, 0.72, 0.85);
    rock2.rotation.set(0.1, 1.2, 0.05);
    rock2.castShadow = true; rock2.receiveShadow = true;
    group.add(rock2);
    // 红色题字
    const c = document.createElement('canvas');
    c.width = 512; c.height = 256;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 512, 256);
    ctx.font = 'bold 104px "STKaiti", "KaiTi", "楷体", "Microsoft YaHei", serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#b3261e';
    [...'理想信念'].forEach((ch, i) => ctx.fillText(ch, 70 + i * 124, 128));
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const label = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.85), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
    label.position.set(0.38, soilY + 1.05, 57.5);
    group.add(label);
  }

  // ── 庭院灯（黑色方柱灯，沿景墙前排）──
  for (const [x, z, y0] of [[-10.3, 62.6, 0], [10.35, 62.6, 0], [-4.2, 60.95, WALL_H], [5.2, 60.95, WALL_H]]) {
    box(0.09, 0.78, 0.09, mats.dark, x, y0 + 0.39, z);
    box(0.17, 0.26, 0.17, mats.dark, x, y0 + 0.86, z);
    box(0.12, 0.19, 0.12, mats.lamp, x, y0 + 0.86, z, 0, false);
    box(0.21, 0.04, 0.21, mats.dark, x, y0 + 1.0, z, 0, false);
  }

  // ── 花岗岩球形挡车石（广场上、景墙前）──
  const sphereGeo = new THREE.SphereGeometry(0.34, 26, 18);
  const baseGeo = new THREE.CylinderGeometry(0.30, 0.34, 0.10, 20);
  for (const [x, z] of [[-11.2, 64.0], [11.2, 64.0], [-4.6, 64.9], [4.9, 65.1]]) {
    const b = new THREE.Mesh(baseGeo, mats.graniteDark);
    b.position.set(x, 0.05, z); b.castShadow = true; b.receiveShadow = true; group.add(b);
    const s = new THREE.Mesh(sphereGeo, mats.granite);
    s.position.set(x, 0.10 + 0.34, z); s.castShadow = true; s.receiveShadow = true; group.add(s);
  }
}