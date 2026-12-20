import * as THREE from 'three';
import { Architecture } from './Architecture.js';
import { entranceLayout } from './SiteLayout.js';
import {
  plasterSurface, windowGlassSurface, canvasTexture, makeSignTexture,
} from './FacadeTextures.js';

// 明德楼（U16）还原版：依据校方 VR「明德楼」正面实景 + 北门航拍 + 卫星轮廓重建。
// 九层主楼：橙红涂料墙面 + 米白窗台/窗楣 + 白色竖向窗套带 + 蓝灰玻璃窗 + 白框细梃 + 空调百叶；
// 首层深棕红花岗岩基座；中央为深棕红大理石超大叠涩门套（宽墩 + 横梁 + 三层挑檐），
// 门套内凹金框玻璃幕墙与暖光大堂，门楣正中红字「明德楼」，门前宽花岗岩台阶；
// 屋顶两翼及中部为深蓝灰四坡瓦屋面 + 白色女儿墙。
export class Mingde extends Architecture {
  constructor(b) {
    const { origin, tangent: [dx, dz], length } = entranceLayout(b);
    super(b, Math.atan2(-dz, dx), origin);
    this.customFinish = true; // 自带写实材质，跳过统一调色板

    const mat = (o) => new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, ...o });
    const orangeSet = plasterSurface({
      base: '#c25a3c', seed: 171, streak: 'rgba(92,48,34,0.06)', speck: 0.045, rough: 0.86,
    });
    const trimSet = plasterSurface({ base: '#f3ead9', seed: 173, rough: 0.78 });
    const corniceSet = plasterSurface({ base: '#e2c795', seed: 175, rough: 0.7 });
    const baseSet = plasterSurface({ base: '#b3afa6', seed: 177, rough: 0.86 });
    const winSet = windowGlassSurface({ seed: 81 });
    const winDarkSet = windowGlassSurface({
      seed: 83, top: '#5f7a8f', mid: '#35506a', bottom: '#20374a',
    });
    // 深棕红抛光花岗岩（基座 + 门套）：大块斑纹 + 细碎晶粒
    const graniteMap = canvasTexture(512, 512, (ctx, w, h) => {
      ctx.fillStyle = '#674239';
      ctx.fillRect(0, 0, w, h);
      let s = 19;
      const rnd = () => {
        s = (s * 16807) % 2147483647;
        return s / 2147483647;
      };
      const pots = ['#7a5248', '#5a3a33', '#84594e', '#64403a', '#8e6357'];
      for (let i = 0; i < 60; i++) {
        ctx.fillStyle = pots[Math.floor(rnd() * pots.length)];
        ctx.globalAlpha = 0.55;
        ctx.beginPath();
        ctx.ellipse(rnd() * w, rnd() * h, 20 + rnd() * 70, 12 + rnd() * 42, rnd() * 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 0.8;
      for (let i = 0; i < 500; i++) {
        ctx.fillStyle = rnd() > 0.45 ? 'rgba(210,185,170,0.5)' : 'rgba(36,22,20,0.55)';
        const r = 1 + rnd() * 2.6;
        ctx.fillRect(rnd() * w, rnd() * h, r, r);
      }
      ctx.globalAlpha = 1;
    });
    const graniteSet = { map: graniteMap };

    this.wall = mat({ ...orangeSet, envMapIntensity: 0.42 }); // 橙红主体墙
    this.wall.userData.meterUV = 1;
    this.trim = mat({ ...trimSet, envMapIntensity: 0.5 }); // 米白窗套/线条
    this.trim.userData.meterUV = 1;
    this.cornice = mat({ ...corniceSet, envMapIntensity: 0.5 }); // 米黄线脚/百叶
    this.cornice.userData.meterUV = 1;
    this.stone = mat({ ...graniteSet, roughness: 0.34, metalness: 0.08, envMapIntensity: 1.5 }); // 棕红花岗岩
    this.stone.userData.meterUV = 1;
    this.base = mat({ ...baseSet, envMapIntensity: 0.35 }); // 浅灰花岗岩台基/台阶
    this.base.userData.meterUV = 1;
    this.frame = mat({ color: 0xc3c8c6, roughness: 0.42, metalness: 0.35, envMapIntensity: 2.6 }); // 浅白窗梃
    this.glass = new THREE.MeshStandardMaterial({
      ...winSet, roughness: 1.0, metalness: 0.55, envMapIntensity: 5.4, side: THREE.DoubleSide,
    });
    this.glass.userData.surface = 'glass';
    this.darkGlass = new THREE.MeshStandardMaterial({
      ...winDarkSet, roughness: 1.0, metalness: 0.55, envMapIntensity: 5.0, side: THREE.DoubleSide,
    });
    this.darkGlass.userData.surface = 'glass';
    // 大堂玻璃后的暖光室内：深棕底 + 三道暖黄横向灯带 + 暗色立柱剪影
    const lobbyTex = makeSignTexture(512, 256, (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#2a2118');
      g.addColorStop(0.35, '#8a6226');
      g.addColorStop(0.55, '#e0ae52');
      g.addColorStop(0.75, '#b07f34');
      g.addColorStop(1, '#3a2c1c');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      // 吊顶灯带
      for (const y of [58, 86, 112, 138]) {
        ctx.fillStyle = 'rgba(255,232,170,0.85)';
        ctx.fillRect(60, y, w - 120, 9);
        ctx.fillStyle = 'rgba(255,244,205,0.5)';
        ctx.fillRect(60, y + 9, w - 120, 5);
      }
      // 立柱剪影
      ctx.fillStyle = 'rgba(30,22,14,0.75)';
      for (const x of [88, 188, 256, 324, 424]) ctx.fillRect(x, 0, 14, h);
      // 大门内侧地面反光
      ctx.fillStyle = 'rgba(255,214,140,0.35)';
      ctx.fillRect(40, 196, w - 80, 44);
    });
    this.lobby = new THREE.MeshStandardMaterial({
      map: lobbyTex, color: 0xffffff, emissiveMap: lobbyTex, emissive: 0xffe2a8,
      emissiveIntensity: 0.5, roughness: 0.5, metalness: 0.05,
    }); // 暖光大堂
    this.lobby.userData.swapUV = true; // 盒体正面宽高比 10.4:5.25 ≈ 2:1，无需额外处理
    this.gold = mat({ color: 0xc9a050, roughness: 0.3, metalness: 0.7, envMapIntensity: 3.4 }); // 金框门
    this.slate = mat({ color: 0x33485a, roughness: 0.58, metalness: 0.15, envMapIntensity: 2.2 }); // 深蓝灰坡瓦
    this.roof = mat({ ...baseSet, envMapIntensity: 0.35 });

    const h = b.height, w = length, d = 19.8;
    const center = w * 0.5, wing = w * 0.25;
    this.box(this.base, 0, 0, d * 0.5, w, 0.58, d);
    this.box(this.stone, 0, 0.58, d * 0.5, w, 4.1, d);
    this.box(this.wall, 0, 4.68, d * 0.5, w, h - 4.68, d);
    this.box(this.trim, 0, 4.53, d * 0.5, w + 0.4, 0.18, d + 0.5);
    this.box(this.cornice, 0, 4.76, d * 0.5, w + 0.55, 0.12, d + 0.64);
    for (const side of [-1, 1]) {
      const z = side < 0 ? 0 : d;
      const strip = (m, x, y, out, width, height, depth) => this.box(m, x, y, z + side * out, width, height, depth);
      for (let j = 0; j < 29; j++) {
        const x = (j - 14) * w / 29;
        const outer = Math.abs(x) > center / 2;
        if (outer) {
          strip(this.trim, x, 4.9, 0.02, 3.15, h - 4.85, 0.19);
          strip(this.cornice, x - 1.52, 4.9, 0.18, 0.29, h - 4.9, 0.46);
          strip(this.cornice, x + 1.52, 4.9, 0.18, 0.29, h - 4.9, 0.46);
        }
        for (let f = 0; f < b.floors; f++) {
          if (side < 0 && Math.abs(x) < 10 && f < 3) continue;
          const sill = f === 0 ? 1.01 : 4.76 + (f - 1) * 3.55 + 0.96;
          const top = f === 0 ? 3.22 : 1.98;
          const ww = outer ? 1.74 : 2.15;
          strip(this.darkGlass, x, sill, 0.16, ww, top, 0.16);
          strip(this.glass, x, sill + 0.08, 0.255, ww - 0.14, top - 0.2, 0.055);
          strip(this.cornice, x, sill, 0.29, 0.07, top, 0.08);
          strip(this.frame, x, sill + top * 0.76, 0.31, ww, 0.075, 0.08);
          strip(this.trim, x, sill - 0.1, 0.26, ww + 0.31, 0.13, 0.45);
          if (f > 0) {
            strip(this.trim, x, sill + top, 0.25, ww + 0.34, 0.13, 0.42);
            strip(this.cornice, x, sill - 0.77, 0.14, ww - 0.12, 0.6, 0.13);
            for (let k = 0; k < 3; k++) strip(this.trim, x, sill - 0.68 + k * 0.18, 0.23, ww - 0.12, 0.055, 0.1);
          }
        }
      }
      for (const x of [-w * 0.25, w * 0.25]) strip(this.wall, x, 0, 0.1, 0.94, h + 1.08, 1.02);
    }
    for (const side of [-1, 1]) {
      for (const z of [6, 13.5]) for (let f = 0; f < 8; f++) {
        this.box(this.glass, side * w / 2, 5.8 + f * 3.55, z, 0.17, 1.95, 1.68);
        this.box(this.trim, side * w / 2, 5.65 + f * 3.55, z, 0.46, 0.14, 1.94);
      }
      this.hip(this.slate, side * (w - wing) / 2, d / 2, h + 0.22, wing + 1.25, d + 1.6, 2.32, 4.1);
    }
    this.box(this.trim, 0, h, d / 2, center, 0.95, d);
    this.hip(this.slate, 0, d / 2, h + 1.1, center + 1.45, d + 2, 3.12, 5.4);
    this.buildPortal();
    this.finish();
  }

  // 覆写基类 finish：逐盒建 Mesh + 米制 UV（砖石贴图按米铺贴）
  finish() {
    for (const [material, items] of this.parts) {
      const role = Object.keys(this).find((k) => this[k] === material) ?? 'detail';
      for (const [x, y, z, w, h, d, angle] of items) {
        const geo = new THREE.BoxGeometry(w, h, d);
        if (material.userData?.meterUV) scaleBoxUV(geo, w, h, d);
        const mesh = new THREE.Mesh(geo, material);
        mesh.position.set(x, y, z);
        mesh.rotation.y = angle || 0;
        this.add(mesh, role);
      }
    }
    this.parts.clear();
  }

  buildPortal() {
    this.box(this.darkGlass, 0, 0.94, -0.16, 17.6, 8.4, 0.42);
    this.box(this.lobby, 0, 1, -0.4, 10.4, 5.25, 0.1);
    for (let i = -5; i <= 5; i++) this.box(this.frame, i * 1.52, 0.94, -0.46, 0.096, 7.7, 0.08);
    for (const y of [3.9, 5.6, 7.7]) this.box(this.frame, 0, y, -0.48, 16.4, 0.13, 0.13);
    // 中央金框双开门（暖光大堂入口）
    for (const dx of [-1.5, -0.05, 0.05, 1.5]) this.box(this.gold, dx, 1.0, -0.52, 0.12, 4.2, 0.12);
    this.box(this.gold, 0, 5.15, -0.52, 3.12, 0.12, 0.12);
    for (const dx of [-0.28, 0.28]) this.box(this.gold, dx, 2.5, -0.58, 0.07, 1.0, 0.08);
    for (const sign of [-1, 1]) {
      this.box(this.stone, sign * 8.1, 0.88, -1.42, 3.1, 7.32, 3.45);
      this.box(this.frame, sign * 6.62, 0.94, -1.66, 0.18, 6.61, 2.91);
      // 门套侧墩叠涩压顶线脚
      this.box(this.cornice, sign * 8.1, 8.2, -1.42, 3.36, 0.14, 3.7);
      this.box(this.stone, sign * 8.1, 8.34, -1.42, 3.3, 0.42, 3.62);
    }
    this.box(this.stone, 0, 7.5, -1.68, 19.3, 1.65, 3.44);
    this.box(this.frame, 0, 9.15, -1.68, 20, 0.18, 3.6);
    this.box(this.stone, 0, 9.33, -1.72, 20.65, 0.98, 3.85);
    this.sign('明德楼', 0, 9.8, -3.69, 4.45, 1.1, Math.PI, '#c8281f');
    this.box(this.base, 0, 0, -1.65, 21, 0.95, 3.3);
    for (let i = 0; i < 5; i++) this.box(this.base, 0, 0, -3.58 - i * 0.56, 21.5 + i * 0.48, 0.95 - (i + 1) * 0.146, 0.56);
  }
}

function scaleBoxUV(geo, w, h, d) {
  const uv = geo.attributes.uv;
  const faces = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]; // +x -x +y -y +z -z
  for (let f = 0; f < 6; f++) {
    const [du, dv] = faces[f];
    for (let k = 0; k < 4; k++) {
      const i = f * 4 + k;
      uv.setXY(i, uv.getX(i) * du, uv.getY(i) * dv);
    }
  }
  uv.needsUpdate = true;
}