import * as THREE from 'three';
import { roads, ponds } from '../../_ref/context-osm.json';
import buildingData from '../../_ref/buildings-v2.json';
import { heightAt } from './Terrain.js';
import { pointInPolygon } from './SiteLayout.js';
import { insideGreenPart, pointOnGreen } from './GreenSite.js';
import { getTreeLibrary } from './TreeLibrary.js';
import { campusRing, getWallPath } from './WallPath.js';
import { gateKeepOut } from './CampusGates.js';
import { addOutskirts, sliceByStation } from './Outskirts.js';
import { addWallBelt, addStreetTrees } from './Belt.js';
import groundSatelliteUrl from '../assets/ground-satellite.jpg';

function randomSequence(seed) {
  return () => ((seed = Math.imul(1664525,seed)+1013904223 >>> 0) / 4294967296);
}
const roadWidth = {primary:14, secondary:16, tertiary:12, service:5, residential:7};
const extent = 1300;
// 实拍卫星底图：tools/mark/satellite.png（2816px）与世界的配准来自 _ref/campus-mark.json
// px = wx / mpp + track_center[0], py = wz / mpp + track_center[1]
const SAT = { mpp: 0.5189588587438995, cx: 852, cz: 1512, px: 2816 };
const SAT_X0 = (0 - SAT.cx) * SAT.mpp, SAT_Z0 = (0 - SAT.cz) * SAT.mpp;
const SAT_SIZE = SAT.px * SAT.mpp;
// masks：被真实道路几何替换掉的底图路段 { index, s0, s1 }，平涂时跳过，避免和路面重影
function ctxRoadPieces(masks = []) {
  const byRoad = new Map();
  for (const m of masks) byRoad.set(m.index, [...(byRoad.get(m.index) || []), m]);
  const length = (pts) => pts.reduce((a, p, i) => i ? a + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0, 0);
  return roads.map((r, index) => {
    const total = length(r.points);
    const cuts = (byRoad.get(index) || []).map((m) => [Math.max(0, m.s0), Math.min(total, m.s1)]).sort((a, b) => a[0] - b[0]);
    const pieces = [];
    let at = 0;
    for (const [a, b] of cuts) {
      if (a - at > 0.5) pieces.push(sliceByStation(r.points, at, a));
      at = Math.max(at, b);
    }
    if (total - at > 0.5) pieces.push(sliceByStation(r.points, at, total));
    return { road: r, pieces };
  });
}

