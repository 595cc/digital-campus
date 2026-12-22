import * as THREE from 'three';
import { getTreeLibrary } from '../campus/TreeLibrary.js';

// ── 四季场景：按树种换色、草地与校外地貌换季（限定范围）、降雪时树冠/屋顶/草地/地面覆白 ──
// 叶簇贴图本身是绿色，树冠颜色走 TreeLibrary 的 seasonHook（map 之后按亮度重映射到目标色），
// 这里只负责按季节/降雪/昼夜给各材质写 uniform；冬季只让极少数不起眼的法桐/银杏落光枝，其余保留树冠。
const SPECIES = ['camphor', 'plane', 'ginkgo', 'osmanthus', 'cedar'];
const DECIDUOUS = new Set(['plane', 'ginkgo']);
const ICE = new THREE.Color(0xf7fbff);
const RARE_BARE_COUNT = 5;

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
  { // 3 冬：树冠整体转冷暗的灰绿/枯褐绿（不再大面积光枝），灌木与草丛枯黄
    camphor: [0x55694c, 0.46], plane: [0x8a7a5e, 0.72], ginkgo: [0x9a8c5e, 0.74], osmanthus: [0x4d6148, 0.46],
    cedar: [0x3a5b55, 0.46], shrub: [0x7f6f54, 0.82], tuft: [0x8f8162, 0.84],
  },
];

const GRASS = [
  { color: 0x86b25a, k: 0.36 }, // 春
  { color: 0x4d8a42, k: 0.3 },  // 夏
  { color: 0xb39a55, k: 0.58 }, // 秋
  { color: 0x9f9078, k: 0.72 }, // 冬：枯黄带霜
];

// 校外地形（农田/林地/远山）在校园周边 1km 范围内的季节色：乘子 + 强度
const TERRAIN = [
  { tint: [0.98, 1.1, 0.86], amt: 0.4 },  // 春：返青
  { tint: [0.84, 1.0, 0.82], amt: 0.42 }, // 夏：浓绿
  { tint: [1.95, 1.16, 0.48], amt: 0.8 }, // 秋：农田金黄/褐黄
  { tint: [1.48, 0.8, 0.72], amt: 0.68 }, // 冬：枯褐灰黄（区别于秋天的亮金黄）
];
const SNOW = new THREE.Color(0xe8f0f9);
const TERRAIN_RANGE = 1000; // 以校园中心为圆心，1km 内全量换季，向外 1.15km 渐隐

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

