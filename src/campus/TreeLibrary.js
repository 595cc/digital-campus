import * as THREE from 'three';
import { buildFoliageAtlases, buildCanopyTiles, makeRng } from './Foliage.js';

// ── 真实感树木/灌木生成器 ─────────────────────────────────────────────────────
// 每棵树 = 木质部（主干 + 主枝 + 二级枝的锥形管）+ 叶簇卡片（带叶簇图集的四边形，alphaTest 裁形）。
// 生成结果按「树种 × 变体」缓存，实例化（InstancedMesh）后整批渲染，单株仅几十到几百个三角形。
// 坐标：原点在树干基部、+y 向上；冠幅/高度与旧树同一套 size 尺度（size 7 ≈ 基准树）。

export const TREE_SPECIES = {
  camphor: { name: '香樟', kind: 'broadleaf', H: 9.8, trunkH: 3.1, trunkR: 0.30, crownR: 3.65, limbElev: 0.92, limbs: 5, secondary: 3, card: 1.08, cards: 140, cardsLite: 46, lean: 0.06, bark: [0.205, 0.17, 0.145] },
  plane: { name: '法国梧桐', kind: 'broadleaf', H: 11.4, trunkH: 3.8, trunkR: 0.34, crownR: 4.2, limbElev: 0.82, limbs: 5, secondary: 3, card: 1.25, cards: 124, cardsLite: 38, lean: 0.05, bark: [0.31, 0.295, 0.255] },
  ginkgo: { name: '银杏', kind: 'upright', H: 10.0, trunkH: 2.4, trunkR: 0.26, crownR: 2.35, branches: 16, card: 1.0, cards: 134, cardsLite: 50, lean: 0.02, bark: [0.27, 0.235, 0.20] },
  osmanthus: { name: '桂花', kind: 'dome', H: 6.2, trunkH: 1.3, trunkR: 0.17, crownR: 2.45, stems: 4, card: 0.9, cards: 145, cardsLite: 44, lean: 0.03, bark: [0.27, 0.235, 0.20] },
  cedar: { name: '雪松', kind: 'conifer', H: 11.2, trunkH: 1.6, trunkR: 0.27, crownR: 2.9, tiers: 13, perTier: 3, card: 1.2, cards: 165, cardsLite: 34, lean: 0.02, bark: [0.25, 0.20, 0.165] },
};
export const SHRUB_SPECIES = { R: 0.72, H: 1.0 };

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const TAU = Math.PI * 2;

class WoodBuilder {
  constructor() { this.p = []; this.n = []; this.c = []; }
  // 沿折线放样锥形管：points 为中心线点列，radii 逐点半径；
  // paint>0 时（树干刷白）在 y=paint 高度处插入两圈顶点，白色石灰水与树皮形成清晰分界。
  tube(points, radii, radial, color, shade = 1, paint = 0) {
    if (paint > 0) {
      const P = [], R = [];
      for (let i = 0; i < points.length; i++) {
        P.push(points[i]); R.push(radii[i]);
        if (i < points.length - 1 && points[i][1] < paint && points[i + 1][1] >= paint) {
          const t = (paint - points[i][1]) / (points[i + 1][1] - points[i][1]);
          P.push(mix3(points[i], points[i + 1], t)); R.push(radii[i] + (radii[i + 1] - radii[i]) * t);
          // 白灰分界线再补一圈（略高于 paint），让白与树皮之间是硬边而不是渐变
          const t2 = Math.min(1, t + 0.012 / Math.max(0.05, points[i + 1][1] - points[i][1]));
          P.push(mix3(points[i], points[i + 1], t2)); R.push(radii[i] + (radii[i + 1] - radii[i]) * t2);
        }
      }
      points = P; radii = R;
    }
    const count = points.length;
    const tangents = points.map((_, i) => norm(sub(points[Math.min(count - 1, i + 1)], points[Math.max(0, i - 1)])));
    let normal = null;
    const rings = [];
    for (let i = 0; i < count; i++) {
      const t = tangents[i];
      if (!normal) {
        const ref = Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
        normal = norm(sub(ref, mul(t, dot(ref, t))));
      } else {
        normal = norm(sub(normal, mul(t, dot(normal, t))));
      }
      const bin = cross(t, normal);
      const ring = [];
      const rc = paint > 0 && points[i][1] <= paint + 1e-4 ? [0.80, 0.79, 0.75] : color;
      for (let k = 0; k < radial; k++) {
        const a = k / radial * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        const nx = normal[0] * ca + bin[0] * sa, ny = normal[1] * ca + bin[1] * sa, nz = normal[2] * ca + bin[2] * sa;
        const r = radii[i];
        ring.push({ p: [points[i][0] + nx * r, points[i][1] + ny * r, points[i][2] + nz * r], n: [nx, ny, nz], c: rc });
      }
      rings.push(ring);
    }
    const push = (v, s) => {
      const n = 0.92 + 0.1 * Math.sin(v.p[0] * 3.7 + v.p[1] * 2.9 + v.p[2] * 4.1);
      this.p.push(v.p[0], v.p[1], v.p[2]); this.n.push(v.n[0], v.n[1], v.n[2]); this.c.push(v.c[0] * s * n, v.c[1] * s * n, v.c[2] * s * n);
    };
    for (let i = 0; i < count - 1; i++) {
      const A = rings[i], B = rings[i + 1];
      const s0 = shade * (0.86 + 0.14 * i / count), s1 = shade * (0.86 + 0.14 * (i + 1) / count);
      for (let k = 0; k < radial; k++) {
        const k2 = (k + 1) % radial;
        push(A[k], s0); push(A[k2], s0); push(B[k2], s1);
        push(A[k], s0); push(B[k2], s1); push(B[k], s1);
      }
    }
    this.geometry = null;
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeBoundingSphere();
    return g;
  }
}