function regionalMap(masks = []) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = extent*2;
  const ctx = canvas.getContext('2d');
  ctx.translate(extent,extent);
  const rand = randomSequence(211);
  ctx.fillStyle='#a8bb86';
  ctx.fillRect(-extent,-extent,2*extent,2*extent);
  for (let i=0; i<11500; i++) {
    const x = (rand()-.5)*2600, z = (rand()-.5)*2600, r=rand()*92+15;
    ctx.beginPath();
    ctx.ellipse(x,z,r,r*.65,rand()*4,0,Math.PI*2);
    ctx.fillStyle = rand()>.6 ? 'rgba(204,197,142,.14)' : 'rgba(68,117,77,.07)';
    ctx.fill();
  }
  // 墙外肌理：校外不再是单一草绿底，而是田块 / 苗圃 / 林地的拼接（校内部分随后被校内地面几何盖住，画了也无妨）
  const nearCampus = (x,z) => x>-235 && x<715 && z>-600 && z<575;
  const FIELD = ['#b4bb7f','#c4c08b','#9caf70','#adba82','#c9c293','#8fa568','#b9b489'];
  ctx.save();
  ctx.rotate(0.13);
  const cosA=Math.cos(0.13), sinA=Math.sin(0.13);
  const ring=campusRing(buildingData.meta.boundary_m);
  const nearCampusWorld=(x,z)=> {
    const wx=x*cosA-z*sinA, wz=x*sinA+z*cosA;
    // 田块只铺在校外：四角任一点落在围墙以内就不画，避免透过校内地面缝隙露馅
    return [[0,0],[-40,-28],[40,-28],[-40,28],[40,28],[-40,0],[40,0],[0,-28],[0,28]].some(([dx,dz])=>pointInPolygon([wx+dx,wz+dz],ring));
  };
  for (let gz=-1850; gz<1850; gz+=142) {
    for (let gx=-1850; gx<1850; gx+=158) {
      const x=gx+(rand()-.5)*38, z=gz+(rand()-.5)*38;
      if (nearCampusWorld(x,z)) continue;
      const w=88+rand()*56, d=52+rand()*58;
      ctx.globalAlpha=.42+rand()*.22;
      ctx.fillStyle=FIELD[Math.floor(rand()*FIELD.length)];
      ctx.fillRect(x-w/2,z-d/2,w,d);
      if (rand()>.35) {
        // 耕作垄纹
        ctx.globalAlpha=.10;
        ctx.strokeStyle=rand()>.5?'#5b6e45':'#6b6340';
        ctx.lineWidth=1.6;
        const vertical=rand()>.5, rows=Math.floor((vertical?w:d)/7);
        ctx.beginPath();
        for (let k=1;k<rows;k++) {
          if (vertical) { const xx=x-w/2+k*7; ctx.moveTo(xx,z-d/2+3); ctx.lineTo(xx,z+d/2-3); }
          else { const zz=z-d/2+k*7; ctx.moveTo(x-w/2+3,zz); ctx.lineTo(x+w/2-3,zz); }
        }
        ctx.stroke();
      }
    }
  }
  ctx.restore();
  ctx.globalAlpha=1;
  // 田埂林带 / 苗圃暗斑：沿田块间空隙撒深绿软斑，打散规则网格感
  for (let i=0;i<260;i++) {
    const x=(rand()-.5)*2700, z=(rand()-.5)*2700;
    if (nearCampus(x,z)) continue;
    const r=14+rand()*42;
    ctx.beginPath();
    ctx.ellipse(x,z,r,r*(.45+rand()*.35),rand()*3.14,0,Math.PI*2);
    ctx.fillStyle=rand()>.5?'rgba(74,112,72,.20)':'rgba(88,120,78,.13)';
    ctx.fill();
  }
  function path(points) {
    ctx.beginPath();
    points.forEach(([x,z],i)=> i ? ctx.lineTo(x,z) : ctx.moveTo(x,z));
  }
  ctx.lineJoin='round';
  ctx.lineCap='round';
  for (const pond of ponds) {
    path(pond.points);ctx.fillStyle='#4f8b86';ctx.fill();
  }
  const mapped = ctxRoadPieces(masks);
  for (const [color, margin] of [['#c9bfaa',5],['#898c89',0]]) {
    for(const { road: r, pieces } of mapped) {
      ctx.strokeStyle=color;ctx.lineWidth=(roadWidth[r.kind]??5)+margin;
      for (const piece of pieces) { path(piece); ctx.stroke(); }
    }
  }
  ctx.setLineDash([5,5]);
  for (const { road: r, pieces } of mapped) {
    if ((roadWidth[r.kind]??5)<10) continue;
    ctx.strokeStyle='#e3dec1';ctx.lineWidth=.75;
    for (const piece of pieces) { path(piece); ctx.stroke(); }
  }
  ctx.setLineDash([]);
  ctx.lineCap='butt';
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace=THREE.SRGBColorSpace;
  tex.anisotropy=4;
  // 中心约 1460m 见方的校外地面直接铺实拍卫星影像（覆盖掉下方程序化田块与平涂道路，只在校外露出来），
  // 四边做羽化过渡；更远的远景仍由上面的程序化田野/道路兜底。
  const img = new Image();
  img.onload = () => {
    const size = Math.round(SAT_SIZE);
    const tmp = document.createElement('canvas');
    tmp.width = tmp.height = size;
    const t = tmp.getContext('2d');
    t.drawImage(img, 0, 0, size, size);
    const f = Math.round(size * 0.075);
    // 四边用 destination-out 渐隐：边缘 alpha→0，内部保持不透明
    t.globalCompositeOperation = 'destination-out';
    for (const [x0,y0,x1,y1,rx,ry,rw,rh] of [
      [0,0,f,0,0,0,f,size], [size,0,size-f,0,size-f,0,f,size],
      [0,0,0,f,0,0,size,f], [0,size,0,size-f,0,size-f,size,f],
    ]) {
      const g = t.createLinearGradient(x0,y0,x1,y1);
      g.addColorStop(0,'rgba(0,0,0,1)'); g.addColorStop(1,'rgba(0,0,0,0)');
      t.fillStyle = g; t.fillRect(rx,ry,rw,rh);
    }
    // 实拍图约 1.1m/px，贴墙近看会糊：围墙内及墙外 18m 内完全露出下方干净的程序化草地，
// 18→95m 之间用多档羽化把卫星图逐渐接进来（近处是草地绿，远处过渡到实拍影像）。
    const ring = campusRing(buildingData.meta.boundary_m);
    const sc = size / SAT_SIZE;
    const eraseBand = (to, alpha, blur) => {
      t.globalCompositeOperation = 'destination-out';
      t.save();
      t.filter = `blur(${blur}px)`;
      t.globalAlpha = alpha;
      t.fillStyle = '#000'; t.strokeStyle = '#000'; t.lineJoin = 'round';
      t.lineWidth = 2 * to * sc; // 填充校园 + 向外描边 to 米
      t.beginPath();
      ring.forEach(([x,z],i) => { const px = (x - SAT_X0) * sc, pz = (z - SAT_Z0) * sc; i ? t.lineTo(px,pz) : t.moveTo(px,pz); });
      t.closePath(); t.fill(); t.stroke();
      t.restore();
    };
    eraseBand(18, 1, 8);
    eraseBand(52, 0.55, 26);
    eraseBand(88, 0.38, 34);
    ctx.drawImage(tmp, SAT_X0, SAT_Z0, SAT_SIZE, SAT_SIZE);
    tex.needsUpdate = true;
    window.__groundSat = 'drawn';
  };
  img.src = groundSatelliteUrl;
  return tex;
}

