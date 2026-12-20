import * as THREE from 'three';
import { Dormitory } from './Dormitory.js';
import {
  brickSurface, glassSurface, windowGlassSurface, plasterSurface,
} from './FacadeTextures.js';

// 学生宿舍/板楼还原模板：依据用户实拍 G2（dormitory-c2.jpg）与宿舍立面（dormitory-facade.jpg）。
// 红砖山墙 + 米白格构柱/层间带 + 灰水泥窗间墙 + 深灰铝框蓝灰窗 + 竖向空调机位列 +
// 通高蓝玻璃楼梯间 + 屋面不锈钢栏杆/镂空构架。
// 材质：FacadeTextures 的程序化 PBR 贴图（颜色+粗糙度+凹凸），不套统一调色板。
export class PhotoDormitory extends Dormitory {
  constructor(buildings, options = {}) {
    super(buildings, options);
    this.customFinish = true; // 自带写实材质，跳过 finishArchitecture 的统一调色板
  }

  ensureMaterials() {
    if (this.dormMatsReady) return;
    this.dormMatsReady = true;
    const brickSet = brickSurface({
      cols: 4, rows: 14, seed: 61,
      colors: ['#8f5348', '#96594d', '#86493e', '#9a5e52', '#834539', '#915549'],
      mortar: '#b9ac9f',
    });
    const creamSet = plasterSurface({ base: '#dcd5c7', seed: 41 });
    const creamLight = plasterSurface({ base: '#e6e0d4', seed: 43, streak: 'rgba(84,72,56,0.05)' });
    const graySet = plasterSurface({ base: '#a9a69e', seed: 47, rough: 0.9 });
    const roofSet = plasterSurface({ base: '#b4b1a9', seed: 53, rough: 0.95 });
    const baseSet = plasterSurface({ base: '#9b978f', seed: 59, rough: 0.9 });
    const glassSet = windowGlassSurface({});
    const curtainSet = glassSurface({});
    const mat = (opts) => new THREE.MeshStandardMaterial({
      roughness: 1, metalness: 0, side: THREE.DoubleSide, ...opts,
    });
    this.wall = mat({ ...brickSet, bumpScale: 0.8, envMapIntensity: 0.4 }); // 红砖外墙
    this.wallLight = mat({ ...creamSet, envMapIntensity: 0.45 }); // 格构柱、阳台隔板、设备房
    this.trim = mat({ ...creamLight, envMapIntensity: 0.55 }); // 层间带、窗台、栏杆压顶
    this.infill = mat({ ...graySet, envMapIntensity: 0.4 }); // 窗间凹进的水泥墙
    this.frame = mat({ color: 0x56626c, roughness: 0.42, metalness: 0.5, envMapIntensity: 3.0 }); // 深灰铝窗框
    this.rail = mat({ color: 0xd2d5d7, roughness: 0.32, metalness: 0.5, envMapIntensity: 3.4 }); // 屋面不锈钢栏杆
    this.ac = mat({ color: 0xe6e5e0, roughness: 0.5, metalness: 0.25, envMapIntensity: 2.0 }); // 空调外机
    this.fan = mat({ color: 0x8d9499, roughness: 0.5, metalness: 0.45, envMapIntensity: 2.2 }); // 外机风扇格栅
    this.redFrame = mat({ ...creamSet, color: 0x9c5647, envMapIntensity: 0.35 }); // 屋面镂空构架（红棕）
    this.glass = new THREE.MeshStandardMaterial({
      ...glassSet, roughness: 1.0, metalness: 0.55, envMapIntensity: 5.2, side: THREE.DoubleSide,
    });
    this.glass.userData.surface = 'glass';
    this.darkGlass = new THREE.MeshStandardMaterial({
      ...curtainSet, roughness: 1.0, metalness: 0.55, envMapIntensity: 5.5, side: THREE.DoubleSide,
    });
    this.darkGlass.userData.surface = 'glass';
    this.roof = mat({ ...roofSet, envMapIntensity: 0.35 });
    this.base = mat({ ...baseSet, envMapIntensity: 0.35 });
    this.serviceBlue ||= mat({ color: 0x7fb0c6, roughness: 0.55, metalness: 0.15, envMapIntensity: 1.6 });
    this.arrayMat ||= mat({ color: 0x3f5364, roughness: 0.32, metalness: 0.45, envMapIntensity: 3.0 });
  }

