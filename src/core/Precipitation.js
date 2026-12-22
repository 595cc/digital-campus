import * as THREE from 'three';
import { heightAt } from '../campus/Terrain.js';

// 世界空间体积降水：
// - 近场密盒：围绕镜头注视点的一片 240×125×240m 体积，粒子锚定在世界坐标里下落，镜头旋转/缩放不改变它们的位置；
//   盒子平移时只在边界回绕（边缘淡出遮住），所以看起来就是「那一片区域真的在下雨/下雪」。
// - 远景雨幕/雪雾：固定盖住整个校园的 1700m 大盒，粒子更粗更淡，远处融入场景雾。
// - 雨丝是带风倾角的拉长面片（近粗远细），雪片是带摇曳的软边点精灵。
const PRESETS = {
  rainNear: {
    type: 'rain', count: 42000, size: [220, 110, 220], follow: true, lowDepth: 4,
    speed: [11.5, 17.5], len: [1.3, 3.0], width: 0.022, opacity: 0.72,
    color: 0xdbe9f5, edge: 0.1, bottom: [1.2, 5.0], camFade: [0.7, 3.2], round: 0, fogFade: 0.9,
  },
  rainFar: {
    type: 'rain', count: 28000, size: [1700, 240, 1700], follow: false, lowDepth: 10,
    speed: [11.5, 17.5], len: [4.2, 8.0], width: 0.32, opacity: 0.55,
    color: 0xcbdbe8, edge: 0.08, bottom: [4, 14], camFade: [30, 95], round: 1, fogFade: 0.55,
  },
  snowNear: {
    type: 'snow', count: 32000, size: [220, 110, 220], follow: true, lowDepth: 8,
    speed: [2.0, 3.8], flake: [0.13, 0.34], sway: 1.2, opacity: 1.0,
    color: 0xffffff, edge: 0.1, bottom: [1.0, 10.0], camFade: [0.9, 3.6], round: 0, fogFade: 0.88,
  },
  snowFar: {
    type: 'snow', count: 30000, size: [1600, 200, 1600], follow: false, lowDepth: 12,
    speed: [2.0, 3.8], flake: [1.3, 2.6], sway: 0.75, opacity: 0.95,
    color: 0xf2f8ff, edge: 0.08, bottom: [2, 18], camFade: [25, 80], round: 1, fogFade: 0.45,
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
  uniform vec3 uCenter;
  uniform vec3 uSize;
  uniform vec2 uWind;
  uniform vec2 uSpeed;
  uniform vec2 uLen;
  uniform float uWidth;
  uniform float uAmount;
  uniform float uEdge;
  uniform vec2 uBottom;
  uniform vec2 uCamFade;
  uniform float uRound;
  uniform vec3 uColor;

  attribute vec3 aSeed;
  attribute vec4 aRand;
  attribute vec2 aCorner;

  varying float vAlpha;
  varying float vSide;
  varying float vAlong;
  varying float vDist;
  varying float vGrain;

  void main() {
    vec3 low = uCenter - uSize * 0.5;
    float spd = mix(uSpeed.x, uSpeed.y, aRand.x);
    vec3 vel = vec3(uWind.x, -spd, uWind.y);
    vec3 q = aSeed * uSize + vel * uTime;
    vec3 head = low + mod(q - low, uSize);
    vec3 tail = low + mod(q - normalize(vel) * mix(uLen.x, uLen.y, aRand.y) - low, uSize);

    // 盒子边缘 / 底部 / 镜头近处淡出，遮住粒子回绕
    vec3 lp = (head - low) / uSize;
    float e = uEdge;
    float edge = smoothstep(0.0, e, lp.x) * smoothstep(1.0, 1.0 - e, lp.x)
               * smoothstep(0.0, e, lp.z) * smoothstep(1.0, 1.0 - e, lp.z)
               * smoothstep(1.0, 0.86, lp.y);
    edge *= mix(1.0, 1.0 - smoothstep(0.68, 0.98, length((lp.xz - 0.5) * 2.0)), uRound);
    float groundFade = smoothstep(uBottom.x, uBottom.y, head.y - low.y);
    float camDist = length(head - cameraPosition);
    float camFade = smoothstep(uCamFade.x, uCamFade.y, camDist);
    float show = step(aRand.z, uAmount);

    // 视空间里把雨丝拉成带厚度的面片
    vec4 mv0 = viewMatrix * vec4(head, 1.0);
    vec4 mv1 = viewMatrix * vec4(tail, 1.0);
    vec2 dv = mv1.xy - mv0.xy;
    float dl = length(dv);
    vec2 perp = dl > 1e-4 ? vec2(-dv.y, dv.x) / dl : vec2(1.0, 0.0);
    float w = uWidth * (0.7 + 0.65 * aRand.w);
    vec3 posV = mix(mv0.xyz, mv1.xyz, aCorner.x) + vec3(perp * aCorner.y * w, 0.0);
    gl_Position = projectionMatrix * vec4(posV, 1.0);

    vDist = max(0.0, -mv0.z);
    vAlpha = edge * groundFade * camFade * show;
    vSide = aCorner.y;
    vAlong = aCorner.x;
    vGrain = 0.78 + 0.22 * aRand.w;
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
    float across = 1.0 - smoothstep(0.05, 1.0, abs(vSide));
    float along = mix(1.0, 0.32, vAlong); // 雨丝下端（迎面端）更亮，尾端渐隐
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
  uniform float uRound;
  uniform float uPointScale;
  uniform float uSizeBoost;
  uniform float uMaxPoint;

  attribute vec3 aSeed;
  attribute vec4 aRand;

  varying float vAlpha;
  varying float vPhase;
  varying float vDist;
  varying float vGrain;

  void main() {
    vec3 low = uCenter - uSize * 0.5;
    float spd = mix(uSpeed.x, uSpeed.y, aRand.x);
    float phase = aRand.y * 6.2831853;
    vec3 q = aSeed * uSize + vec3(uWind.x, -spd, uWind.y) * uTime;
    // 每片雪花独立的左右/前后摇曳 + 轻微浮沉
    float swayAmp = (0.45 + 1.35 * aRand.w) * uSway;
    q.x += sin(uTime * (0.55 + 0.8 * aRand.z) + phase) * swayAmp;
    q.z += cos(uTime * (0.42 + 0.68 * aRand.z) + phase * 1.31) * swayAmp * 0.8;
    q.y += sin(uTime * (0.75 + 0.5 * aRand.z) + phase) * 0.16;
    vec3 w = low + mod(q - low, uSize);

    vec3 lp = (w - low) / uSize;
    float e = uEdge;
    float edge = smoothstep(0.0, e, lp.x) * smoothstep(1.0, 1.0 - e, lp.x)
               * smoothstep(0.0, e, lp.z) * smoothstep(1.0, 1.0 - e, lp.z)
               * smoothstep(1.0, 0.86, lp.y);
    edge *= mix(1.0, 1.0 - smoothstep(0.68, 0.98, length((lp.xz - 0.5) * 2.0)), uRound);
    float groundFade = smoothstep(uBottom.x, uBottom.y, w.y - low.y);
    float camDist = length(w - cameraPosition);
    float camFade = smoothstep(uCamFade.x, uCamFade.y, camDist);
    float show = step(aRand.z, uAmount);

    vec4 mv = viewMatrix * vec4(w, 1.0);
    gl_Position = projectionMatrix * mv;
    float sizeM = mix(uFlake.x, uFlake.y, aRand.w);
    gl_PointSize = clamp(uPointScale * sizeM * uSizeBoost / max(0.6, -mv.z), 1.0, uMaxPoint);

    vDist = max(0.0, -mv.z);
    vAlpha = edge * groundFade * camFade * show;
    vPhase = phase;
    vGrain = aRand.w;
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

  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float r0 = length(p) * 2.0;
    float ang = atan(p.y, p.x);
    // 不完全规则的絮状边缘（不同雪花相位不同）
    float wob = 1.0 + 0.14 * sin(ang * 5.0 + vPhase * 2.3) + 0.08 * sin(ang * 9.0 - vPhase);
    float r = r0 / wob;
    float body = smoothstep(1.0, 0.2, r);
    float core = smoothstep(0.42, 0.0, r0);
    float fog = smoothstep(uFogNear, uFogFar, vDist);
    float a = vAlpha * uOpacity * (body * 0.82 + core * 0.3) * (1.0 - fog * uFogFade);
    if (a < 0.004) discard;
    vec3 col = mix(uColor * (0.88 + 0.12 * vGrain), uFogColor, fog);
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
    this.campusGroundY = heightAt(this.campus.x, this.campus.z);
    this.applyKind();
  }

  buildRain(name, cfg, seed) {
    const rnd = rng(seed * 7919 + 13);
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3));
    geo.setAttribute('aCorner', new THREE.Float32BufferAttribute([0, -1, 1, -1, 0, 1, 1, 1], 2));
    geo.setIndex([0, 1, 2, 2, 1, 3]);
    const seeds = new Float32Array(cfg.count * 3);
    const rands = new Float32Array(cfg.count * 4);
    for (let i = 0; i < cfg.count; i++) {
      seeds[i * 3] = rnd();
      seeds[i * 3 + 1] = rnd();
      seeds[i * 3 + 2] = rnd();
      rands[i * 4] = rnd();     // 下落速度
      rands[i * 4 + 1] = rnd(); // 雨丝长度
      rands[i * 4 + 2] = rnd(); // 显隐阈值（受雨量控制）
      rands[i * 4 + 3] = rnd(); // 粗细/亮度扰动
    }
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 3));
    geo.setAttribute('aRand', new THREE.InstancedBufferAttribute(rands, 4));
    geo.instanceCount = cfg.count;
    const mat = new THREE.ShaderMaterial({
      name: 'precip-' + name,
      vertexShader: RAIN_VERT,
      fragmentShader: RAIN_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uCenter: { value: new THREE.Vector3() },
        uSize: { value: new THREE.Vector3(...cfg.size) },
        uWind: { value: new THREE.Vector2() },
        uSpeed: { value: new THREE.Vector2(...cfg.speed) },
        uLen: { value: new THREE.Vector2(...cfg.len) },
        uWidth: { value: cfg.width },
        uAmount: { value: this.amount },
        uEdge: { value: cfg.edge },
        uBottom: { value: new THREE.Vector2(...cfg.bottom) },
        uCamFade: { value: new THREE.Vector2(...cfg.camFade) },
        uRound: { value: cfg.round },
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
    return { mesh, mat, follow: cfg.follow, rain: true };
  }

  buildSnow(name, cfg, seed) {
    const rnd = rng(seed * 7919 + 13);
    const geo = new THREE.BufferGeometry();
    const seeds = new Float32Array(cfg.count * 3);
    const rands = new Float32Array(cfg.count * 4);
    for (let i = 0; i < cfg.count; i++) {
      seeds[i * 3] = rnd();
      seeds[i * 3 + 1] = rnd();
      seeds[i * 3 + 2] = rnd();
      rands[i * 4] = rnd();     // 下落速度
      rands[i * 4 + 1] = rnd(); // 摇曳相位
      rands[i * 4 + 2] = rnd(); // 显隐阈值
      rands[i * 4 + 3] = rnd(); // 大小/摇曳幅度
    }
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cfg.count * 3), 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));
    geo.setAttribute('aRand', new THREE.BufferAttribute(rands, 4));
    const mat = new THREE.ShaderMaterial({
      name: 'precip-' + name,
      vertexShader: SNOW_VERT,
      fragmentShader: SNOW_FRAG,
      uniforms: {
        uTime: { value: 0 },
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
        uRound: { value: cfg.round },
        uPointScale: { value: 1200 },
        uSizeBoost: { value: 1 },
        uMaxPoint: { value: 64 },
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
    return { mesh: points, mat, follow: cfg.follow, rain: false };
  }

  applyKind() {
    const rain = this.kind === 3, snow = this.kind === 4;
    this.group.visible = rain || snow;
    for (const layer of this.layers) {
      layer.mesh.visible = (rain && layer.rain) || (snow && !layer.rain);
      layer.mat.uniforms.uAmount.value = this.amount;
    }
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
    // 镜头拉远后远景雨幕/雪片按距离加粗加大，保证俯瞰时仍看得清在降水
    const camD = camera.position.distanceTo(target);
    const farScale = 1 + Math.max(0, camD - 250) / 450;
    const farLen = 1 + Math.max(0, camD - 250) / 800;

    for (const layer of this.layers) {
      if (!layer.mesh.visible) continue;
      const cfg = layer.cfg;
      const u = layer.mat.uniforms;
      const [sx, sy, sz] = cfg.size;
      if (layer.follow) {
        u.uCenter.value.set(this.focus.x, focusGround - cfg.lowDepth + sy * 0.5, this.focus.y);
        u.uWind.value.set(wx, wz);
      } else {
        u.uCenter.value.set(this.campus.x, this.campusGroundY - cfg.lowDepth + sy * 0.5, this.campus.z);
        u.uWind.value.set(wx * 0.55, wz * 0.55);
      }
      u.uTime.value = t;
      u.uAmount.value = this.amount;
      if (layer.rain) {
        u.uColor.value.copy(layer.baseColor).multiplyScalar(dayLight);
        if (!layer.follow) {
          u.uWidth.value = cfg.width * farScale;
          u.uLen.value.set(cfg.len[0] * farLen, cfg.len[1] * farLen);
        }
      } else {
        u.uColor.value.copy(layer.baseColor).multiplyScalar(0.98 - 0.3 * night);
        u.uPointScale.value = pointScale;
        u.uSizeBoost.value = layer.follow ? 1 : farScale * 0.92;
      }
      if (fog) {
        u.uFogColor.value.copy(fog.color);
        u.uFogNear.value = fog.near;
        u.uFogFar.value = fog.far;
      }
    }
  }
}