function groundTexture(mesh, masks) {
  const p=mesh.geometry.attributes.position;
  const uv=new Float32Array(p.count*2);
  for (let i=0; i<p.count; i++) {
    uv[i*2]=.5+p.getX(i)/(2*extent);
    uv[i*2+1]=.5-p.getZ(i)/(2*extent);
  }
  mesh.geometry.setAttribute('uv',new THREE.BufferAttribute(uv,2));
  mesh.material.map=regionalMap(masks);
  mesh.userData.keepGeometry=true;
}

function exteriorTrees(scene, landscape, outskirts) {
  const rand=randomSequence(1243);
  const boundary=buildingData.meta.boundary_m;
  // 校外树木不得种进围墙以内（含墙线比边界外移的地带），也避开门区铺装
  const ring=campusRing(boundary);
  const gateZones=gateKeepOut(getWallPath(boundary));
  const polys=ponds.map(({points})=>{
    const xs=points.map(p=>p[0]), zs=points.map(p=>p[1]);
    return [Math.min(...xs)-3,Math.max(...xs)+3,Math.min(...zs)-3,Math.max(...zs)+3];
  });
  // 已有真实几何的校外道路（fromContext：被替换掉的底图道路序号）不再沿底图撒树
  const builtCtx=new Set((outskirts?.masks||[]).map(m=>m.index));
  const corridors=outskirts?.corridors||[];
  // 围墙外 11m 以内不再随机撒树，交给 Belt.js 的墙外绿带行道树
  const wallPts=getWallPath(boundary).points;
  const nearWall=(x,z)=>{
    for(const p of wallPts){ if(Math.abs(p[0]-x)<11&&Math.abs(p[1]-z)<11&&(p[0]-x)**2+(p[1]-z)**2<121) return true; }
    return false;
  };
  const segments=[];
  for (const r of roads) {
    r.points.slice(1).forEach(([x,z],i)=>{
      const [a,b]=r.points[i], dx=x-a,dz=z-b,length=Math.hypot(dx,dz);
      if(length)segments.push({a,b,dx,dz,length,r: (roadWidth[r.kind]??5)*.5+3, ctx: builtCtx.has(roads.indexOf(r))});
    });
  }
  const free=(x,z)=>{
    if (Math.abs(x-42)<34 && z< -465 && z> -573) return false;
    if (pointInPolygon([x,z],ring)) return false;
    if(nearWall(x,z)) return false;
    if(gateZones.some(zone=>pointInPolygon([x,z],zone)))return false;
    if(polys.some(([l,r,n,s])=>x>=l&&x<=r&&z>=n&&z<=s))return false;
    for (const c of corridors) {
      for (let i=0;i<c.points.length-1;i++) {
        const a=c.points[i], b=c.points[i+1], dx=b[0]-a[0], dz=b[1]-a[1], l2=dx*dx+dz*dz||1;
        const t=Math.max(0,Math.min(1,((x-a[0])*dx+(z-a[1])*dz)/l2));
        if ((x-a[0]-dx*t)**2+(z-a[1]-dz*t)**2 < c.half*c.half) return false;
      }
    }
    return !segments.some(({a,b,dx,dz,length,r})=>{
      const t=Math.max(0,Math.min(1,((x-a)*dx+(z-b)*dz)/length**2));
      return (x-a-t*dx)**2+(z-b-t*dz)**2 < r*r;
    });
  };
  const trees=[];
  for (const {a,b,dx,dz,length,r,ctx} of segments) {
    if(r<8 || ctx) continue;
    for(let i=5; i<length; i+=10.5){
      for(const sign of [1,-1]){
        const x=a+(dx*i-dz*(r+1)*sign)/length,z=b+(dz*i+dx*(r+1)*sign)/length;
        if(Math.abs(x)<950&&Math.abs(z)<950&&free(x,z))trees.push([x,z,3+rand()*1.8]);
      }
    }
  }
  // 校外林地：先按低频噪声选成带的林斑中心，再围绕中心簇生 5–13 株（林缘小树多），不再全城均匀撒点
  const groves=[];
  for(let i=0;i<6500 && groves.length<250;i++) {
    const x=rand()*2070-930, z=rand()*1980-990;
    if (!free(x,z)) continue;
    if (Math.sin(x*.012+z*.009)+Math.cos(z*.021) < -0.12) continue;
    if (groves.some(([gx,gz])=>Math.hypot(gx-x,gz-z)<36)) continue;
    groves.push([x,z]);
    const count=5+Math.floor(rand()*9), spread=6+rand()*16;
    for (let k=0;k<count;k++) {
      const ang=rand()*6.283, rad=Math.sqrt(rand())*spread;
      const tx=x+Math.cos(ang)*rad, tz=z+Math.sin(ang)*rad;
      if (Math.abs(tx)>940||Math.abs(tz)>960 || !free(tx,tz)) continue;
      trees.push([tx,tz, rad/spread>.65 ? 3.1+rand()*2.3 : 4.0+rand()*4.4]);
    }
  }
  // 少量孤立树/灌木点缀，让林斑之间有过渡
  for (let i=0;i<260;i++) {
    const x=rand()*2070-930, z=rand()*1980-990;
    if (!free(x,z)) continue;
    trees.push([x,z,3.0+rand()*2.0]);
  }
  // Understorey is procedural, constrained by the surveyed lawn and exclusion masks.
  const green=landscape.greenery;
  for (let i=0;i<3700;i++) {
    const x=rand()*810-195,z=rand()*1050-550;
    if (Math.abs(x-42)<34 && z< -465) continue;
    if(!pointOnGreen([x,z],green.layout)) continue;
    if (green.constraints.treeBlockers.some(part=>insideGreenPart([x,z],part)))continue;
    const inForest= (x>150&&z<-180 && z>-385) || (x>320&&z>-170&&z<220);
    trees.push([x,z,inForest ? 3+rand()*3 : .7+rand()*1.25]);
  }
  const groups=new Map();
  for (const t of trees) {
    const key=Math.floor(t[0]/900)+','+Math.floor(t[1]/900);
    if (!groups.has(key))groups.set(key,[]);
    groups.get(key).push(t);
  }
  // 背景树/灌木改用与校内同一套真实感树木库的轻量变体（木质部 + 叶簇卡片），不再用圆球。
  const lib=getTreeLibrary();
  const pose=new THREE.Object3D(),color=new THREE.Color();
  for (const chunk of groups.values()) {
    const shrubItems=chunk.filter(t=>t[2]<2), treeItems=chunk.filter(t=>t[2]>=2);
    if(treeItems.length){
      for(const [species,filter] of [['camphor',t=>t._s!==1],['cedar',t=>t._s===1]]){
        // 先按随机序列定树种标记，保证每个 chunk 的划分稳定
        const items=[]; for(const t of treeItems){ if(t._s===undefined) t._s=rand()<0.12?1:0; if(filter(t)) items.push(t); }
        if(!items.length) continue;
        const geo=lib.lite[species];
        const wood=new THREE.InstancedMesh(geo.wood,lib.matWood,items.length);
        const leaves=new THREE.InstancedMesh(geo.leaves,lib.matLeaf[species],items.length);
        const core=geo.core?new THREE.InstancedMesh(geo.core,lib.matCanopy[species],items.length):null;
        wood.name='context-tree-wood';leaves.name='context-tree-leaves';
        if(core)core.name='context-tree-core';
        wood.castShadow=wood.receiveShadow=leaves.castShadow=leaves.receiveShadow=false;
        if(core)core.castShadow=core.receiveShadow=false;
        items.forEach(([x,z,r],i)=>{
          const k=r/7*(0.95+0.25*rand());
          pose.position.set(x,heightAt(x,z)+0.12,z);pose.scale.set(k,k*(0.9+0.25*rand()),k);pose.rotation.y=rand()*6.28;pose.updateMatrix();
          wood.setMatrixAt(i,pose.matrix);leaves.setMatrixAt(i,pose.matrix);if(core)core.setMatrixAt(i,pose.matrix);
          const v=0.86+rand()*0.2;color.setRGB(v,0.95*v,0.86*v);leaves.setColorAt(i,color);if(core)core.setColorAt(i,color);
        });
        wood.instanceMatrix.needsUpdate=true;leaves.instanceMatrix.needsUpdate=true;if(leaves.instanceColor)leaves.instanceColor.needsUpdate=true;
        wood.computeBoundingSphere();leaves.computeBoundingSphere();
        scene.add(wood,leaves);
        if(core){core.instanceMatrix.needsUpdate=true;if(core.instanceColor)core.instanceColor.needsUpdate=true;core.computeBoundingSphere();scene.add(core);}
      }
    }
    if(shrubItems.length){
      const mesh=new THREE.InstancedMesh(lib.shrub.lite.leaves,lib.matLeaf.shrub,shrubItems.length);
      mesh.name='context-shrub';mesh.castShadow=mesh.receiveShadow=false;
      shrubItems.forEach(([x,z,r],i)=>{
        const k=r/0.72*(0.9+0.25*rand());
        pose.position.set(x,heightAt(x,z)+0.17,z);pose.scale.set(k,k*(0.8+0.3*rand()),k);pose.rotation.y=rand()*6.28;pose.updateMatrix();
        mesh.setMatrixAt(i,pose.matrix);
        const v=0.86+rand()*0.2;color.setRGB(v,0.95*v,0.86*v);mesh.setColorAt(i,color);
      });
      mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;mesh.computeBoundingSphere();
      scene.add(mesh);
    }
  }
}

export function addSurroundings(scene, terrain, landscape) {
  const wall = getWallPath(buildingData.meta.boundary_m);
  const outskirts = addOutskirts(scene, wall);
  const belt = addWallBelt(scene, wall, outskirts);
  const streetTrees = addStreetTrees(scene, wall, outskirts);
  groundTexture(terrain, outskirts.masks);
  exteriorTrees(scene, landscape, outskirts);
  return { ...outskirts, belt, streetTrees };
}
