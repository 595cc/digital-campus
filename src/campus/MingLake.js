import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { baseHeightAt, heightAt } from './Terrain.js';
import { COLORS } from '../core/Config.js';

// 下沉湖区：水平水面、低位环湖步道、草坡、两组上下台阶及小型临水平台。
export class MingLake {
  constructor(parent, layout) {
    this.layout=layout;
    if(!layout) return;
    this.group=new THREE.Group(); this.group.name='ming-lake'; parent.add(this.group);
    this.pending=new Map();
    const mat=(color,roughness=0.95)=>new THREE.MeshStandardMaterial({color,roughness,side:THREE.DoubleSide});
    this.stone=mat(0xbfc1b9); this.paving=mat(0xc6c7c1); this.grass=mat(COLORS.lawn);
    this.rail=mat(0x626e70,0.72); this.light=mat(0xe0e3dc,0.7);
    const water=mat(COLORS.water,0.88); water.metalness=0; this.water=water;
    water.userData.surface='water';
    this.grass.userData.surface='grass';
    const shape=new THREE.Shape(layout.shore.map(([x,z])=>new THREE.Vector2(x,-z)));
    const geometry=new THREE.ShapeGeometry(shape); geometry.rotateX(-Math.PI/2); geometry.translate(0,layout.waterY,0);
    this.push(geometry,water);
    this.band(layout.shore,layout.inner,()=>layout.waterY+0.10,()=>layout.walkY,this.stone);
    this.band(layout.inner,layout.outer,()=>layout.walkY,()=>layout.walkY,this.paving);
    this.band(layout.outer,layout.rim,()=>layout.walkY,(x,z)=>baseHeightAt(x,z)+0.19,this.grass,true);
    this.makeStairs(); this.makeDeck(); this.makeLamps(); this.flush();
  }

  push(geometry,material) {
    if(geometry.index){ const old=geometry; geometry=geometry.toNonIndexed();old.dispose(); }
    geometry.deleteAttribute('uv'); geometry.clearGroups();
    const list=this.pending.get(material)||[]; list.push(geometry);this.pending.set(material,list);
  }

  box(w,h,d,material,x,y,z,rotation=0) {
    const g=new THREE.BoxGeometry(w,h,d);g.rotateY(rotation);g.translate(x,y,z);this.push(g,material);
  }

  band(inner,outer,innerHeight,outerHeight,material,cutStairs=false) {
    const positions=[];
    const append=(a,b,c)=>{
      if((b[2]-a[2])*(c[0]-a[0])-(b[0]-a[0])*(c[2]-a[2])<0)[b,c]=[c,b];
      positions.push(...a,...b,...c);
    };
    for(let i=0;i<inner.length;i++) {
      const j=(i+1)%inner.length;
      const at=(ring,k,h)=>[ring[k][0],h(...ring[k]),ring[k][1]];
      const a=at(inner,i,innerHeight),b=at(outer,i,outerHeight),c=at(outer,j,outerHeight),d=at(inner,j,innerHeight);
      for(const triangle of [[a,b,c],[a,c,d]]) {
        let pieces=[triangle];
        if(cutStairs) for(const stair of this.layout.stairs) pieces=pieces.flatMap(poly=>this.outsideStair(poly,stair));
        for(const poly of pieces) for(let k=1;k<poly.length-1;k++) append(poly[0],poly[k],poly[k+1]);
      }
    }
    const geometry=new THREE.BufferGeometry(); geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geometry.deleteAttribute('normal'); const smooth = mergeVertices(geometry, 1e-4); geometry.dispose(); smooth.computeVertexNormals(); this.push(smooth,material);
  }

  outsideStair(polygon,stair) {
    const dx=(stair.head[0]-stair.foot[0])/stair.length,dz=(stair.head[1]-stair.foot[1])/stair.length;
    const along=p=>(p[0]-stair.foot[0])*dx+(p[2]-stair.foot[1])*dz;
    const across=p=>-(p[0]-stair.foot[0])*dz+(p[2]-stair.foot[1])*dx;
    const planes=[p=>across(p)+stair.width/2+0.12,p=>stair.width/2+0.12-across(p),along,p=>stair.length-along(p)];
    let inside=polygon;const outside=[];
    for(const distance of planes) {
      if(inside.length<3) break;
      const keep=[],remove=[];
      for(let i=0;i<inside.length;i++) {
        const a=inside[i],b=inside[(i+1)%inside.length],da=distance(a),db=distance(b);
        (da>=0?keep:remove).push(a);
        if((da>=0)!==(db>=0)) {const t=da/(da-db),p=a.map((v,k)=>v+(b[k]-v)*t);keep.push(p);remove.push(p);}
      }
      if(remove.length>=3) outside.push(remove);
      inside=keep;
    }
    return outside;
  }

