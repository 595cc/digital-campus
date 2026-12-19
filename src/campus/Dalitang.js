import * as THREE from 'three';

// 大礼堂（C01）白模：依据用户实景照片与"主立面临图书馆"的朝向要求重建。
// 主立面（三组通高竖窗 + 凸出砖墙竖向「礼堂」字标 + 右侧一角二层起的弧形幕墙 +
// 底层方柱柱廊与台阶）朝向图书馆一侧（东北），礼堂大进深沿建筑长轴展开。
// 白模只用白/浅灰墙体 + 灰玻璃 + 浅灰屋面，仅字标用透明贴片。
const PLINTH = 0.6;
const H = 19.0; // 檐口
const PARAPET = 1.3;
const COL_H = 6.0; // 底层柱廊高（二层楼面）
const RECESS = 4.0; // 底层柱廊进深
const R = 17.0; // 弧形幕墙角部半径

export class Dalitang {
  constructor(building) {
    this.group = new THREE.Group();
    this.meshes = [];
    this.building = building;

    this.wall = new THREE.MeshStandardMaterial({ color: 0xe7e4dd, roughness: 0.92 });
    this.wallLight = new THREE.MeshStandardMaterial({ color: 0xf2f0ea, roughness: 0.9 });
    this.trim = new THREE.MeshStandardMaterial({ color: 0xf9f8f5, roughness: 0.85 });
    this.glass = new THREE.MeshStandardMaterial({ color: 0x99a5ab, roughness: 0.28, metalness: 0.22 });
    this.darkGlass = new THREE.MeshStandardMaterial({ color: 0x59666d, roughness: 0.36, metalness: 0.16 });
    this.roof = new THREE.MeshStandardMaterial({ color: 0xa9adad, roughness: 0.95 });
    this.base = new THREE.MeshStandardMaterial({ color: 0xb8b7b2, roughness: 0.95 });

    const fit = fitFootprint(building.polygon, building);
    this.W = fit.depth; // 立面宽（建筑短边，约 54m）
    this.Dp = fit.length; // 礼堂进深（建筑长边，约 100m）
    this.group.rotation.y = fit.angle;
    this.group.position.set(building.x + fit.cx, 0, building.z + fit.cz);

    // 立面局部坐标系：+Z 为正面；再旋转 90° 使正面朝外轮廓的 +X（即图书馆方向）
    this.body = new THREE.Group();
    this.body.rotation.y = Math.PI / 2;
    this.group.add(this.body);

    this.build();
  }

