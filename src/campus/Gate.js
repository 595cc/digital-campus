import * as THREE from 'three';

// 正大门（北门 / 濂溪大道）：参照学校官网实景照片
// 两根浅赭红石材门柱 + 厚重门楣，门楣正反面为红色校名；
// 门前铺装广场与景观石，门内岗亭、伸缩门，两侧矮墙 + 金属栏杆
export class Gate {
  constructor(scene, { x = 28, z = -518 } = {}) {
    this.group = new THREE.Group();
    this.group.position.set(x, 0, z);
    scene.add(this.group);

    this.stoneColor = 0xcb9a87;
    this.stoneTexture = makeStoneTexture(this.stoneColor);
    this.metal = new THREE.MeshStandardMaterial({ color: 0x2f3438, roughness: 0.65, metalness: 0.35 });
    this.paving = new THREE.MeshStandardMaterial({ color: 0xc9c6bd, roughness: 1 });
    this.hedge = new THREE.MeshStandardMaterial({ color: 0x4f7a3a, roughness: 1 });

    this.buildPlaza();
    this.buildPortal();
    this.buildSideWalls();
    this.buildInnerGates();
    this.buildStone();
  }

  // 石材门柱 / 门楣：按 3m × 1.5m 分缝贴图
  stoneMaterial(width, height) {
    const texture = this.stoneTexture.clone();
    texture.needsUpdate = true;
    texture.repeat.set(width / 3, height / 1.5);
    return new THREE.MeshStandardMaterial({ map: texture, roughness: 0.85, metalness: 0 });
  }

  buildPlaza() {
    const outer = new THREE.Mesh(new THREE.PlaneGeometry(92, 48), this.paving);
    outer.rotation.x = -Math.PI / 2;
    outer.position.set(2, 0.1, -25);
    outer.receiveShadow = true;
    this.group.add(outer);

    const inner = new THREE.Mesh(new THREE.PlaneGeometry(64, 34), this.paving);
    inner.rotation.x = -Math.PI / 2;
    inner.position.set(0, 0.1, 18);
    inner.receiveShadow = true;
    this.group.add(inner);

    // 广场中间绿化带（景观石坐落其中）
    const median = new THREE.Mesh(new THREE.BoxGeometry(22, 0.6, 3.2), this.hedge);
    median.position.set(0, 0.3, -24);
    median.castShadow = true;
    median.receiveShadow = true;
    this.group.add(median);
  }

  buildPortal() {
    const pierW = 4.4;
    const pierH = 14;
    const opening = 24;
    const beamY = 12.3;

    for (const side of [-1, 1]) {
      const pier = new THREE.Mesh(
        new THREE.BoxGeometry(pierW, pierH, 2.6),
        this.stoneMaterial(pierW, pierH)
      );
      pier.position.set(side * (opening / 2 + pierW / 2), pierH / 2, 0);
      pier.castShadow = true;
      pier.receiveShadow = true;
      this.group.add(pier);

      const cap = new THREE.Mesh(new THREE.BoxGeometry(pierW + 0.4, 0.3, 3.0), this.stoneMaterial(pierW + 0.4, 0.3));
      cap.position.set(pier.position.x, pierH + 0.15, 0);
      cap.castShadow = true;
      this.group.add(cap);
    }

    // 门楣（横梁）
    const beamLength = opening + pierW * 2;
    const beam = new THREE.Mesh(
      new THREE.BoxGeometry(beamLength, 3.4, 3.0),
      this.stoneMaterial(beamLength, 3.4)
    );
    beam.position.set(0, beamY, 0);
    beam.castShadow = true;
    beam.receiveShadow = true;
    this.group.add(beam);

    // 门楣顶部压顶
    const coping = new THREE.Mesh(
      new THREE.BoxGeometry(beamLength + 0.6, 0.3, 3.2),
      new THREE.MeshStandardMaterial({ color: 0xd9b3a4, roughness: 0.85 })
    );
    coping.position.set(0, 14.15, 0);
    coping.castShadow = true;
    this.group.add(coping);

    // 校名：红色字，正反两面（北面朝外，需翻转朝向）
    const nameTexture = makeNameTexture('九江职业大学');
    for (const side of [-1, 1]) {
      const plane = new THREE.Mesh(
        new THREE.PlaneGeometry(24, 2.6),
        new THREE.MeshBasicMaterial({ map: nameTexture, transparent: true, toneMapped: false })
      );
      plane.position.set(0, beamY, side * 1.52);
      if (side < 0) plane.rotation.y = Math.PI;
      this.group.add(plane);
    }

    // 门楣底面一排深色灯槽（实景特征）
    const lampGeometry = new THREE.BoxGeometry(0.55, 0.22, 0.4);
    for (let i = 0; i < 22; i++) {
      const lamp = new THREE.Mesh(lampGeometry, this.metal);
      lamp.position.set(-14.3 + i * 1.36, 10.52, -0.9);
      this.group.add(lamp);
    }
  }