  makeStairs() {
    const lake=this.layout;
    for(const stair of lake.stairs) {
      const dx=(stair.head[0]-stair.foot[0])/stair.length,dz=(stair.head[1]-stair.foot[1])/stair.length;
      const rotation=Math.atan2(dx,dz), depth=stair.length/stair.risers;
      for(let k=0;k<stair.risers;k++) {
        const d=(k+0.5)*depth,top=lake.walkY+(k+1)*stair.rise,bottom=lake.walkY-0.25;
        this.box(stair.width,top-bottom,depth+0.012,this.stone,stair.foot[0]+dx*d,(top+bottom)/2,stair.foot[1]+dz*d,rotation);
      }
      for(const side of [-1,1]) for(let k=0;k<stair.risers;k++) {
        const d=(k+0.5)*depth, x=stair.foot[0]+dx*d-dz*side*(stair.width/2+0.08),z=stair.foot[1]+dz*d+dx*side*(stair.width/2+0.08);
        const y=lake.walkY+(k+1)*stair.rise;
        this.box(0.16,0.14,depth+0.02,this.stone,x,y+0.06,z,rotation);
      }
    }
  }

  makeDeck() {
    const lake=this.layout;
    let index=0;
    for(let i=1;i<lake.shore.length;i++) if(Math.abs(lake.shore[i][0]-121)+Math.abs(lake.shore[i][1]-40)<Math.abs(lake.shore[index][0]-121)+Math.abs(lake.shore[index][1]-40))index=i;
    const p=lake.shore[index],next=lake.shore[(index+1)%lake.shore.length],dx=next[0]-p[0],dz=next[1]-p[1],len=Math.hypot(dx,dz),rotation=Math.atan2(-dz,dx);
    const cx=p[0]+(lake.center[0]-p[0])*0.045,cz=p[1]+(lake.center[1]-p[1])*0.045;
    const y=lake.walkY+0.015;
    this.box(5,0.20,3.8,this.paving,cx,y-0.10,cz,rotation);
    const local=(u,v)=>[cx+u*Math.cos(rotation)+v*Math.sin(rotation),cz-u*Math.sin(rotation)+v*Math.cos(rotation)];
    for(const side of [-1,1]) for(let k=0;k<=8;k++) {const q=local(side*2.42,-1.8+k*0.45);this.box(0.05,1.0,0.05,this.rail,q[0],y+0.5,q[1]);}
    for(let k=0;k<=10;k++){const q=local(-2.4+k*0.48,-1.8);this.box(0.05,1,0.05,this.rail,q[0],y+0.5,q[1]);}
    for(const side of [-1,1]){const q=local(side*2.42,0);this.box(0.06,0.06,3.7,this.rail,q[0],y+1.02,q[1],rotation);}
    const q=local(0,-1.8);this.box(4.9,0.06,0.06,this.rail,q[0],y+1.02,q[1],rotation);
  }

  makeLamps() {
    const lake=this.layout;
    for(let i=2;i<lake.outer.length;i+=6) {
      const p=lake.outer[i],y=lake.walkY;
      if(lake.stairs.some(s=>Math.hypot(p[0]-s.foot[0],p[1]-s.foot[1])<4))continue;
      this.box(0.10,2.15,0.10,this.rail,p[0],y+1.075,p[1]);
      this.box(0.32,0.42,0.32,this.light,p[0],y+2.25,p[1]);
      this.box(0.40,0.09,0.40,this.rail,p[0],y+2.50,p[1]);
    }
  }

  flush() {
    for(const [material,list] of this.pending) {
      const geometry=mergeGeometries(list,false);list.forEach(g=>g.dispose());
      const mesh=new THREE.Mesh(geometry,material);mesh.name='ming-lake-'+(material===this.water?'water':material===this.grass?'banks':material===this.paving?'promenade':material===this.stone?'stairs':'detail');mesh.receiveShadow=true;if(material===this.water||material===this.grass)mesh.userData.keepGeometry=true;
      mesh.castShadow=material!==this.grass && material!==this.water;this.group.add(mesh);
    }
    this.pending.clear();
  }
}
