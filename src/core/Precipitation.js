import * as THREE from 'three';
import { heightAt, getLakeLayout } from '../campus/Terrain.js';
import landscapeData from '../campus/campusLandscape.js';
import buildingsData from '../../_ref/buildings-v2.json';
import { stadiumPolygon } from '../campus/SiteLayout.js';

function makePoly(points) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, z] of points) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  return { pts: points, minX, maxX, minZ, maxZ };
}
function sstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
function polyHit(poly, x, z) {
  if (!poly || x < poly.minX || x > poly.maxX || z < poly.minZ || z > poly.maxZ) return false;
  const p = poly.pts;
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const a = p[i], b = p[j];
    if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

// 世界空间体积降水：
// - 近场密盒：围绕镜头注视点的一片 220×110×220m 正方形体积，粒子锚定在世界坐标里下落，镜头旋转/缩放不改变它们的位置；
//   盒子平移时只在边界回绕（四边淡出遮住），所以看起来就是「那一片区域真的在下雨/下雪」。
// - 远景雨幕/雪雾：固定盖住整个校园的 1700m 正方形大盒，粒子更粗更淡，远处融入场景雾；范围同样是正方形，只做四边淡出。
// - 雨丝是沿长度收尖的细带（带随机倾角/亮度分档，受阵风影响），雪片是三档大小的不规则软边雪粒（独立摇曳）。
// - 远景层随镜头拉远同步放大尺寸与运动时间尺度，保持「下」的体感一致。
// - 附加：雨天近地雨点涟漪（贴地水平环）+ 雪天近地吹雪薄雾。
const PRESETS = {
  rainNear: {
    type: 'rain', count: 72000, size: [220, 110, 220], follow: true, lowDepth: 4,
    speed: [11.5, 18.5], len: [0.9, 3.4], width: 0.024, opacity: 0.9, jitter: 1.9,
    color: 0xb4c6d6, edge: 0.1, bottom: [1.2, 5.0], camFade: [0.7, 3.0], fogFade: 0.9,
  },
  rainFar: {
    type: 'rain', count: 64000, size: [1700, 240, 1700], follow: false, lowDepth: 10,
    speed: [15.0, 22.0], len: [4.0, 8.6], width: 0.3, opacity: 0.7, jitter: 2.2,
    color: 0xa4b7c8, edge: 0.1, bottom: [4, 14], camFade: [30, 95], fogFade: 0.5,
  },
  snowNear: {
    type: 'snow', count: 40000, size: [220, 110, 220], follow: true, lowDepth: 8,
    speed: [2.0, 3.8], flake: [0.06, 0.28], sway: 1.2, opacity: 0.95, maxPoint: 24,
    color: 0xf4f9ff, edge: 0.1, bottom: [1.0, 10.0], camFade: [0.9, 3.4], fogFade: 0.88,
  },
  snowFar: {
    type: 'snow', count: 36000, size: [1600, 200, 1600], follow: false, lowDepth: 12,
    speed: [3.0, 5.2], flake: [1.25, 2.45], sway: 0.8, opacity: 0.9, maxPoint: 11,
    color: 0xeef5fc, edge: 0.1, bottom: [2, 18], camFade: [25, 80], fogFade: 0.45,
  },
  snowDust: {
    type: 'snow', count: 900, size: [200, 14, 200], follow: true, lowDepth: 2.5,
    speed: [0.35, 0.85], flake: [0.22, 0.55], sway: 0.9, opacity: 0.32, maxPoint: 26, dust: true,
    color: 0xf2f8ff, edge: 0.14, bottom: [1.5, 5.0], camFade: [2.5, 8.0], fogFade: 0.9,
  },
};

// 固定种子随机，保证每次打下雨/雪分布一致（不会因为切天气闪变）
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FOG_PARS = /* glsl */ `
  uniform vec3 uFogColor;
  uniform float uFogNear;
  uniform float uFogFar;
`;

const RAIN_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uTimeScale;
  uniform vec3 uCenter;
  uniform vec3 uSize;
  uniform vec2 uWind;
  uniform vec2 uSpeed;
  uniform vec2 uLen;
  uniform float uWidth;
  uniform float uJitter;
  uniform float uAmount;
  uniform float uEdge;
  uniform vec2 uBottom;
  uniform vec2 uCamFade;

  attribute vec3 aSeed;
  attribute vec4 aRand;
  attribute vec4 aRnd;
  attribute vec2 aCorner;

  varying float vAlpha;
  varying float vSide;
  varying float vAlong;
  varying float vDist;
  varying float vGrain;

  void main() {
    vec3 low = uCenter - uSize * 0.5;
    float tt = uTime * uTimeScale;
    float spd = mix(uSpeed.x, uSpeed.y, aRand.x);
    // 每滴雨的微小倾角/风向抖动，避免所有雨丝像尺子画出的平行线
    vec2 wj = vec2(aRnd.z - 0.5, aRnd.w - 0.5) * 2.0 * uJitter;
    vec3 vel = vec3(uWind.x + wj.x, -spd, uWind.y + wj.y);
    vec3 q = aSeed * uSize + vel * tt;
    vec3 head = low + mod(q - low, uSize);
    // 长度偏态分布：多数是短雨丝，少数是长丝
    float len = mix(uLen.x, uLen.y, pow(aRand.y, 1.7));
    vec3 tail = low + mod(q - normalize(vel) * len - low, uSize);

    // 正方形盒子四边 / 底部 / 镜头近处淡出，遮住粒子回绕
    vec3 lp = (head - low) / uSize;
    float e = uEdge;
    float edge = smoothstep(0.0, e, lp.x) * smoothstep(1.0, 1.0 - e, lp.x)
               * smoothstep(0.0, e, lp.z) * smoothstep(1.0, 1.0 - e, lp.z)
               * smoothstep(1.0, 0.86, lp.y);
    float groundFade = smoothstep(uBottom.x, uBottom.y, head.y - low.y);
    float camDist = length(head - cameraPosition);
    float camFade = smoothstep(uCamFade.x, uCamFade.y, camDist);
    float show = step(aRand.z, uAmount);

    // 视空间里把雨丝拉成沿长度收尖的细带：头端宽、尾端收成针尖
    vec4 mv0 = viewMatrix * vec4(head, 1.0);
    vec4 mv1 = viewMatrix * vec4(tail, 1.0);
    vec2 dv = mv1.xy - mv0.xy;
    float dl = length(dv);
    vec2 perp = dl > 1e-4 ? vec2(-dv.y, dv.x) / dl : vec2(1.0, 0.0);
    float w = uWidth * (0.65 + 0.7 * aRand.w);
    float taper = 0.2 + 0.8 * pow(1.0 - aCorner.x, 0.72);
    vec3 posV = mix(mv0.xyz, mv1.xyz, aCorner.x) + vec3(perp * aCorner.y * w * taper, 0.0);
    gl_Position = projectionMatrix * vec4(posV, 1.0);

    vDist = max(0.0, -mv0.z);
    vAlpha = edge * groundFade * camFade * show * mix(0.45, 1.0, aRnd.y);
    vSide = aCorner.y;
    vAlong = aCorner.x;
    vGrain = 0.72 + 0.28 * aRnd.x;
  }
`;

const RAIN_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uFogFade;
  ${FOG_PARS}
  varying float vAlpha;
  varying float vSide;
  varying float vAlong;
  varying float vDist;
  varying float vGrain;

  void main() {
    float across = 1.0 - smoothstep(0.0, 1.0, abs(vSide));
    float along = pow(1.0 - vAlong, 0.64); // 雨丝迎面端最亮，向尾端渐隐
    float fog = smoothstep(uFogNear, uFogFar, vDist);
    float a = vAlpha * across * along * uOpacity * (1.0 - fog * uFogFade);
    if (a < 0.004) discard;
    vec3 col = mix(uColor * vGrain, uFogColor, fog);
    gl_FragColor = vec4(col, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const SNOW_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uTimeScale;
  uniform vec3 uCenter;
  uniform vec3 uSize;
  uniform vec2 uWind;
  uniform vec2 uSpeed;
  uniform vec2 uFlake;
  uniform float uSway;
  uniform float uAmount;
  uniform float uEdge;
  uniform vec2 uBottom;
  uniform vec2 uCamFade;
  uniform float uPointScale;
  uniform float uSizeBoost;
  uniform float uMaxPoint;

  attribute vec3 aSeed;
  attribute vec4 aRand;
  attribute vec4 aRnd2;

  varying float vAlpha;
  varying float vPhase;
  varying float vDist;
  varying float vGrain;
  varying float vShape;

  void main() {
    vec3 low = uCenter - uSize * 0.5;
    float tt = uTime * uTimeScale;
    float spd = mix(uSpeed.x, uSpeed.y, aRand.x);
    float phase = aRand.y * 6.2831853;
    vec3 q = aSeed * uSize + vec3(uWind.x, -spd, uWind.y) * tt;
    // 每片雪花独立的左右/前后摇曳 + 轻微浮沉（带阵风强弱的慢调制）
    float gust = 0.72 + 0.28 * sin(tt * 0.37 + phase * 0.7);
    float swayAmp = (0.4 + 1.15 * aRand.w) * uSway * gust;
    q.x += sin(tt * (0.55 + 0.8 * aRand.z) + phase) * swayAmp;
    q.z += cos(tt * (0.42 + 0.68 * aRand.z) + phase * 1.31) * swayAmp * 0.8;
    q.y += sin(tt * (0.75 + 0.5 * aRand.z) + phase) * 0.14;
    vec3 w = low + mod(q - low, uSize);

    vec3 lp = (w - low) / uSize;
    float e = uEdge;
    float edge = smoothstep(0.0, e, lp.x) * smoothstep(1.0, 1.0 - e, lp.x)
               * smoothstep(0.0, e, lp.z) * smoothstep(1.0, 1.0 - e, lp.z)
               * smoothstep(1.0, 0.86, lp.y);
    float groundFade = smoothstep(uBottom.x, uBottom.y, w.y - low.y);
    float camDist = length(w - cameraPosition);
    float camFade = smoothstep(uCamFade.x, uCamFade.y, camDist);
    float show = step(aRand.z, uAmount);

    vec4 mv = viewMatrix * vec4(w, 1.0);
    gl_Position = projectionMatrix * mv;
    // 三档大小分布：多数是小而实的雪粒，少数中等絮片，最大的一档更透更虚
    float sr = pow(aRand.w, 1.9);
    float sizeM = mix(uFlake.x, uFlake.y, sr);
    gl_PointSize = clamp(uPointScale * sizeM * uSizeBoost / max(0.6, -mv.z), 1.0, uMaxPoint);

    float big = smoothstep(0.72, 1.0, aRand.w);
    vDist = max(0.0, -mv.z);
    vAlpha = edge * groundFade * camFade * show * mix(0.45, 1.0, aRnd2.x) * mix(1.0, 0.55, big);
    vPhase = phase;
    vGrain = aRnd2.z;
    vShape = aRnd2.y;
  }
`;

const SNOW_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uFogFade;
  ${FOG_PARS}
  varying float vAlpha;
  varying float vPhase;
  varying float vDist;
  varying float vGrain;
  varying float vShape;

  void main() {
    vec2 p = gl_PointCoord - 0.5;
    // 雪片：不规则软絮团（非放射花瓣）。随机旋转、压扁，叠一小块粘连，边缘低频起伏
    float cs = cos(vPhase), sn = sin(vPhase);
    p = mat2(cs, -sn, sn, cs) * p;
    p.x /= (0.86 + 0.14 * sin(vShape * 23.0));
    p.y /= (0.74 + 0.2 * sin(vShape * 31.0 + 1.7));
    vec2 warp = vec2(sin(p.y * 5.2 + vPhase), cos(p.x * 4.6 - vPhase * 1.3)) * 0.1;
    float r = length(p + warp) * 2.0;
    float body = smoothstep(1.0, 0.28, r);                     // 柔边主体
    float lobe = smoothstep(0.66, 0.0, length(p - vec2(0.26, 0.2)) * 2.0) * 0.34; // 小块粘连
    float halo = (1.0 - smoothstep(0.2, 1.0, r)) * 0.2;        // 薄软边
    float core = smoothstep(0.45, 0.0, r) * 0.32;              // 微亮芯
    float fog = smoothstep(uFogNear, uFogFar, vDist);
    float a = vAlpha * uOpacity * min(1.0, body * 0.78 + lobe + halo + core) * (1.0 - fog * uFogFade);
    if (a < 0.004) discard;
    vec3 col = mix(uColor * (0.82 + 0.18 * vGrain), uFogColor, fog);
    gl_FragColor = vec4(col, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// 水花半径固定为真实物理尺度（半径约 0.05–0.23m），绝不随镜头距离放大。
// 远处只做屏幕最小像素保护（1.3–1.5px），片元里自动把圆环退化成低对比软点，避免远景出现巨型圆圈。
const SPLASH_VERT = /* glsl */ `
  uniform float uTime;
  uniform vec2 uFocus;
  uniform float uHalf;
  uniform float uLift;
  uniform float uPointScale;
  uniform float uMinPx;
  uniform float uAmount;

  attribute vec3 aCenter;
  attribute vec3 aPhase;
  attribute vec2 aCorner;
  attribute float aWater;

  varying vec2 vCorner;
  varying float vLife;
  varying float vFade;
  varying float vDist;
  varying float vWater;
  varying float vPx;

  void main() {
    float rate = 1.5 + 1.7 * aPhase.y;
    float life = fract(uTime * rate + aPhase.x * 9.0);
    vLife = life;
    float physR = mix(0.05, 0.18, life) * (0.68 + 0.64 * aPhase.z) * mix(1.0, 1.12, aWater);
    vec3 center = aCenter;
    center.y += uLift;
    vec4 mvc = viewMatrix * vec4(center, 1.0);
    float depth = max(1.0, -mvc.z);
    float px = uPointScale * 2.0 * physR / depth;
    float grow = max(1.0, uMinPx / max(px, 0.0001));
    float radius = physR * grow;
    vec3 world = center + vec3(aCorner.x, 0.0, aCorner.y) * radius;
    float ex = 1.0 - smoothstep(uHalf * 0.68, uHalf * 0.95, abs(aCenter.x - uFocus.x));
    float ez = 1.0 - smoothstep(uHalf * 0.68, uHalf * 0.95, abs(aCenter.z - uFocus.y));
    float show = step(aPhase.y, mix(0.3, 1.0, uAmount));
    vFade = ex * ez * show;
    vCorner = aCorner;
    vWater = aWater;
    vPx = px * grow;
    vec4 mv = viewMatrix * vec4(world, 1.0);
    vDist = max(0.0, -mv.z);
    gl_Position = projectionMatrix * mv;
  }
`;

// 固定层：粒子固定在校园范围内（建一次不再移动），俯瞰/中远景时给整片校园提供细碎湿润反光点
const SPLASH_FIXED_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uLift;
  uniform float uPointScale;
  uniform float uMinPx;
  uniform float uAmount;

  attribute vec3 aCenter;
  attribute vec3 aPhase;
  attribute vec2 aCorner;
  attribute float aWater;

  varying vec2 vCorner;
  varying float vLife;
  varying float vFade;
  varying float vDist;
  varying float vWater;
  varying float vPx;

  void main() {
    float rate = 1.5 + 1.7 * aPhase.y;
    float life = fract(uTime * rate + aPhase.x * 9.0);
    vLife = life;
    float physR = mix(0.05, 0.18, life) * (0.68 + 0.64 * aPhase.z) * mix(1.0, 1.12, aWater);
    vec3 center = aCenter;
    center.y += uLift;
    vec4 mvc = viewMatrix * vec4(center, 1.0);
    float depth = max(1.0, -mvc.z);
    float px = uPointScale * 2.0 * physR / depth;
    float grow = max(1.0, uMinPx / max(px, 0.0001));
    float radius = physR * grow;
    vec3 world = center + vec3(aCorner.x, 0.0, aCorner.y) * radius;
    float show = step(aPhase.y, mix(0.3, 1.0, uAmount));
    vFade = show;
    vCorner = aCorner;
    vWater = aWater;
    vPx = px * grow;
    vec4 mv = viewMatrix * vec4(world, 1.0);
    vDist = max(0.0, -mv.z);
    gl_Position = projectionMatrix * mv;
  }
`;

const SPLASH_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uFogFade;
  ${FOG_PARS}
  varying vec2 vCorner;
  varying float vLife;
  varying float vFade;
  varying float vDist;
  varying float vWater;
  varying float vPx;

  void main() {
    float r = length(vCorner);
    float ring = smoothstep(0.48, 0.80, r) * (1.0 - smoothstep(0.86, 1.0, r));
    float core = (1.0 - smoothstep(0.0, 0.42, r)) * (1.0 - smoothstep(0.03, 0.22, vLife));
    float fade = 1.0 - smoothstep(0.45, 1.0, vLife);
    // 屏幕上小于几个像素时不再是圆环，退化成柔和的湿点
    float small = 1.0 - smoothstep(2.6, 5.0, vPx);
    float dotShape = 1.0 - smoothstep(0.2, 1.0, r);
    float shape = mix(ring * fade * 0.75 + core * 0.8, dotShape * (0.25 + 0.75 * fade) * 0.62, small);
    float fog = smoothstep(uFogNear, uFogFar, vDist);
    float a = shape * vFade * uOpacity * (1.0 - fog * uFogFade) * mix(1.0, 1.12, vWater);
    if (a < 0.004) discard;
    vec3 col = mix(uColor, uFogColor, fog);
    gl_FragColor = vec4(col, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export class Precipitation {
  constructor(scene, renderer, campusCenter) {
    this.scene = scene;
    this.renderer = renderer;
    this.campus = campusCenter.clone();
    this.kind = 0;
    this.amount = 0.65;
    this.night = 0;
    this.active = false;
    this.time = 0;
    this.last = 0;
    this.reduced = matchMedia('(prefers-reduced-motion:reduce)').matches;
    this.focus = new THREE.Vector2(this.campus.x, this.campus.z);
    this.focusReady = false;
    this.splashCenter = new THREE.Vector2(this.campus.x, this.campus.z);
    this.splashCenterReady = false;
    this.group = new THREE.Group();
    this.group.name = 'precipitation-3d';
    this.group.visible = false;
    scene.add(this.group);
    this.layers = [];
    let seed = 20261222;
    for (const [name, cfg] of Object.entries(PRESETS)) {
      const layer = cfg.type === 'rain' ? this.buildRain(name, cfg, seed++) : this.buildSnow(name, cfg, seed++);
      layer.type = cfg.type;
      layer.cfg = cfg;
      layer.baseColor = new THREE.Color(cfg.color);
      this.layers.push(layer);
      this.group.add(layer.mesh);
    }
    this.splash = this.buildSplash();
    this.group.add(this.splash.mesh);
    // 雨点落点高度：按位置解析真实表面（湖面/水池/田径场分层/校内铺装/校外地形），不再共用一个焦点高度
    this._lastWater = 0;
    this._campusPoly = makePoly(buildingsData.meta.boundary_m);
    const lake = getLakeLayout();
    this._lakePoly = lake?.shore ? makePoly(lake.shore) : null;
    this._lakeY = lake?.waterY ?? 0;
    const pond = landscapeData.water.find((p) => p.id === 'library-pond');
    this._pondPoly = pond?.polygon ? makePoly(pond.polygon) : null;
    this._tracks = (landscapeData.tracks || []).map((t) => ({
      inner: makePoly(stadiumPolygon({ ...t, width: t.width - 22, depth: t.depth - 22 })),
      mid: makePoly(stadiumPolygon(t)),
      apron: makePoly(stadiumPolygon(t, 4)),
    }));
    // 固定覆盖全校的雨点层：俯瞰/拉远时地面持续有细碎湿润反光点（不再放大成大圆圈）
    this.splashFar = this.buildFixedSplash();
    this.group.add(this.splashFar.mesh);
    // 两个湖面单独的近景水花层：固定落在水面上，不依赖镜头焦点，任何距离拉近都有水圈
    this.splashWater = this.buildWaterSplash();
    this.group.add(this.splashWater.mesh);
    this.campusGroundY = heightAt(this.campus.x, this.campus.z);
    this.applyKind();
  }

  buildFixedSplash() {
    const count = 30000;
    const rnd = rng(447799);
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3));
    geo.setAttribute('aCorner', new THREE.Float32BufferAttribute([-1, -1, 1, -1, -1, 1, 1, 1], 2));
    geo.setIndex([0, 1, 2, 2, 1, 3]);
    const centers = new Float32Array(count * 3);
    const phases = new Float32Array(count * 3);
    const waters = new Float32Array(count);
    const b = this._campusPoly;
    let n = 0, guard = 0;
    while (n < count && guard < count * 8) {
      const x = b.minX + rnd() * (b.maxX - b.minX);
      const z = b.minZ + rnd() * (b.maxZ - b.minZ);
      guard++;
      if (!polyHit(b, x, z)) continue;
      centers[n * 3] = x;
      centers[n * 3 + 1] = this.surfaceAt(x, z);
      centers[n * 3 + 2] = z;
      waters[n] = this._lastWater;
      phases[n * 3] = rnd();
      phases[n * 3 + 1] = rnd();
      phases[n * 3 + 2] = rnd();
      n++;
    }
    geo.setAttribute('aCenter', new THREE.InstancedBufferAttribute(centers, 3));
    geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 3));
    geo.setAttribute('aWater', new THREE.InstancedBufferAttribute(waters, 1));
    geo.instanceCount = n;
    const mat = new THREE.ShaderMaterial({
      name: 'precip-splash-far',
      vertexShader: SPLASH_FIXED_VERT,
      fragmentShader: SPLASH_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uLift: { value: 0.05 },
        uPointScale: { value: 1200 },
        uMinPx: { value: 1.45 },
        uAmount: { value: this.amount },
        uColor: { value: new THREE.Color(0xdce8f4) },
        uOpacity: { value: 0.26 },
        uFogFade: { value: 0.5 },
        uFogColor: { value: new THREE.Color() },
        uFogNear: { value: 1 },
        uFogFar: { value: 1000 },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -3,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'precip-splash-far';
    mesh.frustumCulled = false;
    mesh.renderOrder = 29;
    mesh.visible = false;
    return { mesh, mat, count: n, baseColor: new THREE.Color(0xdce8f4) };
  }

  // 镜湖 + 明湖专用水花层：水面上密度略高于地面，近景拉近不依赖镜头焦点
  buildWaterSplash() {
    const groups = [
      { poly: this._pondPoly, y: 0.26 + 0.06, count: 600 },
      { poly: this._lakePoly, y: this._lakeY + 0.06, count: 600 },
    ];
    const count = groups.reduce((s, g) => s + g.count, 0);
    const rnd = rng(551133);
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3));
    geo.setAttribute('aCorner', new THREE.Float32BufferAttribute([-1, -1, 1, -1, -1, 1, 1, 1], 2));
    geo.setIndex([0, 1, 2, 2, 1, 3]);
    const centers = new Float32Array(count * 3);
    const phases = new Float32Array(count * 3);
    const waters = new Float32Array(count);
    let n = 0;
    for (const g of groups) {
      const p = g.poly;
      if (!p) continue;
      let made = 0, guard = 0;
      while (made < g.count && guard < g.count * 10) {
        const x = p.minX + rnd() * (p.maxX - p.minX);
        const z = p.minZ + rnd() * (p.maxZ - p.minZ);
        guard++;
        if (!polyHit(p, x, z)) continue;
        centers[n * 3] = x;
        centers[n * 3 + 1] = g.y;
        centers[n * 3 + 2] = z;
        waters[n] = 1;
        phases[n * 3] = rnd();
        phases[n * 3 + 1] = rnd();
        phases[n * 3 + 2] = rnd();
        n++; made++;
      }
    }
    geo.setAttribute('aCenter', new THREE.InstancedBufferAttribute(centers, 3));
    geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 3));
    geo.setAttribute('aWater', new THREE.InstancedBufferAttribute(waters, 1));
    geo.instanceCount = n;
    const mat = new THREE.ShaderMaterial({
      name: 'precip-splash-water',
      vertexShader: SPLASH_FIXED_VERT,
      fragmentShader: SPLASH_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uLift: { value: 0.05 },
        uPointScale: { value: 1200 },
        uMinPx: { value: 1.35 },
        uAmount: { value: this.amount },
        uColor: { value: new THREE.Color(0xe6f1fb) },
        uOpacity: { value: 0.62 },
        uFogFade: { value: 0.7 },
        uFogColor: { value: new THREE.Color() },
        uFogNear: { value: 1 },
        uFogFar: { value: 1000 },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -3,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'precip-splash-water';
    mesh.frustumCulled = false;
    mesh.renderOrder = 29;
    mesh.visible = false;
    return { mesh, mat, count: n, baseColor: new THREE.Color(0xe6f1fb) };
  }

  surfaceAt(x, z) {
    if (polyHit(this._lakePoly, x, z)) { this._lastWater = 1; return this._lakeY + 0.06; }
    if (polyHit(this._pondPoly, x, z)) { this._lastWater = 1; return 0.26 + 0.06; }
    this._lastWater = 0;
    const base = heightAt(x, z);
    for (const t of this._tracks) {
      if (polyHit(t.inner, x, z)) return base + 0.65;
      if (polyHit(t.mid, x, z)) return base + 0.43;
      if (polyHit(t.apron, x, z)) return base + 0.35;
    }
    return base + (polyHit(this._campusPoly, x, z) ? 0.15 : 0) + 0.05;
  }

  buildRain(name, cfg, seed) {
    const rnd = rng(seed * 7919 + 13);
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3));
    geo.setAttribute('aCorner', new THREE.Float32BufferAttribute([0, -1, 1, -1, 0, 1, 1, 1], 2));
    geo.setIndex([0, 1, 2, 2, 1, 3]);
    const seeds = new Float32Array(cfg.count * 3);
    const rands = new Float32Array(cfg.count * 4);
    const rnds = new Float32Array(cfg.count * 4);
    for (let i = 0; i < cfg.count; i++) {
      seeds[i * 3] = rnd();
      seeds[i * 3 + 1] = rnd();
      seeds[i * 3 + 2] = rnd();
      rands[i * 4] = rnd();     // 下落速度
      rands[i * 4 + 1] = rnd(); // 雨丝长度
      rands[i * 4 + 2] = rnd(); // 显隐阈值（受雨量控制）
      rands[i * 4 + 3] = rnd(); // 粗细
      rnds[i * 4] = rnd();      // 亮度
      rnds[i * 4 + 1] = rnd();  // 不透明度分档
      rnds[i * 4 + 2] = rnd();  // 倾角抖动 x
      rnds[i * 4 + 3] = rnd();  // 倾角抖动 z
    }
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 3));
    geo.setAttribute('aRand', new THREE.InstancedBufferAttribute(rands, 4));
    geo.setAttribute('aRnd', new THREE.InstancedBufferAttribute(rnds, 4));
    geo.instanceCount = cfg.count;
    const mat = new THREE.ShaderMaterial({
      name: 'precip-' + name,
      vertexShader: RAIN_VERT,
      fragmentShader: RAIN_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uTimeScale: { value: 1 },
        uCenter: { value: new THREE.Vector3() },
        uSize: { value: new THREE.Vector3(...cfg.size) },
        uWind: { value: new THREE.Vector2() },
        uSpeed: { value: new THREE.Vector2(...cfg.speed) },
        uLen: { value: new THREE.Vector2(...cfg.len) },
        uWidth: { value: cfg.width },
        uJitter: { value: cfg.jitter ?? 2 },
        uAmount: { value: this.amount },
        uEdge: { value: cfg.edge },
        uBottom: { value: new THREE.Vector2(...cfg.bottom) },
        uCamFade: { value: new THREE.Vector2(...cfg.camFade) },
        uColor: { value: new THREE.Color(cfg.color) },
        uOpacity: { value: cfg.opacity },
        uFogFade: { value: cfg.fogFade ?? 0.9 },
        uFogColor: { value: new THREE.Color() },
        uFogNear: { value: 1 },
        uFogFar: { value: 1000 },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'precip-' + name;
    mesh.frustumCulled = false;
    mesh.renderOrder = 30;
    return { mesh, mat, follow: cfg.follow, rain: true, dust: false };
  }

  buildSnow(name, cfg, seed) {
    const rnd = rng(seed * 7919 + 13);
    const geo = new THREE.BufferGeometry();
    const seeds = new Float32Array(cfg.count * 3);
    const rands = new Float32Array(cfg.count * 4);
    const rnd2 = new Float32Array(cfg.count * 4);
    for (let i = 0; i < cfg.count; i++) {
      seeds[i * 3] = rnd();
      seeds[i * 3 + 1] = rnd();
      seeds[i * 3 + 2] = rnd();
      rands[i * 4] = rnd();     // 下落速度
      rands[i * 4 + 1] = rnd(); // 摇曳相位
      rands[i * 4 + 2] = rnd(); // 显隐阈值
      rands[i * 4 + 3] = rnd(); // 大小档（幂次分布）
      rnd2[i * 4] = rnd();      // 不透明度分档
      rnd2[i * 4 + 1] = rnd();  // 形状种子
      rnd2[i * 4 + 2] = rnd();  // 亮度
      rnd2[i * 4 + 3] = rnd();  // 备用
    }
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cfg.count * 3), 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));
    geo.setAttribute('aRand', new THREE.BufferAttribute(rands, 4));
    geo.setAttribute('aRnd2', new THREE.BufferAttribute(rnd2, 4));
    const mat = new THREE.ShaderMaterial({
      name: 'precip-' + name,
      vertexShader: SNOW_VERT,
      fragmentShader: SNOW_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uTimeScale: { value: 1 },
        uCenter: { value: new THREE.Vector3() },
        uSize: { value: new THREE.Vector3(...cfg.size) },
        uWind: { value: new THREE.Vector2() },
        uSpeed: { value: new THREE.Vector2(...cfg.speed) },
        uFlake: { value: new THREE.Vector2(...cfg.flake) },
        uSway: { value: cfg.sway },
        uAmount: { value: this.amount },
        uEdge: { value: cfg.edge },
        uBottom: { value: new THREE.Vector2(...cfg.bottom) },
        uCamFade: { value: new THREE.Vector2(...cfg.camFade) },
        uPointScale: { value: 1200 },
        uSizeBoost: { value: 1 },
        uMaxPoint: { value: cfg.maxPoint ?? 40 },
        uColor: { value: new THREE.Color(cfg.color) },
        uOpacity: { value: cfg.opacity },
        uFogFade: { value: cfg.fogFade ?? 0.88 },
        uFogColor: { value: new THREE.Color() },
        uFogNear: { value: 1 },
        uFogFar: { value: 1000 },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NormalBlending,
    });
    const points = new THREE.Points(geo, mat);
    points.name = 'precip-' + name;
    points.frustumCulled = false;
    points.renderOrder = 30;
    return { mesh: points, mat, follow: cfg.follow, rain: false, dust: !!cfg.dust };
  }

  buildSplash() {
    const count = 1600;
    const span = 70;
    const rnd = rng(997733);
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3));
    geo.setAttribute('aCorner', new THREE.Float32BufferAttribute([-1, -1, 1, -1, -1, 1, 1, 1], 2));
    geo.setIndex([0, 1, 2, 2, 1, 3]);
    const centers = new Float32Array(count * 3);
    const phases = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 2);
    const waters = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      seeds[i * 2] = rnd();
      seeds[i * 2 + 1] = rnd();
      phases[i * 3] = rnd();
      phases[i * 3 + 1] = rnd();
      phases[i * 3 + 2] = rnd();
    }
    const centerAttr = new THREE.InstancedBufferAttribute(centers, 3);
    centerAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aCenter', centerAttr);
    geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 3));
    const waterAttr = new THREE.InstancedBufferAttribute(waters, 1);
    waterAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aWater', waterAttr);
    geo.instanceCount = count;
    const mat = new THREE.ShaderMaterial({
      name: 'precip-splash',
      vertexShader: SPLASH_VERT,
      fragmentShader: SPLASH_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uFocus: { value: new THREE.Vector2() },
        uHalf: { value: span * 0.5 },
        uLift: { value: 0.05 },
        uPointScale: { value: 1200 },
        uMinPx: { value: 1.15 },
        uAmount: { value: this.amount },
        uColor: { value: new THREE.Color(0xe2edf7) },
        uOpacity: { value: 0.62 },
        uFogFade: { value: 0.8 },
        uFogColor: { value: new THREE.Color() },
        uFogNear: { value: 1 },
        uFogFar: { value: 1000 },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -3,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'precip-splash';
    mesh.frustumCulled = false;
    mesh.renderOrder = 29;
    mesh.visible = false;
    return { mesh, mat, count, span, seeds, centerAttr, waterAttr, baseColor: new THREE.Color(0xe2edf7) };
  }

  applyKind() {
    const rain = this.kind === 3, snow = this.kind === 4;
    this.group.visible = rain || snow;
    for (const layer of this.layers) {
      layer.mesh.visible = (rain && layer.rain) || (snow && !layer.rain);
      layer.mat.uniforms.uAmount.value = this.amount;
    }
    this.splash.mesh.visible = rain;
    this.splashFar.mesh.visible = rain;
    this.splashWater.mesh.visible = rain;
  }

  setWeather(kind, amount, night = 0) {
    const a = Math.min(1, Math.max(0, amount));
    const changed = kind !== this.kind;
    this.kind = kind;
    this.amount = a;
    this.night = night;
    const wasActive = this.active;
    this.active = kind >= 3;
    if (changed) {
      this.time = 0;
      this.applyKind();
    } else if (this.active) {
      for (const layer of this.layers) layer.mat.uniforms.uAmount.value = a;
    }
    if (this.active && !wasActive) this.last = performance.now();
  }

  update(camera, target, night = 0) {
    if (!this.active) return;
    const now = performance.now();
    if (!this.last) this.last = now;
    let dt = (now - this.last) / 1000;
    this.last = now;
    if (!Number.isFinite(dt) || dt < 0) dt = 0;
    dt = Math.min(dt, 0.05) * (this.reduced ? 0.35 : 1);
    this.time += dt;
    this.night = night;

    if (!this.focusReady) {
      this.focus.set(target.x, target.z);
      this.focusReady = true;
    } else {
      const k = 1 - Math.exp(-dt * 2.4);
      this.focus.x += (target.x - this.focus.x) * k;
      this.focus.y += (target.z - this.focus.y) * k;
    }

    const t = this.time;
    // 缓慢变化的阵风（m/s），决定雨丝倾角和雪片飘向
    const wx = 3.2 + 1.4 * Math.sin(t * 0.21) + 0.5 * Math.sin(t * 0.57 + 1.3);
    const wz = 1.4 + 1.0 * Math.cos(t * 0.17) + 0.4 * Math.sin(t * 0.43);
    const focusGround = heightAt(this.focus.x, this.focus.y);
    const fog = this.scene.fog;
    const bufferHeight = this.renderer.domElement.height || innerHeight;
    const pointScale = bufferHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) * 0.5));
    const dayLight = 1 - 0.42 * night;
    // 镜头拉远后远景层按距离同步放大尺寸 + 加速运动时间尺度，保证俯瞰时既不看不见也不显得慢
    const camD = camera.position.distanceTo(target);
    // 远景雪片尺寸只按距离的平方根微调（拉远时屏幕上会自然变小一半左右，而不是越拉越大）
    const farScale = Math.min(2.2, Math.pow(Math.max(1, camD / 680), 0.5));
    const farTime = Math.min(4.5, 1 + Math.max(0, camD - 250) / 380);
    const farWidth = Math.min(2.8, 1 + Math.max(0, camD - 250) / 650);
    const farLen = Math.min(2.2, 1 + Math.max(0, camD - 250) / 850);

    for (const layer of this.layers) {
      if (!layer.mesh.visible) continue;
      const cfg = layer.cfg;
      const u = layer.mat.uniforms;
      const [sx, sy, sz] = cfg.size;
      if (layer.dust) {
        // 近地吹雪：贴地薄薄一层，风漂为主
        u.uCenter.value.set(this.focus.x, focusGround - cfg.lowDepth + sy * 0.5, this.focus.y);
        u.uWind.value.set(wx * 2.4, wz * 2.4);
        u.uTimeScale.value = 1.15;
      } else if (layer.follow) {
        u.uCenter.value.set(this.focus.x, focusGround - cfg.lowDepth + sy * 0.5, this.focus.y);
        u.uWind.value.set(wx, wz);
        u.uTimeScale.value = 1;
      } else {
        u.uCenter.value.set(this.campus.x, this.campusGroundY - cfg.lowDepth + sy * 0.5, this.campus.z);
        u.uWind.value.set(wx * 0.55, wz * 0.55);
        u.uTimeScale.value = farTime;
      }
      u.uTime.value = t;
      u.uAmount.value = this.amount;
      if (layer.rain) {
        u.uColor.value.copy(layer.baseColor).multiplyScalar(dayLight);
        // 雨量同时影响数量、粗细与不透明度，拉满时明显更密
        u.uOpacity.value = Math.min(1, cfg.opacity * (0.82 + 0.26 * this.amount));
        if (layer.follow) {
          u.uWidth.value = cfg.width * (0.85 + 0.25 * this.amount);
        } else {
          u.uWidth.value = cfg.width * farWidth * (0.88 + 0.18 * this.amount);
          u.uLen.value.set(cfg.len[0] * farLen, cfg.len[1] * farLen);
        }
      } else {
        u.uColor.value.copy(layer.baseColor).multiplyScalar(0.98 - 0.3 * night);
        u.uPointScale.value = pointScale;
        u.uSizeBoost.value = layer.follow ? 1 : farScale;
      }
      if (fog) {
        u.uFogColor.value.copy(fog.color);
        u.uFogNear.value = fog.near;
        u.uFogFar.value = fog.far;
      }
    }

    // 雨天雨点水花
    // 近景动态层：以镜头前方实际可视地面为中心（不再跟轨道 target），范围随镜头收缩，保证拉近后密度不降；
    // 中远景固定层：真实物理尺寸的水圈在远处退化成细碎软点，不再放大成巨型圆环；
    // 两个湖面另有固定水花层，任何距离拉近镜湖/明湖都有水圈。
    const nearFade = 1 - sstep(150, 270, camD);
    const farFade = 1 - nearFade;
    const amt = Math.min(1, 0.72 + 0.34 * this.amount);

    const splash = this.splash;
    const splashOn = this.kind === 3 && nearFade > 0.01;
    splash.mesh.visible = splashOn;
    if (splashOn) {
      // 镜头前方可视落区：沿相机→目标水平方向前探，近看时前探距离短、覆盖范围收缩
      const fdx = target.x - camera.position.x, fdz = target.z - camera.position.z;
      const flen = Math.hypot(fdx, fdz);
      let cx, cz;
      if (flen < 0.5) {
        cx = camera.position.x; cz = camera.position.z;
      } else {
        const ahead = Math.min(flen, Math.max(6, camD * 0.45));
        cx = camera.position.x + (fdx / flen) * ahead;
        cz = camera.position.z + (fdz / flen) * ahead;
      }
      if (!this.splashCenterReady) {
        this.splashCenter.set(cx, cz);
        this.splashCenterReady = true;
      } else {
        const k = 1 - Math.exp(-dt * 6);
        this.splashCenter.x += (cx - this.splashCenter.x) * k;
        this.splashCenter.y += (cz - this.splashCenter.y) * k;
      }
      const S = Math.min(150, Math.max(70, camD * 1.45));
      const half = S * 0.5;
      const arr = splash.centerAttr.array, seeds = splash.seeds, waterArr = splash.waterAttr.array;
      const fx = this.splashCenter.x, fz = this.splashCenter.y;
      for (let i = 0; i < splash.count; i++) {
        const wx = (((seeds[i * 2] * S - fx + half) % S) + S) % S + fx - half;
        const wz = (((seeds[i * 2 + 1] * S - fz + half) % S) + S) % S + fz - half;
        arr[i * 3] = wx;
        arr[i * 3 + 1] = this.surfaceAt(wx, wz);
        arr[i * 3 + 2] = wz;
        waterArr[i] = this._lastWater;
      }
      splash.centerAttr.needsUpdate = true;
      splash.waterAttr.needsUpdate = true;
      const u = splash.mat.uniforms;
      u.uTime.value = t;
      u.uFocus.value.set(fx, fz);
      u.uHalf.value = half;
      u.uLift.value = 0.05;
      u.uPointScale.value = pointScale;
      u.uMinPx.value = 1.15;
      u.uAmount.value = this.amount;
      u.uOpacity.value = 0.62 * nearFade * amt;
      u.uColor.value.copy(splash.baseColor).multiplyScalar(dayLight);
      if (fog) {
        u.uFogColor.value.copy(fog.color);
        u.uFogNear.value = fog.near;
        u.uFogFar.value = fog.far;
      }
    }
    const sf = this.splashFar;
    const sfOn = this.kind === 3 && farFade > 0.01;
    sf.mesh.visible = sfOn;
    if (sfOn) {
      const u = sf.mat.uniforms;
      u.uTime.value = t;
      u.uLift.value = 0.05;
      u.uPointScale.value = pointScale;
      u.uMinPx.value = 1.45;
      u.uAmount.value = this.amount;
      u.uOpacity.value = 0.26 * farFade * amt;
      u.uColor.value.copy(sf.baseColor).multiplyScalar(dayLight);
      if (fog) {
        u.uFogColor.value.copy(fog.color);
        u.uFogNear.value = fog.near;
        u.uFogFar.value = fog.far;
      }
    }
    const sw = this.splashWater;
    if (this.kind === 3) {
      const u = sw.mat.uniforms;
      u.uTime.value = t;
      u.uLift.value = 0.05;
      u.uPointScale.value = pointScale;
      u.uMinPx.value = 1.35;
      u.uAmount.value = this.amount;
      // 近景清晰水圈，俯瞰时同样缩成克制的细碎反光
      u.uOpacity.value = 0.62 * (1 - 0.74 * sstep(220, 760, camD)) * amt;
      u.uColor.value.copy(sw.baseColor).multiplyScalar(dayLight);
      if (fog) {
        u.uFogColor.value.copy(fog.color);
        u.uFogNear.value = fog.near;
        u.uFogFar.value = fog.far;
      }
    }
  }
}