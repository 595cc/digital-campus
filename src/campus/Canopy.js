import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// 树冠：用位移噪声球体团簇（阔叶）与带齿边层叠锥体（雪松）拼成，顶点色给出内暗外亮的体积感。
// 网格为索引几何 + computeVertexNormals，表面平滑，去除原来的硬多面体低模感。
// 冠幅受 GreenSite 净距约束，外廓尺寸与原低模保持一致。
function blob(x, y, z, r, h, seed) {
  const g = new THREE.SphereGeometry(1, 12, 9);
  const pos = g.attributes.position;
  const colors = [];
  for (let i = 0; i < pos.count; i++) {
    const a = pos.getX(i), b = pos.getY(i), c = pos.getZ(i);
    const n = 1 + .10 * Math.sin(a * 3.1 + seed) + .07 * Math.sin(b * 4.3 + c * 2.2 + seed * 1.7) + .05 * Math.sin(c * 5.1 + a * 1.9 + seed * .6);
    pos.setXYZ(i, x + a * r * n, y + b * h * n, z + c * r * n);
    const shade = (.66 + .30 * (b * .5 + .5)) * (.82 + .24 * Math.max(0, b)) * (1 + .08 * Math.sin(seed));
    colors.push(shade * (.97 + .11 * b), shade, shade * (1 - .17 * b));
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return g;
}

export function canopy(evergreen) {
  const parts = [];
  if (evergreen) {
    for (let i = 0; i < 5; i++) {
      const radius = 3.3 - i * .5;
      const g = new THREE.ConeGeometry(radius, 4.6 - i * .42, 12, 1);
      const p = g.attributes.position;
      const colors = [];
      for (let k = 0; k < p.count; k++) {
        const a = p.getX(k), b = p.getY(k), c = p.getZ(k);
        const ang = Math.atan2(a, c);
        const d = 1 + .12 * Math.cos(3 * ang + i * 1.3) + .06 * Math.sin(5 * ang + i);
        p.setXYZ(k, a * d, 3.95 + i * 1.42 + b + .3 * Math.sin(2 * ang + i), c * d);
        const v = (b > 0 ? 1 : .58) * (.66 + i * .11);
        colors.push(v * .76, v, v * 1.04);
      }
      g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      parts.push(g);
    }
  } else {
    for (let i = 0; i < 7; i++) {
      const angle = i * 2.4;
      parts.push(blob(Math.sin(angle) * 1.55, 5.05 + .3 * i, Math.cos(angle) * 1.5, 1.9, 1.8, i * 5 + .7));
    }
    parts.push(blob(.15, 7.15, -.2, 2.25, 2.0, 5.3));
  }
  const crown = mergeGeometries(parts);
  crown.computeVertexNormals();
  parts.forEach(g => g.dispose());
  return crown;
}