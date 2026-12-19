import * as THREE from 'three';
import { heightAt } from './Terrain.js';
import { siteSurfaceGeometry } from './SiteSurface.js';
import { basketballCourtLayout, courtCellPolygon, courtWorldPoint } from './CourtLayout.js';

export const COURT_LEVELS = Object.freeze({ base: 0.30, cell: 0.44, paint: 0.452, bottom: 0.13 });
const rectangle = (w, d) => [[-w/2,-d/2],[w/2,-d/2],[w/2,d/2],[-w/2,d/2]];

// 白线与面层共用地形细分间距；窄带按斜接角点连接，避免转角缺口。
function stripeParts(points, width, closed) {
  const half = width / 2;
  const edges = points.map((p, i) => {
    const prev = points[closed ? (i + points.length - 1) % points.length : Math.max(0, i - 1)];
    const next = points[closed ? (i + 1) % points.length : Math.min(points.length - 1, i + 1)];
    const normal = (a, b) => { const dx=b[0]-a[0], dz=b[1]-a[1], len=Math.hypot(dx,dz)||1; return [-dz/len,dx/len]; };
    let a=normal(prev,p), b=normal(p,next);
    if(!closed && i===0) a=b;
    if(!closed && i===points.length-1) b=a;
    const den=Math.max(0.25,1+a[0]*b[0]+a[1]*b[1]);
    const nx=(a[0]+b[0])*half/den, nz=(a[1]+b[1])*half/den;
    return [[p[0]+nx,p[1]+nz],[p[0]-nx,p[1]-nz]];
  });
  return Array.from({length:closed?points.length:points.length-1},(_,i)=>{
    const j=(i+1)%points.length;
    return {outer:[edges[i][0],edges[j][0],edges[j][1],edges[i][1]],holes:[]};
  });
}

function sideGeometry(ring, bottom, top) {
  const positions=[];
  for(let i=0;i<ring.length;i++) {
    const a=ring[i], b=ring[(i+1)%ring.length], count=Math.max(1,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/2));
    const at=(t,lift)=>{const x=a[0]+(b[0]-a[0])*t,z=a[1]+(b[1]-a[1])*t;return [x,heightAt(x,z)+lift,z];};
    for(let k=0;k<count;k++) {const p=at(k/count,top),q=at((k+1)/count,top),r=at((k+1)/count,bottom),s=at(k/count,bottom);positions.push(...p,...q,...r,...p,...r,...s);}
  }
  const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geometry.computeVertexNormals();return geometry;
}

export class SportsCourts {
  constructor(parent, courts) {
    this.group=new THREE.Group();this.group.name='sports-courts';parent.add(this.group);this.sites=[];
    this.paint=new THREE.MeshStandardMaterial({color:0xf2f3ed,roughness:0.95});
    this.equipment=new THREE.MeshStandardMaterial({color:0xd6d9d5,roughness:0.82,metalness:0.12});
    this.rim=new THREE.MeshStandardMaterial({color:0xd58c4d,roughness:0.72,metalness:0.18});
    this.net=new THREE.MeshStandardMaterial({color:0x46504d,roughness:0.95,side:THREE.DoubleSide});
    for(const court of courts) this.addSite(court);
  }

  mesh(parent, name, geometry, material) {
    const mesh=new THREE.Mesh(geometry,material);mesh.name=name;mesh.receiveShadow=true;parent.add(mesh);return mesh;
  }