  add(mesh) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = this.building;
    this.body.add(mesh);
    this.meshes.push(mesh);
    return mesh;
  }

  box(w, h, d, material, x, y, z, rotY = 0) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    return this.add(mesh);
  }

  build() {
    const W = this.W;
    const Dp = this.Dp;
    const front = Dp / 2;
    const eave = PLINTH + H;
    const soffitY = PLINTH + COL_H;
    const glassH = H - COL_H;
    const cx = W / 2 - R;
    const cz = front - R;

    // 台基
    this.box(W + 6, PLINTH, Dp + 6, this.base, 0, PLINTH / 2, 0);

    // 底层内凹门厅（前沿与右侧各退 RECESS，形成柱廊）
    this.box(W - RECESS, COL_H, Dp - RECESS, this.wall, -RECESS / 2, PLINTH + COL_H / 2, -RECESS / 2);

    // 二层以上主体：避开前右角，留出弧形幕墙角部
    this.box(W, glassH, Dp - R, this.wall, 0, soffitY + glassH / 2, -R / 2);
    this.box(W - R, glassH, R, this.wall, -R / 2, soffitY + glassH / 2, front - R / 2);

    // 右前角弧形玻璃幕墙（二层起，90°）
    const cyl = new THREE.Mesh(
      new THREE.CylinderGeometry(R, R, glassH, 48, 1, true, 0, Math.PI / 2),
      this.glass
    );
    cyl.position.set(cx, soffitY + glassH / 2, cz);
    this.add(cyl);

    // 幕墙底弧形挑檐
    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(R + 0.1, R + 0.1, 0.35, 48, 1, true, 0, Math.PI / 2),
      this.trim
    );
    rim.position.set(cx, soffitY + 0.1, cz);
    this.add(rim);
    this.quarterRing(cx, cz, R - 1.0, R + 0.1, soffitY + 0.3, this.trim);

    // 玻璃竖梃与水平分格
    const mull = 8;
    for (let i = 0; i <= mull; i++) {
      const t = (Math.PI / 2) * (i / mull);
      const mx = cx + (R + 0.06) * Math.sin(t);
      const mz = cz + (R + 0.06) * Math.cos(t);
      this.box(0.16, glassH, 0.16, this.trim, mx, soffitY + glassH / 2, mz);
    }
    for (const y of [soffitY + 4.5, soffitY + 8.5]) {
      const ring = new THREE.Mesh(
        new THREE.CylinderGeometry(R + 0.08, R + 0.08, 0.16, 48, 1, true, 0, Math.PI / 2),
        this.trim
      );
      ring.position.set(cx, y, cz);
      this.add(ring);
    }

    // 弧形压顶与角部屋面
    const capRing = new THREE.Mesh(
      new THREE.CylinderGeometry(R + 0.12, R + 0.12, PARAPET, 48, 1, true, 0, Math.PI / 2),
      this.trim
    );
    capRing.position.set(cx, eave + PARAPET / 2, cz);
    this.add(capRing);
    this.quarterDisc(cx, cz, R + 0.12, eave + 0.15, this.roof);

    // 平屋面 + 女儿墙
    this.box(W, 0.3, Dp - R, this.roof, 0, eave + 0.15, -R / 2);
    this.box(W - R, 0.3, R, this.roof, -R / 2, eave + 0.15, front - R / 2);
    this.box(0.5, PARAPET, Dp + 0.5, this.trim, -W / 2 - 0.1, eave + PARAPET / 2, 0);
    this.box(W + 0.5, PARAPET, 0.5, this.trim, 0, eave + PARAPET / 2, -Dp / 2 - 0.1);
    this.box(W - R + 0.5, PARAPET, 0.5, this.trim, -R / 2, eave + PARAPET / 2, front + 0.1);
    this.box(0.5, PARAPET, Dp - R + 0.5, this.trim, W / 2 + 0.1, eave + PARAPET / 2, -R / 2);

    // 底层柱廊：4 根白方柱沿弧线支撑弧形幕墙
    for (const deg of [8, 33, 58, 83]) {
      const t = (deg * Math.PI) / 180;
      const px = cx + (R - 1.4) * Math.sin(t);
      const pz = cz + (R - 1.4) * Math.cos(t);
      this.box(1.3, COL_H, 1.3, this.trim, px, PLINTH + COL_H / 2, pz);
      this.box(1.7, 0.35, 1.7, this.trim, px, PLINTH + 0.175, pz);
      this.box(1.7, 0.35, 1.7, this.trim, px, PLINTH + COL_H - 0.175, pz);
    }

    // 门厅玻璃门（内凹墙面）
    this.box(22, 3.8, 0.3, this.darkGlass, cx - 1, PLINTH + 1.9, front - RECESS - 0.02);
    for (let i = 1; i < 7; i++) {
      this.box(0.16, 3.8, 0.36, this.trim, cx - 1 - 11 + (22 * i) / 7, PLINTH + 1.9, front - RECESS + 0.02);
    }

    // 入口宽台阶
    const stepN = 4;
    const stepRise = PLINTH / stepN;
    const stepTread = 0.45;
    for (let k = 0; k < stepN; k++) {
      const h = (k + 1) * stepRise;
      this.box(26, h, stepTread, this.base, cx - 1, h / 2, front + 1.7 - k * stepTread);
    }

    // 中部凸出砖墙（竖向「礼堂」字标）
    const signX = -2.0;
    this.box(13, H + 1.2, 2.6, this.wall, signX, PLINTH + (H + 1.2) / 2, front + 1.3);
    this.box(13.6, 0.5, 3.0, this.trim, signX, PLINTH + H + 1.2, front + 1.3);
    this.buildSign(signX, front + 2.62);

    // 左侧三组通高竖窗
    for (const x of [-W / 2 + 6, -W / 2 + 11, -W / 2 + 16]) {
      this.box(1.6, 12.0, 0.14, this.glass, x, PLINTH + 10.0, front + 0.04);
    }
    // 背立面窄窗
    for (let i = 0; i < 5; i++) {
      this.box(1.0, 5.5, 0.14, this.glass, -W / 2 + 8 + i * 9, PLINTH + H - 4.2, -Dp / 2 - 0.04);
    }

    // 屋面设备
    // 白色中央大跨屋盖与西端两条红顶按卫星明暗分区布置。
    this.box(W*.62, 1.4, Dp*.36, this.trim, 0, eave+1, -.015*Dp);
    for (const side of [-1,1]) {
      this.box(W*.113,1.7,Dp*.23,this.wall,side*W*.34,eave+1.15,-Dp*.295);
      for(let j=0;j<4;j++) {
        const z=-Dp*.33+j*Dp*.125;
        this.box(.18,12.4,1.04,this.darkGlass,side*(W/2+.02),9.5,z);
      }
    }
  }

  // 四分之一圆环（幕墙底部挑檐）
  quarterRing(cx, cz, rIn, rOut, y, material) {
    const pos = [];
    const seg = 40;
    for (let i = 0; i < seg; i++) {
      const t0 = (Math.PI / 2) * (i / seg);
      const t1 = (Math.PI / 2) * ((i + 1) / seg);
      const a0x = cx + rIn * Math.sin(t0);
      const a0z = cz + rIn * Math.cos(t0);
      const a1x = cx + rIn * Math.sin(t1);
      const a1z = cz + rIn * Math.cos(t1);
      const b0x = cx + rOut * Math.sin(t0);
      const b0z = cz + rOut * Math.cos(t0);
      const b1x = cx + rOut * Math.sin(t1);
      const b1z = cz + rOut * Math.cos(t1);
      pos.push(a0x, y, a0z, b0x, y, b0z, b1x, y, b1z);
      pos.push(a0x, y, a0z, b1x, y, b1z, a1x, y, a1z);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    this.add(new THREE.Mesh(g, material));
  }

  // 四分之一圆盘（角部屋面）
  quarterDisc(cx, cz, r, y, material) {
    const pos = [];
    const seg = 40;
    for (let i = 0; i < seg; i++) {
      const t0 = (Math.PI / 2) * (i / seg);
      const t1 = (Math.PI / 2) * ((i + 1) / seg);
      const x0 = cx + r * Math.sin(t0);
      const z0 = cz + r * Math.cos(t0);
      const x1 = cx + r * Math.sin(t1);
      const z1 = cz + r * Math.cos(t1);
      pos.push(cx, y, cz, x0, y, z0, x1, y, z1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    this.add(new THREE.Mesh(g, material));
  }

  buildSign(x, z) {
    const canvas = document.createElement('canvas');
    canvas.width = 260;
    canvas.height = 720;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = '800 220px "Microsoft YaHei", "Noto Serif SC", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f7ebd5';
    ['礼', '堂'].forEach((ch, i) => {
      ctx.fillText(ch, 130, 210 + i * 300);
    });
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 6.8), material);
    mesh.position.set(x, PLINTH + 15.4, z);
    this.add(mesh);
  }
}

// 用轮廓最长边拟合局部坐标：返回长、进深、朝向及中心偏移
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
    cx: cu * cos + cv * sin,
    cz: -cu * sin + cv * cos,
  };
}
