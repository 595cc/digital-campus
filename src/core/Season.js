import * as THREE from 'three';
import { getTreeLibrary } from '../campus/TreeLibrary.js';

// ── 四季场景：按树种换色（秋色叶 / 冬常绿）、冬季落叶、草地与校外地形换季、降雪覆白 ──
// 叶簇贴图本身是绿色，树冠颜色走 TreeLibrary 的 seasonHook（map 之后按亮度重映射到目标色），
// 这里只负责按季节/降雪/昼夜给各材质写 uniform，并控制落叶树冬季隐藏叶簇实例。
const SPECIES = ['camphor', 'plane', 'ginkgo', 'osmanthus', 'cedar'];
const DECIDUOUS = new Set(['plane', 'ginkgo']); // 法桐、银杏冬季落叶；香樟、桂花常绿，雪松常青
const ICE = new THREE.Color(0xe9f3fc);

// [目标色, 混合强度]
const FOLIAGE = [
  { // 0 春：嫩绿
    camphor: [0x93c164, 0.36], plane: [0x9bc86c, 0.34], ginkgo: [0xa8cf66, 0.4], osmanthus: [0x88b860, 0.34],
    cedar: [0x5f906c, 0.3], shrub: [0x8ebe64, 0.4], tuft: [0x95c066, 0.44],
  },
  { // 1 夏：浓绿
    camphor: [0x3d7843, 0.48], plane: [0x467f42, 0.45], ginkgo: [0x4f8644, 0.48], osmanthus: [0x346b3b, 0.46],
    cedar: [0x32624f, 0.42], shrub: [0x3f7f46, 0.46], tuft: [0x4c8744, 0.44],
  },
  { // 2 秋：银杏金黄、法桐橙红，香樟/桂花偏黄绿，草地暖黄
    camphor: [0x9ea14a, 0.58], plane: [0xd9782a, 0.93], ginkgo: [0xf6c428, 0.96], osmanthus: [0x7f8649, 0.42],
    cedar: [0x466f58, 0.32], shrub: [0xb8833b, 0.74], tuft: [0xc0a75e, 0.82],
  },
  { // 3 冬：常绿树压暗偏冷，灌木与草丛枯黄（法桐/银杏叶簇直接隐藏）
    camphor: [0x55694c, 0.46], plane: [0x8a6a4a, 0.5], ginkgo: [0x8a6a4a, 0.5], osmanthus: [0x4d6148, 0.46],
    cedar: [0x3a5b55, 0.46], shrub: [0x7f6f54, 0.82], tuft: [0x8f8162, 0.84],
  },
];

const GRASS = [
  { color: 0x86b25a, k: 0.36 }, // 春
  { color: 0x4d8a42, k: 0.3 },  // 夏
  { color: 0xb39a55, k: 0.58 }, // 秋
  { color: 0xa1937a, k: 0.72 }, // 冬：枯黄带霜
];

// 校外地形（含农田/远山）的整体色乘子：秋偏暖金、冬偏冷灰
const TERRAIN_TINT = [
  [0.99, 1.03, 0.97],
  [1.0, 1.0, 1.0],
  [1.18, 0.97, 0.64],
  [0.95, 0.86, 0.8],
];
const SNOW = new THREE.Color(0xe8f0f9);

export function applySeasonAtmosphere(day, season) {
  // 在 useSun 之后调用：不改天气和太阳位置，只给晴昼色调做季节偏移
  const f = Math.max(0, 1 - day.night.value * 2.2);
  if (f <= 0) return;
  const zen = day.sky.material.uniforms.zenith.value;
  const fog = day.scene.fog.color;
  if (season === 0) { // 春：清透微暖
    zen.lerp(new THREE.Color(0x5aa4e2), 0.16 * f);
    fog.lerp(new THREE.Color(0xe9f5f3), 0.18 * f);
  } else if (season === 2) { // 秋：暖金阳光、天更透、地平线偏暖
    day.sun.color.lerp(new THREE.Color(0xffd49a), 0.36 * f);
    zen.lerp(new THREE.Color(0x3f86c9), 0.22 * f);
    fog.lerp(new THREE.Color(0xf4e2c2), 0.34 * f);
  } else if (season === 3) { // 冬：冷灰蓝、低饱和
    day.sun.color.lerp(new THREE.Color(0xdfe9f7), 0.42 * f);
    day.hemi.color.lerp(new THREE.Color(0xd6e4f2), 0.35 * f);
    zen.lerp(new THREE.Color(0x88a2ba), 0.48 * f);
    fog.lerp(new THREE.Color(0xdfe8ef), 0.42 * f);
  }
}

