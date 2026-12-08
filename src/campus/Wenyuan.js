import * as THREE from 'three';

// 文远楼（U15）：校园主教学楼，位于北门内侧、镜湖对岸。
// 实景为竖向壁柱 + 白色水平楼板带的长条教学楼，中部为通高玻璃中庭，两端为略高端塔。
// 白模只用白/浅灰墙体与灰玻璃：壁柱与楼板带靠明度区分，不保留红砖与蓝玻等彩色材质。
// 平面由 OSM 四边形轮廓拟合为 163.6m × 53.9m 的斜置长方体，
// 主立面朝向校园内（镜湖一侧，局部 +Z），与默认机位一致。
export class Wenyuan {
  constructor(building) {
    this.group = new THREE.Group();
    this.meshes = [];
    this.building = building;

    // 由 buildings-v2.json 的 U15 四边形拟合出的局部坐标系
    this.centerX = 248.69;
    this.centerZ = -507.78;
    this.rotation = 0.1485;
    this.length = 163.6;
    this.depth = 53.9;

    // 主体尺寸
    this.bodyW = 156;
    this.bodyD = 46;
    this.floors = 5;
    this.floorH = 3.9;
    this.baseH = 1.0;
    this.bodyH = this.floors * this.floorH; // 19.5
    this.bodyTop = this.baseH + this.bodyH; // 20.5

    // 白模材质：墙体 / 楼板带 / 壁柱 / 灰玻璃
    this.brick = new THREE.MeshStandardMaterial({ color: 0xe7e4dd, roughness: 0.92 });
    this.brickDark = new THREE.MeshStandardMaterial({ color: 0xcfccc5, roughness: 0.92 });
    this.white = new THREE.MeshStandardMaterial({ color: 0xf9f8f5, roughness: 0.85 });
    this.light = new THREE.MeshStandardMaterial({ color: 0xf2f0ea, roughness: 0.88 });
    this.pavement = new THREE.MeshStandardMaterial({ color: 0xb8b7b2, roughness: 0.95 });
    this.frame = new THREE.MeshStandardMaterial({ color: 0xf9f8f5, roughness: 0.8 });
    this.blueGlass = new THREE.MeshStandardMaterial({
      color: 0x8a969d,
      roughness: 0.3,
      metalness: 0.18,
    });
    this.darkGlass = new THREE.MeshStandardMaterial({
      color: 0x59666d,
      roughness: 0.36,
      metalness: 0.16,
    });
    this.window = new THREE.MeshStandardMaterial({ color: 0x7e8b93, roughness: 0.42 });
    this.roof = new THREE.MeshStandardMaterial({ color: 0xa9adad, roughness: 0.95 });
    this.metal = new THREE.MeshStandardMaterial({ color: 0x9aa0a1, roughness: 0.7 });

    this.group.position.set(this.centerX, 0, this.centerZ);
    this.group.rotation.y = this.rotation;

    this.buildPlinth();
    this.buildBody();
    this.buildFacadeGrid();
    this.buildAtrium();
    this.buildEndTowers();
    this.buildRoof();
    this.buildSign();
  }