class LeafBuilder {
  constructor() { this.p = []; this.n = []; this.uv = []; this.c = []; this.count = 0; }
  // 叶簇卡片：center 中心点；dir 朝向法线；size 边长；aspect 高宽比；cell 图集格 0-3；rot/flip 打乱朝向
  card(center, dir, size, aspect, cell, rot, flip, tint) {
    const n = norm(dir);
    const ref = Math.abs(n[1]) < 0.92 ? [0, 1, 0] : [1, 0, 0];
    const right = norm(cross(n, ref)), up = norm(cross(right, n));
    const hw = size * 0.5, hh = size * aspect * 0.5;
    const corner = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => add(center, add(mul(right, x), mul(up, y))));
    const cx = cell % 2, cy = Math.floor(cell / 2), i0 = 0.006;
    const u0 = cx * 0.5 + i0, u1 = cx * 0.5 + 0.5 - i0, v0 = 0.5 - cy * 0.5 + i0, v1 = 1 - cy * 0.5 - i0;
    const baseUV = flip ? [[u1, v0], [u0, v0], [u0, v1], [u1, v1]] : [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
    const uv = baseUV.map((_, i) => baseUV[(i + rot) % 4]);
    const soft = norm([n[0] * 0.6, n[1] * 0.6 + 0.62, n[2] * 0.6]);
    const push = (i) => {
      const c = corner[i], t = uv[i];
      this.p.push(c[0], c[1], c[2]); this.n.push(soft[0], soft[1], soft[2]); this.uv.push(t[0], t[1]);
      this.c.push(tint[0], tint[1], tint[2]);
    };
    for (const i of [0, 1, 2, 0, 2, 3]) push(i);
    this.count++;
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeBoundingSphere();
    return g;
  }
}

// ── 实心内冠 ────────────────────────────────────────────────────────────────
// 树冠内部的一团「饱满叶团」：位移椭球（低频噪声让轮廓起伏不规则，不是标准圆球）
// + 顶点色上浅下深 + 按真实米数平铺的密叶底纹。外面再罩基线的叶簇卡片，负责边缘的叶片细节。
class CanopyBuilder {
  constructor() { this.p = []; this.n = []; this.uv = []; this.c = []; this.blobs = []; }
  // 从内冠中心 o 沿 d 方向打到最外层叶团表面的距离（射线与外推椭球求交，取最远交点）；无交返回 -1
  hit(o, d) {
    let best = -1;
    for (const { c, r } of this.blobs) {
      const px = (o[0] - c[0]) / r[0], py = (o[1] - c[1]) / r[1], pz = (o[2] - c[2]) / r[2];
      const vx = d[0] / r[0], vy = d[1] / r[1], vz = d[2] / r[2];
      const A = vx * vx + vy * vy + vz * vz, B = 2 * (px * vx + py * vy + pz * vz), C = px * px + py * py + pz * pz - 1;
      const disc = B * B - 4 * A * C;
      if (disc < 0) continue;
      const t = (-B + Math.sqrt(disc)) / (2 * A);
      if (t > best) best = t;
    }
    return best;
  }
  blob(center, rx, ry, rz, seed, segs = [12, 8], shade = 1) {
    this.blobs.push({ c: center, r: [rx, ry, rz] });
    const rng = makeRng(seed), ph = [rng() * TAU, rng() * TAU, rng() * TAU];
    const g = new THREE.SphereGeometry(1, segs[0], segs[1]);
    // 把球的两极转到侧面，避免俯视时贴图在树冠顶出现放射状收缩纹
    g.rotateX(0.95); g.rotateZ(0.55);
    const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv, idx = g.index.array;
    const col = [];
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const az = Math.atan2(z, x), lat = Math.asin(Math.max(-1, Math.min(1, y)));
      const nz = 1 + 0.13 * Math.sin(az * 3 + ph[0]) * Math.cos(lat * 2 + ph[1])
        + 0.07 * Math.sin(az * 5 - lat * 4 + ph[2]) + 0.05 * Math.sin(lat * 3 + ph[0] * 2)
        + 0.04 * Math.sin(az * 9 + lat * 7 + ph[1]) + 0.028 * Math.sin(lat * 11 - az * 4 + ph[2]);
      pos.setXYZ(i, x * rx * nz, (y < 0 ? y * 0.9 : y) * ry * nz, z * rz * nz);
      const t = Math.max(0, Math.min(1, y * 0.5 + 0.5));
      let sh = shade * (0.56 + 0.34 * t + 0.08 * y);
      sh *= 0.92 + 0.16 * Math.sin(x * 9.1 + y * 7.3 + z * 8.7 + ph[0]);
      sh = Math.max(0.36, Math.min(0.98, sh));
      col.push(sh * 0.955, sh, sh * 0.90);
    }
    g.computeVertexNormals();
    const ru = Math.max(2, Math.round(rx * 4.4)), rv = Math.max(2, Math.round(ry * 2.4));
    for (let k = 0; k < idx.length; k++) {
      const i = idx[k];
      this.p.push(pos.getX(i) + center[0], pos.getY(i) + center[1], pos.getZ(i) + center[2]);
      this.n.push(nor.getX(i), nor.getY(i), nor.getZ(i));
      this.uv.push(uv.getX(i) * ru, uv.getY(i) * rv);
      this.c.push(col[i * 3], col[i * 3 + 1], col[i * 3 + 2]);
    }
    g.dispose();
  }
  // 锥形内冠（雪松）：自下而上按 (1-t)^0.8 收径，贴合雪松分层侧枝的轮廓；表面同样带噪声起伏
  cone(base, rx, rz, h, seed, segs = [14, 7], shade = 1) {
    const rng = makeRng(seed), ph = [rng() * TAU, rng() * TAU, rng() * TAU];
    const g = new THREE.ConeGeometry(1, 1, segs[0], segs[1], true);
    g.translate(0, 0.5, 0);
    g.rotateY(rng() * TAU);
    const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv, idx = g.index.array;
    const col = [];
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const az = Math.atan2(z, x);
      // 原锥体 x/z 半径已是 (1-y)，先还原成单位圆方向再乘目标半径
      const r0 = Math.max(1e-4, Math.hypot(x, z));
      const nz = 1 + 0.11 * Math.sin(az * 5 + ph[0]) * Math.sin(y * 7 + ph[1]) + 0.07 * Math.sin(az * 3 + y * 11 + ph[2])
        + 0.08 * Math.sin(y * 33 + Math.sin(az * 2 + ph[0]) * 1.3);
      const taper = Math.pow(1 - y, 0.8);
      pos.setXYZ(i, (x / r0) * rx * taper * nz, y * h, (z / r0) * rz * taper * nz);
      let sh = shade * (0.52 + 0.42 * y);
      sh *= 0.92 + 0.16 * Math.sin(x * 8.3 + y * 9.1 + z * 7.7 + ph[0]);
      sh = Math.max(0.36, Math.min(0.98, sh));
      col.push(sh * 0.955, sh, sh * 0.90);
    }
    g.computeVertexNormals();
    const ru = Math.max(2, Math.round(rx * 4.2)), rv = Math.max(2, Math.round(h * 0.75));
    for (let k = 0; k < idx.length; k++) {
      const i = idx[k];
      this.p.push(pos.getX(i) + base[0], pos.getY(i) + base[1], pos.getZ(i) + base[2]);
      this.n.push(nor.getX(i), nor.getY(i), nor.getZ(i));
      this.uv.push(uv.getX(i) * ru, uv.getY(i) * rv);
      this.c.push(col[i * 3], col[i * 3 + 1], col[i * 3 + 2]);
    }
    g.dispose();
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeBoundingSphere();
    return g;
  }
}

