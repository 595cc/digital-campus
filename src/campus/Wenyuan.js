import * as THREE from 'three';
import { Architecture } from './Architecture.js';
import { wenyuanFrame } from './SiteLayout.js';
import {
  brickSurface, plasterSurface, windowGlassSurface, glassSurface, pvTexture,
} from './FacadeTextures.js';

// 文远楼（U15）还原版：依据校方 VR「文远楼」庭院实景 + 卫星航拍重建。
// 南北两栋 160m 长教学翼 + 东西两端翼 + 两道横向连廊，围合三个露天内院；
// 红砖方柱（通高）+ 米白灰泥墙与挑板 + 浅色金属栏杆，首层为架空通廊；
// 外立面为成排白框蓝灰玻璃大窗；屋面为太阳能板阵列 + 楼梯间出屋面；正面门廊玻璃幕墙挂「文远楼」。
const FLOOR_H = (building) => (building.height - 1) / building.floors;

export class Wenyuan extends Architecture {
  constructor(building) {
    const { angle, center } = wenyuanFrame(building);
    super(building, angle, center);
    this.customFinish = true; // 自带写实材质，跳过统一调色板

    const mat = (o) => new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, ...o });
    const brickSet = brickSurface({
      cols: 4, rows: 14, seed: 151,
      colors: ['#a8452f', '#b04c35', '#9e3f2a', '#b65339', '#973b27', '#aa4932'],
      mortar: '#c6b5a2',
    });
    const brickDarkSet = brickSurface({
      cols: 4, rows: 14, seed: 153,
      colors: ['#8f3a28', '#983f2c', '#863422', '#9c432f', '#813121'],
      mortar: '#b3a390',
    });
    const creamSet = plasterSurface({ base: '#f2e8d4', seed: 161 });
    const trimSet = plasterSurface({ base: '#f6efe0', seed: 163, rough: 0.78 });
    const roofSet = plasterSurface({ base: '#b7b5b0', seed: 165, rough: 0.92 });
    const baseSet = plasterSurface({ base: '#a7a398', seed: 167, rough: 0.9 });
    const winSet = windowGlassSurface({ seed: 61 });
    const innerSet = windowGlassSurface({
      seed: 63, top: '#61798b', mid: '#354d5d', bottom: '#1f303b',
    });
    const porticoSet = glassSurface({ seed: 67 });
    for (const t of [porticoSet.map, porticoSet.roughnessMap]) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(4, 3);
    }

    this.brick = mat({ ...brickSet, bumpScale: 0.9, envMapIntensity: 0.45 });
    this.brick.userData.meterUV = 1;
    this.brickDark = mat({ ...brickDarkSet, bumpScale: 0.9, envMapIntensity: 0.45 });
    this.brickDark.userData.meterUV = 1;
    this.white = mat({ ...creamSet, envMapIntensity: 0.45 });
    this.white.userData.meterUV = 1;
    this.trim = mat({ ...trimSet, envMapIntensity: 0.5 });
    this.trim.userData.meterUV = 1;
    this.rail = mat({ color: 0xdfe2df, roughness: 0.38, metalness: 0.35, envMapIntensity: 2.6 });
    this.frame = mat({ color: 0x4d585c, roughness: 0.45, metalness: 0.42, envMapIntensity: 2.4 });
    this.soil = mat({ color: 0x54713a, roughness: 0.95, envMapIntensity: 0.3 });
    this.ac = mat({ color: 0x9ea4a5, roughness: 0.6, metalness: 0.2, envMapIntensity: 1.6 });
    this.glass = new THREE.MeshStandardMaterial({
      ...winSet, roughness: 1.0, metalness: 0.55, envMapIntensity: 5.2, side: THREE.DoubleSide,
    });
    this.glass.userData.surface = 'glass';
    this.darkGlass = new THREE.MeshStandardMaterial({
      ...innerSet, roughness: 1.0, metalness: 0.55, envMapIntensity: 4.8, side: THREE.DoubleSide,
    });
    this.darkGlass.userData.surface = 'glass';
    this.curtainGlass = new THREE.MeshStandardMaterial({
      ...porticoSet, roughness: 1.0, metalness: 0.55, envMapIntensity: 5.2, side: THREE.DoubleSide,
    });
    this.curtainGlass.userData.surface = 'glass';
    this.roof = mat({ ...roofSet, envMapIntensity: 0.35 });
    this.roof.userData.meterUV = 1;
    this.base = mat({ ...baseSet, envMapIntensity: 0.35 });
    this.base.userData.meterUV = 1;
    this.solar = mat({ map: pvTexture({}), roughness: 0.28, metalness: 0.45, envMapIntensity: 3.2 });

    this.floorH = FLOOR_H(building);
    this.buildAll();
  }

  // 覆写基类 finish：按真实尺寸逐盒建 Mesh + 米制 UV（基类 InstancedMesh 无法做 meter UV）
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

  buildAll() {
    const building = this.building;
    const h = building.height;
    const fh = this.floorH;
    const floors = building.floors;

    this.box(this.base, 0, 0, 0, 162, 1, 53.5);
    for (const sign of [-1, 1]) {
      const z = sign * 20.5;
      // 柱下通道贯通庭院。两端玻璃楼梯间保留实心基座。
      this.box(this.brick, 0, 1 + fh, z + sign, 160, h - 1 - fh, 10);
      this.box(this.roof, 0, h, z, 161, 0.35, 12.9);
      // 屋面女儿墙（两道长边 + 两端封口）
      this.box(this.trim, 0, h + 0.35, sign * 26.85, 161, 0.55, 0.28);
      this.box(this.trim, 0, h + 0.35, sign * 14.15, 161, 0.55, 0.28);
      for (const side of [-1, 1]) this.box(this.trim, side * 80.4, h + 0.35, z, 0.28, 0.55, 12.9);
      for (let x = -76; x <= 76; x += 8) {
        for (const dz of [-4, 4]) this.box(this.trim, x, 1, z + dz, 0.7, fh, 0.7);
      }
      for (let i = -11; i <= 11; i++) {
        const x = 6.68 * i;
        this.box(this.brick, x, 1, sign * 26.55, 0.85, h - 1, 0.74);
        this.box(this.brick, x, 1, sign * 14.55, 0.56, h - 1, 0.56);
      }
      for (let f = 1; f < floors; f++) {
        const y = 1 + f * fh;
        this.box(this.white, 0, y - 0.3, z, 160, 0.38, 12.67);
        for (let i = 0; i < 22; i++) {
          const x = (i - 10.5) * 6.68;
          this.box(this.glass, x, y + 0.85, sign * 26.56, 5.91, 2.12, 0.16);
          this.box(this.trim, x, y + 0.72, sign * 26.66, 6, 0.14, 0.36);
          for (let k = -2; k <= 2; k++) this.box(this.frame, x + k * 1.02, y + 0.85, sign * 26.68, 0.067, 2.12, 0.12);
          this.box(this.frame, x, y + 2.31, sign * 26.68, 5.91, 0.085, 0.1);
          this.box(this.darkGlass, x, y + 0.75, sign * 16.43, 5.45, 2.25, 0.17);
          // 走廊内墙窗白色窗台 + 窗楣
          this.box(this.trim, x, y + 0.62, sign * 16.3, 5.65, 0.13, 0.22);
          this.box(this.trim, x, y + 3.0, sign * 16.3, 5.65, 0.12, 0.2);
          this.box(this.white, x, y, sign * 14.51, 3.12, 1.16, 0.23);
          this.box(this.rail, x, y + 1.08, sign * 14.53, 6.7, 0.085, 0.09);
          this.box(this.rail, x, y + 0.58, sign * 14.53, 6.7, 0.05, 0.06);
          for (const d of [-3.0, -2.66, -2.32, -1.98, -1.72, 1.72, 1.98, 2.32, 2.66, 3.0])
            this.box(this.rail, x + d, y + 0.05, sign * 14.53, 0.05, 1.05, 0.053);
          // 空调外机：挂在部分开间走廊内墙窗下（实拍走廊墙边成排外机）
          if (i % 3 === 1) this.box(this.ac, x + 1.6, y + 0.28, sign * 16.22, 0.85, 0.6, 0.34);
        }
      }
      for (const side of [-1, 1]) {
        this.box(this.darkGlass, side * 77, 1, sign * 26.57, 5.55, h - 1, 0.19);
        this.box(this.brick, side * 73.81, 1, sign * 26.5, 0.82, h, 0.81);
        this.box(this.brick, side * 79.75, 1, sign * 26.5, 0.65, h, 0.81);
      }
      // Two long arrays with a light-coloured centre strip, divided at the stair cores.
      this.box(this.trim, 0, h + 0.35, sign * 26.58, 161, 0.56, 0.3);
      for (let n = -20; n <= 20; n++) {
        this.box(this.solar, n * 3.82, h + 0.38, z, 3.72, 0.16, 9.9);
        for (const dz of [-2.5, 0, 2.5]) this.box(this.rail, n * 3.82, h + 0.54, z + dz, 3.73, 0.025, 0.044);
      }
      for (const side of [-1, 1]) this.box(this.brick, side * 28, h + 0.35, z, 3.8, 1.75, 6.4);
      // End wings have glazed corners and a regular grid of paired windows.
      const x = sign * 74.5;
      this.box(this.brick, x, 1, 0, 11, h - 1, 33);
      this.box(this.roof, x, h, 0, 11.6, 0.35, 29);
      // 端翼屋面女儿墙
      for (const dz of [-14.2, 14.2]) this.box(this.trim, x, h + 0.35, dz, 11.6, 0.5, 0.28);
      for (const dx of [-5.65, 5.65]) this.box(this.trim, x + dx, h + 0.35, 0, 0.28, 0.5, 29);
      for (let f = 0; f < floors; f++) {
        const y = 1 + f * fh;
        this.box(this.white, sign * 80, y, 0, 0.62, 0.34, 51);
        this.box(this.glass, sign * 80.04, y + 0.92, 0, 0.22, 2.14, 46);
        this.box(this.glass, sign * 68.96, y + 0.92, 0, 0.2, 2.14, 27.5);
        for (let j = -5; j <= 5; j++) this.box(this.brickDark, sign * 80.25, y, j * 4.5, 0.81, fh, 0.73);
      }
      for (let j = -3; j <= 3; j++) this.box(this.solar, x, h + 0.35, j * 3.84, 9.75, 0.16, 3.72);
      const bridge = sign * 27;
      for (const dx of [-1.52, 1.52]) for (const dz of [-12, 0, 12])
        this.box(this.brick, bridge + dx, 1, dz, 0.64, h - 1, 0.68);
      for (let f = 1; f <= floors; f++) {
        const y = 1 + f * fh;
        this.box(this.white, bridge, y - 0.31, 0, 3.96, 0.31, 29.5);
        if (f < floors) for (const dx of [-1.8, 1.8])
          this.box(this.trim, bridge + dx, y, 0, 0.16, 1.1, 29);
      }
      this.box(this.trim, sign * 45, 1, 0, 14, 0.55, 6);
      this.box(this.soil, sign * 45, 1.55, 0, 13.65, 0.62, 5.64);
    }

    // 正面门廊：台基 + 台阶 + 通高玻璃幕墙（玻璃贴图）+ 白明框分格 + 砖砌门楣 + 楼名牌
    this.box(this.trim, 0, 0, 27.48, 30, 1.01, 1.94);
    for (let k = 0; k < 4; k++) this.box(this.base, 0, 0, 28.675 + k * 0.45, 32 + k * 3, 0.82 - k * 0.2, 0.45);
    this.box(this.curtainGlass, 0, 5, 26.91, 23, h - 5, 0.36);
    // 幕墙白色明框分格：竖梃 7 根 + 横梁 4 道
    for (let k = -3; k <= 3; k++) this.box(this.trim, k * 3.2, 5, 27.12, 0.14, h - 5, 0.16);
    for (let f = 1; f < floors; f++) this.box(this.trim, 0, 1 + f * fh - 0.1, 27.12, 23.2, 0.16, 0.18);
    for (let f = 1; f < floors; f++)
      this.box(this.white, 0, 1 + f * fh, 27.3, 23, 0.18, 0.27);
    this.box(this.brick, 0, h - 0.56, 27.2, 24, 1.53, 0.57);
    this.sign('文远楼', 0, h + 0.16, 27.52, 5.3, 1.4, 0, '#f4e5bc');
    this.finish();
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