import * as THREE from 'three';

// ── 全场景静态合批 ──────────────────────────────────────────────────────────
// 目标：把 draw call 从「网格数」压到「渲染状态数」（实测 811 → 约 60）。
//
// 做法：
//  1. 纯色不透明材质（MeshStandard / MeshBasic）按「类型 + side + roughness + metalness」分桶，
//     颜色写进顶点色，一个桶 = 一个 draw call；
//  2. 带贴图材质按「贴图源 + side + roughness + metalness + wrap + colorSpace」分桶，
//     贴图自身的 repeat / offset / rotation 烘进 UV，颜色同样写进顶点色；
//  3. 纯色 InstancedMesh 展开成普通几何并入对应桶（颜色 = 材质色 × 实例色）；
//  4. Line 按材质合并成 LineSegments。
//
// 不动：Sprite（楼名标签）、透明 / alphaTest 材质（需要逐对象排序）、
//       不可见对象（合批会让它变成可见）、阴影开关（按桶取并集）。
const _m = new THREE.Matrix4();
const _n = new THREE.Matrix3();
const _c = new THREE.Color();

function isBatchable(material) {
  if (!material || Array.isArray(material)) return false;
  if (material.visible === false) return false;
  if (material.transparent) return false;
  if (material.alphaTest > 0) return false;
  return material.type === 'MeshStandardMaterial' || material.type === 'MeshBasicMaterial';
}

// 同一张图像（canvas / img）可能被多个 Texture 对象各自持有 source，按图像本身归并
const imageIds = new WeakMap();
let nextImageId = 0;
function imageId(image) {
  if (!image) return 'none';
  let id = imageIds.get(image);
  if (id === undefined) {
    id = ++nextImageId;
    imageIds.set(image, id);
  }
  return id;
}

function bucketKey(material) {
  const side = material.side;
  const r = material.roughness ?? 0;
  const m = material.metalness ?? 0;
  if (material.map) {
    const map = material.map;
    return `tex|img${imageId(map.image)}|s${side}|r${r}|m${m}|w${map.wrapS}_${map.wrapT}|cs${map.colorSpace}|fy${map.flipY}`;
  }
  return `${material.type === 'MeshBasicMaterial' ? 'basic' : 'std'}|s${side}|r${r}|m${m}`;
}

function vertexCount(geometry) {
  return geometry.index ? geometry.index.count : geometry.attributes.position.count;
}

// 取属性的裸 Float32Array；交错缓冲 / 非浮点类型先拷成普通数组（极少见路径）
function plainArray(attribute, itemSize) {
  const array = attribute.array;
  if (!attribute.isInterleavedBufferAttribute && array instanceof Float32Array && attribute.itemSize === itemSize) {
    return array;
  }
  const count = attribute.count;
  const out = new Float32Array(count * itemSize);
  for (let i = 0; i < count; i++) {
    out[i * itemSize] = attribute.getX(i);
    out[i * itemSize + 1] = attribute.getY(i);
    if (itemSize === 3) out[i * itemSize + 2] = attribute.getZ(i);
  }
  return out;
}

// 祖先链上有不可见节点的对象不参与合批
function hiddenInTree(object, root) {
  for (let node = object; node && node !== root; node = node.parent) {
    if (node.visible === false) return true;
  }
  return false;
}