export function createSeasonController(app) {
  const lib = getTreeLibrary();
  const scene = app.scene;
  const foliage = []; // 叶簇/内冠实例：冬季按树种隐藏
  scene.traverse((m) => {
    if (!m.isInstancedMesh) return;
    const n = m.name || '';
    if (!/leaves|core/.test(n)) return;
    const sp = SPECIES.find((s) => n.includes(s));
    if (sp) foliage.push({ mesh: m, species: sp });
  });

  const lawns = new Set(), terrain = [];
  scene.traverse((m) => {
    if (m.material?.userData?.surface === 'grass') lawns.add(m.material);
    if (m.name === 'terrain') terrain.push(m.material);
  });
  for (const mat of lawns) { mat.userData.seasonBase ??= mat.color.clone(); }
  for (const mat of terrain) { mat.userData.seasonBase ??= mat.color.clone(); }

  // 屋顶（surface='roof'，已合批的批次材质也带此标记）：冬季降雪时靠自发光覆白
  const roofs = [];
  const seenRoof = new Set();
  scene.traverse((m) => {
    const mat = m.isMesh && !Array.isArray(m.material) ? m.material : null;
    if ((mat?.userData?.roof || mat?.userData?.surface === 'roof') && !seenRoof.has(mat)) {
      seenRoof.add(mat);
      mat.userData.seasonBase ??= mat.color.clone();
      roofs.push(mat);
    }
  });

  let lastKey = '';
  let lastSeason = -1, lastSnow = -1, lastNight = -1;

  function applyFoliage(season, snow) {
    const table = FOLIAGE[season];
    for (const key of Object.keys(table)) {
      const [hex, mix] = table[key];
      const col = new THREE.Color(hex);
      let m = mix;
      if (snow > 0.01) {
        const s = Math.min(1, snow * 0.92);
        col.lerp(ICE, s * 0.86);
        m = m + (0.88 - m) * s;
      }
      for (const mat of [lib.matLeaf[key], lib.matCanopy[key]]) {
        const u = mat?.userData?.season;
        if (!u) continue;
        u.color.value.copy(col);
        u.mix.value = m;
      }
    }
    for (const { mesh, species } of foliage) {
      mesh.visible = !(season === 3 && DECIDUOUS.has(species));
    }
  }

  function applyGround(season, snow) {
    const g = GRASS[season];
    const target = new THREE.Color(g.color);
    for (const mat of lawns) {
      mat.color.copy(mat.userData.seasonBase).lerp(target, g.k);
      if (snow > 0.01) mat.color.lerp(new THREE.Color(0xe9f1fa), Math.min(1, snow * 0.72));
      mat.emissive.copy(SNOW);
    }
    const t = TERRAIN_TINT[season];
    for (const mat of terrain) {
      mat.color.copy(mat.userData.seasonBase);
      mat.color.r *= t[0]; mat.color.g *= t[1]; mat.color.b *= t[2];
      if (season === 3 && snow < 0.01) mat.color.multiplyScalar(0.96);
    }
    for (const mat of roofs) {
      mat.color.copy(mat.userData.seasonBase);
      // 合批后的屋顶材质顶点色带屋顶真实色（材质底色为白），只靠自发光提亮；未合批时再叠一点颜色
      if (!mat.vertexColors && snow > 0.01) mat.color.lerp(new THREE.Color(0xeef4fb), Math.min(1, snow * 0.62));
      mat.emissive.copy(SNOW);
    }
  }

  function applyEmissive(season, snow, night) {
    const dim = Math.max(0, 1 - 0.55 * night);
    const snowAmt = Math.max(0, Math.min(1, snow));
    const frost = season === 3 ? 0.1 : 0;
    for (const mat of lawns) mat.emissiveIntensity = (snowAmt * 0.68 + frost * 0.5) * dim;
    for (const mat of terrain) mat.emissiveIntensity = (frost + snowAmt * 0.72) * dim;
    for (const mat of roofs) mat.emissiveIntensity = snowAmt * 0.46 * dim;
  }

  return {
    apply(season, snow, night = 0) {
      const key = season + '|' + (snow > 0.01 ? 1 : 0);
      if (key !== lastKey) {
        lastKey = key;
        applyFoliage(season, snow);
        applyGround(season, snow);
      }
      if (season !== lastSeason || snow !== lastSnow || night !== lastNight) {
        lastSeason = season; lastSnow = snow; lastNight = night;
        applyEmissive(season, snow, night);
        if (snow > 0.01) applyFoliage(season, snow); // 夜间降雪仍需同步叶色（低成本）
      }
    },
  };
}