// 弯曲枝条路径：dir 起始方向，lift 为每步重力/趋光修正，curl 为末端下垂/上翘，wobble 为逐段扰动幅度
function branchPath(p0, dir, len, segs, curl = 0, lift = [0, 0, 0], wobble = 0, rng = null) {
  const pts = [p0];
  let d = norm(dir), p = p0;
  for (let i = 1; i <= segs; i++) {
    const k = i / segs;
    const w = wobble && rng ? [(rng() - 0.5) * wobble, (rng() - 0.5) * wobble * 0.6, (rng() - 0.5) * wobble] : [0, 0, 0];
    d = norm([d[0] + lift[0] + w[0], d[1] + lift[1] + curl * 0.24 * k + w[1], d[2] + lift[2] + w[2]]);
    p = add(p, mul(d, len / segs));
    pts.push(p);
  }
  return { pts, dir: d };
}

function tintFor(sp, rng, y, base, top, upness, shade = 1) {
  const v = shade * (0.78 + 0.3 * upness) * (0.9 + rng() * 0.2);
  return [v * (0.96 + rng() * 0.08), v * (0.97 + rng() * 0.06), v * (0.9 + rng() * 0.12)];
}

// ── 阔叶（香樟 / 法桐）──────────────────────────────────────────────────────
function buildBroadleaf(sp, seed, lite) {
  const rng = makeRng(seed), wood = new WoodBuilder(), leaves = new LeafBuilder(), core = new CanopyBuilder();
  const hVar = 0.93 + rng() * 0.14;
  const H = sp.H * hVar, trunkH = sp.trunkH * hVar, trunkR = sp.trunkR * (0.92 + rng() * 0.16);
  const la = rng() * Math.PI * 2, lean = sp.lean * (0.4 + rng());
  const trunk = branchPath([0, 0, 0], [Math.sin(la) * lean, 1, Math.cos(la) * lean], trunkH, lite ? 3 : 5, (rng() - 0.5) * 0.22);
  const tr = trunk.pts.map((_, i) => i === 0 ? trunkR * 1.28 : trunkR * (1 - 0.36 * i / (trunk.pts.length - 1)));
  wood.tube(trunk.pts, tr, lite ? 5 : 6, sp.bark, 1, lite ? 0 : 1.2);
  const top = trunk.pts.at(-1);
  const crownH = H - trunkH, crownR = sp.crownR * (0.9 + rng() * 0.2);
  const center = [top[0], top[1] + crownH * 0.48, top[2]];
  const anchors = [], limbTips = [];
  core.blob(center, crownR * 0.78, crownH * 0.40, crownR * 0.78, seed + 11, lite ? [10, 6] : [12, 8]);
  const nLimb = lite ? Math.min(4, sp.limbs) : sp.limbs, az0 = rng() * Math.PI * 2;
  const trunkAt = (t) => { // 主干上 t∈[0,1] 处的点（沿折线弧长近似线性）
    const n = trunk.pts.length - 1, k = Math.min(n - 1, Math.floor(t * n)), f = t * n - k;
    return { p: mix3(trunk.pts[k], trunk.pts[k + 1], f), d: norm(sub(trunk.pts[k + 1], trunk.pts[k])) };
  };
  for (let i = 0; i < nLimb; i++) {
    const az = az0 + i / nLimb * Math.PI * 2 + (rng() - 0.5) * 0.5;
    // 主枝控制在树冠包络内：水平伸到冠幅 50–85%，竖直升到冠高 55–90%
    const hr = crownR * (0.5 + 0.36 * rng());
    const vr = crownH * (0.52 + 0.36 * rng());
    const len = Math.hypot(hr, vr);
    const elev = Math.atan2(hr, vr);
    const dir0 = [Math.sin(az) * Math.sin(elev), Math.cos(elev), Math.cos(az) * Math.sin(elev)];
    // 主枝错落着生在上段树干（0.62–1.0 高度），不再全部挤在同一个点
    const tStart = 0.62 + 0.38 * (i / Math.max(1, nLimb - 1)) + (rng() - 0.5) * 0.08;
    const attach = trunkAt(Math.max(0.55, Math.min(1, tStart)));
    const dir = norm([dir0[0] + attach.d[0] * 0.6, dir0[1], dir0[2] + attach.d[2] * 0.6]);
    const limb = branchPath(attach.p, dir, len, lite ? 2 : 4, -(0.1 + rng() * 0.14), [0, 0.026, 0], 0.22, rng);
    const lr = limb.pts.length;
    wood.tube(limb.pts, limb.pts.map((_, k) => trunkR * (0.56 - 0.1 * i / nLimb) * (1 - 0.82 * k / (lr - 1))), lite ? 3 : 4, sp.bark, 0.96);
    anchors.push({ p: limb.pts.at(-1), d: limb.dir });
    limbTips.push(limb.pts.at(-1));
    if (!lite) {
      anchors.push({ p: limb.pts[Math.floor(lr * 0.62)], d: limb.dir });
      anchors.push({ p: add(limb.pts.at(-1), mul(limb.dir, len * 0.16)), d: limb.dir, virtual: true });
    }
    const nSec = lite ? 2 : sp.secondary + (rng() < 0.35 ? 1 : 0);
    for (let j = 0; j < nSec; j++) {
      const t = 0.3 + (j / Math.max(1, nSec - 1)) * 0.66;
      const k = Math.min(lr - 2, Math.floor(t * (lr - 1))), f = t * (lr - 1) - k;
      const p0 = mix3(limb.pts[k], limb.pts[k + 1], f), ld = norm(sub(limb.pts[k + 1], limb.pts[k]));
      let side = cross(ld, [0, 1, 0]);
      if (Math.hypot(side[0], side[1], side[2]) < 0.05) side = [1, 0, 0];
      side = norm(side); const side2 = cross(side, ld);
      const phi = rng() * Math.PI * 2, ang = 0.66 + rng() * 0.55;
      const dir2 = norm([ld[0] * Math.cos(ang) + (side[0] * Math.cos(phi) + side2[0] * Math.sin(phi)) * Math.sin(ang),
        ld[1] * Math.cos(ang) + (side[1] * Math.cos(phi) + side2[1] * Math.sin(phi)) * Math.sin(ang) + 0.14,
        ld[2] * Math.cos(ang) + (side[2] * Math.cos(phi) + side2[2] * Math.sin(phi)) * Math.sin(ang)]);
      const len2 = len * 0.44 * (0.78 + rng() * 0.42);
      const sec = branchPath(p0, dir2, len2, lite ? 1 : 3, 0.08, [0, 0.02, 0], 0.18, rng);
      // 二级枝不再画木质部：现在被实心内冠完全包住，画出来只会在树冠外露出细枝
      anchors.push({ p: sec.pts.at(-1), d: sec.dir });
      if (sec.pts.length > 2) anchors.push({ p: sec.pts.at(-2), d: sec.dir });
      // 二级枝末端的虚拟延伸锚点：把叶簇推到树冠外缘
      anchors.push({ p: add(sec.pts.at(-1), mul(sec.dir, len2 * (lite ? 0.3 : 0.42))), d: sec.dir, virtual: true });
    }
  }
  // 枝梢处的叶团：每根主枝末端各鼓出一团，把枝梢包进内冠里，让轮廓随枝干起伏、不是一颗光球
  for (let i = 0; i < limbTips.length; i++) {
    const lc = mix3(center, limbTips[i], 0.72), lr = crownR * 0.48;
    core.blob(lc, lr, crownH * 0.26, lr, seed + 23 + i * 7, lite ? [8, 5] : [9, 6], 0.98);
  }
  // 叶片卡片全部贴在内冠外表面上：均匀取方向打到最外层叶团，落在表面（0~6% 外扩），
  // 不再用基线那套「沿虚拟锚点向外乱撒」的定位，杜绝脱离树冠、悬在半空的零散叶片。
  const target = lite ? sp.cardsLite : sp.cards;
  for (let i = 0; i < target; i++) {
    const yy = 1 - 2 * (i + 0.5) / target;
    const rad = Math.sqrt(Math.max(0, 1 - yy * yy));
    const az = i * 2.399963 + (rng() - 0.5) * 0.6;
    const d = norm([Math.cos(az) * rad, yy * 0.9 + 0.06, Math.sin(az) * rad]);
    let t = core.hit(center, d);
    if (t < 0) continue;
    t *= 0.985 + rng() * 0.07;
    const p = add(center, mul(d, t));
    const up = Math.max(0, Math.min(1, (p[1] - trunkH) / crownH));
    leaves.card(p, [d[0] + (rng() - 0.5) * 0.7, d[1] * 0.7 + 0.25 + rng() * 0.5, d[2] + (rng() - 0.5) * 0.7],
      sp.card * (lite ? 1.12 : 1) * (0.74 + rng() * 0.5), 1, Math.floor(rng() * 4), Math.floor(rng() * 4), rng() < 0.5,
      tintFor(sp, rng, p[1], 0, 0, up, 0.86 + 0.24 * up));
  }
  return { wood: wood.build(), leaves: leaves.build(), core: core.build() };
}

