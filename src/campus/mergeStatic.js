import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// 需要 uv 的贴图槽位：只有这些材质才保留 uv 属性
const TEXTURE_KEYS = [
  'map', 'alphaMap', 'aoMap', 'bumpMap', 'displacementMap', 'emissiveMap',
  'lightMap', 'metalnessMap', 'normalMap', 'roughnessMap', 'specularMap',
  'clearcoatMap', 'clearcoatNormalMap', 'clearcoatRoughnessMap',
  'sheenColorMap', 'sheenRoughnessMap', 'transmissionMap', 'thicknessMap',
  'iridescenceMap', 'iridescenceThicknessMap', 'anisotropyMap',
];

// 静态白模合并：把「同一材质 + 同一建筑」的网格烘焙到根节点坐标系后合成一个网格，
// 大幅减少 draw call。多材质网格、InstancedMesh、非 Mesh 对象（线框/标签）原样保留。
// 合并后 userData 仍指向原建筑对象，点击拾取信息不丢失。
export function mergeStatic(root) {
  root.updateMatrixWorld(true);
  const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();

  const buckets = new Map();
  root.traverse((object) => {
    if (!object.isMesh || object.isInstancedMesh) return;
    if (Array.isArray(object.material)) return;
    if (!object.material) return;
    const id = (object.userData && object.userData.id) || '';
    const key = `${object.material.uuid}|${id}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { material: object.material, userData: object.userData, items: [] };
      buckets.set(key, bucket);
    }
    bucket.items.push(object);
  });

  const mergedMeshes = [];

  for (const bucket of buckets.values()) {
    // 单个网格没有合并收益，保留原状（已合并过的楼层不会被重复烘焙）
    if (bucket.items.length < 2) continue;

    const keepUv = needsUv(bucket.material);
    const keepColor = bucket.material.vertexColors === true;
    const geometries = [];

    for (const mesh of bucket.items) {
      const source = mesh.geometry;
      let geometry = source.index ? source.toNonIndexed() : source.clone();
      if (!geometry.attributes.normal) geometry.computeVertexNormals();
      geometry.clearGroups();

      // 统一属性集合，避免 mergeGeometries 因属性不一致返回 null
      for (const name of Object.keys(geometry.attributes)) {
        if (name === 'position' || name === 'normal') continue;
        if (name === 'uv' && keepUv) continue;
        if (name === 'color' && keepColor) continue;
        geometry.deleteAttribute(name);
      }

      const local = new THREE.Matrix4().multiplyMatrices(toRoot, mesh.matrixWorld);
      geometry.applyMatrix4(local);
      geometries.push(geometry);
    }

    const merged = mergeGeometries(geometries, false);
    for (const geometry of geometries) geometry.dispose();
    if (!merged) continue;

    const mesh = new THREE.Mesh(merged, bucket.material);
    mesh.userData = bucket.userData || {};
    mesh.castShadow = bucket.items.some((item) => item.castShadow);
    mesh.receiveShadow = bucket.items.some((item) => item.receiveShadow);
    mergedMeshes.push(mesh);

    for (const item of bucket.items) item.parent.remove(item);
  }

  for (const mesh of mergedMeshes) root.add(mesh);
  return mergedMeshes;
}

function needsUv(material) {
  return TEXTURE_KEYS.some((key) => Boolean(material[key]));
}
