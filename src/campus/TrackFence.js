import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { heightAt } from './Terrain.js';
import { createTrackFenceLayout } from './TrackSite.js';

// 实体立柱和横杆 + 带镂空的菱形网面，近看可透视，不用实心墙代替围栏。
function chainLinkTexture() {
  const size = 64, data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x + 0.5) / size, v = (y + 0.5) / size;
    const d = Math.min(Math.abs(u + v - Math.round(u + v)), Math.abs(u - v - Math.round(u - v)));
    const offset = (y * size + x) * 4;
    data[offset] = data[offset + 1] = data[offset + 2] = 255;
    data[offset + 3] = Math.round(255 * Math.max(0, Math.min(1, (0.031 - d) / 0.015)));
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter; texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true; texture.needsUpdate = true;
  return texture;
}

export class TrackFence {
  constructor(parent, track, stand, roads) {
    this.layout = createTrackFenceLayout(track, stand, roads);
    this.group = new THREE.Group(); this.group.name = 'track-fence-' + track.id; parent.add(this.group);
    const steel = new THREE.MeshStandardMaterial({ color: 0x5c6666, roughness: 0.7, metalness: 0.35 });
    const net = new THREE.MeshStandardMaterial({ color: 0x566362, map: chainLinkTexture(), alphaTest: 0.01,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.82, metalness: 0.2 });
    const frames = [], positions = [], uv = [], posts = [];
    const pipe = (a, b, radius) => {
      const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b), delta = end.clone().sub(start);
      const geometry = new THREE.CylinderGeometry(radius, radius, delta.length(), 8);
      geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize()));
      geometry.translate(...start.add(end).multiplyScalar(0.5).toArray()); frames.push(geometry);
    };
    const point = p => [p[0], heightAt(...p) + 0.30, p[1]];
    for (const run of this.layout.runs) {
      const samples = [run[0]];
      for (let i = 1; i < run.length; i++) {
        const a = run[i - 1], b = run[i], count = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / this.layout.postSpacing);
        for (let k = 1; k <= count; k++) samples.push(a.map((v, j) => v + (b[j] - v) * k / count));
      }
      let distance = 0;
      for (let i = 0; i < samples.length; i++) {
        const a = point(samples[i]), h = this.layout.height;
        pipe([a[0], a[1] - 0.16, a[2]], [a[0], a[1] + h + 0.045, a[2]], i === 0 || i === samples.length - 1 ? 0.06 : 0.042);
        posts.push(samples[i]);
        if (!i) continue;
        const b = point(samples[i - 1]), length = Math.hypot(a[0] - b[0], a[2] - b[2]);
        for (const level of [0.08, h - 0.02]) pipe([a[0], a[1] + level, a[2]], [b[0], b[1] + level, b[2]], 0.026);
        const vertices = [[b[0], b[1] + 0.08, b[2]], [a[0], a[1] + 0.08, a[2]], [a[0], a[1] + h - 0.02, a[2]], [b[0], b[1] + h - 0.02, b[2]]];
        const texcoords = [[distance / 0.12, 0], [(distance + length) / 0.12, 0], [(distance + length) / 0.12, (h - 0.1) / 0.14], [distance / 0.12, (h - 0.1) / 0.14]];
        for (const k of [0, 1, 2, 0, 2, 3]) { positions.push(...vertices[k]); uv.push(...texcoords[k]); }
        distance += length;
      }
    }
    this.posts = posts;
    const frameMesh = new THREE.Mesh(mergeGeometries(frames), steel); frames.forEach(g => g.dispose());
    frameMesh.name = 'track-fence-frame'; frameMesh.castShadow = frameMesh.receiveShadow = true; this.group.add(frameMesh);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geometry.computeVertexNormals();
    const netMesh = new THREE.Mesh(geometry, net); netMesh.name = 'track-fence-chainlink'; this.group.add(netMesh);
    // 入口铺面连接主干道：在入口 0.30m、道路 0.22m 的面层之间平顺过渡。
    const paving = this.layout.gate.paving.map((p, i) => [p[0], heightAt(...p) + (i < 2 ? 0.305 : 0.225), p[1]]);
    const pavingPositions = [];
    for (let triangle of [[0, 1, 2], [0, 2, 3]]) {
      const [a, b, c] = triangle.map(i => paving[i]);
      if ((b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) < 0) triangle = [triangle[0], triangle[2], triangle[1]];
      for (const i of triangle) pavingPositions.push(...paving[i]);
    }
    const pavingGeometry = new THREE.BufferGeometry(); pavingGeometry.setAttribute('position', new THREE.Float32BufferAttribute(pavingPositions, 3)); pavingGeometry.computeVertexNormals();
    const entry = new THREE.Mesh(pavingGeometry, new THREE.MeshStandardMaterial({ color: 0xb0b2ad, roughness: 0.95 }));
    entry.name = 'track-fence-entry'; entry.receiveShadow = true; this.group.add(entry);
  }
}
