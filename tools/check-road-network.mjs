import { crossings } from '../src/campus/Pedestrian.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { createRoadLayout, unionRoadSections, ringArea, roadContains, roadBoundaryHit, openRoadBoundary } from '../src/campus/RoadSite.js';
import { roadSurfaceGeometry, RoadNetwork } from '../src/campus/RoadNetwork.js';
import { entranceLayout, forecourtLayout } from '../src/campus/SiteLayout.js';
import { createTrackFenceLayout } from '../src/campus/TrackSite.js';
import { createLakeLayout } from '../src/campus/LakeSite.js';
import { initTerrain, heightAt } from '../src/campus/Terrain.js';

const read = file => JSON.parse(fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8'));
const data = read('_ref/landscape-v2.json'), buildings = read('_ref/buildings-v2.json');
const area = layout => layout.rings.reduce((sum, ring) => sum + ringArea(ring), 0);
const square = (x, z, w, d) => [[x,z],[x+w,z],[x+w,z+d],[x,z+d]];
const contains = (p, layout) => layout.parts.some(part => roadContains(p, part.outer) && !part.holes.some(h => roadContains(p,h)));
const near = (a,b,e=1e-5) => assert(Math.abs(a-b)<e, `${a} != ${b}`);
// 独立校验二维并集，覆盖重叠、共线、重复、分离及带内环的封闭路网。
for (const [sections, expectedArea, expectedParts] of [
  [[square(0,0,10,10),square(5,0,10,10)],150,1],
  [[square(0,0,10,10),square(5,5,10,10)],175,1],
  [[square(0,0,10,10),square(0,0,10,10)],100,1],
  [[square(0,0,10,10),square(20,0,10,10)],200,2],
  [[square(0,0,10,10),square(10,10,10,10)],200,2],
  [[square(0,0,10,10),square(10.001,0,10,10)],200,2],
]) {
  const layout=unionRoadSections(sections); near(area(layout),expectedArea); assert.equal(layout.parts.length,expectedParts);
}
const loop=createRoadLayout([{width:4,points:[[0,0],[20,0],[20,20],[0,20],[0,0]]}]);
near(area(loop),320);assert.equal(loop.parts[0].holes.length,1);assert(!contains([10,10],loop));assert(contains([0,10],loop));
const bend={width:4,points:[[0,0],[10,0],[10,10]]};
near(roadBoundaryHit([5,5],[1,0],bend).point[0],8);
near(roadBoundaryHit([10,15],[0,-1],bend).point[1],10);
const boundary=[{a:[0,0],b:[10,0],roadIndex:0}];
const opened=openRoadBoundary(boundary,[[[4,0],[6,0]]]);
assert.equal(opened.length,2);assert(opened.every(e=>e.b[0]<=3.821||e.a[0]>=6.179),'路缘必须避让完整入口');

const lake=createLakeLayout(data.water.find(w=>w.id==='stadium-pond'),data.roads,data.tracks,buildings.meta.boundary_m);
const layout=createRoadLayout(data.roads,{exclude:[19]});
assert.equal(layout.parts.length,1,'所有校内道路应连接成一个网络');
assert(!contains(lake.center,layout),'不得把湖面误填成路面');
const roadArea=area(layout), flat=roadSurfaceGeometry(layout,()=>0),flatP=flat.attributes.position;
let meshArea=0;
for(let i=0;i<flatP.count;i+=3){const a=new THREE.Vector3().fromBufferAttribute(flatP,i),b=new THREE.Vector3().fromBufferAttribute(flatP,i+1),c=new THREE.Vector3().fromBufferAttribute(flatP,i+2);meshArea+=new THREE.Vector3().subVectors(b,a).cross(new THREE.Vector3().subVectors(c,a)).length()/2;}
near(meshArea,roadArea,0.025);flat.dispose();
const courts=buildings.buildings.map(entranceLayout).filter(Boolean).map(e=>forecourtLayout(e,data.roads));
const fence=createTrackFenceLayout(data.tracks[0],data.grandstand,data.roads);
const portals=[...courts.map(c=>c.connection),fence.gate.roadEnds];
for(const stair of lake.stairs){const dx=stair.head[0]-stair.foot[0],dz=stair.head[1]-stair.foot[1],length=Math.hypot(dx,dz),nx=-dz/length*stair.width/2,nz=dx/length*stair.width/2;portals.push([[stair.head[0]+nx,stair.head[1]+nz],[stair.head[0]-nx,stair.head[1]-nz]]);}
portals.push(...crossings(data.roads,courts).flatMap(w=>w.openings));
const reports=[];
globalThis.window={location:{search:''}};
for(const mode of ['', '?terrain=0', '?terrain=flat']){
 window.location.search=mode;initTerrain({boundary:buildings.meta.boundary_m,lake});
 const group=new THREE.Group(),network=new RoadNetwork(group,data.roads,{exclude:[19]});network.addEdges(portals);group.updateMatrixWorld(true);
 const p=network.surface.geometry.attributes.position,n=network.surface.geometry.attributes.normal;
 for(let i=0;i<n.count;i++)assert(n.getY(i)>0.01,'路面不得反面或退化: '+i);
 const ray=new THREE.Raycaster(),down=new THREE.Vector3(0,-1,0);let probes=0,maxGrade=0,maxHeightError=0,worst=null;
 // 非整数采样避开三角边，检查每个位置恰好一张路面。
 for(const[index,road]of data.roads.entries()){
  if(index===19)continue;
  for(let i=1;i<road.points.length;i++){
   const a=road.points[i-1],b=road.points[i],length=Math.hypot(b[0]-a[0],b[1]-a[1]),steps=Math.ceil(length/16);
   const nGrade=Math.ceil(length);
   let last=heightAt(...a);
   for(let k=1;k<=nGrade;k++){
     const t=k/nGrade, y=heightAt(a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t);
     maxGrade=Math.max(maxGrade,Math.abs(y-last)*nGrade/length);last=y;
   }
   for(let k=0;k<steps;k++)for(const side of [-0.36,0,0.36]){
    const t=(k+0.371)/steps,x=a[0]+(b[0]-a[0])*t-(b[1]-a[1])/length*road.width*side,z=a[1]+(b[1]-a[1])*t+(b[0]-a[0])/length*road.width*side;
    ray.set(new THREE.Vector3(x,100,z),down);const hits=ray.intersectObject(network.surface,false);assert.equal(hits.length,1,`漏面/重叠: road ${index} ${x},${z}`);probes++;
    const error=Math.abs(hits[0].point.y-heightAt(x,z)-0.22);if(error>maxHeightError){maxHeightError=error;worst={index,x,z,y:hits[0].point.y,ground:heightAt(x,z)};}
   }
  }
 }
 assert(maxGrade<.105,'道路存在突变坡段 '+maxGrade);
 assert(maxHeightError<0.05,'路面偏离地形 '+JSON.stringify({mode,maxHeightError,worst}));
 let invalid=0;group.traverse(o=>{if(o.isMesh){for(const v of o.geometry.attributes.position.array)if(!Number.isFinite(v))invalid++;}});assert.equal(invalid,0);
 const curbs=group.getObjectByName('road-curbs');let entranceChecks=0;
 for(const portal of portals)for(const t of [0.15,0.5,0.85]){const x=portal[0][0]+(portal[1][0]-portal[0][0])*t,z=portal[0][1]+(portal[1][1]-portal[0][1])*t;ray.set(new THREE.Vector3(x,100,z),down);assert.equal(ray.intersectObject(curbs,false).length,0,'入口不得被路缘封住');entranceChecks++;}
 reports.push({mode:mode||'default',parts:layout.parts.length,holes:layout.parts[0].holes.length,triangles:p.count/3,probes,entranceChecks,maxGrade,maxHeightError,invalid});
 group.traverse(o=>{if(o.isMesh){o.geometry.dispose();o.material.dispose();}});
}
console.log(JSON.stringify({roadArea,meshArea,portals:portals.length,reports},null,2));

