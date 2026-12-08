import * as THREE from 'three';

// 理想信念教育基地（C02）白模：依据用户提供的正面实景照片重建。
// 主立面（东端短边）正对三食堂方向：中部为大尺度的平顶砖砌"门式"立面，
// 立面正中开大洞、内凹白色门厅与玻璃门；北侧为带底层柱廊与通高竖窗的翼楼。
// 白模只用白/浅灰墙体 + 灰玻璃 + 浅灰屋面，仅题名/校徽用贴片。
const PLINTH = 0.5;
const H_PORTAL = 19; // 门式立面高
const H_WING = 17; // 翼楼高
const PORTAL_W = 20; // 门式立面宽
const OPEN_W = 10.5; // 门洞宽
const OPEN_H = 12; // 门洞高
const RECESS = 7; // 门厅内凹深度
const FRAME = 1.2; // 前立面框厚度
const ARCADE_H = 5.5; // 翼楼底层柱廊高

export class Xinnian {
  constructor(building) {
    this.group = new THREE.Group();
    this.meshes = [];
    this.building = building;

    this.wall = new THREE.MeshStandardMaterial({ color: 0xe6e3dc, roughness: 0.92 });
    this.wallLight = new THREE.MeshStandardMaterial({ color: 0xf2f0ea, roughness: 0.9 });
    this.trim = new THREE.MeshStandardMaterial({ color: 0xf9f8f5, roughness: 0.85 });
    this.glass = new THREE.MeshStandardMaterial({ color: 0x97a3a9, roughness: 0.28, metalness: 0.22 });
    this.darkGlass = new THREE.MeshStandardMaterial({ color: 0x59666d, roughness: 0.36, metalness: 0.16 });
    this.roof = new THREE.MeshStandardMaterial({ color: 0xa9adad, roughness: 0.95 });
    this.base = new THREE.MeshStandardMaterial({ color: 0xb8b7b2, roughness: 0.95 });

    const fit = fitFootprint(building.polygon, building);
    this.W = fit.depth; // 立面宽（东端短边，约 44m）
    this.Dp = fit.length; // 进深（约 84m）
    this.group.rotation.y = fit.angle;
    this.group.position.set(building.x + fit.cx, 0, building.z + fit.cz);

    // 立面局部坐标系：+Z 为正面；旋转 -90° 使正面朝外轮廓 -X（正对三食堂）
    this.body = new THREE.Group();
    this.body.rotation.y = -Math.PI / 2;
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
    const portalX0 = -W / 2;
    const portalX1 = portalX0 + PORTAL_W;
    const portalCx = (portalX0 + portalX1) / 2;
    const openCx = portalCx;
    const pierW = (PORTAL_W - OPEN_W) / 2;
    const wingX0 = portalX1;
    const wingW = W / 2 - wingX0;
    const wingCx = wingX0 + wingW / 2;
    const recessZ = front - FRAME - RECESS;

    // 台基
    this.box(W + 4, PLINTH, Dp + 4, this.base, 0, PLINTH / 2, 0);

    // 门式立面：前框（左右砖墩 + 上部厚横梁，平顶）
    this.box(pierW, H_PORTAL, FRAME, this.wall, portalX0 + pierW / 2, PLINTH + H_PORTAL / 2, front - FRAME / 2);
    this.box(pierW, H_PORTAL, FRAME, this.wall, portalX1 - pierW / 2, PLINTH + H_PORTAL / 2, front - FRAME / 2);
    this.box(OPEN_W, H_PORTAL - OPEN_H, FRAME, this.wall, openCx, PLINTH + OPEN_H + (H_PORTAL - OPEN_H) / 2, front - FRAME / 2);
    // 门式立面后部实体
    this.box(PORTAL_W, H_PORTAL, Dp - FRAME - RECESS, this.wall, portalCx, PLINTH + H_PORTAL / 2, recessZ - (Dp - FRAME - RECESS) / 2);
    // 顶部挑檐
    this.box(PORTAL_W + 1.2, 0.6, FRAME + 1.2, this.trim, portalCx, PLINTH + H_PORTAL + 0.3, front - FRAME / 2);

    // 门厅：内凹（白色侧墙 + 顶棚灯槽 + 背墙玻璃门）
    this.box(0.3, OPEN_H, RECESS, this.wallLight, portalX0 + pierW, PLINTH + OPEN_H / 2, front - FRAME - RECESS / 2);
    this.box(0.3, OPEN_H, RECESS, this.wallLight, portalX1 - pierW, PLINTH + OPEN_H / 2, front - FRAME - RECESS / 2);
    this.box(OPEN_W, 0.3, RECESS, this.wallLight, openCx, PLINTH + OPEN_H - 0.15, front - FRAME - RECESS / 2);
    for (let i = 0; i < 3; i++) {
      this.box(0.22, 0.1, RECESS - 1.2, this.trim, openCx - OPEN_W / 3 + (OPEN_W / 3) * i, PLINTH + OPEN_H - 0.32, front - FRAME - RECESS / 2);
    }
    this.box(OPEN_W, OPEN_H, 0.3, this.wall, openCx, PLINTH + OPEN_H / 2, recessZ - 0.15);
    this.box(OPEN_W - 1.4, OPEN_H - 1.4, 0.3, this.darkGlass, openCx, PLINTH + (OPEN_H - 1.4) / 2, recessZ + 0.02);
    for (let i = 1; i < 4; i++) {
      this.box(0.16, OPEN_H - 1.4, 0.36, this.trim, openCx - (OPEN_W - 1.4) / 2 + ((OPEN_W - 1.4) * i) / 4, PLINTH + (OPEN_H - 1.4) / 2, recessZ + 0.06);
    }
    // 门厅中央景石/牌
    this.box(1.8, 1.0, 0.9, this.base, openCx, PLINTH + 0.5, front - FRAME - 3.2);

    // 翼楼：底层内凹柱廊 + 上层通高竖窗
    this.box(wingW, ARCADE_H, Dp - 3.0, this.wall, wingCx, PLINTH + ARCADE_H / 2, -1.5);
    this.box(wingW, H_WING - ARCADE_H, Dp, this.wall, wingCx, PLINTH + ARCADE_H + (H_WING - ARCADE_H) / 2, 0);
    this.box(wingW - 1.6, ARCADE_H - 0.9, 0.3, this.darkGlass, wingCx, PLINTH + (ARCADE_H - 0.9) / 2, front - 3.05);
    const nPier = 5;
    for (let i = 0; i <= nPier; i++) {
      const x = wingX0 + 1.4 + ((wingW - 2.8) * i) / nPier;
      this.box(1.2, ARCADE_H, 1.2, this.wall, x, PLINTH + ARCADE_H / 2, front - 0.6);
      this.box(1.6, 0.3, 1.6, this.trim, x, PLINTH + ARCADE_H - 0.15, front - 0.6);
    }
    this.box(wingW, 0.5, 1.4, this.trim, wingCx, PLINTH + ARCADE_H + 0.25, front - 0.6);

    // 翼楼上部通高竖窗（每列三联窗）
    for (let i = 0; i < 5; i++) {
      const x = wingX0 + 2.4 + ((wingW - 4.8) * i) / 4;
      this.box(1.5, 8.8, 0.14, this.glass, x, PLINTH + 11.2, front + 0.04);
      for (const yy of [PLINTH + 8.0, PLINTH + 11.2, PLINTH + 14.4]) {
        this.box(1.7, 0.18, 0.2, this.trim, x, yy, front + 0.06);
      }
    }
    // 门式立面两侧窄窗
    for (const x of [portalX0 + 1.6, portalX1 - 1.6]) {
      this.box(1.0, 7.5, 0.14, this.glass, x, PLINTH + 14.5, front + 0.04);
    }
    // 侧立面窄窗
    for (let i = 0; i < 8; i++) {
      for (const z of [-Dp / 2 + 12 + i * 8]) {
        this.box(0.14, 2.4, 1.4, this.glass, -W / 2 - 0.04, PLINTH + 8.0, z);
        this.box(0.14, 2.4, 1.4, this.glass, -W / 2 - 0.04, PLINTH + 12.5, z);
      }
    }

    // 屋面 + 女儿墙
    this.box(PORTAL_W, 0.3, Dp, this.roof, portalCx, PLINTH + H_PORTAL + 0.15, 0);
    this.box(wingW, 0.3, Dp, this.roof, wingCx, PLINTH + H_WING + 0.15, 0);
    this.box(wingW + 0.5, PARAPET_C, 0.5, this.trim, wingCx, PLINTH + H_WING + PARAPET_C / 2, front + 0.1);
    this.box(wingW + 0.5, PARAPET_C, 0.5, this.trim, wingCx, PLINTH + H_WING + PARAPET_C / 2, -Dp / 2 - 0.1);
    this.box(0.5, PARAPET_C, Dp + 0.5, this.trim, W / 2 + 0.1, PLINTH + H_WING + PARAPET_C / 2, 0);
    this.box(0.5, PARAPET_C, Dp + 0.5, this.trim, portalX0 - 0.1, PLINTH + H_PORTAL + PARAPET_C / 2, 0);

    // 入口台阶
    for (let k = 0; k < 3; k++) {
      const h = (k + 1) * (PLINTH / 3);
      this.box(OPEN_W + 4, h, 0.45, this.base, openCx, h / 2, front + 2.0 + (2 - k) * 0.45);
    }

    // 前场题名矮墙 + 校徽
    const wallW = 19;
    const wallZ = front + 8.5;
    this.box(wallW + 1, 0.35, 1.2, this.base, portalCx, 0.175, wallZ);
    this.box(wallW, 2.2, 0.8, this.wallLight, portalCx, 0.35 + 1.1, wallZ);
    this.buildName(portalCx + 2.0, 0.35 + 1.1, wallZ + 0.42);
    const logo = new THREE.Mesh(new THREE.CircleGeometry(0.75, 32), this.darkGlass);
    logo.position.set(portalCx - 7.8, 0.35 + 1.1, wallZ + 0.43);
    this.add(logo);

    // 屋面设备
    this.box(4, 1.5, 3.2, this.wallLight, wingCx + 3, PLINTH + H_WING + 0.85, -Dp * 0.2);
  }

  buildName(x, y, z) {
    const canvas = document.createElement('canvas');
    canvas.width = 1600;
    canvas.height = 220;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = '700 140px "Microsoft YaHei", "Noto Serif SC", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#3d4244';
    ctx.fillText('理想信念教育基地', canvas.width / 2, canvas.height / 2 + 6);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(15, 2.4), material);
    mesh.position.set(x, y, z);
    this.add(mesh);
  }
}

const PARAPET_C = 1.1;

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
