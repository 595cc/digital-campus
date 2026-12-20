import * as THREE from 'three';

import { splitLimei, hallHeight } from './LimeiPlan.js';
import {
  plasterSurface, windowGlassSurface, glassSurface, pvTexture,
} from './FacadeTextures.js';

// 立美楼（U02）还原版：依据校方 VR「立美楼」实景 + 入口街景实拍 + 鸟瞰重建。
// 六层弧形教学主翼：米白灰泥墙 + 贯穿米白层间线脚 + 连续蓝色玻璃幕墙带；
// 西端山墙整面橙红涂料墙（竖向窗列 + 竖排金字「立美楼」）；内侧低矮音乐厅为橙红墙体 + 蓝玻璃；
// 屋面布置光伏板阵列与设备。材质用 FacadeTextures 程序化 PBR 贴图组。
const PLINTH = 0.6, PARAPET = 0.93;
export class Limei {
  constructor(building) {
    this.group = new THREE.Group();
    this.meshes = [];
    this.building = building;
    this.customFinish = true; // 自带写实材质，跳过统一调色板

    const mat = (o) => new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, side: THREE.DoubleSide, ...o });
    const creamSet = plasterSurface({ base: '#ece7da', seed: 211, rough: 0.84 });
    // 橙红涂料山墙/音乐厅：实景为均匀外墙涂料，纯色避免 1m 周期贴图斑点在饱和橙上显形
    const orangeSet = { color: 0xcf5a33 };
    const trimSet = plasterSurface({ base: '#f6f2e8', seed: 215, rough: 0.78 });
    const roofSet = plasterSurface({ base: '#b0b2b0', seed: 217, rough: 0.93 });
    const baseSet = plasterSurface({ base: '#b6b4ad', seed: 219, rough: 0.9 });
    const winSet = windowGlassSurface({
      seed: 111, top: '#a2bccd', mid: '#63849c', bottom: '#36536a',
    });
    const storeSet = windowGlassSurface({
      seed: 113, top: '#5d7c93', mid: '#2f4c62', bottom: '#182e40',
    });
    const curtainSet = glassSurface({ seed: 115 });

    this.wall = mat({ ...creamSet, envMapIntensity: 0.42 }); // 米白主墙
    this.wall.userData.meterUV = 1;
    this.wallOrange = mat({ ...orangeSet, envMapIntensity: 0.42 }); // 橙红山墙/音乐厅
    this.wallOrange.userData.meterUV = 1;
    this.trim = mat({ ...trimSet, envMapIntensity: 0.5 }); // 米白线脚
    this.trim.userData.meterUV = 1;
    this.roof = mat({ ...roofSet, envMapIntensity: 0.35 });
    this.roof.userData.meterUV = 1;
    this.base = mat({ ...baseSet, envMapIntensity: 0.35 });
    this.base.userData.meterUV = 1;
    this.glass = new THREE.MeshStandardMaterial({
      ...winSet, roughness: 1.0, metalness: 0.55, envMapIntensity: 5.2,
    });
    this.glass.userData.surface = 'glass';
    this.curtain = new THREE.MeshStandardMaterial({
      ...curtainSet, roughness: 1.0, metalness: 0.55, envMapIntensity: 5.4,
    }); // 弧形幕墙蓝玻璃
    this.curtain.userData.surface = 'glass';
    this.darkGlass = mat({ color: 0x3d484d, roughness: 0.42, metalness: 0.45, envMapIntensity: 2.3 }); // 深灰铝窗梃
    // 入口/音乐厅圆厅的深色门厅玻璃
    this.lobbyGlass = new THREE.MeshStandardMaterial({
      color: 0x1b3446, roughness: 0.16, metalness: 0.55, envMapIntensity: 5.0, side: THREE.DoubleSide,
    });
    this.lobbyGlass.userData.surface = 'glass';
    this.pv = mat({ map: pvTexture({}), roughness: 0.28, metalness: 0.45, envMapIntensity: 3.2 });

    this.group.position.set(building.x, 0, building.z);
    this.poly = building.polygon.map(([x, z]) => [x - building.x, z - building.z]);
    this.centroid = centroid(this.poly);

    this.build();
  }

  add(mesh) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = this.building;
    this.group.add(mesh);
    this.meshes.push(mesh);
    return mesh;
  }

  // 把平面多边形竖向拉伸
  extrude(points, height, material, y0) {
    const shape = new THREE.Shape();
    const pts = ensureCCW(points.map(([x, z]) => [x, -z]));
    shape.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
    const mesh = new THREE.Mesh(geo, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = y0;
    return this.add(mesh);
  }

  build() {
    const {main,hall}=splitLimei(this.poly);
    this.extrude(this.poly,PLINTH,this.base,0);
    this.wing(main,this.building.height,6,false);
    this.wing(hall,hallHeight,2,true);
    this.box(3.4,1.2,3,this.trim,12,PLINTH+this.building.height+.8,-10).name='U02-roof-equipment';
  }

  wing(poly,height,floors,low) {
    const top=PLINTH+height+.2, fh=height/floors;
    this.extrude(poly,height,low?this.wallOrange:this.wall,PLINTH);
    this.extrude(poly,.2,this.roof,top-.2).name=low?'U02-music-roof':'U02-roof-slab';
    const winding=Math.sign(poly.reduce((sum,[x,z],i)=>{
      const q=poly[(i+1)%poly.length]; return sum+x*q[1]-z*q[0];
    },0));
    for(let i=0;i<poly.length;i++){
      const [x,z]=poly[i], [u,v]=poly[(i+1)%poly.length];
      const dx=u-x,dz=v-z,l=Math.hypot(dx,dz);
      if(l<.08)continue;
      const nx=winding*dz/l,nz=-winding*dx/l;
      const rot=Math.atan2(-dz,dx);
      const on=(mat,t,out,y,w,h,d)=>this.box(w,h,d,mat,x+t*dx+nx*out,y,z+t*dz+nz*out,rot);
      if(!(low&&i===poly.length-1))on(low?this.wallOrange:this.wall,.5,0,top+PARAPET/2,l+.13,PARAPET,.34).name='U02-parapet-'+i;
      if(low && i===poly.length-1)continue;
      const westEnd=!low && i===11, curtain=!low && i===12, entry=!low && i===13;
      const y0=PLINTH;
      // 主入口（实景：内弧底层中央白框深色玻璃门厅 + 白横楣 + 外挑雨棚 + 台阶）
      if(entry){
        on(this.lobbyGlass,.5,.06,y0+1.78,10.6,3.56,.12);
        on(this.trim,2/6,.26,y0+1.84,.55,3.68,.52);
        on(this.trim,5/6,.26,y0+1.84,.55,3.68,.52);
        on(this.trim,.5,.26,y0+3.98,11.30,.60,.56);
        on(this.trim,.5,.85,y0+4.44,11.6,.30,2.0);
        on(this.base,.5,1.86,y0+4.36,11.6,.14,.10);
        // 中央三樘门：4 根竖框 + 上门楣
        for(const m of [-2.7,-.9,.9,2.7])on(this.darkGlass,.5+m/l,.14,y0+1.375,.12,2.75,.14);
        on(this.darkGlass,.5,.14,y0+2.80,5.55,.12,.14);
        // 两级石台阶
        on(this.base,.5,1.35,.15,11.8,.30,2.7);
        on(this.base,.5,.60,.45,10.9,.30,1.5);
      }
      // 音乐厅圆角玻璃门厅（实景：橙红墙转角处半圆形深蓝玻璃厅 + 浅色檐口）
      if(low && i===0)this.buildRoundLobby(x+.76*dx+nx*(2.35*.42),z+.76*dz+nz*(2.35*.42),Math.atan2(nx,nz));
      // 西端橙红山墙贴面（整面橙红涂料墙，覆盖米白主体外皮）
      if(westEnd){const clad=on(this.wallOrange,.5,-.07,PLINTH+height/2,l,height,.16);clad.castShadow=false;clad.receiveShadow=false;}
      const cols=westEnd?5:Math.max(1,Math.round(l/(curtain?1.82:3.94)));
      for(let f=0;f<floors;f++){
        if(!low&&i===14&&f*fh<hallHeight)continue;
        const y=PLINTH+f*fh;
        if(!westEnd && !low)on(this.trim,.5,.09,y+fh-.21,l+.01,.22,.34);
        if(low && f===1)continue;
        for(let k=0;k<cols;k++){
          if(entry && f===0 && k>=2 && k<=4) continue;
          if(westEnd&&k===4)continue;
          const t=(k+.5)/cols, w=westEnd?1.65:l/cols*(low ? .63:curtain ? .99:.75);
          const wh=westEnd?1.96:curtain?fh-.29:low?3:2.48;
          on(curtain?this.curtain:this.glass,t,.08,y+fh*.5,w,wh,.18);
          on(this.darkGlass,t,.17,y+fh*.5+.46,w,.075,.10);
          on(this.darkGlass,t,.17,y+fh*.5,.073,wh,.10);
          if(!westEnd&&!low)on(curtain?this.darkGlass:this.trim,k/cols,.21,y+fh/2,curtain ? .09:.35,fh,.36);
        }
      }
      if(westEnd)this.buildSign(x+.90*dx+nx*.18,19.4,z+.90*dz+nz*.18,Math.atan2(nx,nz));
      if(!low && [5,9,10,13].includes(i)){
        const n=Math.floor(l/3.7);
        for(let j=0;j<n;j++)on(this.pv,(j+.5)/n,-4.3,top+.12,l/n-.19,.24,5.7).name='U02-pv';
      }
    }
  }

  box(w, h, d, material, x, y, z, rotY = 0) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    if (material?.userData?.meterUV) scaleBoxUV(mesh.geometry, w, h, d);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    return this.add(mesh);
  }

  buildRoundLobby(cx, cz, rotY) {
    const r = 2.35, h = 4.0;
    const grp = new THREE.Group();
    grp.position.set(cx, 0, cz);
    grp.rotation.y = rotY;
    const mk = (geo, mat, x, y, z) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      m.userData = this.building;
      this.meshes.push(m);
      grp.add(m);
      return m;
    };
    // 半圆玻璃（朝外半圈，局部 +z 为外法线）
    mk(new THREE.CylinderGeometry(r, r, h, 20, 1, true, -Math.PI / 2, Math.PI),
      this.lobbyGlass, 0, PLINTH + h / 2, 0);
    // 浅色圆檐口（完整圆盘，靠墙半圈藏进墙体）
    mk(new THREE.CylinderGeometry(r + .34, r + .34, .34, 24), this.trim, 0, PLINTH + h + .17, 0);
    mk(new THREE.CylinderGeometry(r + .14, r + .14, .50, 24), this.base, 0, .25, 0);
    // 弧面竖梃
    for (const a of [-0.92, -0.46, 0, 0.46, 0.92]) {
      mk(new THREE.BoxGeometry(.12, h, .12), this.darkGlass,
        (r + .02) * Math.sin(a), PLINTH + h / 2, (r + .02) * Math.cos(a));
    }
    // 中央双扇门框 + 门楣
    for (const sx of [-.95, 0, .95]) {
      mk(new THREE.BoxGeometry(.12, 2.76, .12), this.darkGlass, sx, PLINTH + 1.38, r + .04);
    }
    mk(new THREE.BoxGeometry(2.15, .13, .12), this.darkGlass, 0, PLINTH + 2.82, r + .02);
    this.group.add(grp);
  }

  buildSign(x, y, z, rotY) {
    const canvas = document.createElement('canvas');
    canvas.width = 192;
    canvas.height = 640;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = '700 150px "KaiTi", "STKaiti", "Microsoft YaHei", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#2e2018'; // 实景：橙红山墙右上角深色行楷竖排「立美楼」
    [...'立美楼'].forEach((v,i)=>ctx.fillText(v,96,110+i*207));
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.93, 6.5), material);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    this.add(mesh);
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

function centroid(pts) {
  let x = 0;
  let z = 0;
  for (const [px, pz] of pts) {
    x += px;
    z += pz;
  }
  return [x / pts.length, z / pts.length];
}

function ensureCCW(pts) {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    area += x1 * y2 - x2 * y1;
  }
  return area < 0 ? pts.slice().reverse() : pts;
}
