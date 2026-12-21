import * as THREE from 'three';
import { roads, ponds } from '../../_ref/context-osm.json';
import buildingData from '../../_ref/buildings-v2.json';
import { heightAt } from './Terrain.js';
import { pointInPolygon } from './SiteLayout.js';
import { insideGreenPart, pointOnGreen } from './GreenSite.js';
import { getTreeLibrary } from './TreeLibrary.js';
import { campusRing, getWallPath } from './WallPath.js';
import { gateKeepOut } from './CampusGates.js';

function randomSequence(seed) {
  return () => ((seed = Math.imul(1664525,seed)+1013904223 >>> 0) / 4294967296);
}
const roadWidth = {primary:14, secondary:16, tertiary:12, service:5, residential:7};
const extent = 1300;
function regionalMap() {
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
  function path(points) {
    ctx.beginPath();
    points.forEach(([x,z],i)=> i ? ctx.lineTo(x,z) : ctx.moveTo(x,z));
  }
  ctx.lineJoin='round';
  for (const pond of ponds) {
    path(pond.points);ctx.fillStyle='#4f8b86';ctx.fill();
  }
  for (const [color, margin] of [['#c9bfaa',5],['#898c89',0]]) {
    for(const r of roads) {
      path(r.points);ctx.strokeStyle=color;ctx.lineWidth=(roadWidth[r.kind]??5)+margin;ctx.stroke();
    }
  }
  ctx.setLineDash([5,5]);
  for (const r of roads) {
    if ((roadWidth[r.kind]??5)<10) continue;
    path(r.points);ctx.strokeStyle='#e3dec1';ctx.lineWidth=.75;ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace=THREE.SRGBColorSpace;
  tex.anisotropy=4;
  return tex;
}

function groundTexture(mesh) {
  const p=mesh.geometry.attributes.position;
  const uv=new Float32Array(p.count*2);
  for (let i=0; i<p.count; i++) {
    uv[i*2]=.5+p.getX(i)/(2*extent);
    uv[i*2+1]=.5-p.getZ(i)/(2*extent);
  }
  mesh.geometry.setAttribute('uv',new THREE.BufferAttribute(uv,2));
  mesh.material.map=regionalMap();
  mesh.userData.keepGeometry=true;
}

function exteriorTrees(scene, landscape) {
  const rand=randomSequence(1243);
  const boundary=buildingData.meta.boundary_m;
  // 校外树木不得种进围墙以内（含墙线比边界外移的地带），也避开门区铺装
  const ring=campusRing(boundary);
  const gateZones=gateKeepOut(getWallPath(boundary));
  const polys=ponds.map(({points})=>{
    const xs=points.map(p=>p[0]), zs=points.map(p=>p[1]);
    return [Math.min(...xs)-3,Math.max(...xs)+3,Math.min(...zs)-3,Math.max(...zs)+3];
  });
  const segments=[];
  for (const r of roads) {
    r.points.slice(1).forEach(([x,z],i)=>{
      const [a,b]=r.points[i], dx=x-a,dz=z-b,length=Math.hypot(dx,dz);
      if(length)segments.push({a,b,dx,dz,length,r: (roadWidth[r.kind]??5)*.5+3});
    });
  }
  const free=(x,z)=>{
    if (Math.abs(x-42)<34 && z< -465 && z> -573) return false;
    if (pointInPolygon([x,z],ring)) return false;
    if(gateZones.some(zone=>pointInPolygon([x,z],zone)))return false;
    if(polys.some(([l,r,n,s])=>x>=l&&x<=r&&z>=n&&z<=s))return false;
    return !segments.some(({a,b,dx,dz,length,r})=>{
      const t=Math.max(0,Math.min(1,((x-a)*dx+(z-b)*dz)/length**2));
      return (x-a-t*dx)**2+(z-b-t*dz)**2 < r*r;
    });
  };
  const trees=[];
  for (const {a,b,dx,dz,length,r} of segments) {
    if(r<8)continue;
    for(let i=5; i<length; i+=10.5){
      for(const sign of [1,-1]){
        const x=a+(dx*i-dz*(r+1)*sign)/length,z=b+(dz*i+dx*(r+1)*sign)/length;
        if(Math.abs(x)<950&&Math.abs(z)<950&&free(x,z))trees.push([x,z,3+rand()*1.8]);
      }
    }
  }
  for(let i=0;i<8000;i++) {
    const x=rand()*2070-930,z=rand()*1980-990;
    if (!free(x,z) || Math.sin(x*.02+z*.013)+Math.cos(z*.03) < rand()*1.6-1.15) continue;
    trees.push([x,z,3.7+rand()*5.6]);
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
        const items=[]; for(const t of treeItems){ if(t._s===undefined) t._s=rand()<0.24?1:0; if(filter(t)) items.push(t); }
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
  groundTexture(terrain);
  exteriorTrees(scene,landscape);
}