  buildOne(building) {
    if (building.kind !== 'dormitory' && !/^[ABCDG]\d+$/.test(building.name || '')) return super.buildOne(building);
    this.ensureMaterials();
    this.building = building;
    this.pending = new Map();
    this.inner = new THREE.Group();
    this.inner.name = 'photo-dormitory-' + building.id;
    this.inner.position.set(building.x, 0, building.z);
    this.group.add(this.inner);
    this.infill ||= new THREE.MeshStandardMaterial({ color: 0xded7c7, roughness: 0.95 });
    this.frame ||= new THREE.MeshStandardMaterial({ color: 0x536571, roughness: 0.72, side: THREE.DoubleSide });
    const poly = [];
    for (const [x,z] of building.polygon) {
      const p = [x-building.x,z-building.z];
      if (!poly.length || Math.hypot(p[0]-poly.at(-1)[0],p[1]-poly.at(-1)[1]) > 0.75) poly.push(p);
    }
    if (Math.hypot(poly[0][0]-poly.at(-1)[0],poly[0][1]-poly.at(-1)[1]) < 0.75) poly.pop();
    const center = poly.reduce((s,p)=>[s[0]+p[0]/poly.length,s[1]+p[1]/poly.length],[0,0]);
    const edges = poly.map((a,i)=>{
      const b=poly[(i+1)%poly.length], dx=b[0]-a[0], dz=b[1]-a[1], len=Math.hypot(dx,dz);
      let nx=-dz/len,nz=dx/len;
      if(nx*((a[0]+b[0])/2-center[0])+nz*((a[1]+b[1])/2-center[1])<0){nx=-nx;nz=-nz;}
      return {a,b,dx,dz,len,nx,nz,rot:Math.atan2(-dz,dx),at:(t,off=0)=>[a[0]+dx*t+nx*off,a[1]+dz*t+nz*off]};
    }).filter(e=>e.len>4);
    const max = Math.max(...edges.map(e=>e.len));
    const longs = edges.filter(e=>e.len>max*0.65).sort((a,b)=>b.nz-a.nz);
    const ends = edges.filter(e=>e.len<=max*0.65);
    const roofY=building.height, floors=building.floors;
    const open=building.openBase||0, storeys=roofY-open, floorH=storeys/floors;
    this.extrude(poly,0.3,this.base,0);
    if(open) {
      for (const e of longs) for(let i=0;i<9;i++) {
        this.photoBox(e,1+(e.len-2)*i/8,-.65,.58,open,.64,open/2);
      }
      this.extrude(poly,.25,this.trim,open-.25);
      this.extrude(poly,storeys,this.wall,open);
    } else this.extrude(poly,roofY-.3,this.wall,.3);
    this.raised=open;
    for(const edge of longs) this.photoFacade(edge,floors,floorH,storeys);
    for(const edge of ends) this.photoEnd(edge,floors,floorH);
    this.raised=0;
    this.photoRoof(poly,edges,longs[0],roofY);
    this.photoEntrance(longs[1]||longs[0]);
    this.flush();
    this.profiles ||= [];
    this.profiles.push({id:building.id,name:building.name,floors,roof:'flat-terrace-open-frame',facade:'paired-windows-ac-niches',balconies:'end-only'});
  }

  photoBox(edge,u,off,w,h,d,y,material=this.trim) {
    const p=edge.at(u/edge.len,off);
    this.box(w,h,d,material,p[0],y+(this.raised||0),p[1],edge.rot);
  }