// ── 银杏：中央主干 + 轮生斜升侧枝，窄塔形树冠 ─────────────────────────────────
function buildGinkgo(sp, seed, lite) {
  const rng = makeRng(seed), wood = new WoodBuilder(), leaves = new LeafBuilder(), core = new CanopyBuilder();
  const H = sp.H * (0.93 + rng() * 0.14), R0 = sp.trunkR * (0.92 + rng() * 0.16);
  const leanA = rng() * Math.PI * 2, lean = sp.lean * (0.5 + rng());
  const trunk = branchPath([0, 0, 0], [Math.sin(leanA) * lean, 1, Math.cos(leanA) * lean], H * 0.90, lite ? 4 : 7, 0, [0, 0, 0]);
  wood.tube(trunk.pts, trunk.pts.map((_, i) => R0 * (i === 0 ? 1.25 : 1 - 0.93 * i / (trunk.pts.length - 1))), lite ? 4 : 6, sp.bark, 1, lite ? 0 : 1.2);
  const nB = lite ? 9 : sp.branches, az0 = rng() * Math.PI * 2;
  const cardsAt = [];
  for (let i = 0; i < nB; i++) {
    const t = 0.3 + 0.58 * (i + 0.5) / nB, y = H * t;
    const az = az0 + i * 2.399 + (rng() - 0.5) * 0.4;
    // 侧枝收短到内冠范围内，避免枝梢从锥形内冠里戳出来
    const len = (sp.crownR * (1.08 - 0.74 * t) + 0.3) * (0.82 + rng() * 0.36) * 0.52;
    const elev = 0.4 + 0.55 * t + rng() * 0.12;
    const dir = [Math.sin(az) * Math.cos(elev), Math.sin(elev), Math.cos(az) * Math.cos(elev)];
    const br = branchPath([Math.sin(az) * 0.04, y, Math.cos(az) * 0.04], dir, len, lite ? 1 : 3, 0.1, [0, 0.03, 0], 0.16, rng);
    if (!lite) wood.tube(br.pts, br.pts.map((_, k) => 0.075 * (1 - 0.68 * k / (br.pts.length - 1))), 3, sp.bark, 0.98);
    const n = lite ? sp.cardsLite / nB : sp.cards / nB;
    for (let c = 0; c < n; c++) {
      const tt = 0.3 + 0.78 * (c + 0.5) / n;
      const p = mix3(br.pts[0], br.pts.at(-1), Math.min(1, tt));
      cardsAt.push({ p: [p[0] + (rng() - 0.5) * 0.5, p[1] + (rng() - 0.3) * 0.4, p[2] + (rng() - 0.5) * 0.5], out: [Math.sin(az), Math.max(0.1, elev * 0.7), Math.cos(az)], up: t });
    }
  }
  for (let c = 0; c < (lite ? 6 : 16); c++) { // 顶部树冠
    const a = rng() * Math.PI * 2, rr = sp.crownR * 0.34 * rng();
    cardsAt.push({ p: [trunk.pts.at(-1)[0] + Math.sin(a) * rr, H * (0.9 + rng() * 0.12), trunk.pts.at(-1)[2] + Math.cos(a) * rr], out: [Math.sin(a), 1, Math.cos(a)], up: 1 });
  }
  // 窄长内冠：中段大核 + 顶尖小核（先建内冠，叶片卡片再贴到内冠外表面）
  const gt = trunk.pts.at(-1);
  const gco = [gt[0], H * 0.58, gt[2]];
  core.blob(gco, sp.crownR * 0.58, H * 0.31, sp.crownR * 0.58, seed + 11, lite ? [10, 6] : [12, 8], 0.98);
  core.blob([gt[0], H * 0.80, gt[2]], sp.crownR * 0.40, H * 0.15, sp.crownR * 0.40, seed + 29, lite ? [8, 5] : [9, 6], 1.02);
  const target = lite ? sp.cardsLite : sp.cards;
  for (let i = 0; i < target; i++) {
    const yy = 1 - 2 * (i + 0.5) / target;
    const rad = Math.sqrt(Math.max(0, 1 - yy * yy));
    const az = i * 2.399963 + (rng() - 0.5) * 0.6;
    const d = norm([Math.cos(az) * rad, yy, Math.sin(az) * rad]);
    let t = core.hit(gco, d);
    if (t < 0) continue;
    t *= 0.985 + rng() * 0.07;
    const p = add(gco, mul(d, t));
    const up = Math.max(0, Math.min(1, (p[1] - sp.trunkH) / (H - sp.trunkH)));
    leaves.card(p, [d[0] * 0.8 + (rng() - 0.5) * 0.7, d[1] * 0.5 + 0.45 + rng() * 0.5, d[2] * 0.8 + (rng() - 0.5) * 0.7],
      sp.card * (lite ? 1.12 : 1) * (0.75 + rng() * 0.5), 1, Math.floor(rng() * 4), Math.floor(rng() * 4), rng() < 0.5,
      tintFor(sp, rng, p[1], 0, 0, up, 0.9 + 0.2 * up));
  }
  return { wood: wood.build(), leaves: leaves.build(), core: core.build() };
}

