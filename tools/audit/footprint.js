import * as THREE from 'three';
import { pointInPolygon } from '../../src/campus/SiteLayout.js';

// Rasterise upward and downward surfaces in world coordinates, after the actual
// placement and terrain lift. Use an independent mask for the plan polygon.
export function footprint(b, meshes, lift, step=.4) {
  const box=new THREE.Box3();
  const world=new THREE.Matrix4(),instance=new THREE.Matrix4();
  const parts=[];
  for(const mesh of meshes) {
    const geom=mesh.geometry;
    if(!geom.boundingBox)geom.computeBoundingBox();
    for(let k=0;k<(mesh.isInstancedMesh?mesh.count:1);k++) {
      if(mesh.isInstancedMesh){
        mesh.getMatrixAt(k,instance);
        world.multiplyMatrices(mesh.matrixWorld,instance);
      }else world.copy(mesh.matrixWorld);
      parts.push([geom,world.clone()]);
      box.union(geom.boundingBox.clone().applyMatrix4(world));
    }
  }
  if(box.isEmpty())throw Error('缺少建筑 '+b.id);
  const full=box.clone();
  for(const [x,z] of b.polygon)full.expandByPoint(new THREE.Vector3(x,lift,z));
  const x0=Math.floor(full.min.x)-2,z0=Math.floor(full.min.z)-2;
  const w=Math.ceil((full.max.x-x0+2)/step),h=Math.ceil((full.max.z-z0+2)/step);
  const mask=new Uint8Array(w*h);
  const p=new THREE.Vector3(), q=new THREE.Vector3(), r=new THREE.Vector3();
  let top=-Infinity,bottom=Infinity;
  for(const [g,mat] of parts) {
    const a=g.attributes.position;
    const vertex=(v,i)=>{
      v.fromBufferAttribute(a,g.index?g.index.getX(i):i).applyMatrix4(mat);
      top=Math.max(top,v.y-lift);bottom=Math.min(bottom,v.y-lift);
      v.x=(v.x-x0)/step-.5;v.z=(v.z-z0)/step-.5;
    };
    const count=g.index?.count??a.count;
    for(let i=0;i<count;i+=3) {
      vertex(p,i);vertex(q,i+1);vertex(r,i+2);
      if(Math.max(p.y,q.y,r.y)<lift+1.3)continue;
      const dx=q.x-p.x,dz=q.z-p.z,ex=r.x-p.x,ez=r.z-p.z;
      const det=dx*ez-ex*dz;
      if(Math.abs(det)<1e-7)continue;
      const left=Math.ceil(Math.min(p.x,q.x,r.x)),right=Math.floor(Math.max(p.x,q.x,r.x));
      const north=Math.ceil(Math.min(p.z,q.z,r.z)),south=Math.floor(Math.max(p.z,q.z,r.z));
      for(let z=north;z<=south;z++) for(let x=left;x<=right;x++){
        const u=((x-p.x)*ez-(z-p.z)*ex)/det,v=((z-p.z)*dx-(x-p.x)*dz)/det;
        if(u>=-1e-6&&v>=-1e-6&&u+v<=1.000001 && p.y+u*(q.y-p.y)+v*(r.y-p.y)>=lift+1.3)mask[z*w+x]=1;
      }
    }
  }
  let sum=0,plan=0,both=0,tx=0,tz=0,bx=0,bz=0;
  const canvas=document.createElement('canvas');
  canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d');
  const image=ctx.createImageData(w,h);
  for(let z=0;z<h;z++)for(let x=0;x<w;x++){
    const i=z*w+x, px=x0+(x+.5)*step, pz=z0+(z+.5)*step;
    const ref=b.parts.some(([ring,...holes])=>pointInPolygon([px,pz],ring)&&!holes.some(hole=>pointInPolygon([px,pz],hole)));
    if(ref){plan++;tx+=px;tz+=pz;}
    if(!mask[i])continue;
    sum++;bx+=px;bz+=pz;if(ref)both++;
    const edge=!mask[i-1]||!mask[i+1]||!mask[i-w]||!mask[i+w];
    image.data.set([0,255,244,edge?255:64],4*i);
  }
  ctx.putImageData(image,0,0);
  const round=v=>Math.round(v*100)/100;
  const metrics={id:b.id,name:b.name,meshes:meshes.length,lift:round(lift),bottom:round(bottom),top:round(top),
    iou:round(100*both/(sum+plan-both)), footprint:round(sum*step*step),planArea:round(plan*step*step),
    offsetX:round(bx/sum-tx/plan),offsetZ:round(bz/sum-tz/plan)};
  return {metrics,canvas,box,x0,z0,width:w*step,height:h*step};
}
