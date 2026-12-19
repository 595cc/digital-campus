import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { SportsCourts, COURT_LEVELS } from '../src/campus/SportsCourts.js';
import { basketballCourtLayout } from '../src/campus/CourtLayout.js';
import { createLakeLayout } from '../src/campus/LakeSite.js';
import { initTerrain, heightAt } from '../src/campus/Terrain.js';

const read=path=>JSON.parse(fs.readFileSync(new URL('../'+path,import.meta.url),'utf8'));
const land=read('_ref/landscape-v2.json'),buildings=read('_ref/buildings-v2.json');
const snapshot=JSON.stringify(land.courts);
const near=(a,b,tolerance=1e-5)=>assert(Math.abs(a-b)<tolerance,a+' != '+b);
// 独立验证横、竖两种场地：篮筐沿长轴布置，中线横贯短轴，三分弧与底角直线相接。
for(const [w,d,axis]of [[28,15,0],[15,28,1]]) {
  const layout=basketballCourtLayout(w,d),across=1-axis;
  near(Math.hypot(layout.centerLine[0][0]-layout.centerLine[1][0],layout.centerLine[0][1]-layout.centerLine[1][1]),15);
  layout.hoops.forEach((hoop,i)=>{
    const sign=i===0?-1:1;
    near(hoop.position[axis],sign*12.425);near(hoop.position[across],0);
    for(const p of layout.threePointArcs[i]){near(Math.hypot(p[0]-hoop.position[0],p[1]-hoop.position[1]),6.75);assert(p[axis]*sign<=hoop.position[axis]*sign+1e-6);}
    assert.deepEqual(layout.corners[i*2][1],layout.threePointArcs[i][0]);
    assert.deepEqual(layout.corners[i*2+1][1],layout.threePointArcs[i].at(-1));
    for(const corner of layout.corners.slice(i*2,i*2+2))near(corner[0][axis],sign*14);
    assert(layout.boardSize[across===0?0:2]>layout.boardSize[axis===0?0:2]);
  });
}
const lake=createLakeLayout(land.water.find(p=>p.id==='stadium-pond'),land.roads,land.tracks,buildings.meta.boundary_m);
const reports=[];globalThis.window={location:{search:''}};
for(const mode of ['', '?terrain=0', '?terrain=campus']) {
  window.location.search=mode;initTerrain({boundary:buildings.meta.boundary_m,lake});
  const group=new THREE.Group(),model=new SportsCourts(group,land.courts);group.updateMatrixWorld(true);
  const ray=new THREE.Raycaster(),down=new THREE.Vector3(0,-1,0),point=new THREE.Vector3();
  const yAt=(mesh,x,z)=>{ray.set(new THREE.Vector3(x,150,z),down);const hits=ray.intersectObject(mesh,false);assert(hits.length,'漏面: '+mesh.name+' '+[x,z]);return hits[0].point.y;};
  let cells=0,hoops=0,posts=0,groundChecks=0,paintChecks=0,maxGroundError=0,maxPaintGap=0,maxFootGap=0;
  model.group.traverse(o=>{if(o.isMesh)for(const v of o.geometry.attributes.position.array)assert(Number.isFinite(v),'非有限顶点: '+o.name);});
  for(const site of model.sites)for(const cell of site.cells) {
    cells++;
    const p=cell.surface.geometry.attributes.position,n=cell.surface.geometry.attributes.normal;
    for(let i=0;i<p.count;i++){assert(n.getY(i)>0.01,'场地翻面: '+cell.surface.name);near(p.getY(i),heightAt(p.getX(i),p.getZ(i))+COURT_LEVELS.cell,1e-4);}
    // 在实际三角形内而非仅顶点采样，确认细分面层跟随地形。
    for(let i=0;i<p.count;i+=Math.max(3,Math.floor(p.count/3/35)*3)) {
      const x=p.getX(i)*0.317+p.getX(i+1)*0.293+p.getX(i+2)*0.390,z=p.getZ(i)*0.317+p.getZ(i+1)*0.293+p.getZ(i+2)*0.390;
      const err=Math.abs(yAt(cell.surface,x,z)-heightAt(x,z)-COURT_LEVELS.cell);maxGroundError=Math.max(maxGroundError,err);assert(err<0.025,'场地与地形脱离');groundChecks++;
    }
    const paint=cell.markings.geometry.attributes.position;
    for(let i=0;i<paint.count;i+=Math.max(3,Math.floor(paint.count/3/40)*3)) {
      const x=paint.getX(i)*0.317+paint.getX(i+1)*0.293+paint.getX(i+2)*0.390,z=paint.getZ(i)*0.317+paint.getZ(i+1)*0.293+paint.getZ(i+2)*0.390;
      const y=paint.getY(i)*0.317+paint.getY(i+1)*0.293+paint.getY(i+2)*0.390;
      // 外边线以边界为中线，外半宽落在基面上，不属于面层内采样。
      ray.set(new THREE.Vector3(x,150,z),down);const hits=ray.intersectObject(cell.surface,false);if(!hits.length)continue;
      const gap=y-hits[0].point.y;maxPaintGap=Math.max(maxPaintGap,gap);assert(gap>0.001&&gap<0.03,'白线穿面或浮空: '+cell.markings.name+' '+gap);paintChecks++;
    }
    for(const e of cell.equipment) {
      const mesh=e.support;
      mesh.updateWorldMatrix(true,false);
      point.set(0,e.kind==='hoop'?-1.55:-0.535,0).applyMatrix4(mesh.matrixWorld);
      const surface=e.kind==='hoop'?cell.surface:site.base;
      const gap=point.y-yAt(surface,point.x,point.z);maxFootGap=Math.max(maxFootGap,Math.abs(gap));assert(Math.abs(gap)<0.02,'器材悬空或埋地: '+mesh.name+' '+gap);
      if(e.kind==='hoop'){hoops++;point.set(0,0,0).applyMatrix4(e.ring.matrixWorld);near(point.y-e.baseY,3.05,1e-5);}else posts++;
    }
  }
  assert.equal(model.sites.length,4);assert.equal(cells,20);assert.equal(hoops,32);assert.equal(posts,8);
  assert.equal(JSON.stringify(land.courts),snapshot,'不得修改原始点位或尺寸');
  reports.push({mode:mode||'default',cells,hoops,posts,groundChecks,paintChecks,maxGroundError,maxPaintGap,maxFootGap});
  model.group.traverse(o=>{if(o.isMesh)o.geometry.dispose();});
}
fs.mkdirSync(new URL('../.screenshots/',import.meta.url),{recursive:true});fs.writeFileSync(new URL('../.screenshots/courts-geometry-report.json',import.meta.url),JSON.stringify(reports,null,2));
console.log(JSON.stringify(reports,null,2));