// ── 桂花：低分枝多干，浑圆密冠 ────────────────────────────────────────────────
function buildOsmanthus(sp, seed, lite) {
  const rng = makeRng(seed), wood = new WoodBuilder(), leaves = new LeafBuilder(), core = new CanopyBuilder();
  const H = sp.H * (0.92 + rng() * 0.16), trunkH = sp.trunkH * (0.9 + rng() * 0.2), R0 = sp.trunkR * (0.92 + rng() * 0.18);
  const la = rng() * Math.PI * 2;
  const trunk = branchPath([0, 0, 0], [Math.sin(la) * 0.05, 1, Math.cos(la) * 0.05], trunkH, lite ? 2 : 3, 0.05);
  wood.tube(trunk.pts, trunk.pts.map((_, i) => R0 * (i === 0 ? 1.3 : 1 - 0.28 * i / (trunk.pts.length - 1))), lite ? 4 : 6, sp.bark, 1, lite ? 0 : 1.2);
  const top = trunk.pts.at(-1), crownH = H - trunkH, crownR = sp.crownR * (0.9 + rng() * 0.2);
  const center = [top[0], top[1] + crownH * 0.46, top[2]];
  const anchors = [], stemTips = [];
  const nStem = lite ? 3 : sp.stems, az0 = rng() * Math.PI * 2;
  for (let i = 0; i < nStem; i++) {
    const az = az0 + i / nStem * Math.PI * 2 + (rng() - 0.5) * 0.5;
    const elev = 0.42 + rng() * 0.3;
    const dir = [Math.sin(az) * Math.sin(elev), Math.cos(elev), Math.cos(az) * Math.sin(elev)];
    const len = crownH * (0.88 + rng() * 0.18);
    const stem = branchPath(top, dir, len, lite ? 2 : 3, 0.08, [0, 0.02, 0]);
    wood.tube(stem.pts, stem.pts.map((_, k) => R0 * 0.66 * (1 - 0.8 * k / (stem.pts.length - 1))), lite ? 3 : 4, sp.bark, 0.97);
    anchors.push({ p: stem.pts.at(-1), d: stem.dir });
    stemTips.push(stem.pts.at(-1));
    if (!lite) {
      for (let j = 0; j < 2; j++) {
        const tt = 0.45 + j * 0.3, p = mix3(stem.pts[0], stem.pts.at(-1), tt);
        anchors.push({ p: add(p, [(rng() - 0.5) * 1.2, 0.25, (rng() - 0.5) * 1.2]), d: dir });
      }
    }
  }
  // 浑圆内冠 + 每根枝梢一团（先建内冠，叶片卡片再贴到内冠外表面）
  core.blob(center, crownR * 0.80, crownH * 0.42, crownR * 0.80, seed + 11, lite ? [10, 6] : [12, 8]);
  for (let i = 0; i < stemTips.length; i++) {
    const lc = mix3(center, stemTips[i], 0.70), lr = crownR * 0.46;
    core.blob(lc, lr, crownH * 0.24, lr, seed + 31 + i * 5, lite ? [8, 5] : [9, 6], 0.98);
  }
  const target = lite ? sp.cardsLite : sp.cards;
  for (let i = 0; i < target; i++) {
    const yy = 1 - 2 * (i + 0.5) / target;
    const rad = Math.sqrt(Math.max(0, 1 - yy * yy));
    const az = i * 2.399963 + (rng() - 0.5) * 0.6;
    const d = norm([Math.cos(az) * rad, yy * 0.9 + 0.06, Math.sin(az) * rad]);
    let t = core.hit(center, d);
    if (t < 0) continue;
    t *= 0.985 + rng() * 0.07;
    const p = add(center, mul(d, t));
    const up = Math.max(0, Math.min(1, (p[1] - trunkH) / crownH));
    leaves.card(p, [d[0] + (rng() - 0.5) * 0.8, d[1] * 0.5 + 0.35 + rng() * 0.55, d[2] + (rng() - 0.5) * 0.8],
      sp.card * (lite ? 1.12 : 1) * (0.74 + rng() * 0.48), 1, Math.floor(rng() * 4), Math.floor(rng() * 4), rng() < 0.5,
      tintFor(sp, rng, p[1], 0, 0, up, 0.86 + 0.24 * up));
  }
  return { wood: wood.build(), leaves: leaves.build(), core: core.build() };
}

