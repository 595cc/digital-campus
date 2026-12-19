import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { createLakeLayout, lakeGroundHeight, setLakeDatum } from '../src/campus/LakeSite.js';
import { pointInPolygon } from '../src/campus/SiteLayout.js';
import { campusGradeAt, SITE_GRADE } from '../src/campus/SiteGrade.js';
import { createTrackFenceLayout } from '../src/campus/TrackSite.js';
import { TrackFence } from '../src/campus/TrackFence.js';
import { MingLake } from '../src/campus/MingLake.js';
import { initTerrain, heightAt } from '../src/campus/Terrain.js';
import { PhotoDormitory } from '../src/campus/PhotoDormitory.js';

const read=file=>JSON.parse(fs.readFileSync(new URL('../'+file,import.meta.url),'utf8'));
const land=read('_ref/landscape-v2.json'), buildings=read('_ref/buildings-v2.json');
const lake=createLakeLayout(land.water.find(p=>p.id==='stadium-pond'),land.roads,land.tracks,buildings.meta.boundary_m);
setLakeDatum(lake,campusGradeAt);
assert(Math.abs(campusGradeAt(...lake.reference)+lake.roadLift-lake.waterY-3.5)<1e-8,'南侧主干道至水面应为暂定 3.5m');
assert.equal(lake.walkY,0.22,'北侧环湖步道须与田径场外道路齐平');
assert.equal(campusGradeAt(...lake.northReference)+lake.roadLift,lake.walkY);
let previousDrop=-Infinity;
for(let z=SITE_GRADE.northZ;z<=SITE_GRADE.southZ;z+=0.5) {
  const drop=campusGradeAt(150,z)+lake.roadLift-lake.walkY;
  assert(drop>=previousDrop,'地面应从北向南逐渐升高'); previousDrop=drop;
}
let roadSamples=0;
for(const [index,road] of land.roads.entries()) {
  if(index===lake.promenadeRoad)continue;
  for(let i=1;i<road.points.length;i++) {
    const a=road.points[i-1],b=road.points[i],length=Math.hypot(b[0]-a[0],b[1]-a[1]);
    if(!length)continue;
    const nx=-(b[1]-a[1])/length,nz=(b[0]-a[0])/length,steps=Math.ceil(length/0.5);
    for(let k=0;k<=steps;k++) for(const offset of [-road.width/2,0,road.width/2]) {
      const t=k/steps,x=a[0]+(b[0]-a[0])*t+nx*offset,z=a[1]+(b[1]-a[1])*t+nz*offset;
      assert(Math.abs(lakeGroundHeight(lake,x,z,campusGradeAt(x,z))-campusGradeAt(x,z))<0.02,'湖盆不能压低主干道: '+index+' '+[x,z]);roadSamples++;
    }
  }
}
for(const stair of lake.stairs) {
  assert(stair.rise>0.12 && stair.rise<0.19,'台阶高应处于可步行的范围');
  assert(Math.abs(lake.walkY+stair.rise*stair.risers-stair.topY)<1e-8,'末级踏步必须与道路齐平');
}
assert.equal(land.trees.filter(t=>!pointInPolygon(t,buildings.meta.boundary_m)).length,0,'校园外不得保留树点');