  add(mesh) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = this.building;
    this.group.add(mesh);
    this.meshes.push(mesh);
    return mesh;
  }

  addBox(w, h, d, material, x, y, z) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    return this.add(mesh);
  }

  // 基座：两级浅色平台，略大于建筑轮廓
  buildPlinth() {
    this.addBox(166, 0.7, 56, this.pavement, 0, 0.35, 0);
    this.addBox(162, 0.3, 52, this.light, 0, 0.85, 0);
  }

  // 主体：红砖墙芯 + 每层白色楼板带 + 顶部白色檐口
  buildBody() {
    const { bodyW, bodyD, bodyH, baseH } = this;

    this.addBox(bodyW, bodyH, bodyD, this.brick, 0, baseH + bodyH / 2, 0);

    // 每层楼板的白带（白模下靠出挑与明度形成水平节奏）
    for (let f = 0; f < this.floors; f++) {
      const y = baseH + f * this.floorH;
      this.addBox(bodyW + 0.8, 0.85, bodyD + 0.8, this.white, 0, y, 0);
    }

    // 顶部檐口 + 女儿墙压顶
    this.addBox(bodyW + 1.0, 1.1, bodyD + 1.0, this.white, 0, this.bodyTop, 0);
    this.addBox(bodyW + 0.2, 0.25, bodyD + 0.2, this.light, 0, this.bodyTop + 0.68, 0);

    // 各层窗带：窗洞由竖向砖壁柱再细分
    const winH = 2.4;
    for (let f = 0; f < this.floors; f++) {
      const wy = baseH + f * this.floorH + 1.75;
      this.addBox(bodyW - 2, winH, 0.1, this.window, 0, wy, bodyD / 2 + 0.03);
      this.addBox(bodyW - 2, winH, 0.1, this.window, 0, wy, -bodyD / 2 - 0.03);
      this.addBox(0.1, winH, bodyD - 2, this.window, bodyW / 2 + 0.03, wy, 0);
      this.addBox(0.1, winH, bodyD - 2, this.window, -bodyW / 2 - 0.03, wy, 0);
    }
  }

  // 竖向红砖壁柱：形成实景中的连续砖框节奏
  buildFacadeGrid() {
    const pierH = this.bodyH;
    const pierY = this.baseH + pierH / 2;
    const dummy = new THREE.Object3D();

    // 正/背立面（中庭前不设壁柱）
    const bays = 23;
    const frontX = [];
    const backX = [];
    for (let i = 0; i < bays; i++) {
      const x = -this.bodyW / 2 + 1 + (i * (this.bodyW - 2)) / (bays - 1);
      if (Math.abs(x) > 14.6) frontX.push(x);
      backX.push(x);
    }

    const front = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.1, pierH, 0.7),
      this.brickDark,
      frontX.length + backX.length
    );
    let index = 0;
    for (const z of [this.bodyD / 2 + 0.12, -this.bodyD / 2 - 0.12]) {
      const xs = z > 0 ? frontX : backX;
      for (const x of xs) {
        dummy.position.set(x, pierY, z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        front.setMatrixAt(index++, dummy.matrix);
      }
    }
    front.count = index;
    this.add(front);

    // 两侧山墙壁柱
    const endCount = 8;
    const ends = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.7, pierH, 1.1),
      this.brickDark,
      endCount * 2
    );
    index = 0;
    for (const x of [this.bodyW / 2 + 0.12, -this.bodyW / 2 - 0.12]) {
      for (let i = 0; i < endCount; i++) {
        const z = -this.bodyD / 2 + 2 + (i * (this.bodyD - 4)) / (endCount - 1);
        dummy.position.set(x, pierY, z);
        dummy.updateMatrix();
        ends.setMatrixAt(index++, dummy.matrix);
      }
    }
    this.add(ends);
  }

  // 中部蓝色玻璃中庭：两侧砖框柱、白色横梃、通高门厅、雨棚与台阶
  buildAtrium() {
    const z0 = this.bodyD / 2; // 23
    const glassW = 22;
    const glassBottom = 6.2;
    const glassTop = 23.2;
    const glassH = glassTop - glassBottom;
    const glassY = (glassBottom + glassTop) / 2;
    const glassZ = z0 + 1.4;

    // 蓝色玻璃幕墙
    this.addBox(glassW, glassH, 0.3, this.blueGlass, 0, glassY, glassZ);

    // 楼层白横梃
    for (const y of [9.9, 13.8, 17.7, 21.6]) {
      this.addBox(glassW + 0.5, 0.3, 0.45, this.frame, 0, y, glassZ + 0.12);
    }
    // 竖向分格
    for (let i = 1; i < 8; i++) {
      const x = -glassW / 2 + (glassW * i) / 8;
      this.addBox(0.18, glassH, 0.4, this.frame, x, glassY, glassZ + 0.12);
    }

    // 两侧砖砌框柱
    for (const side of [-1, 1]) {
      this.addBox(2.6, 24.6, 4.4, this.brick, side * 13.1, this.baseH + 12.3, z0 + 0.9);
    }

    // 中庭顶部檐口
    this.addBox(30, 1.3, 5.2, this.white, 0, 23.95, z0 + 1.0);

    // 入口门厅：深色玻璃 + 白色门楣
    this.addBox(20, 5.2, 0.4, this.darkGlass, 0, 3.6, z0 + 1.45);
    this.addBox(23, 0.5, 1.2, this.frame, 0, 6.05, z0 + 1.5);
    for (const x of [-6.5, -2.2, 2.2, 6.5]) {
      this.addBox(0.14, 5.0, 0.3, this.metal, x, 3.55, z0 + 1.7);
    }

    // 雨棚与支柱
    this.addBox(30, 0.5, 5.0, this.light, 0, 6.55, z0 + 2.9);
    for (const side of [-1, 1]) {
      this.addBox(0.45, 5.4, 0.45, this.white, side * 13.6, 3.9, z0 + 5.0);
    }

    // 台阶：三级降至广场
    this.addBox(38, 0.34, 3.4, this.light, 0, 0.17, 29.6);
    this.addBox(34, 0.34, 2.4, this.light, 0, 0.51, 29.1);
    this.addBox(30, 0.34, 1.4, this.light, 0, 0.85, 28.6);
  }

  // 两端端塔：略高于主体，竖窗 + 白色压顶
  buildEndTowers() {
    for (const side of [-1, 1]) {
      const x = side * (this.bodyW / 2 + 0.9);
      this.addBox(7.5, 22, this.bodyD + 2.4, this.brickDark, x, this.baseH + 11, 0);
      this.addBox(8.1, 1.0, this.bodyD + 3.0, this.white, x, 23.2, 0);

      for (let i = 0; i < 3; i++) {
        const z = -15 + i * 15;
        this.addBox(1.3, 16.5, 0.14, this.darkGlass, x, 12.2, this.bodyD / 2 + 1.25);
      }
    }
  }

  // 平屋面：设备层、楼梯间与空调机组（白模仅保留浅灰体块）
  buildRoof() {
    this.addBox(this.bodyW - 1.5, 0.3, this.bodyD - 1.5, this.roof, 0, 20.65, 0);

    // 楼梯间
    this.addBox(9, 3.0, 7, this.brickDark, -30, 22.15, -8);
    this.addBox(9.6, 0.4, 7.6, this.white, -30, 23.75, -8);

    // 空调机组
    for (const [x, z, w, d, h] of [
      [10, 5, 4.6, 2.6, 1.4],
      [22, 9, 3.8, 2.2, 1.2],
      [-8, 11, 4.2, 2.4, 1.3],
    ]) {
      this.addBox(w, h, d, this.metal, x, 20.8 + h / 2, z);
    }
  }

  // 端塔上的“文远楼”竖排字标
  buildSign() {
    const canvas = document.createElement('canvas');
    canvas.width = 260;
    canvas.height = 900;
    const ctx = canvas.getContext('2d');
    ctx.font = '800 200px "Microsoft YaHei", "Noto Serif SC", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#3d4244';
    ['文', '远', '楼'].forEach((ch, i) => {
      ctx.fillText(ch, 130, 180 + i * 300);
    });

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;

    const material = new THREE.MeshStandardMaterial({
      map: texture,
      transparent: true,
      roughness: 0.6,
      metalness: 0.1,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 9.6), material);
    sign.position.set(this.bodyW / 2 + 0.9, 16.0, this.bodyD / 2 + 1.3);
    sign.renderOrder = 2;
    this.add(sign);
    sign.castShadow = false;
  }
}