// 地形换季：只改有植被/农田色相（有饱和度）的像素，灰色道路保持原色；降雪时连带道路一起覆白
function hookTerrain(mat, center) {
  const u = {
    uSeasonTint: { value: new THREE.Color(1, 1, 1) },
    uSeasonAmt: { value: 0 },
    uSeasonSnow: { value: 0 },
    uSeasonCenter: { value: new THREE.Vector2(center.x, center.z) },
    uSeasonRange: { value: TERRAIN_RANGE },
  };
  mat.userData.seasonTerrain = u;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = 'varying vec2 vSeasonPos;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n  vSeasonPos = (modelMatrix * vec4(position, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vSeasonPos;
        uniform vec3 uSeasonTint;
        uniform float uSeasonAmt;
        uniform float uSeasonSnow;
        uniform vec2 uSeasonCenter;
        uniform float uSeasonRange;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 baseC = diffuseColor.rgb;
          float zone = 1.0 - smoothstep(uSeasonRange * 0.70, uSeasonRange * 1.15, distance(vSeasonPos, uSeasonCenter));
          float sat = max(max(baseC.r, baseC.g), baseC.b) - min(min(baseC.r, baseC.g), baseC.b);
          float veg = smoothstep(0.012, 0.075, sat);
          vec3 warm = baseC * uSeasonTint * 1.4;
          vec3 c = mix(baseC, warm, clamp(uSeasonAmt * veg * zone, 0.0, 1.0));
          float lum = dot(baseC, vec3(0.299, 0.587, 0.114));
          vec3 snowC = vec3(0.93, 0.955, 0.99) * (0.5 + 1.6 * lum);
          c = mix(c, snowC, clamp(uSeasonSnow * zone, 0.0, 1.0));
          diffuseColor.rgb = c;
        }`);
  };
  mat.customProgramCacheKey = () => 'season-terrain';
}

// 校内两处绿山：草绿写在 campus-ground 的顶点色里（材质标的是 paving），这里按绿色像素识别山体，
// 冬季无雪转枯黄、降雪时覆白并补一点自发光；铺装/平台不参与。保留并串联原有的 paving 着色器钩子。
function hookHillGround(mat) {
  const u = {
    uHillSnow: { value: 0 },
    uHillSnowEmissive: { value: 0 },
    uHillDry: { value: 0 },
    uHillSnowColor: { value: new THREE.Color(0.93, 0.955, 0.99) },
    uHillDryColor: { value: new THREE.Color(0x9c8b68) },
  };
  mat.userData.seasonHill = u;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    if (typeof prev === 'function') prev.call(mat, shader, renderer);
    Object.assign(shader.uniforms, u);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uHillSnow;
        uniform float uHillSnowEmissive;
        uniform float uHillDry;
        uniform vec3 uHillSnowColor;
        uniform vec3 uHillDryColor;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 hc = diffuseColor.rgb;
          float hillG = smoothstep(0.02, 0.075, hc.g - max(hc.r, hc.b));
          float hLum = dot(hc, vec3(0.299, 0.587, 0.114));
          vec3 dryC = uHillDryColor * (0.45 + 1.8 * hLum);
          vec3 snowC = uHillSnowColor * (0.62 + 1.75 * hLum);
          vec3 c = mix(hc, dryC, clamp(hillG * uHillDry * 0.78, 0.0, 1.0));
          c = mix(c, snowC, clamp(hillG * uHillSnow, 0.0, 1.0));
          diffuseColor.rgb = c;
          totalEmissiveRadiance += uHillSnowColor * (uHillSnowEmissive * hillG);
        }`);
  };
  mat.customProgramCacheKey = () => 'season-hillground';
}

