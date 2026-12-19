import { pointInPolygon, stadiumPolygon } from '../../src/campus/SiteLayout.js';
import { walkingGraph } from '../../src/campus/Routes.js';
import { createLakeLayout } from '../../src/campus/LakeSite.js';

export function checkSite(entries,data,land,places) {
  const lake=createLakeLayout(land.water.find(w=>w.id==='stadium-pond'),land.roads,land.tracks,data.meta.boundary_m);
  const route=walkingGraph(land,lake,data.buildings);
  const map=entries.map(({p,scan:s})=>{
    const w=s.canvas.width,h=s.canvas.height;
    const pixels=s.canvas.getContext('2d').getImageData(0,0,w,h).data;
    return {id:p.id,has(x,z) {
      const i=Math.floor((x-s.x0)*w/s.width),j=Math.floor((z-s.z0)*h/s.height);
      return i>=0&&j>=0&&i<w&&j<h&&pixels[(j*w+i)*4+3]>0;
    }};
  });
  const conflicts=new Map();
  const check=(x,z,label)=>{
    for(const b of map) if(b.has(x,z)){
      const key=b.id+' '+label;
      const c=conflicts.get(key)??{label:key,at:[+x.toFixed(2),+z.toFixed(2)],samples:0};
      c.samples++;conflicts.set(key,c);
    }
  };
  const seen=new Set(),shared=[],missing=[];
  const obstacles=[...land.water,...land.courts,{id:'track',polygon:stadiumPolygon(land.tracks[0])}];
  let samples=0;
  for(let i=0;i<places.length;i++)for(let j=i+1;j<places.length;j++) {
    const a=places[i],b=places[j];
    const r=route(a,b);
    if(!r){missing.push([a.id,b.id]);continue;}
    if(r.meters<5)shared.push([a.id,b.id]);
    for (let k=1;k<r.points.length;k++) {
      const p=r.points[k-1],q=r.points[k];
      const key=[p,q].sort().join('|');
      if(seen.has(key))continue;
      seen.add(key);
      const n=Math.ceil(Math.hypot(q[0]-p[0],q[1]-p[1])/.4);
      for(let t=0;t<=n;t++){
        const [x,z]=p.map((v,index)=>v+(q[index]-v)*t/n);
        if(n===0)continue;
        samples++;
        check(x,z,'路线');
        for(const o of obstacles) if(pointInPolygon([x,z],o.polygon))conflicts.set(o.id,{label:o.id+' 路线',at:[x,z]});
      }
    }
  }
  land.roads.forEach(({points,width},i)=>{
    if(i===lake.promenadeRoad)return;
    for(let j=1;j<points.length;j++){
      const [x,z]=points[j-1],[u,v]=points[j];
      const dx=u-x,dz=v-z,l=Math.hypot(dx,dz);
      if(!l)continue;
      for(let t=0;t<l;t+=.45)for(const off of [0,width*.5-.15,-width*.5+.15]){
        check(x+(dx*t-dz*off)/l,z+(dz*t+dx*off)/l,'道路 '+i+(off?' 边线':' 中线'));
      }
    }
  });
  const overlaps=[];
  for(let i=0;i<entries.length;i++)for(let j=i+1;j<entries.length;j++){
    const a=entries[i].scan,b=entries[j].scan;
    if(!a.box.intersectsBox(b.box))continue;
    let area=0;
    for(let x=Math.max(a.x0,b.x0)+.2;x<Math.min(a.x0+a.width,b.x0+b.width);x+=.4)
      for(let z=Math.max(a.z0,b.z0)+.2;z<Math.min(a.z0+a.height,b.z0+b.height);z+=.4)
        if(map[i].has(x,z)&&map[j].has(x,z))area+=.16;
    if(area>.49)overlaps.push([map[i].id,map[j].id,+area.toFixed(1)]);
  }
  return {pairs:places.length*(places.length-1)/2,shared,missing,samples,segments:seen.size,conflicts:[...conflicts.values()],overlaps};
}
