import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { createGreenConstraints,createGreenLayout,createTreeLayout,pointOnGreen,insideGreenPart,treeClearance,prepareGreenPart,roundedGreenRing,greenEdgeDistance } from '../src/campus/GreenSite.js';
import { Greenery } from '../src/campus/Greenery.js';
import { siteSurfaceGeometry } from '../src/campus/SiteSurface.js';
import { createRoadLayout } from '../src/campus/RoadSite.js';
import { createLakeLayout } from '../src/campus/LakeSite.js';
import { entranceLayout,forecourtLayout } from '../src/campus/SiteLayout.js';
import { initTerrain,heightAt } from '../src/campus/Terrain.js';
import { Tiyu } from '../src/campus/Tiyu.js';

const read=file=>JSON.parse(fs.readFileSync(new URL('../'+file,import.meta.url),'utf8'));
const land=read('_ref/landscape-v2.json'),buildings=read('_ref/buildings-v2.json'),greenData=read('_ref/green-v2.json');
const square=(x,z,w,d)=>[[x,z],[x+w,z],[x+w,z+d],[x,z+d]],near=(a,b,e=1e-4)=>assert(Math.abs(a-b)<e,`${a} != ${b}`);
const boundary=prepareGreenPart(square(-10,-10,50,50)),hole=prepareGreenPart(square(4,4,6,6));
// 草地外轮廓、保留内洞、硬质面裁剪和校园裁剪使用独立方形夹具。
const fixture=createGreenLayout([{outer:square(0,0,20,20),holes:[square(12,12,4,4)]}],{boundary,grassBlockers:[hole]});
assert(pointOnGreen([2,2],fixture));assert(!pointOnGreen([7,7],fixture));assert(!pointOnGreen([14,14],fixture));
assert(!pointOnGreen([-1,2],fixture));assert(fixture.area<400-36-14);
const surface=siteSurfaceGeometry(fixture.parts,()=>0.19),pos=surface.attributes.position,normals=surface.attributes.normal;
let surfaceArea=0;for(let i=0;i<pos.count;i+=3){assert(normals.getY(i)>0.99);const a=new THREE.Vector3().fromBufferAttribute(pos,i),b=new THREE.Vector3().fromBufferAttribute(pos,i+1),c=new THREE.Vector3().fromBufferAttribute(pos,i+2);surfaceArea+=new THREE.Vector3().subVectors(b,a).cross(new THREE.Vector3().subVectors(c,a)).length()/2;}near(surfaceArea,fixture.area);surface.dispose();
const original=square(0,0,10,10),rounded=roundedGreenRing(original);assert.equal(rounded.length,8);for(const p of rounded)near(greenEdgeDistance(p,original),0);

const lake=createLakeLayout(land.water.find(w=>w.id==='stadium-pond'),land.roads,land.tracks,buildings.meta.boundary_m);
const forecourts=buildings.buildings.map(entranceLayout).filter(Boolean).map(e=>forecourtLayout(e,land.roads));
Tiyu.prototype.buildSign = function () {};
const gym=new Tiyu(buildings.buildings.find(b=>b.id==='U01')),foundationParts=new Map([['U01',gym.getFoundationParts()]]),campus={foundationParts};
const roadNetwork={layout:createRoadLayout(land.roads,{exclude:[19]})},reports=[];
globalThis.window={location:{search:''}};
for(const mode of ['', '?terrain=0', '?terrain=campus']){
 window.location.search=mode;initTerrain({boundary:buildings.meta.boundary_m,lake});
 const group=new THREE.Group(),model=new Greenery(group,{land,buildingData:buildings,greenData,campus,roadNetwork,forecourts,lake});model.addTrees(land.trees);group.updateMatrixWorld(true);
 const {layout,constraints,treeLayout,treePoses}=model;
 assert.equal(treeLayout.trees.length+treeLayout.removed.length,land.trees.length);assert.equal(treePoses.length,treeLayout.trees.length);
 assert.deepEqual(createTreeLayout(land.trees,constraints),treeLayout,'植被点位必须可复现');
 let grassChecks=0,invalid=0,rootChecks=0,minClearance=Infinity,maxRootTopError=0,maxOldGap=0,oldFloating=0;
 const p=model.lawns.geometry.attributes.position,n=model.lawns.geometry.attributes.normal;
 for(let i=0;i<p.count;i+=3){
  assert(n.getY(i)>0.01,'草地三角形不得翻面或退化');
  // 在三角形内部采样，避开 Float32 量化后的共边点。
  const x=p.getX(i)*0.317+p.getX(i+1)*0.293+p.getX(i+2)*0.390,z=p.getZ(i)*0.317+p.getZ(i+1)*0.293+p.getZ(i+2)*0.390;
  const point=[x,z];assert(insideGreenPart(point,constraints.boundary),'草地超出校园');
  for(const b of constraints.grassBlockers)if(insideGreenPart(point,b))assert(greenEdgeDistance(point,b.outer)<0.0001,'草地侵入硬质面: '+b.type+' '+b.id+' '+point);
  grassChecks++;
 }
 group.traverse(o=>{if(o.isMesh){const p=o.geometry.attributes.position;for(const v of p.array)if(!Number.isFinite(v))invalid++;if(o.isInstancedMesh){for(const v of o.instanceMatrix.array)if(!Number.isFinite(v))invalid++;if(o.instanceColor)for(const v of o.instanceColor.array)if(!Number.isFinite(v))invalid++;}}});assert.equal(invalid,0);
 for(const t of treePoses){
  minClearance=Math.min(minClearance,treeClearance([t.x,t.z],t.size,constraints));
  assert(insideGreenPart([t.x,t.z],constraints.boundary),'树点超出校园');
  const top=t.rootY+t.trunkHeight*t.trunkScaleY,expected=t.centerY+t.trunkHeight*t.sy;maxRootTopError=Math.max(maxRootTopError,Math.abs(top-expected));
  assert(t.rootY<=t.centerY-0.059,'树根必须嵌入地面');
  const r=0.45*t.s;
  for(let i=0;i<12;i++){const a=i*Math.PI/6,x=t.x+Math.cos(a)*r,z=t.z+Math.sin(a)*r;assert(t.rootY<heightAt(x,z)+0.15,'树干底缘不得悬空');rootChecks++;}
 }
 assert(minClearance>=-1e-6,'树干或树冠与硬质模型冲突');assert(maxRootTopError<1e-9);
 const movedDistance=Math.max(0,...treeLayout.moved.map(t=>t.distance));assert(movedDistance<=3.000001);
 reports.push({mode:mode||'default',patches:layout.parts.length,area:layout.area,grassTriangles:grassChecks,trees:treeLayout.trees.length,moved:treeLayout.moved.length,removed:treeLayout.removed.length,rootChecks,minClearance,maxRootTopError,invalid});
 group.traverse(o=>{if(o.isMesh){o.geometry.dispose();o.material.dispose();}});
}
fs.mkdirSync(new URL('../.screenshots/',import.meta.url),{recursive:true});fs.writeFileSync(new URL('../.screenshots/greenery-geometry-report.json',import.meta.url),JSON.stringify(reports,null,2));
console.log(JSON.stringify(reports,null,2));
