import * as THREE from 'three';

// 三食堂（U17）白模：依据校方 VR 全景「三食堂」实景 + 卫星影像重建。
// 实景为三层餐饮综合体：首层为红砖柱外廊（深挑檐），二、三层为通长玻璃幕墙，
// 层间为白色横带；北向长立面设主入口，东南侧近东端设次入口并有外挑雨棚；
// 平屋顶为浅灰屋面板，两列共十余道长条天窗，中部检修带上布置屋面设备，
// 东端设白色楼梯间。
// 白模只用白/浅灰墙体 + 灰玻璃 + 浅灰屋面，食堂名用 CanvasTexture。
const PLINTH = 0.5;
const ARCADE = 5.2; // 首层外廊顶 / 二层楼板标高
const ROOF = 14.6;
const PARAPET = 0.85;

export class Canteen3 {
  constructor(building) {
    this.group = new THREE.Group();
    this.meshes = [];
    this.building = building;

    this.wall = new THREE.MeshStandardMaterial({ color: 0xe9e6df, roughness: 0.92, side: THREE.DoubleSide });
    this.wallLight = new THREE.MeshStandardMaterial({ color: 0xf3f1ec, roughness: 0.9, side: THREE.DoubleSide });
    this.pier = new THREE.MeshStandardMaterial({ color: 0xd9d5cc, roughness: 0.94, side: THREE.DoubleSide });
    this.trim = new THREE.MeshStandardMaterial({ color: 0xfbfaf7, roughness: 0.82, side: THREE.DoubleSide });
    this.glass = new THREE.MeshStandardMaterial({ color: 0x9aa7ad, roughness: 0.26, metalness: 0.24 });
    this.darkGlass = new THREE.MeshStandardMaterial({ color: 0x5b676e, roughness: 0.36, metalness: 0.16 });
    this.skyGlass = new THREE.MeshStandardMaterial({ color: 0x454f56, roughness: 0.4, metalness: 0.12 });
    this.roof = new THREE.MeshStandardMaterial({ color: 0xafb2b1, roughness: 0.95, side: THREE.DoubleSide });
    this.base = new THREE.MeshStandardMaterial({ color: 0xc1c0bb, roughness: 0.95, side: THREE.DoubleSide });

    this.group.position.set(building.x, 0, building.z);
    this.poly = dedupe(building.polygon.map(([x, z]) => [x - building.x, z - building.z]));
    this.c = centroid(this.poly);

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
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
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

    // 台基
    this.extrude(scalePoly(poly, c, 1.02), PLINTH, this.base, 0);
    // 首层内缩核心（外廊内墙），二三层整面挑出形成深檐口
    this.extrude(scalePoly(poly, c, 0.85), ARCADE - PLINTH, this.wall, PLINTH);
    this.extrude(poly, ROOF - ARCADE, this.wall, ARCADE);

    // 层间白色横带：外廊顶、二三层之间、顶部檐带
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
    this.buildCornerPiers();
    this.buildEntrances();
    this.buildRoof();
  }

  // 首层外廊：沿周边布置方柱，内墙面为通长玻璃店面 + 白色竖梃
  buildArcade() {
    const poly = this.poly;
    const c = this.c;

    // 外廊柱：每边按约 6.6m 间距布柱，角部另设通高砖柱（见 buildCornerPiers）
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
      const count = Math.max(1, Math.round(len / 6.6));

      for (let k = 1; k < count; k++) {
        const t = k / count;
        const px = a[0] + dx * t - nx * 0.5;
        const pz = a[1] + dz * t - nz * 0.5;
        this.box(0.95, ARCADE - PLINTH, 0.95, this.pier, px, PLINTH + (ARCADE - PLINTH) / 2, pz, rot);
      }

      // 内墙玻璃店面：内退到首层核心墙外皮（长边约 2.8m、短边约 4.0m）
      if (len < 8) continue;
      const wallDist = Math.abs((mx - c[0]) * nx + (mz - c[1]) * nz);
      const inset = wallDist * 0.15 - 0.06;
      const sx = a[0] + dx * 0.5 - nx * inset;
      const sz = a[1] + dz * 0.5 - nz * inset;
      this.box(len - 2.4, 3.75, 0.18, this.darkGlass, sx, PLINTH + 1.95, sz, rot);
      this.box(len - 2.2, 0.32, 0.26, this.trim, sx, PLINTH + 0.2, sz, rot);
      this.box(len - 2.2, 0.3, 0.26, this.trim, sx, PLINTH + 3.85, sz, rot);
      const cols = Math.max(2, Math.round((len - 2) / 4.2));
      for (let k = 1; k < cols; k++) {
        const t = k / cols;
        this.box(0.16, 3.75, 0.24, this.trim,
          a[0] + dx * t - nx * (inset - 0.06),
          PLINTH + 1.95,
          a[1] + dz * t - nz * (inset - 0.06),
          rot);
      }
    }