  photoFacade(edge,floors,floorH,roofY) {
    const cap=Math.min(4.0,edge.len*0.075), modules=Math.max(4,Math.round((edge.len-2*cap)/5.2));
    const pitch=(edge.len-2*cap)/modules, stair=Math.min(modules-2,Math.round(modules*0.68));
    edge.photoEntry=(cap+(stair+0.5)*pitch)/edge.len;
    for(let k=0;k<modules;k++) {
      const u=cap+(k+0.5)*pitch;
      this.photoBox(edge,u-pitch/2,0.23,0.28,roofY,0.46,roofY/2);
      if(k===stair) {
        const w=pitch-0.38, bottom=0.32, h=roofY-bottom;
        this.photoBox(edge,u,0.15,w,h,0.10,bottom+h/2,this.darkGlass);
        for(const offset of [-w/2,0,w/2]) this.photoBox(edge,u+offset,0.235,0.075,h,0.11,bottom+h/2,this.frame);
        for(let i=0;i<=floors*2;i++) this.photoBox(edge,u,0.24,w,0.065,0.11,bottom+i*(h/(floors*2)),this.frame);
        continue;
      }
      for(let f=0;f<floors;f++) {
        const y=f*floorH, winH=Math.min(1.95,floorH-1.15), sill=y+0.88;
        this.photoBox(edge,u,0.10,pitch-0.25,floorH-0.46,0.18,y+floorH/2,this.infill);
        this.photoBox(edge,u,0.26,pitch,0.44,0.52,y+0.12);
        this.photoBox(edge,u,0.17,0.82,floorH-0.45,0.16,y+floorH/2,this.base);
        const ww=Math.min(1.65,pitch*0.32);
        for(const side of [-1,1]) {
          const wu=u+side*pitch*0.265;
          this.photoBox(edge,wu,0.225,ww,winH,0.075,sill+winH/2,this.glass);
          for(const x of [-ww/2,0,ww/2]) this.photoBox(edge,wu+x,0.28,0.055,winH+0.10,0.10,sill+winH/2,this.frame);
          for(const ybar of [sill,sill+winH-0.36,sill+winH]) this.photoBox(edge,wu,0.28,ww+0.08,0.055,0.10,ybar,this.frame);
          this.photoBox(edge,wu,0.32,ww+0.18,0.09,0.34,sill-0.06);
        }
        const units=f===0?1:2;
        for(let unit=0;unit<units;unit++) {
          const acY=y+0.94+unit*0.78;
          this.photoBox(edge,u,0.45,0.73,0.54,0.36,acY,this.ac);
          const fan=new THREE.CircleGeometry(0.16,16);
          fan.rotateY(edge.rot);
          const p=edge.at(u/edge.len,0.645);
          fan.translate(p[0],acY+this.raised,p[1]);
          this.push(fan,this.fan);
          this.photoBox(edge,u-0.20,0.66,0.025,0.36,0.035,acY);
        }
      }
    }
    for(const u of [cap,edge.len-cap]) this.photoBox(edge,u,0.23,0.35,roofY,0.46,roofY/2);
    for(const u of [cap/2,edge.len-cap/2]) for(let f=0;f<floors;f++) {
      const h=Math.min(1.8,floorH-1.2), y=f*floorH+0.9+h/2;
      this.photoBox(edge,u,0.08,Math.min(1.45,cap*0.55),h,0.12,y,this.darkGlass);
    }
    this.photoBox(edge,edge.len/2,0.23,edge.len+0.12,0.55,0.50,roofY-0.16);
  }

  photoRail(edge,u,off,width,y,height=1.0) {
    for(const level of [0.1,height]) this.photoBox(edge,u,off,width,0.045,0.05,y+level,this.rail);
    const bars=Math.max(2,Math.ceil(width/0.36));
    for(let i=0;i<=bars;i++) this.photoBox(edge,u-width/2+width*i/bars,off,0.035,height,0.035,y+height/2,this.rail);
  }

  photoEnd(edge,floors,floorH) {
    const u=edge.len*(this.raised ? .56 : .76), width=Math.min(2.4,edge.len*.18);
    const label=edge.at(.29,.16);
    const id=this.building.name;
    const canvas=document.createElement('canvas');
    canvas.width=210;canvas.height=116;
    const ctx=canvas.getContext('2d');
    ctx.textAlign='center';ctx.fillStyle='#333a40'; // 实拍 G2：砖墙上的深灰金属字
    ctx.font='bold 94px "Microsoft YaHei",sans-serif';
    ctx.fillText(id,105,92);
    const texture=new THREE.CanvasTexture(canvas);
    texture.colorSpace=THREE.SRGBColorSpace;
    const plate=new THREE.Mesh(new THREE.PlaneGeometry(2.6,1.46),new THREE.MeshBasicMaterial({map:texture,transparent:true,depthWrite:false}));
    plate.position.set(label[0],floorH*2.48+this.raised,label[1]);
    plate.rotation.y=Math.atan2(edge.nx,edge.nz);
    this.add(plate);
    plate.castShadow=false;
    for(let f=0;f<floors;f++) {
      const y=f*floorH;
      const ew=width*0.68;
      if(!this.raised && f!==2) {
        this.photoBox(edge,edge.len*.32,.08,1.05,1.7,.10,y+1.75,this.glass);
        for(const x of [-0.525,0.525]) this.photoBox(edge,edge.len*.32+x,.14,.05,1.76,.15,y+1.75,this.frame);
        for(const yy of [1.75-0.85,1.75+0.85]) this.photoBox(edge,edge.len*.32,.14,1.10,.05,.15,y+yy,this.frame);
      }
      this.photoBox(edge,u,0.08,ew,2.2,0.12,y+1.4,this.glass);
      for(const x of [-ew/2,0,ew/2]) this.photoBox(edge,u+x,0.15,0.055,2.24,0.16,y+1.4,this.frame);
      for(const yy of [0.3,1.4,2.48]) this.photoBox(edge,u,0.15,ew+0.06,0.055,0.16,y+yy,this.frame);
      if(f===0) continue;
      this.photoBox(edge,u,0.65,width+0.25,0.18,1.5,y+0.08);
      this.photoRail(edge,u,1.37,width,y+0.2);
      for(const side of [-1,1]) {
        this.photoBox(edge,u+side*width/2,0.78,0.05,0.05,1.2,y+1.2,this.frame);
        for(let j=0;j<5;j++) this.photoBox(edge,u+side*width/2,0.22+j*0.26,0.035,1.0,0.035,y+0.7,this.frame);
      }
    }
  }