// ── 雪松：直干 + 分层平展（末端微垂）的侧枝 + 水平针叶层 ───────────────────────
function buildCedar(sp, seed, lite) {
  const rng = makeRng(seed), wood = new WoodBuilder(), leaves = new LeafBuilder(), core = new CanopyBuilder();
  const H = sp.H * (0.92 + rng() * 0.16), R0 = sp.trunkR * (0.94 + rng() * 0.14);
  const la = rng() * Math.PI * 2, lean = sp.lean * (0.4 + rng());
  const trunk = branchPath([0, 0, 0], [Math.sin(la) * lean, 1, Math.cos(la) * lean], H * 0.99, lite ? 5 : 9, 0, [0, 0, 0]);
  wood.tube(trunk.pts, trunk.pts.map((_, i) => R0 * (i === 0 ? 1.28 : Math.max(0.05, 1 - 0.96 * i / (trunk.pts.length - 1)))), lite ? 5 : 7, sp.bark, 1, lite ? 0 : 1.2);
  const tiers = lite ? 8 : sp.tiers, perTier = lite ? 3 : sp.perTier;
  const cards = [];
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1), y = sp.trunkH + (H * 0.985 - sp.trunkH) * t;
    const ti = Math.min(trunk.pts.length - 2, Math.floor(t * (trunk.pts.length - 1)));
    const ti2 = ti + 1, ft = t * (trunk.pts.length - 1) - ti;
    const tp = mix3(trunk.pts[ti], trunk.pts[ti2], ft);
    for (let j = 0; j < perTier; j++) {
      const az = i * 2.399 + j / perTier * Math.PI * 2 + (rng() - 0.5) * 0.4;
      const L = Math.max(0.3, sp.crownR * Math.pow(1 - t, 0.8) * (0.8 + rng() * 0.38));
      const droop = 0.1 + rng() * 0.14;
      const dir = [Math.sin(az) * Math.cos(droop), -Math.sin(droop) * 0.4, Math.cos(az) * Math.cos(droop)];
      const br = branchPath(tp, dir, L, lite ? 1 : 2, -(0.4 + rng() * 0.4), [0, -0.035, 0]);
      // 侧枝木质部不再画：被锥形内冠包住后只会在锥底露出枯枝
      const n = lite ? 2 : 4;
      for (let c = 0; c < n; c++) {
        const tt = 0.22 + 0.78 * (c / (n - 1 || 1));
        const p = mix3(br.pts[0], br.pts.at(-1), Math.min(1, tt));
        const size = sp.card * (lite ? 1.1 : 1) * (0.62 + 0.5 * (L / sp.crownR)) * (0.8 + rng() * 0.4);
        cards.push({ p: [p[0], p[1] + 0.12 * size, p[2]], az, t, size });
      }
    }
  }
  // 树尖
  for (let c = 0; c < (lite ? 3 : 7); c++) {
    const a = rng() * Math.PI * 2, rr = rng() * 0.3;
    cards.push({ p: [trunk.pts.at(-1)[0] + Math.sin(a) * rr, H * (0.93 + rng() * 0.08), trunk.pts.at(-1)[2] + Math.cos(a) * rr], az: a, t: 1, size: sp.card * 0.72 });
  }
  // 塔形内冠：单个收径圆锥，贴合雪松分层侧枝轮廓（底部最宽、梢部收尖）
  const ch = H - sp.trunkH;
  const bt = trunk.pts[0];
  const coneY = sp.trunkH + ch * 0.04, coneH = ch * 0.94, coneR = sp.crownR * 0.78;
  core.cone([bt[0], coneY, bt[2]], coneR, coneR, coneH, seed + 13, lite ? [10, 5] : [14, 7], 1);
  // 叶片卡片贴到锥面：按各自高度的锥径落在表面（低于锥底的几层抬到锥底），不再沿侧枝悬空外挑
  for (const c of cards) {
    const ty = Math.max(0.03, Math.min(1, (c.p[1] - coneY) / coneH));
    const py = coneY + ty * coneH;
    const rr = coneR * Math.pow(1 - ty, 0.8) * (0.95 + rng() * 0.08);
    const p = [bt[0] + Math.sin(c.az) * rr, py, bt[2] + Math.cos(c.az) * rr];
    leaves.card(p, [Math.sin(c.az) * 0.55 + (rng() - 0.5) * 0.45, 0.85 + rng() * 0.35, Math.cos(c.az) * 0.55 + (rng() - 0.5) * 0.45],
      c.size, 1, Math.floor(rng() * 4), Math.floor(rng() * 4), rng() < 0.5, tintFor(sp, rng, p[1], 0, 0, 0.45 + 0.55 * c.t, 0.86 + 0.24 * c.t));
  }
  return { wood: wood.build(), leaves: leaves.build(), core: core.build() };
}