  addSite(data) {
    const group=new THREE.Group();group.name='court-'+data.id;this.group.add(group);
    const colors=data.kind==='tennis'?[0x4f7d57,0x4a6fa0]:[0xa8664e,0x8f9d86];
    const baseMaterial=new THREE.MeshStandardMaterial({color:colors[0],roughness:1,side:THREE.DoubleSide});
    const cellMaterial=new THREE.MeshStandardMaterial({color:colors[1],roughness:0.95,side:THREE.DoubleSide});
    const base=this.mesh(group,'court-'+data.id+'-base',siteSurfaceGeometry([{outer:data.polygon,holes:[]}],(x,z)=>heightAt(x,z)+COURT_LEVELS.base),baseMaterial);
    this.mesh(group,'court-'+data.id+'-edge',sideGeometry(data.polygon,COURT_LEVELS.bottom,COURT_LEVELS.base),baseMaterial);
    const site={data,group,base,cells:[]};this.sites.push(site);
    data.cells.forEach((data,index)=>{
      const name=group.name+'-'+index,polygon=courtCellPolygon(data);
      const surface=this.mesh(group,name+'-surface',siteSurfaceGeometry([{outer:polygon,holes:[]}],(x,z)=>heightAt(x,z)+COURT_LEVELS.cell),cellMaterial);
      this.mesh(group,name+'-edge',sideGeometry(polygon,COURT_LEVELS.base-0.01,COURT_LEVELS.cell),cellMaterial);
      const cell={data,surface,polygon,equipment:[],layout:null};site.cells.push(cell);
      const paint=[];
      const mark=(points,closed=false,width=0.12)=>paint.push(...stripeParts(points,width,closed).map(part=>({outer:part.outer.map(p=>courtWorldPoint(data,p)),holes:[]})));
      mark(rectangle(data.w,data.d),true,0.14);
      if(site.data.kind==='tennis') {
        const alongX=data.w>=data.d, halfL=Math.max(data.w,data.d)/2, halfW=Math.min(data.w,data.d)/2;
        const p=(across,along)=>alongX?[along,across]:[across,along];
        for(const across of [-8.23/2,8.23/2])mark([p(across,-halfL),p(across,halfL)]);
        for(const along of [-6.4,6.4])mark([p(-8.23/2,along),p(8.23/2,along)]);
        mark([p(0,-6.4),p(0,6.4)],false,0.1);
        this.addNet(group,cell,p,halfW,name);
      } else {
        const layout=basketballCourtLayout(data.w,data.d);cell.layout=layout;
        mark(layout.centerLine);mark(layout.centerCircle,true);
        for(const points of [...layout.lanes,...layout.freeThrowCircles])mark(points,true);
        for(const points of [...layout.threePointArcs,...layout.corners,...layout.restrictedArcs])mark(points);
        for(const [index,hoop]of layout.hoops.entries())this.addHoop(group,cell,hoop,layout,name+'-hoop-'+index);
      }
      cell.markings=this.mesh(group,name+'-markings',siteSurfaceGeometry(paint,(x,z)=>heightAt(x,z)+COURT_LEVELS.paint),this.paint);
    });
  }

  addHoop(parent, cell, hoop, layout, name) {
    const data=cell.data, foot=courtWorldPoint(data,hoop.support),baseY=heightAt(...foot)+COURT_LEVELS.cell;
    const group=new THREE.Group();group.name=name;group.position.set(data.x,baseY,data.z);group.rotation.y=-data.rot;parent.add(group);
    const box=(size,point,y,label)=>{const mesh=this.mesh(group,name+'-'+label,new THREE.BoxGeometry(...size),this.equipment);mesh.position.set(point[0],y,point[1]);mesh.castShadow=true;return mesh;};
    const support=box([0.14,3.1,0.14],hoop.support,1.55,'support');
    box(layout.boardSize,hoop.board,3.28,'backboard');
    const armLength=Math.hypot(hoop.support[0]-hoop.board[0],hoop.support[1]-hoop.board[1]);
    box(layout.lengthAxisX?[armLength,0.14,0.14]:[0.14,0.14,armLength],hoop.board.map((v,i)=>(v+hoop.support[i])/2),3,'arm');
    const ring=this.mesh(group,name+'-rim',new THREE.TorusGeometry(0.225,0.035,8,32),this.rim);ring.position.set(hoop.position[0],3.05,hoop.position[1]);ring.rotation.x=Math.PI/2;
    cell.equipment.push({kind:'hoop',group,support,ring,foot,baseY});
  }

  addNet(parent, cell, point, halfW, name) {
    const posts=[-1,1].map(side=>{
      const local=point(side*(halfW+0.08),0),foot=courtWorldPoint(cell.data,local),baseY=heightAt(...foot)+COURT_LEVELS.base;
      const mesh=this.mesh(parent,name+'-post-'+side,new THREE.CylinderGeometry(0.06,0.06,1.07,8),this.equipment);mesh.position.set(foot[0],baseY+0.535,foot[1]);mesh.castShadow=true;
      const post={kind:'net-post',support:mesh,foot,baseY};cell.equipment.push(post);return post;
    });
    const frames=[];
    for(let k=0;k<16;k++) {
      const ends=[k/16,(k+1)/16].map(t=>{
        const foot=posts[0].foot.map((v,i)=>v+(posts[1].foot[i]-v)*t),floor=posts[0].baseY+(posts[1].baseY-posts[0].baseY)*t;
        const top=floor+0.9+0.17*Math.abs(2*t-1)**2;
        return [[foot[0],top-0.8,foot[1]],[foot[0],top,foot[1]]];
      });
      const [a,b]=ends;frames.push(...a[0],...b[0],...b[1],...a[0],...b[1],...a[1]);
    }
    const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(frames,3));geometry.computeVertexNormals();
    this.mesh(parent,name+'-net',geometry,this.net);
  }
}