  photoRoof(poly,edges,edge,roofY) {
    this.extrude(poly,0.24,this.roof,roofY-0.20);
    for(const e of edges) {
      this.photoBox(e,e.len/2,-0.04,e.len,0.24,0.26,roofY+0.16);
      this.photoRail(e,e.len/2,-0.03,e.len-0.1,roofY+0.28,0.95);
    }
    // 照片中的镂空长构架：真实梁柱与空隙，不能用整块坡屋面代替。
    const start=0.8,end=edge.len-0.8, top=roofY+2.65;
    for(const off of [-1.0,-4.0]) {
      this.photoBox(edge,edge.len/2,off,end-start,0.36,0.34,top,this.redFrame);
      const bays=Math.max(3,Math.round((end-start)/6.8));
      for(let i=0;i<=bays;i++) this.photoBox(edge,start+(end-start)*i/bays,off,0.32,2.5,0.32,roofY+1.25);
    }
    const count=Math.max(3,Math.round((end-start)/6.8));
    for(let i=0;i<=count;i++) this.photoBox(edge,start+(end-start)*i/count,-2.5,0.28,0.28,3.3,top);
    // G 区屋面一排浅蓝色设备，D 区两列深色阵列。设备功能不作判断。
    const block=this.building.name[0];
    if (block==='G') {
      this.serviceBlue ||= new THREE.MeshStandardMaterial({color:0x88bdd4, roughness:.53});
      for(let i=0;i<6;i++) {
        const at=edge.len*.26+3.55*i;
        this.photoBox(edge,at,-10,3,1.4,4.6,roofY+.74,this.serviceBlue);
        this.photoBox(edge,at,-10,3.12,.11,4.72,roofY+1.49,this.trim);
      }
    }
    if (block==='D' || block==='B' || block==='A') {
      this.arrayMat ||= new THREE.MeshStandardMaterial({color:0x405465,roughness:.51});
      for(const offset of block==='D'?[-7,-11.7]:[-9.2])for(let i=0;i<13;i++){
        this.photoBox(edge,edge.len*(i+1)/14,offset,edge.len/14-.1,.22,3.2,roofY+.15,this.arrayMat);
      }
    }
    const u=edge.photoEntry*edge.len;
    this.photoBox(edge,u,-2.9,3.1,2.15,3.4,roofY+1.075,this.wallLight);
    this.photoBox(edge,u,-2.9,3.5,0.18,3.8,roofY+2.24);
    this.photoBox(edge,u,-1.16,2.3,1.1,0.08,roofY+1.3,this.darkGlass);
  }

  photoEntrance(edge) {
    const u=(edge.photoEntry||0.5)*edge.len;
    if(this.building.openBase)this.photoBox(edge,u,-3,4.3,2.45,5.95,1.225,this.wall);
    this.photoBox(edge,u,0.30,3.4,2.6,0.16,1.65,this.darkGlass);
    this.photoBox(edge,u,1.1,4.8,0.20,2.4,3.2);
    this.photoBox(edge,u,1.1,4.8,0.46,2.4,0.23,this.base);
    this.photoBox(edge,u,2.6,5.4,0.30,0.6,0.15,this.base);
    this.photoBox(edge,u,3.15,5.8,0.22,0.5,0.11,this.base);
    const p=edge.at(u/edge.len,0.28);
    this.buildSign(this.building.name||this.building.id,p[0],3.85,p[1],Math.atan2(edge.nx,edge.nz));
  }
}
