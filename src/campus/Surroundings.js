import * as THREE from 'three';
import { roads, ponds } from '../../_ref/context-osm.json';
import buildingData from '../../_ref/buildings-v2.json';
import { heightAt } from './Terrain.js';
import { pointInPolygon } from './SiteLayout.js';
import { insideGreenPart, pointOnGreen } from './GreenSite.js';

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
    if (pointInPolygon([x,z],boundary)) return false;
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
    const key=Math.floor(t[0]/400)+','+Math.floor(t[1]/400);
    if (!groups.has(key))groups.set(key,[]);
    groups.get(key).push(t);
  }
  const leaf=new THREE.IcosahedronGeometry(1,0);
  const shade=[];
  for(let i=0;i<leaf.attributes.position.count;i++){
    const v=.78+.32*leaf.attributes.position.getY(i);
    shade.push(v,v,v);
  }
  leaf.setAttribute('color',new THREE.Float32BufferAttribute(shade,3));
  const mat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:1});
  const pose=new THREE.Object3D(),color=new THREE.Color();
  for (const chunk of groups.values()) {
    const mesh=new THREE.InstancedMesh(leaf,mat,chunk.length);
    mesh.name='context-vegetation';
    mesh.castShadow=mesh.receiveShadow=true;
    chunk.forEach(([x,z,r],i)=>{
      const k=.84+.59*rand();
      pose.position.set(x,heightAt(x,z)+r*k*.68,z);
      pose.scale.set(r,r*k,r);
      pose.rotation.y=rand()*6.28;
      pose.updateMatrix();
      mesh.setMatrixAt(i,pose.matrix);
      color.setHex([0x5c8342,0x527641,0x819847,0x72924d,0x456f47][i%5]);
      mesh.setColorAt(i,color);
    });
    scene.add(mesh);
  }
}

export function addSurroundings(scene, terrain, landscape) {
  groundTexture(terrain);
  exteriorTrees(scene,landscape);
}
