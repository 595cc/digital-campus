import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { entranceLayout, forecourtLayout } from './SiteLayout.js';
import { heightAt } from './Terrain.js';

const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

// 铺装属于场地，单独贴地，不参与整栋楼的地坪抬升或建筑拾取。
export function addForecourts(group, campus, roads, buildings) {
  const courts = buildings.map(entranceLayout).filter(Boolean).map(entry => forecourtLayout(entry, roads));
  const paving = [], joints = [], supports = [];
  const elevation = (court, x, z, offset) => {
    const ground = heightAt(x, z);
    const lift = campus?.lifts?.get(court.id)?.lift || 0;
    const d = Math.max(0, (x - court.start[0]) * court.entry.outward[0] + (z - court.start[1]) * court.entry.outward[1]);
    const blend = Math.max(0, 1 - d / Math.max(1, court.depth));
    // 台阶口整条边共用建筑地坪，向外渐变到当地地面，避免横坡把一侧铺面抬离台阶。
    return ground + 0.224 + (lift - ground) * blend + offset;
  };
  const surface = (polygon, court, offset = 0, underside = false) => {
    const indices = THREE.ShapeUtils.triangulateShape(polygon.map(([x, z]) => new THREE.Vector2(x, -z)), []);
    const positions = [];
    const triangle = (a, b, c, level = 0) => {
      const longest = Math.max(Math.hypot(a[0] - b[0], a[1] - b[1]), Math.hypot(b[0] - c[0], b[1] - c[1]), Math.hypot(c[0] - a[0], c[1] - a[1]));
      if (longest > 5 && level < 6) {
        const ab = mix(a, b, 0.5), bc = mix(b, c, 0.5), ca = mix(c, a, 0.5);
        triangle(a, ab, ca, level + 1); triangle(ab, b, bc, level + 1);
        triangle(ca, bc, c, level + 1); triangle(ab, bc, ca, level + 1);
        return;
      }
      for (const [x, z] of (underside ? [a, c, b] : [a, b, c])) positions.push(x, underside ? heightAt(x, z) - 0.20 : elevation(court, x, z, offset), z);
    };
    for (const face of indices) triangle(...face.map(index => polygon[index]));
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    return geometry;
  };
  // 坡地上抬高的铺装必须有侧壁和底面，不能只悬着一张面片。
  const support = (polygon, court) => {
    supports.push(surface(polygon, court, 0, true));
    const positions = [];
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i], b = polygon[(i + 1) % polygon.length];
      const count = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2));
      const at = (t, top) => {
        const [x, z] = mix(a, b, t);
        return [x, top ? elevation(court, x, z, 0) : heightAt(x, z) - 0.20, z];
      };
      for (let k = 0; k < count; k++) {
        const p = at(k / count, true), q = at((k + 1) / count, true), r = at((k + 1) / count, false), s = at(k / count, false);
        positions.push(...p, ...r, ...q, ...p, ...s, ...r);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals(); supports.push(geometry);
  };
  const joint = (a, b, court) => {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 0.01) return;
    const dx = (b[0] - a[0]) / length, dz = (b[1] - a[1]) / length, half = 0.035;
    joints.push(surface([[a[0] - dz * half, a[1] + dx * half], [b[0] - dz * half, b[1] + dx * half],
      [b[0] + dz * half, b[1] - dx * half], [a[0] + dz * half, a[1] - dx * half]], court, 0.008));
  };
  for (const court of courts) {
    for (const polygon of court.polygons) {
      paving.push(surface(polygon, court));
      support(polygon, court);
      const [a, b, c, d] = polygon;
      const width = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const depth = Math.max(Math.hypot(d[0] - a[0], d[1] - a[1]), Math.hypot(c[0] - b[0], c[1] - b[1]));
      const columns = Math.max(1, Math.round(width / 5)), rows = Math.max(1, Math.round(depth / 3));
      for (let i = 1; i < columns; i++) joint(mix(a, b, i / columns), mix(d, c, i / columns), court);
      for (let i = 1; i < rows; i++) joint(mix(a, d, i / rows), mix(b, c, i / rows), court);
    }
  }
  for (const [name, geometries, color] of [['paving', paving, 0xd0cec8], ['joints', joints, 0xadafaa], ['supports', supports, 0xbfbeb9]]) {
    if (!geometries.length) continue;
    const geometry = mergeGeometries(geometries);
    geometries.forEach(item => item.dispose());
    const material = new THREE.MeshStandardMaterial({ color, roughness: 0.96, side: name === 'supports' ? THREE.DoubleSide : THREE.FrontSide });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'entrance-' + name;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return courts;
}