export function createSeasonController(app) {
  const lib = getTreeLibrary();
  const scene = app.scene;
  const center = app.campus.bounds.center;

  // 叶簇/内冠实例按「去掉 leaves/core 的网格名」成组，便于冬季只挑极少数不起眼的树落光枝
  const foliage = [];
  const groups = new Map();
  scene.traverse((m) => {
    if (!m.isInstancedMesh) return;
    const n = m.name || '';
    if (!/leaves|core/.test(n)) return;
    const sp = SPECIES.find((s) => n.includes(s));
    if (!sp) return;
    foliage.push({ mesh: m, species: sp });
    // 只从围墙外绿带行道树（outer-tree-*）里挑几株法桐/银杏冬天落光枝——位置在墙外角落、不显眼，校内树冠全部保留
    if (DECIDUOUS.has(sp) && /^outer-tree-/.test(n)) {
      const key = n.replace(/leaves|core/, '');
      let g = groups.get(key);
      if (!g) { g = { meshes: [], leaves: null, count: 0 }; groups.set(key, g); }
      g.meshes.push(m);
      if (n.includes('leaves')) g.leaves = m;
      g.count = Math.max(g.count, m.count);
    }
  });

  // 只选离校园中心最远（靠边、不起眼角落）的 6 棵法桐/银杏冬季落光枝，其余保留树冠
  const cand = [];
  for (const [key, g] of groups) {
    if (!g.leaves) continue;
    const arr = g.leaves.instanceMatrix.array;
    for (let i = 0; i < g.leaves.count; i++) {
      const x = arr[i * 16 + 12], z = arr[i * 16 + 14];
      cand.push({ key, i, d: Math.hypot(x - center.x, z - center.z) });
    }
  }
  cand.sort((a, b) => b.d - a.d);
  const rareBare = [];
  for (const c of cand.slice(0, RARE_BARE_COUNT)) {
    const g = groups.get(c.key);
    if (!g) continue;
    for (const m of g.meshes) {
      if (c.i >= m.count) continue;
      const base = c.i * 16;
      rareBare.push({ mesh: m, index: c.i, orig: m.instanceMatrix.array.slice(base, base + 16) });
    }
  }
  let rareOn = false;
  function setRareBare(on) {
    if (on === rareOn) return;
    rareOn = on;
    for (const h of rareBare) {
      const arr = h.mesh.instanceMatrix.array, base = h.index * 16;
      for (let k = 0; k < 16; k++) arr[base + k] = h.orig[k];
      if (on) { arr[base] = 0; arr[base + 5] = 0; arr[base + 10] = 0; } // 缩放归零＝这株落叶光枝（木质部仍在）
      h.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  const lawns = new Set(), terrain = [], hills = new Set();
  scene.traverse((m) => {
    if (m.material?.userData?.surface === 'grass') lawns.add(m.material);
    if (m.material?.userData?.hillGround) hills.add(m.material);
    if (m.name === 'terrain') terrain.push(m.material);
  });
  for (const mat of lawns) { mat.userData.seasonBase ??= mat.color.clone(); }
  for (const mat of terrain) {
    if (!mat.userData.seasonTerrain) hookTerrain(mat, center);
  }
  for (const mat of hills) {
    if (!mat.userData.seasonHill) hookHillGround(mat);
  }

  // 屋顶（userData.roof，已合批的批次材质也带此标记）：降雪时靠自发光覆白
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
        // 降雪：树冠整体覆白（用高于 1 的线性亮度抵消背光面偏暗，雪要白得明显）
        const s = Math.min(1, snow * 1.12);
        col.copy(ICE).multiplyScalar(2.08);
        m = m + (0.99 - m) * s;
      }
      for (const mat of [lib.matLeaf[key], lib.matCanopy[key]]) {
        const u = mat?.userData?.season;
        if (!u) continue;
        u.color.value.copy(col);
        u.mix.value = m;
      }
    }
    setRareBare(season === 3);
  }

  function applyGround(season, snow) {
    const g = GRASS[season];
    const target = new THREE.Color(g.color);
    const snowAmt = Math.max(0, Math.min(1, snow));
    for (const mat of lawns) {
      mat.color.copy(mat.userData.seasonBase).lerp(target, g.k);
      if (snowAmt > 0.01) mat.color.lerp(new THREE.Color(0xf2f7fd), Math.min(1, snowAmt * 0.9));
      mat.emissive.copy(SNOW);
    }
    const t = TERRAIN[season];
    for (const mat of terrain) {
      const u = mat.userData.seasonTerrain;
      if (!u) continue;
      u.uSeasonTint.value.setRGB(t.tint[0], t.tint[1], t.tint[2]);
      u.uSeasonAmt.value = t.amt;
      // 降雪：范围内地面覆雪；冬季无雪时给一点薄霜
      u.uSeasonSnow.value = snowAmt > 0.01 ? Math.min(1, snowAmt * 1.15) : (season === 3 ? 0.07 : 0);
      mat.emissiveIntensity = 0;
    }
    for (const mat of roofs) {
      mat.color.copy(mat.userData.seasonBase);
      // 合批后的屋顶材质顶点色带屋顶真实色（材质底色为白），只靠自发光提亮；未合批时再叠一点颜色
      if (!mat.vertexColors && snowAmt > 0.01) mat.color.lerp(new THREE.Color(0xeef4fb), Math.min(1, snowAmt * 0.62));
      mat.emissive.copy(SNOW);
    }
    for (const mat of hills) {
      const u = mat.userData.seasonHill;
      if (u) u.uHillDry.value = season === 3 ? 1 : 0;
    }
  }

  function applyEmissive(season, snow, night) {
    const dim = Math.max(0, 1 - 0.55 * night);
    const snowAmt = Math.max(0, Math.min(1, snow));
    const frost = season === 3 ? 0.1 : 0;
    for (const mat of lawns) mat.emissiveIntensity = (snowAmt * 0.78 + frost * 0.5) * dim;
    for (const mat of roofs) mat.emissiveIntensity = snowAmt * 0.54 * dim;
    for (const mat of hills) {
      const u = mat.userData.seasonHill;
      if (!u) continue;
      u.uHillSnow.value = snowAmt > 0.01 ? Math.min(1, snowAmt * 1.15) * 0.96 : 0;
      u.uHillSnowEmissive.value = snowAmt * 0.5 * dim;
    }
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
      }
    },
  };
}