  buildSideWalls() {
    for (const side of [-1, 1]) {
      const wall = new THREE.Mesh(
        new THREE.BoxGeometry(10, 1.15, 0.5),
        this.stoneMaterial(10, 1.15)
      );
      wall.position.set(side * 21.5, 0.575, 0);
      wall.castShadow = true;
      wall.receiveShadow = true;
      this.group.add(wall);

      // 矮墙上的金属栏杆
      for (let i = 0; i <= 6; i++) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.0, 0.06), this.metal);
        post.position.set(side * (16.7 + i * 1.6), 1.65, 0);
        this.group.add(post);
      }
      for (const y of [1.75, 2.15]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.05, 0.05), this.metal);
        rail.position.set(side * 21.5, y, 0);
        this.group.add(rail);
      }
    }
  }

  buildInnerGates() {
    // 门内伸缩门（两侧各一段，留出中间车行道）
    const barTexture = makeBarTexture();
    const gateMaterial = new THREE.MeshStandardMaterial({
      map: barTexture,
      transparent: true,
      alphaTest: 0.4,
      side: THREE.DoubleSide,
      roughness: 0.6,
      metalness: 0.3,
    });
    for (const side of [-1, 1]) {
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(7, 1.9), gateMaterial);
      panel.position.set(side * 8.6, 1.15, 0.9);
      this.group.add(panel);
    }

    // 岗亭
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(3.0, 3.2, 3.2),
      new THREE.MeshStandardMaterial({ color: 0xe8e6df, roughness: 0.9 })
    );
    body.position.set(6.6, 1.6, 2.8);
    body.castShadow = true;
    body.receiveShadow = true;
    this.group.add(body);

    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(3.04, 1.0, 3.24),
      new THREE.MeshStandardMaterial({ color: 0x2c3a44, roughness: 0.35, metalness: 0.4 })
    );
    glass.position.set(6.6, 2.3, 2.8);
    this.group.add(glass);

    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(3.4, 0.22, 3.6),
      new THREE.MeshStandardMaterial({ color: 0x8d9296, roughness: 0.9 })
    );
    roof.position.set(6.6, 3.31, 2.8);
    roof.castShadow = true;
    this.group.add(roof);
  }

  buildStone() {
    // 景观石：长方形石匾，立在大门正前方的绿化带中央，正面刻校名
    const rock = new THREE.Mesh(
      new THREE.BoxGeometry(9, 2.2, 0.9),
      new THREE.MeshStandardMaterial({ color: 0x9d9b96, roughness: 1 })
    );
    rock.position.set(0, 1.1, -24);
    rock.castShadow = true;
    rock.receiveShadow = true;
    this.group.add(rock);

    const text = new THREE.Mesh(
      new THREE.PlaneGeometry(7.2, 1.7),
      new THREE.MeshBasicMaterial({ map: makeStoneNameTexture(), transparent: true, toneMapped: false })
    );
    text.position.set(0, 1.1, -24.47);
    text.rotation.y = Math.PI;
    this.group.add(text);
  }
}

// 石材底色 + 分缝（一块贴图 3m × 1.5m）
function makeStoneTexture(color) {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = `#${new THREE.Color(color).getHexString()}`;
  ctx.fillRect(0, 0, size, size);

  // 花岗岩细纹
  for (let i = 0; i < 900; i++) {
    const shade = Math.random() > 0.5 ? 255 : 0;
    ctx.fillStyle = `rgba(${shade},${shade},${shade},${Math.random() * 0.05})`;
    ctx.fillRect(Math.random() * size, Math.random() * size, 1.5, 1.5);
  }

  ctx.strokeStyle = 'rgba(0, 0, 0, 0.16)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, size - 2, size - 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

// 校名红字：透明底，逐字加间距
function makeNameTexture(text) {
  const width = 2048;
  const height = 256;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#c0392b';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 170px "Microsoft YaHei", "Heiti SC", sans-serif';

  const chars = [...text];
  const spacing = 46;
  const widths = chars.map((char) => ctx.measureText(char).width);
  const total = widths.reduce((sum, w) => sum + w, 0) + spacing * (chars.length - 1);
  let cursor = (width - total) / 2;
  chars.forEach((char, index) => {
    ctx.fillText(char, cursor + widths[index] / 2, height / 2 + 6);
    cursor += widths[index] + spacing;
  });

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

// 景观石刻字：中文校名 + 英文校名
function makeStoneNameTexture() {
  const width = 1024;
  const height = 320;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#b3352b';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.font = 'bold 120px "Microsoft YaHei", "Heiti SC", sans-serif';
  ctx.fillText('九江职业大学', width / 2, 120);

  ctx.font = 'bold 34px Georgia, serif';
  ctx.fillText('JIUJIANG VOCATIONAL UNIVERSITY', width / 2, 236);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

// 伸缩门黑色竖杆：透明底
function makeBarTexture() {
  const width = 256;
  const height = 64;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#2b2f33';
  ctx.fillRect(0, 4, width, 5);
  ctx.fillRect(0, height - 9, width, 5);
  for (let x = 4; x < width; x += 16) {
    ctx.fillRect(x, 4, 3, height - 8);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
