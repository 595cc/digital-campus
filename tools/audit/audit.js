import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Campus } from '../../src/campus/Campus.js';
import { decorateScene } from '../../src/campus/Finishes.js';
import { makePlaces } from '../../src/campus/Places.js';
import geo from '../mark/osm_px.json';
import campusData from '../../_ref/buildings-v2.json';
import land from '../../_ref/landscape-v2.json';
import { stadiumPolygon } from '../../src/campus/SiteLayout.js';
import satelliteUrl from '../mark/satellite.png?url';
import modelUrl from '../../src/assets/models/C02-xinnian.glb?url';
import { footprint } from './footprint.js';
import { checkSite } from './siteChecks.js';
import { notes } from './notes.js';

const el=id=>document.getElementById(id);
const sat=new Image();
sat.src=satelliteUrl;
const scene=new THREE.Scene();
scene.background=new THREE.Color(0xe5edf0);
const campus=new Campus(scene);
const [{scene:c02}]=await Promise.all([new GLTFLoader().loadAsync(modelUrl),sat.decode()]);
campus.attachBlenderModel(c02,'C02');
campus.releaseBlenderFallback('C02');
const places=makePlaces(campusData.buildings).filter(p=>p.polygon);
const index=new Map(places.map(p=>[p.id,[]]));
scene.updateMatrixWorld(true);
scene.traverseVisible(m=>{
  if(!m.isMesh)return;
  const id=m.userData?.id;
  if(!index.has(id))m.visible=false;
  else index.get(id).push(m);
});
const renderer=new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
renderer.setSize(650,424);
renderer.toneMapping=THREE.ACESFilmicToneMapping;
const sky=new THREE.HemisphereLight(0xe2eeff,0xfce6d2,1.65);
const sun=new THREE.DirectionalLight(0xfff2e0,2.15);
scene.add(sky,sun,sun.target);
decorateScene(scene,{value:0});
const cam=new THREE.OrthographicCamera(-1,1,1,-1,.1,1200);
const entries=[];
const path=(ctx,ring,close=true)=>{
  ctx.beginPath();
  ring.forEach(([x,z])=>ctx.lineTo(x,z));
  if(close)ctx.closePath();
};
function background(canvas,cx,cz,span) {
  const ctx=canvas.getContext('2d');
  const k=canvas.width/span, x0=cx-span/2, z0=cz-canvas.height/2/k;
  ctx.setTransform(k,0,0,k,-x0*k,-z0*k);
  ctx.drawImage(sat,-geo.track_center[0]*geo.mpp,-geo.track_center[1]*geo.mpp,sat.width*geo.mpp,sat.height*geo.mpp);
  ctx.lineWidth=1.4/k;ctx.lineJoin='round';
  return ctx;
}
function overlay(ctx,item) {
  const {p,scan}=item;
  if(el('geo').checked)ctx.drawImage(scan.canvas,scan.x0,scan.z0,scan.width,scan.height);
  if(el('plan').checked) {
    ctx.strokeStyle='#ffee39';
    for(const rings of p.parts)for(const ring of rings){path(ctx,ring);ctx.stroke();}
  }
}
function plan(item) {
  const {scan,top}=item;
  const span=Math.max(scan.width,scan.height*top.width/top.height)*1.14;
  const ctx=background(top,scan.x0+scan.width/2,scan.z0+scan.height/2,span);
  ctx.lineWidth=2.35*span/top.width;
  overlay(ctx,item);
}
function layout() {
  const canvas=el('layout');
  canvas.width=1900;canvas.height=2380;
  const ctx=background(canvas,235,-14,962);
  ctx.strokeStyle='#ffffff';ctx.lineWidth=1.15;path(ctx,campusData.meta.boundary_m);ctx.stroke();
  ctx.strokeStyle='#fe44469e';
  for(const r of land.roads) {
    ctx.lineWidth=r.width;path(ctx,r.points,false);ctx.stroke();
  }
  ctx.fillStyle='#169dff77';
  for(const pond of land.water){path(ctx,pond.polygon);ctx.fill();}
  ctx.strokeStyle='#ffffff';ctx.lineWidth=1.1;path(ctx,stadiumPolygon(land.tracks[0]));ctx.stroke();
  for(const c of land.courts){path(ctx,c.polygon);ctx.stroke();}
  for(const entry of entries) {
    overlay(ctx,entry);
    const b=entry.p;
    ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold 10px sans-serif';
    ctx.lineWidth=2;ctx.strokeStyle='#0d2531';ctx.fillStyle='#ffffff';
    ctx.strokeText(b.id,b.x,b.z);ctx.fillText(b.id,b.x,b.z);ctx.lineWidth=1.1;
  }
}
function portrait(item,side=1) {
  const {p,scan,front}=item;
  for(const [key,meshes] of index) for(const m of meshes)m.visible=key===p.id;
  const target=scan.box.getCenter(new THREE.Vector3());
  const dir=new THREE.Vector3(side*p.eye[0],0,side*p.eye[2]).normalize();
  dir.y=.49;
  cam.position.copy(target).addScaledVector(dir,400);
  cam.lookAt(target);cam.updateMatrixWorld();
  const bb=scan.box.clone().applyMatrix4(cam.matrixWorldInverse);
  const size=bb.getSize(new THREE.Vector3());
  const a=front.width/front.height;
  const h=Math.max(size.x/a,size.y)*.55;
  Object.assign(cam,{left:-h*a,right:h*a,top:h,bottom:-h});cam.updateProjectionMatrix();
  sun.position.copy(target).addScaledVector(dir,300).add(new THREE.Vector3(-180,250,50));
  sun.target.position.copy(target);
  renderer.render(scene,cam);
  front.getContext('2d').drawImage(renderer.domElement,0,0);
}
function refresh(){
  const q=el('q').value.trim().toLowerCase();
  const cards=entries.filter(({p})=>(p.id+p.title).toLowerCase().includes(q));
  if(el('sort').value==='iou')cards.sort((a,b)=>a.scan.metrics.iou-b.scan.metrics.iou);
  el('cards').replaceChildren(...cards.map(i=>i.card));
  for(const entry of cards)plan(entry);
  layout();
}
for(const p of places) {
  const scan=footprint(p,index.get(p.id),campus.lifts.get(p.id)?.lift??0);
  const m=scan.metrics;
  const card=document.createElement('article');
  const [status,comment]=notes(p);
  Object.assign(m,{title:p.title,status,comment,floors:p.floorText});
  card.id=p.id;
  card.innerHTML='<h2></h2><div class="pair"><canvas width="650" height="424"></canvas><canvas width="650" height="424" title="点击切换正反面"></canvas></div><p></p><small></small>';
  const [top,front]=card.querySelectorAll('canvas');
  const heading=card.querySelector('h2');
  heading.textContent=p.id+' · '+p.title;
  const flag=document.createElement('span');flag.textContent=status;heading.prepend(flag);
  card.querySelector('p').textContent=comment;
  card.querySelector('small').textContent='投影重叠 '+m.iou+'%　模型最高点 '+m.top+' m　'+p.floorText+'　投影形心偏移 '+Math.hypot(m.offsetX,m.offsetZ).toFixed(1)+' m';
  const item={p,card,top,front,scan};
  entries.push(item);
  let side=1;
  front.onclick=()=>{side=-side;portrait(item,side);};
  portrait(item);
  if(entries.length%7===0) {
    el('status').textContent='已检测 '+entries.length+' / '+places.length+' 栋';
    await new Promise(r=>requestAnimationFrame(r));
  }
}
el('status').textContent='已检测 '+entries.length+' 栋 · 左图切换图层，右图点击查看背面';
for(const id of ['geo','plan','sort','q'])el(id).oninput=refresh;
refresh();
const site=checkSite(entries,campusData,land,makePlaces(campusData.buildings));
window.audit={entries,report:entries.map(e=>e.scan.metrics),portrait,refresh,site};