    // 外廊顶部的白色檐梁（实景为黄色线槽，白模统一为白）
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
      this.box(len - 0.5, 0.3, 0.4, this.trim, mx + nx * 0.05, ARCADE - 0.35, mz + nz * 0.05, Math.atan2(-dz, dx));
    }
  }

  // 二、三层通长玻璃幕墙 + 白色横梃 / 竖梃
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
      if (nx * (mx - c[0]) + nz * (mz - c[1]) < 0) {
        nx = -nx;
        nz = -nz;
      }
      const rot = Math.atan2(-dz, dx);

      // 二层（5.95–9.55）与三层（10.3–14.15）玻璃
      for (const [y0, y1] of [[5.95, 9.55], [10.3, 14.15]]) {
        const h = y1 - y0;
        const yc = (y0 + y1) / 2;
        this.box(len - 0.6, h, 0.2, this.glass, mx + nx * 0.07, yc, mz + nz * 0.07, rot);
        // 横向中梃
        this.box(len - 0.6, 0.14, 0.26, this.trim, mx + nx * 0.1, yc, mz + nz * 0.1, rot);
      }

      // 竖向分格
      const cols = Math.max(1, Math.round((len - 1.2) / 3.0));
      for (let k = 1; k < cols; k++) {
        const t = k / cols;
        const px = a[0] + dx * t + nx * 0.1;
        const pz = a[1] + dz * t + nz * 0.1;
        this.box(0.15, 8.2, 0.26, this.trim, px, 10.05, pz, rot);
      }
    }
  }

  // 四角通高砖柱（白模为浅灰），与首层外廊柱共同形成柱列
  buildCornerPiers() {
    for (const [x, z] of this.poly) {
      this.box(1.15, ROOF - PLINTH, 1.15, this.pier, x, PLINTH + (ROOF - PLINTH) / 2, z);
    }
  }

  // 主入口（北向长立面）+ 东南次入口 + 东端雨棚
  buildEntrances() {
    const main = this.pickEdge(-0.36, -0.93);
    if (main) {
      const { dx, dz, len, rot, nx, nz, at } = main;
      // 外廊内玻璃门
      const [gx, gz] = at(0.56, -2.55);
      this.box(8.6, 3.7, 0.22, this.darkGlass, gx, PLINTH + 1.95, gz, rot);
      for (const tx of [-0.28, 0, 0.28]) {
        const [px, pz] = at(0.56 + (tx * 8.6) / len, -2.48);
        this.box(tx === 0 ? 0.14 : 0.26, 3.7, 0.34, this.trim, px, PLINTH + 1.95, pz, rot);
      }
      const [lx, lz] = at(0.56, -2.5);
      this.box(9.0, 0.32, 0.3, this.trim, lx, PLINTH + 3.9, lz, rot);

      // 入口白色门套：两侧壁柱 + 门头横梁，强调主入口
      for (const s of [-1, 1]) {
        const [px, pz] = at(0.56 + (s * 4.5) / len, -2.52);
        this.box(0.5, 3.9, 0.4, this.trim, px, PLINTH + 1.95, pz, rot);
      }
      const [hx, hz] = at(0.56, -2.52);
      this.box(9.5, 0.5, 0.4, this.trim, hx, PLINTH + 4.05, hz, rot);

      // 门前台阶
      for (const [off, h] of [[0.0, 0.3], [0.9, 0.16]]) {
        const [sx, sz] = at(0.56, off + 0.5);
        this.box(10.4, h, 1.1, this.base, sx, h / 2, sz, rot);
      }

      // 楼名牌：白色板材嵌在外廊顶的白色横带上
      const [sx, sz] = at(0.56, 0.3);
      this.buildSign(sx, 5.58, sz, Math.atan2(nx, nz));
    }

    // 东南长立面近东端次入口
    const back = this.pickEdge(0.36, 0.93);
    if (back) {
      const { len, rot, at } = back;
      const t0 = 0.16;
      const [gx, gz] = at(t0, -2.55);
      this.box(6.4, 3.5, 0.22, this.darkGlass, gx, PLINTH + 1.8, gz, rot);
      for (const tx of [-0.25, 0, 0.25]) {
        const [px, pz] = at(t0 + (tx * 6.4) / len, -2.48);
        this.box(tx === 0 ? 0.12 : 0.24, 3.5, 0.32, this.trim, px, PLINTH + 1.8, pz, rot);
      }
      const [lx, lz] = at(t0, -2.5);
      this.box(6.8, 0.3, 0.28, this.trim, lx, PLINTH + 3.6, lz, rot);
      for (const [off, h] of [[0.0, 0.3], [0.9, 0.16]]) {
        const [sx, sz] = at(t0, off + 0.5);
        this.box(8.0, h, 1.0, this.base, sx, h / 2, sz, rot);
      }

      // 外挑雨棚：白色板 + 外沿封边 + 两根立柱（对应卫星影像东南侧白色凸出体）
      const [cx, cz] = at(t0, 1.85);
      this.box(8.6, 0.4, 4.1, this.trim, cx, 3.7, cz, rot);
      const [fx, fz] = at(t0, 3.85);
      this.box(8.6, 0.85, 0.4, this.trim, fx, 3.45, fz, rot);
      for (const t of [t0 - 3.6 / len, t0 + 3.6 / len]) {
        const [px, pz] = at(t, 3.8);
        this.box(0.26, 3.5, 0.26, this.trim, px, 1.75, pz, rot);
      }
    }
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
      this.box(0.9, 2.1, 0.18, this.darkGlass, px + u.x * 0.001 + v.x * 1.8, y + 1.05, pz + u.y * 0.001 + v.y * 1.8, axis);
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

  buildSign(x, y, z, rotY) {
    const canvas = document.createElement('canvas');
    canvas.width = 800;
    canvas.height = 160;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#eef0f1';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#2f3640';
    ctx.font = '800 104px "Microsoft YaHei", "Noto Sans SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('三食堂', canvas.width / 2, canvas.height / 2 + 5);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshBasicMaterial({ map: texture });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(5.0, 1.0), material);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    this.add(mesh);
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
