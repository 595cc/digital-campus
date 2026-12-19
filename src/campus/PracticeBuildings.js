import * as THREE from 'three';
import { Architecture } from './Architecture.js';

// Additional roofs traced independently of OSM. The across-road elevations, truss
// spacing and number of storeys are approximations from the campus aerial tour.
export class PracticeBuildings extends Architecture {
  constructor(b) {
    const [a,c]=b.polygon;
    const angle=Math.atan2(a[1]-c[1],c[0]-a[0]);
    super(b,angle);
    const cos=Math.cos(angle),sin=Math.sin(angle);
    const local=b.polygon.slice(0,-1).map(([x,z])=>[(x-b.x)*cos-(z-b.z)*sin,(x-b.x)*sin+(z-b.z)*cos]);
    this.tiles=this.material(0x4f6775);
    this.sandstone=this.material(0xd4b78a);
    if(b.id==='S01'||b.id==='S04')this.courtyard(local);
    else this.workshop(local);
    this.finish();
  }
  courtyard(points) {
    const {height:h,id,floors}=this.building;
    const shape=new THREE.Shape(points.map(([x,z])=>new THREE.Vector2(x,-z)));
    const brick=id==='S01';
    const solid=(mat,base,height,label)=>{
      const g=new THREE.ExtrudeGeometry(shape,{depth:height,bevelEnabled:false});
      g.rotateX(-Math.PI/2);g.translate(0,base,0);
      this.add(new THREE.Mesh(g,mat),label);
    };
    solid(this.base,0,.58,'plinth');
    solid(brick?this.wall:this.sandstone,.58,h-.58,'body');
    solid(brick?this.tiles:this.wall,h,.22,'top');
    const step=h/floors;
    points.forEach(([x,z],i)=>{
      const [u,v]=points[(i+1)%points.length],dx=u-x,dz=v-z;
      const length=Math.hypot(dx,dz);
      const put=(m,t,y,off,w,ht,d)=>this.box(m,x+t*dx+dz*off/length,y,z+t*dz-dx*off/length,w,ht,d,Math.atan2(-dz,dx));
      put(this.trim,.5,h+.19,0,length+.18,.39,.28);
      if(length<4)return;
      const n=Math.max(1,Math.round(length/3.55));
      for(let j=0;j<n;j++) {
        const t=(j+.5)/n;
        for(let k=0;k<floors;k++) {
          const y=k*step;
          put(this.darkGlass,t,y+1,.015,2.1,2.1,.14);
          put(this.glass,t,y+1.1,.096,1.91,1.9,.08);
          put(this.frame,t,y+1.1,.15,.084,1.9,.07);
          put(this.trim,t,y+.9,.12,2.3,.12,.31);
        }
      }
      for(let f=1;f<floors;f++)put(this.trim,.5,step*f,.14,length+.15,.23,.34);
    });
    if(brick){
      // Partly glazed canopy inside the L-shaped recess, inspired by the tea school court.
      this.box(this.darkGlass,-5,.38,3.44,8,3.3,.87);
      this.box(this.glass,-4,3.85,6.15,15,.22,6.2);
      for(let j=-10;j<=3;j+=2)this.box(this.frame,j,3.58,6.15,.12,.27,6.25);
      for(const x of [-10,2]) this.box(this.frame,x,0,9.2,.18,3.76,.18);
    }else{
      this.hip(this.wall,-3,-1,h+.38,15,17,1.6,5);
      this.box(this.darkGlass,-1.6,.32,6.03,5,4,.4);
      for(const x of [-3.25,3.25])this.box(this.trim,x,0,9.95,.84,6.1,.93);
      this.box(this.sandstone,0,6.08,8.15,9,1.65,4.8);
      this.sign('建筑教学模型',0,6.88,10.59,7.6,1,0,'#fff9df');
    }
  }
  workshop(points) {
    const w=Math.hypot(points[0][0]-points[1][0],points[0][1]-points[1][1]);
    const d=Math.hypot(points[1][0]-points[2][0],points[1][1]-points[2][1]);
    const h=this.building.height, twin=this.building.id==='S05';
    this.box(this.base,0,0,0,w,.51,d);
    this.box(this.trim,0,.5,0,w,h-1.91,d);
    const n=Math.max(2,Math.round(d/6));
    for(const sign of [-1,1]) {
      for(let j=0;j<n;j++) {
        const z=((j+.5)/n-.5)*d;
        this.box(this.frame,w*sign/2,.45,z-d/(2*n),.27,h-1.8,.31);
        this.box(this.glass,w*sign/2,1.46,z,.19,2.18,d/n-.96);
      }
    }
    const mat=twin?this.trim:this.building.id==='S03'?this.wall:this.tiles;
    for(let i=0;i<(twin?2:1);i++){
      const len=twin?d/2:d;
      const z=twin?(i-.5)*len:0;
      const rise=1.42;
      const inclination=Math.atan2(rise,w/2);
      for(const sign of [-1,1]){
        const g=new THREE.BoxGeometry(Math.hypot(w/2,rise)+.55,.21,len+.24);
        g.rotateZ(-inclination*sign);g.translate(w/4*sign,h-rise/2,z);
        this.add(new THREE.Mesh(g,mat),'gable');
      }
      for(const sign of [-1,1]) {
        const g=new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-w/2,0),new THREE.Vector2(w/2,0),new THREE.Vector2(0,rise)]),{depth:.18,bevelEnabled:false});
        g.translate(0,h-rise,z+sign*len/2-.09);
        this.add(new THREE.Mesh(g,this.trim),'gable-end');
      }
    }
    this.box(this.darkGlass,0,.26,-d/2,w*.34,3.37,.2);
  }
}
