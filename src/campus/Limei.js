import * as THREE from 'three';

import { splitLimei, hallHeight } from './LimeiPlan.js';

// 校方「立美楼」能数出西端六排窗。鸟瞰二显示音乐厅低于教学翼。
const PLINTH=.6, PARAPET=.93;
export class Limei {
  constructor(building) {
    this.group = new THREE.Group();
    this.meshes = [];
    this.building = building;

    this.wall = new THREE.MeshStandardMaterial({ color: 0xe7e4dd, roughness: 0.92, side: THREE.DoubleSide });
    this.trim = new THREE.MeshStandardMaterial({ color: 0xf7f6f2, roughness: 0.86, side: THREE.DoubleSide });
    this.glass = new THREE.MeshStandardMaterial({ color: 0x98a4aa, roughness: 0.28, metalness: 0.22 });
    this.darkGlass = new THREE.MeshStandardMaterial({ color: 0x59666d, roughness: 0.36, metalness: 0.16 });
    this.roof = new THREE.MeshStandardMaterial({ color: 0xa9adad, roughness: 0.95, side: THREE.DoubleSide });
    this.base = new THREE.MeshStandardMaterial({ color: 0xb8b7b2, roughness: 0.95, side: THREE.DoubleSide });

    this.group.position.set(building.x, 0, building.z);
    this.poly = building.polygon.map(([x, z]) => [x - building.x, z - building.z]);
    this.centroid = centroid(this.poly);

    this.build();
  }

  add(mesh) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = this.building;
    this.group.add(mesh);
    this.meshes.push(mesh);
    return mesh;
  }

  // 把平面多边形竖向拉伸
  extrude(points, height, material, y0) {
    const shape = new THREE.Shape();
    const pts = ensureCCW(points.map(([x, z]) => [x, -z]));
    shape.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
    const mesh = new THREE.Mesh(geo, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = y0;
    return this.add(mesh);
  }

  build() {
    const {main,hall}=splitLimei(this.poly);
    this.curtain=new THREE.MeshStandardMaterial({color:0x276690,roughness:.24,metalness:.2});
    this.pv=new THREE.MeshStandardMaterial({color:0x36445b,roughness:.52});
    this.extrude(this.poly,PLINTH,this.base,0);
    this.wing(main,this.building.height,6,false);
    this.wing(hall,hallHeight,2,true);
    this.box(3.4,1.2,3,this.trim,12,PLINTH+this.building.height+.8,-10).name='U02-roof-equipment';
  }

  wing(poly,height,floors,low) {
    const top=PLINTH+height+.2, fh=height/floors;
    this.extrude(poly,height,this.wall,PLINTH);
    this.extrude(poly,.2,this.roof,top-.2).name=low?'U02-music-roof':'U02-roof-slab';
    const winding=Math.sign(poly.reduce((sum,[x,z],i)=>{
      const q=poly[(i+1)%poly.length]; return sum+x*q[1]-z*q[0];
    },0));
    for(let i=0;i<poly.length;i++){
      const [x,z]=poly[i], [u,v]=poly[(i+1)%poly.length];
      const dx=u-x,dz=v-z,l=Math.hypot(dx,dz);
      if(l<.08)continue;
      const nx=winding*dz/l,nz=-winding*dx/l;
      const rot=Math.atan2(-dz,dx);
      const on=(mat,t,out,y,w,h,d)=>this.box(w,h,d,mat,x+t*dx+nx*out,y,z+t*dz+nz*out,rot);
      if(!(low&&i===poly.length-1))on(this.wall,.5,0,top+PARAPET/2,l+.13,PARAPET,.34).name='U02-parapet-'+i;
      if(low && i===poly.length-1)continue;
      const westEnd=!low && i===11, curtain=!low && i===12;
      const cols=westEnd?5:Math.max(1,Math.round(l/(curtain?1.82:3.94)));
      for(let f=0;f<floors;f++){
        if(!low&&i===14&&f*fh<hallHeight)continue;
        const y=PLINTH+f*fh;
        if(!westEnd && !low)on(this.trim,.5,.09,y+fh-.21,l+.01,.22,.34);
        if(low && f===1)continue;
        for(let k=0;k<cols;k++){
          if(westEnd&&k===4)continue;
          const t=(k+.5)/cols, w=westEnd?1.65:l/cols*(low ? .63:curtain ? .99:.75);
          const wh=westEnd?1.96:curtain?fh-.29:low?3:2.48;
          on(curtain?this.curtain:this.glass,t,.08,y+fh*.5,w,wh,.18);
          on(this.darkGlass,t,.17,y+fh*.5+.46,w,.075,.10);
          on(this.darkGlass,t,.17,y+fh*.5,.073,wh,.10);
          if(!westEnd&&!low)on(curtain?this.darkGlass:this.trim,k/cols,.21,y+fh/2,curtain ? .09:.35,fh,.36);
        }
      }
      if(westEnd)this.buildSign(x+.87*dx+nx*.33,15.7,z+.87*dz+nz*.33,Math.atan2(nx,nz));
      if(!low && [5,9,10,13].includes(i)){
        const n=Math.floor(l/3.7);
        for(let j=0;j<n;j++)on(this.pv,(j+.5)/n,-4.3,top+.12,l/n-.19,.24,5.7).name='U02-pv';
      }
    }
  }

  box(w, h, d, material, x, y, z, rotY = 0) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    return this.add(mesh);
  }

  buildSign(x, y, z, rotY) {
    const canvas = document.createElement('canvas');
    canvas.width = 192;
    canvas.height = 640;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = '800 150px "Microsoft YaHei", "Noto Serif SC", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff5df';
    [...'立美楼'].forEach((v,i)=>ctx.fillText(v,96,110+i*207));
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.93, 6.5), material);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    this.add(mesh);
  }
}

function centroid(pts) {
  let x = 0;
  let z = 0;
  for (const [px, pz] of pts) {
    x += px;
    z += pz;
  }
  return [x / pts.length, z / pts.length];
}

function ensureCCW(pts) {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    area += x1 * y2 - x2 * y1;
  }
  return area < 0 ? pts.slice().reverse() : pts;
}
