import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { Tiyu } from '../src/campus/Tiyu.js';
import { addForecourts } from '../src/campus/Forecourts.js';
import { createLakeLayout } from '../src/campus/LakeSite.js';
import { initTerrain, heightAt, footprintRange } from '../src/campus/Terrain.js';
import { pointInPolygon } from '../src/campus/SiteLayout.js';
const read=p=>JSON.parse(fs.readFileSync(new URL('../'+p,import.meta.url),'utf8'));
const buildings=read('_ref/buildings-v2.json'),land=read('_ref/landscape-v2.json');
const gym=buildings.buildings.find(b=>b.id==='U01');
globalThis.window={location:{search:''}};
globalThis.document={createElement:()=>({width:0,height:0,getContext:()=>({clearRect(){},fillRect(){},fillText(){}})})};
const lake=createLakeLayout(land.water.find(p=>p.id==='stadium-pond'),land.roads,land.tracks,buildings.meta.boundary_m);
const distanceToRing=(p,ring)=>Math.min(...ring.map((a,i)=>{const b=ring[(i+1)%ring.length],dx=b[0]-a[0],dz=b[1]-a[1],t=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dz)/(dx*dx+dz*dz||1)));return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dz)}));
const reports=[];
for(const mode of ['', '?terrain=0', '?terrain=campus']) {
 window.location.search=mode;initTerrain({boundary:buildings.meta.boundary_m,lake});
 const model=new Tiyu(gym);model.group.updateMatrixWorld(true);
 const parts=model.getFoundationParts();assert.equal(parts.length,12,'主馆、平台、八级台阶、附楼和钟楼都须有落地轮廓');
 let floorChecks=0;
 for(const mesh of model.meshes.filter(m=>m.material===model.base)) {
   const p=mesh.geometry.attributes.position;
   for(let i=0;i<p.count;i++) {
     const v=new THREE.Vector3().fromBufferAttribute(p,i).applyMatrix4(mesh.matrixWorld);
     if(Math.abs(v.y)>1e-4)continue;
     assert(parts.some(([ring])=>pointInPolygon([v.x,v.z],ring)||distanceToRing([v.x,v.z],ring)<1e-4),'实际台基底边必须被基座轮廓覆盖');floorChecks++;
   }
 }
 const lift=footprintRange(parts.map(p=>p[0])).max,group=new THREE.Group();
 const campus={lifts:new Map([['U01',{lift}],['U15',{lift:0}],['U16',{lift:0}]])};
 const courts=addForecourts(group,campus,land.roads,buildings.buildings);group.updateMatrixWorld(true);
 const court=courts.find(c=>c.id==='U01'),paving=group.getObjectByName('entrance-paving'),support=group.getObjectByName('entrance-supports');
 assert(support,'入口铺面需要实体侧壁与底面');
 const ray=new THREE.Raycaster(),height=(x,z)=>{ray.set(new THREE.Vector3(x,20,z),new THREE.Vector3(0,-1,0));ray.far=40;return ray.intersectObject(paving,false)[0]?.point.y};
 const [left,right]=court.polygons[0];let maxStepMismatch=0;
 for(const t of [0.02,0.25,0.5,0.75,0.98]) {
   const x=left[0]+(right[0]-left[0])*t+court.entry.outward[0]*0.005,z=left[1]+(right[1]-left[1])*t+court.entry.outward[1]*0.005;
   const y=height(x,z);assert(Number.isFinite(y));const mismatch=Math.abs(y-lift-0.224);assert(mismatch<0.01,'铺面入口整条边必须与末级台阶齐平');maxStepMismatch=Math.max(maxStepMismatch,mismatch);
 }
 for(const t of [0.05,0.5,0.95]) {
   const [a,b]=court.connection,x=a[0]+(b[0]-a[0])*t-court.entry.outward[0]*0.01,z=a[1]+(b[1]-a[1])*t-court.entry.outward[1]*0.01;
   assert(Math.abs(height(x,z)-heightAt(x,z)-0.224)<0.015,'入口铺面应接回道路地面');
 }
 let sideChecks=0;
 for(const polygon of court.polygons) for(let i=0;i<polygon.length;i++) {
   const a=polygon[i],b=polygon[(i+1)%polygon.length],len=Math.hypot(b[0]-a[0],b[1]-a[1]);if(len<0.01)continue;
   const x=a[0]+(b[0]-a[0])*0.37,z=a[1]+(b[1]-a[1])*0.37,nx=-(b[1]-a[1])/len,nz=(b[0]-a[0])/len;
   // 取铺装内侧的顶面高度；在抬高部分的侧边中点水平探测实体支撑。
   const y=heightAt(x,z)+0.12;ray.set(new THREE.Vector3(x+nx*0.2,y,z+nz*0.2),new THREE.Vector3(-nx,0,-nz));ray.far=0.4;
   assert(ray.intersectObject(support,false).length,'铺面外沿不能悬空');sideChecks++;
 }
 let invalid=0;group.traverse(o=>{if(o.isMesh)for(const v of o.geometry.attributes.position.array)if(!Number.isFinite(v))invalid++});assert.equal(invalid,0);
 reports.push({mode:mode||'default',foundationParts:parts.length,floorChecks,sideChecks,lift,maxStepMismatch,invalid});
 for(const mesh of model.meshes)mesh.geometry.dispose();group.traverse(o=>{if(o.isMesh)o.geometry.dispose()});
}
console.log(JSON.stringify(reports,null,2));
