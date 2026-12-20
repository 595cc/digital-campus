import * as THREE from 'three';
import { Architecture } from './Architecture.js';
import { brickSurface } from './FacadeTextures.js';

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
    if(b.id==='S01'){
      // 实景（校方VR「茗传楼」庭院）：橙红砖墙 + 米白线脚 + 绿灰玻璃雨棚 + 右侧橙色木格栅连廊 + 黄底茶文化招牌墙
      const bs=brickSurface({cols:4,rows:14,seed:721,colors:['#c85d3f','#bb5238','#d06a4b','#b04a32','#c75f43'],mortar:'#d8c6b0'});
      this.wall=new THREE.MeshStandardMaterial({map:bs.map,roughnessMap:bs.roughnessMap,bumpMap:bs.bumpMap,bumpScale:.8,roughness:1,envMapIntensity:.4,side:THREE.DoubleSide});
      this.canopyGlass=new THREE.MeshStandardMaterial({color:0x9dbcb0,roughness:.15,metalness:.35,envMapIntensity:4.6,side:THREE.DoubleSide});
      this.canopyGlass.userData.surface='glass';
      this.woodSlat=this.material(0xc9743a,.8);
      this.steel=this.material(0x2c3336,.5);
      this.signBoard=this.material(0xe6c363,.7);
      this.signPost=this.material(0x5a4632,.6);
    } else if(b.id==='S04'){
      // 实景（校方VR「建工实训基地」实体比例建筑教学模型）：红砖墙 + 砂岩柱/线脚/门廊 + 顶部蓝玻璃带 + 深红底白字双行招牌
      const bs=brickSurface({cols:4,rows:14,seed:913,colors:['#a24e36','#964730','#ad563c','#8c412c','#9e4c34'],mortar:'#c6b49e'});
      this.wall=new THREE.MeshStandardMaterial({map:bs.map,roughnessMap:bs.roughnessMap,bumpMap:bs.bumpMap,bumpScale:.8,roughness:1,envMapIntensity:.4,side:THREE.DoubleSide});
      this.sandstone=this.material(0xcfbb9b,.84);
      this.blueGlass=new THREE.MeshStandardMaterial({color:0x3a6f9c,roughness:.12,metalness:.55,envMapIntensity:5.2,side:THREE.DoubleSide});
      this.blueGlass.userData.surface='glass';
      this.signBase=this.material(0x7a2f22,.75);
    }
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
    solid(this.wall,.58,h-.58,'body');
    solid(brick?this.tiles:this.roof,h,.22,'top');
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
      // 实景庭院入口：绿灰玻璃雨棚（深钢肋 + 钢柱）+ 雨棚下入口玻璃门
      this.box(this.darkGlass,-5,.38,3.44,8,3.3,.87);
      this.box(this.canopyGlass,-4,3.85,6.15,15,.22,6.2);
      for(let j=-10;j<=3;j+=2)this.box(this.steel,j,3.58,6.15,.12,.27,6.25);
      for(const x of [-10,2]) this.box(this.steel,x,0,9.2,.18,3.76,.18);
      // 黄底茶文化招牌墙（内院西侧墙面，面向庭院）
      this.box(this.signBoard,0.95,1.35,10.6,.18,2.3,4.4);
      for(let k=-2;k<=2;k++) this.box(this.signPost,1.07,1.75,10.6+k*.8,.06,1.5,.24);
      // 右侧橙色木格栅连廊（内院东侧单层廊：深色底槛 + 黑框玻璃 + 橙色竖格栅）
      this.box(this.steel,12.2,0,10.75,2.2,.35,11.5);
      this.box(this.darkGlass,13.15,.35,10.75,.16,3.0,11.5);
      this.box(this.steel,12.2,3.3,10.75,2.5,.26,11.8);
      for(let z=5.2;z<16.5;z+=.42) this.box(this.woodSlat,11.12,.35,z,.16,3.05,.14);
    }else{
      // 实景「实体比例建筑教学模型」：平顶 + 屋顶蓝玻璃带 + 砂岩门廊柱 + 深红底双行白字招牌
      this.box(this.blueGlass,-1.5,h+.3,1.5,13.5,1.25,3.2);
      this.box(this.sandstone,-1.5,h+1.6,1.5,13.9,.22,3.6);
      this.box(this.darkGlass,-1.6,.32,6.03,5,4,.4);
      for(const x of [-3.25,3.25])this.box(this.sandstone,x,0,9.95,.84,6.1,.93);
      this.box(this.sandstone,0,6.08,8.15,9,1.65,4.8);
      this.box(this.signBase,0,5.98,10.62,9.8,2.0,.14);
      this.sign('九江职业大学建筑工程学院',0,7.65,10.72,5.4,.52,0,'#fff6e0');
      this.sign('实体比例建筑教学模型',0,6.75,10.72,9.0,1.02,0,'#fff9df');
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