export function mergeStatic(root) {
  root.updateMatrixWorld(true);

  const buckets = new Map();
  const lineBuckets = new Map();
  const sources = [];
  const removed = [];

  const addSource = (material, object, matrix, color, geometry, start = 0, count = vertexCount(geometry)) => {
    if (material.map && typeof material.map.updateMatrix !== 'function') {
      console.warn('[merge] 贴图不是 Texture，跳过：', material.type, material.map, object.name);
      return;
    }
    const key = bucketKey(material);
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { key, material, map: material.map || null, count: 0, cast: false, receive: false, cursor: 0 };
      buckets.set(key, bucket);
    }
    bucket.cast = bucket.cast || object.castShadow;
    bucket.receive = bucket.receive || object.receiveShadow;
    bucket.count += count;
    let uvMatrix = null;
    if (material.map) {
      material.map.updateMatrix();
      uvMatrix = material.map.matrix.clone();
    }
    sources.push({ bucket, material, geometry, matrix, color, uvMatrix, start, count });
  };

  root.traverse((object) => {
    if (object === root) return;
    if (object.isSprite || object.isPoints) return;

    if (object.isLine) {
      const material = object.material;
      if (!material || Array.isArray(material) || material.visible === false) return;
      if (hiddenInTree(object, root)) return;
      let bucket = lineBuckets.get(material.uuid);
      if (!bucket) {
        bucket = { material, positions: [], objects: [] };
        lineBuckets.set(material.uuid, bucket);
      }
      bucket.objects.push(object);
      removed.push(object);
      return;
    }

    if (object.isInstancedMesh) {
      if (!isBatchable(object.material)) return;
      if (hiddenInTree(object, root)) return;
      const geometry = object.geometry;
      if (!geometry.attributes.normal) geometry.computeVertexNormals();
      for (let i = 0; i < object.count; i++) {
        object.getMatrixAt(i, _m);
        const matrix = new THREE.Matrix4().multiplyMatrices(object.matrixWorld, _m);
        const color = object.material.color.clone();
        if (object.instanceColor) {
          object.getColorAt(i, _c);
          color.multiply(_c);
        }
        addSource(object.material, object, matrix, color, geometry);
      }
      removed.push(object);
      return;
    }

    if (!object.isMesh) return;
    if (hiddenInTree(object, root)) return;

    const geometry = object.geometry;
    if (!geometry || !geometry.attributes.position) return;
    if (!geometry.attributes.normal) geometry.computeVertexNormals();

    // 多材质网格（如 ExtrudeGeometry 的「屋顶 + 立面」）：按 geometry.groups 拆成单材质源
    if (Array.isArray(object.material)) {
      if (!geometry.groups || !geometry.groups.length) return;
      for (const group of geometry.groups) {
        const material = object.material[group.materialIndex];
        if (!isBatchable(material)) continue;
        addSource(material, object, object.matrixWorld.clone(), material.color.clone(), geometry, group.start, group.count);
      }
      removed.push(object);
      return;
    }

    if (!isBatchable(object.material)) return;
    addSource(object.material, object, object.matrixWorld.clone(), object.material.color.clone(), geometry);
    removed.push(object);
  });

  // ── 几何烘焙：逐桶分配定长数组，再把每个源按世界矩阵写入 ──────────────────
  for (const bucket of buckets.values()) {
    bucket.positions = new Float32Array(bucket.count * 3);
    bucket.normals = new Float32Array(bucket.count * 3);
    bucket.colors = new Float32Array(bucket.count * 3);
    bucket.uvs = bucket.map ? new Float32Array(bucket.count * 2) : null;
  }

  for (const source of sources) {
    const { bucket, material, geometry, matrix, color, uvMatrix } = source;
    const position = plainArray(geometry.attributes.position, 3);
    const normal = plainArray(geometry.attributes.normal, 3);
    const uv = geometry.attributes.uv ? plainArray(geometry.attributes.uv, 2) : null;
    const index = geometry.index ? geometry.index.array : null;
    // 源几何体自带顶点色且材质开启了 vertexColors 时，颜色要相乘（地形网格靠它上色）
    const srcColor =
      material.vertexColors && geometry.attributes.color
        ? plainArray(geometry.attributes.color, 3)
        : null;
    const { start, count } = source;
    const e = matrix.elements;
    _n.getNormalMatrix(matrix);
    const ne = _n.elements;
    const te = uvMatrix ? uvMatrix.elements : null;
    const positions = bucket.positions;
    const normals = bucket.normals;
    const colors = bucket.colors;
    const uvs = bucket.uvs;
    const cr = color.r;
    const cg = color.g;
    const cb = color.b;

    let p = bucket.cursor * 3;
    let u = bucket.cursor * 2;
    for (let k = start; k < start + count; k++) {
      const o = (index ? index[k] : k) * 3;
      const x = position[o];
      const y = position[o + 1];
      const z = position[o + 2];
      positions[p] = e[0] * x + e[4] * y + e[8] * z + e[12];
      positions[p + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
      positions[p + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];

      const nx = normal[o];
      const ny = normal[o + 1];
      const nz = normal[o + 2];
      const tx = ne[0] * nx + ne[3] * ny + ne[6] * nz;
      const ty = ne[1] * nx + ne[4] * ny + ne[7] * nz;
      const tz = ne[2] * nx + ne[5] * ny + ne[8] * nz;
      const len = Math.sqrt(tx * tx + ty * ty + tz * tz) || 1;
      normals[p] = tx / len;
      normals[p + 1] = ty / len;
      normals[p + 2] = tz / len;

      if (srcColor) {
        colors[p] = cr * srcColor[o];
        colors[p + 1] = cg * srcColor[o + 1];
        colors[p + 2] = cb * srcColor[o + 2];
      } else {
        colors[p] = cr;
        colors[p + 1] = cg;
        colors[p + 2] = cb;
      }

      if (uvs && uv) {
        const uo = (o / 3) * 2;
        const uu = uv[uo];
        const vv = uv[uo + 1];
        uvs[u] = te[0] * uu + te[3] * vv + te[6];
        uvs[u + 1] = te[1] * uu + te[4] * vv + te[7];
      }
      p += 3;
      u += 2;
    }
    bucket.cursor += count;
  }

  const merged = [];

  for (const bucket of buckets.values()) {
    if (bucket.count === 0) continue;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(bucket.positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(bucket.normals, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(bucket.colors, 3));
    if (bucket.uvs) geometry.setAttribute('uv', new THREE.BufferAttribute(bucket.uvs, 2));
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();

    const source = bucket.material;
    const material = new source.constructor({
      color: 0xffffff,
      vertexColors: true,
      side: source.side,
      roughness: source.roughness,
      metalness: source.metalness,
    });
    if (bucket.map) {
      // 贴图变换已烘进 UV，桶材质用单位变换的贴图副本（共享同一张图像，不重复上传）
      const map = bucket.map.clone();
      map.repeat.set(1, 1);
      map.offset.set(0, 0);
      map.center.set(0, 0);
      map.rotation = 0;
      map.needsUpdate = true;
      material.map = map;
    }

    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = bucket.cast;
    mesh.receiveShadow = bucket.receive;
    mesh.name = `batch:${bucket.key}`;
    root.add(mesh);
    merged.push(mesh);
  }

  // ── 线：按材质合并成 LineSegments ────────────────────────────────────────
  for (const bucket of lineBuckets.values()) {
    const positions = [];
    for (const object of bucket.objects) {
      const attribute = object.geometry.attributes.position;
      if (!attribute) continue;
      const e = object.matrixWorld.elements;
      const point = (i) => {
        const x = attribute.getX(i);
        const y = attribute.getY(i);
        const z = attribute.getZ(i);
        return [
          e[0] * x + e[4] * y + e[8] * z + e[12],
          e[1] * x + e[5] * y + e[9] * z + e[13],
          e[2] * x + e[6] * y + e[10] * z + e[14],
        ];
      };
      const last = attribute.count - 1;
      for (let i = 0; i < last; i++) {
        positions.push(...point(i), ...point(i + 1));
      }
      if (object.isLineLoop) positions.push(...point(last), ...point(0));
    }
    if (!positions.length) continue;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeBoundingSphere();
    const line = new THREE.LineSegments(geometry, bucket.material);
    line.name = 'batch:lines';
    root.add(line);
    merged.push(line);
  }

  for (const object of removed) {
    if (object.parent) object.parent.remove(object);
    // 几何已烘进合批，丢掉源引用让大数组能被回收（各模块仍持有 mesh 对象本身，不受影响）
    object.geometry = null;
  }

  return merged;
}