// ── 灌木球（绿篱单元）：基准冠幅半径 0.72m、高 1.0m ────────────────────────────
function buildShrub(seed, lite) {
  const rng = makeRng(seed), wood = new WoodBuilder(), leaves = new LeafBuilder();
  const R = SHRUB_SPECIES.R, H = SHRUB_SPECIES.H;
  if (!lite) {
    for (let i = 0; i < 4; i++) {
      const az = rng() * Math.PI * 2, elev = 0.55 + rng() * 0.4;
      const len = 0.5 + rng() * 0.25;
      const st = branchPath([0, 0, 0], [Math.sin(az) * Math.sin(elev), Math.cos(elev), Math.cos(az) * Math.sin(elev)], len, 2, 0.1);
      wood.tube(st.pts, st.pts.map((_, k) => 0.035 * (1 - 0.7 * k / 2)), 3, [0.27, 0.21, 0.16], 1);
    }
  }
  const n = lite ? 22 : 54;
  const center = [0, H * 0.4, 0];
  for (let i = 0; i < n; i++) {
    const y01 = (i + 0.5) / n;
    const phi = Math.acos(1 - 1.15 * y01); // 0..~1.5 rad 自顶向下包络
    const az = i * 2.399 + rng();
    const rr = 0.86 + rng() * 0.16;
    const sp = Math.sin(phi), cp = Math.cos(phi);
    const p = [Math.sin(az) * sp * R * rr, H * (0.42 + 0.52 * cp) * rr, Math.cos(az) * sp * R * rr];
    const out = norm([p[0] - center[0], (p[1] - center[1]) * 0.8 + 0.25, p[2] - center[2]]);
    const size = (lite ? 0.68 : 0.66) * (0.82 + rng() * 0.42);
    const v = 0.74 + 0.3 * cp;
    leaves.card([p[0] + out[0] * 0.12, p[1] + out[1] * 0.1, p[2] + out[2] * 0.12], [out[0] + (rng() - 0.5) * 0.7, 0.5 + rng() * 0.5, out[2] + (rng() - 0.5) * 0.7],
      size, 1, Math.floor(rng() * 4), Math.floor(rng() * 4), rng() < 0.5, [v * (0.96 + rng() * 0.08), v * (0.97 + rng() * 0.07), v * (0.9 + rng() * 0.12)]);
  }
  // 中心补几片避免露空
  for (let i = 0; i < (lite ? 3 : 10); i++) {
    const az = rng() * Math.PI * 2;
    leaves.card([Math.sin(az) * 0.14, H * (0.45 + rng() * 0.3), Math.cos(az) * 0.14], [Math.sin(az), 0.9, Math.cos(az)], 0.6, 1, Math.floor(rng() * 4), 0, false, [0.78, 0.8, 0.74]);
  }
  return { wood: lite ? null : wood.build(), leaves: leaves.build() };
}