// 检查默认、关闭 DEM 与绿山调试模式，共用相同湖面与入口高程。
globalThis.window={location:{search:''}};
for(const mode of ['', '?terrain=0', '?terrain=campus']) {
  window.location.search=mode; initTerrain({boundary:buildings.meta.boundary_m,lake});
  assert(Math.abs(heightAt(...lake.northReference)+lake.roadLift-lake.walkY)<0.03,'北侧不能留大台阶: '+mode);
}
window.location.search=''; initTerrain({boundary:buildings.meta.boundary_m,lake});
const siteGroup=new THREE.Group(), lakeModel=new MingLake(siteGroup,lake), fenceModel=new TrackFence(siteGroup,land.tracks[0],land.grandstand,land.roads);
const fence=createTrackFenceLayout(land.tracks[0],land.grandstand,land.roads);
assert.equal(fence.runs.length,2,'围栏由主干道入口及看台断开为两段');
assert.equal(fence.standEnds.length,2,'看台两端各有一个围栏收口');
assert(Math.abs(Math.hypot(fence.gate.ends[0][0]-fence.gate.ends[1][0],fence.gate.ends[0][1]-fence.gate.ends[1][1])-fence.gate.width)<1e-8);
const track=land.tracks[0], angle=-(track.rotation||0)*Math.PI/180, c=Math.cos(angle), s=Math.sin(angle);
const local=p=>[(p[0]-track.x)*c-(p[1]-track.z)*s,(p[0]-track.x)*s+(p[1]-track.z)*c];
assert(Math.abs((local(fence.gate.center)[1]+(track.depth+fence.padding*2)/2)/(track.depth+fence.padding*2)-1/3)<1e-8,'入口必须从北端向南三分之一');
for(const post of fenceModel.posts) {
  const [x,z]=local(post);
  assert(!(x>0 && Math.abs(z-fence.gate.localZ)<fence.gate.width/2-1e-5),'入口不得有围栏立柱');
}
const stand=land.grandstand, sa=-(stand.rotation||0)*Math.PI/180, sc=Math.cos(sa), ss=Math.sin(sa);
const standLocal=p=>[(p[0]-stand.x)*sc-(p[1]-stand.z)*ss,(p[0]-stand.x)*ss+(p[1]-stand.z)*sc];
for(const end of fence.standEnds) {
  const [x,z]=standLocal(end);
  assert(Math.abs(x-stand.depth/2)<1e-6 && Math.abs(Math.abs(z)-stand.length/2)<1e-6,'围栏要接在看台前侧两端');
}
siteGroup.updateMatrixWorld(true);
const obstruction=new THREE.Raycaster();
obstruction.set(new THREE.Vector3(fence.gate.center[0]+c*3,1.7,fence.gate.center[1]-s*3),new THREE.Vector3(-c,0,s)); obstruction.far=6;
assert.equal(obstruction.intersectObjects(fenceModel.group.children,false).length,0,'入口中央不能被网面或横杆封住');
const standFront=[stand.x+stand.depth/2*sc,stand.z-stand.depth/2*ss];
obstruction.set(new THREE.Vector3(standFront[0]+sc,1.7,standFront[1]-ss),new THREE.Vector3(sc,0,-ss)); obstruction.far=20;
assert.equal(obstruction.intersectObjects(fenceModel.group.children,false).length,0,'看台前侧不得继续围栏封闭');
const waterMesh=lakeModel.group.getObjectByName('ming-lake-water'), waterPositions=waterMesh.geometry.attributes.position;
for(let i=0;i<waterPositions.count;i++)assert(Math.abs(waterPositions.getY(i)-lake.waterY)<1e-6,'湖面不得随地形倾斜');
let siteInvalid=0;
siteGroup.traverse(o=>{if(o.isMesh)for(const value of o.geometry.attributes.position.array)if(!Number.isFinite(value))siteInvalid++;});
assert.equal(siteInvalid,0);

// 无 GPU 几何检查：Canvas 只用于楼名纹理，模拟画字不影响模型几何验证。
globalThis.document={createElement:()=>({width:0,height:0,getContext:()=>({fillRect(){},fillText(){}})})};
const residential=buildings.buildings.filter(b=>(b.kind==='dormitory' && !['D01','D02'].includes(b.id)) || /^[ABCDG]\d+$/.test(b.name||''));
const model=new PhotoDormitory(residential);model.group.updateMatrixWorld(true);
assert.equal(model.profiles.length,residential.length,'每栋宿舍都应应用实拍结构');
const ray=new THREE.Raycaster(), box=new THREE.Box3();
let invalidVertices=0;
for(const mesh of model.meshes) for(const value of mesh.geometry.attributes.position.array) if(!Number.isFinite(value))invalidVertices++;
assert.equal(invalidVertices,0,'宿舍不允许存在无效顶点');
for(const b of residential) {
  const meshes=model.meshes.filter(m=>m.userData.id===b.id);
  box.makeEmpty();for(const mesh of meshes)box.expandByObject(mesh);
  assert(box.max.y>b.height+2.4 && box.max.y<b.height+3.1,'屋顶构架必须落在该楼实际屋顶上: '+b.id);
  const poly=b.polygon.slice(0,-1), center=poly.reduce((s,p)=>[s[0]+p[0]/poly.length,s[1]+p[1]/poly.length],[0,0]);
  ray.set(new THREE.Vector3(center[0],b.height+8,center[1]),new THREE.Vector3(0,-1,0));
  // 屋面设备和阵列可在中央射线前方，按材质独立检查承托它们的屋面板。
  const hit=ray.intersectObjects(meshes.filter(m=>m.material===model.roof),false)[0];
  assert(hit && Math.abs(hit.point.y-b.height-0.04)<0.02,'屋顶中央应为开放露台而非旧坡屋面: '+b.id);
}
console.log(JSON.stringify({dormitories:residential.length,southLakeDrop:campusGradeAt(...lake.reference)+lake.roadLift-lake.waterY,northGroundToWalk:heightAt(...lake.northReference)+lake.roadLift-lake.walkY,fenceRuns:fence.runs.length,fencePosts:fenceModel.posts.length,gateFractionFromNorth:fence.gate.fractionFromNorth,siteInvalid,stairs:lake.stairs.length,mainRoadSamples:roadSamples,outsideTrees:0,invalidVertices},null,2));
for(const mesh of model.meshes)mesh.geometry.dispose();