// 季节换色：叶簇/内冠贴图本身是绿色，单靠 instanceColor 相乘只会变暗发灰。
// 在 map 采样后按亮度重映射到季节色，保留叶片明暗和纹理细节，颜色可按树种单独控制。
function seasonHook(mat) {
  const season = { mix: { value: 0 }, color: { value: new THREE.Color(0xffffff) } };
  mat.userData.season = season;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSeasonMix = season.mix;
    shader.uniforms.uSeasonColor = season.color;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uSeasonMix;\nuniform vec3 uSeasonColor;')
      .replace('#include <map_fragment>', `#include <map_fragment>
#ifdef USE_MAP
        float seasonLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        diffuseColor.rgb = mix(diffuseColor.rgb, uSeasonColor * (0.42 + 2.6 * seasonLum), uSeasonMix);
#endif`);
  };
  mat.customProgramCacheKey = () => 'season-hook';
  return mat;
}

let library = null;
export function getTreeLibrary() {
  if (library) return library;
  const atlases = buildFoliageAtlases();
  const canopyTiles = buildCanopyTiles();
  const matWood = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0, side: THREE.DoubleSide });
  const matCanopy = {};
  for (const key of Object.keys(canopyTiles)) {
    matCanopy[key] = seasonHook(new THREE.MeshStandardMaterial({ map: canopyTiles[key], vertexColors: true, roughness: 0.9, metalness: 0, side: THREE.DoubleSide }));
  }
  const matLeaf = {};
  for (const key of Object.keys(atlases)) {
    matLeaf[key] = seasonHook(new THREE.MeshStandardMaterial({
      map: atlases[key], alphaTest: 0.46, side: THREE.DoubleSide, roughness: 0.86, metalness: 0, vertexColors: true,
    }));
  }
  const hero = {}, lite = {};
  for (const [key, sp] of Object.entries(TREE_SPECIES)) {
    const variants = key === 'camphor' ? 3 : 2;
    hero[key] = Array.from({ length: variants }, (_, i) =>
      sp.kind === 'broadleaf' ? buildBroadleaf(sp, 101 + i * 37, false)
        : sp.kind === 'upright' ? buildGinkgo(sp, 101 + i * 37, false)
          : sp.kind === 'dome' ? buildOsmanthus(sp, 101 + i * 37, false)
            : buildCedar(sp, 101 + i * 37, false));
    lite[key] = sp.kind === 'broadleaf' ? buildBroadleaf(sp, 211, true)
      : sp.kind === 'upright' ? buildGinkgo(sp, 211, true)
        : sp.kind === 'dome' ? buildOsmanthus(sp, 211, true)
          : buildCedar(sp, 211, true);
  }
  const shrub = { hero: [buildShrub(301, false), buildShrub(419, false)], lite: buildShrub(521, true) };
  library = { atlases, canopyTiles, matWood, matLeaf, matCanopy, hero, lite, shrub, tuft: buildTuft() };
  return library;
}

// ── 树池草丛：3 片交叉竖直面片（tuft 图集第 0 格，根部在图格底部）────────────────
function buildTuft() {
  const pos = [], nor = [], uv = [], col = [], W = 1.0, H = 0.92;
  const uvRect = [[0.008, 0.508], [0.492, 0.508], [0.492, 0.992], [0.008, 0.992]];
  for (let i = 0; i < 3; i++) {
    const a = i * Math.PI / 3, dx = Math.cos(a) * W / 2, dz = Math.sin(a) * W / 2;
    const corners = [[-dx, 0, -dz], [dx, 0, dz], [dx, H, dz], [-dx, H, -dz]];
    for (const k of [0, 1, 2, 0, 2, 3]) {
      const c = corners[k];
      pos.push(c[0], c[1], c[2]); nor.push(0, 0.82, 0.57); uv.push(uvRect[k][0], uvRect[k][1]); col.push(1, 1, 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}





