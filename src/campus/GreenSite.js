import { createRoadLayout, unionRoadSections, ringArea, roadContains } from './RoadSite.js';
import { stadiumPolygon } from './SiteLayout.js';

export const GREEN_SETTINGS = Object.freeze({ cornerCut: 0.8, cornerFraction: 0.18, roadMargin: 0.22, rootEmbed: 0.06, moveLimit: 3 });
export const HILL_BOXES = [[288,600,-181,200],[120,361,-390,-181]];
export const onGreenHill = (x,z) => HILL_BOXES.some(([a,b,c,d]) => x>=a && x<=b && z>=c && z<=d);
const length = (a,b) => Math.hypot(b[0]-a[0], b[1]-a[1]);
export function cleanRing(ring) {
  const result=ring.filter((p,i)=>!i || length(p,ring[i-1])>1e-7).map(p=>[...p]);
  if(result.length>2 && length(result[0],result.at(-1))<1e-7)result.pop();
  return result;
}
export function roundedGreenRing(input) {
  const ring=cleanRing(input), result=[];
  for(let i=0;i<ring.length;i++){
    const p=ring[i],a=ring[(i-1+ring.length)%ring.length],b=ring[(i+1)%ring.length];
    for(const q of [a,b]){
      const d=length(p,q),cut=Math.min(GREEN_SETTINGS.cornerCut,d*GREEN_SETTINGS.cornerFraction);
      result.push([p[0]+(q[0]-p[0])*cut/d,p[1]+(q[1]-p[1])*cut/d]);
    }
  }
  return cleanRing(result);
}
export function prepareGreenPart(outer,holes=[],type='green',id='') {
  outer=cleanRing(outer);holes=holes.map(cleanRing).filter(r=>r.length>=3);
  const bounds=outer.reduce((b,p)=>[Math.min(b[0],p[0]),Math.min(b[1],p[1]),Math.max(b[2],p[0]),Math.max(b[3],p[1])],[Infinity,Infinity,-Infinity,-Infinity]);
  return {outer,holes,type,id,bounds};
}
const inBounds = (p,b,margin=0) => p[0]>=b[0]-margin && p[0]<=b[2]+margin && p[1]>=b[1]-margin && p[1]<=b[3]+margin;
export function insideGreenPart(p,part) {
  return inBounds(p,part.bounds) && roadContains(p,part.outer) && !part.holes.some(h=>roadContains(p,h));
}
export function greenEdgeDistance(p,ring) {
  let min=Infinity;
  for(let i=0;i<ring.length;i++){
    const a=ring[i],b=ring[(i+1)%ring.length],dx=b[0]-a[0],dz=b[1]-a[1],len=dx*dx+dz*dz;
    const t=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dz)/(len||1)));
    min=Math.min(min,Math.hypot(p[0]-a[0]-dx*t,p[1]-a[1]-dz*t));
  }
  return min;
}
export function greenPartDistance(p,part) {
  const d=Math.min(...[part.outer,...part.holes].map(r=>greenEdgeDistance(p,r)));
  return insideGreenPart(p,part)?-d:d;
}
export function rectangleGreenPart(x,z,width,depth,rotation=0,type='paving',id='') {
  const a=rotation*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
  return prepareGreenPart([[-width/2,-depth/2],[width/2,-depth/2],[width/2,depth/2],[-width/2,depth/2]].map(([u,v])=>[x+u*c-v*s,z+u*s+v*c]),[],type,id);
}

export function createGreenConstraints({land,buildings,boundary,lake,forecourts=[],foundationParts=new Map(),roadLayout=null}) {
  const roads=roadLayout || createRoadLayout(land.roads,{exclude:lake?[lake.promenadeRoad]:[]});
  const expanded=createRoadLayout(land.roads.map(r=>({...r,width:r.width+2*GREEN_SETTINGS.roadMargin})),{exclude:lake?[lake.promenadeRoad]:[]});
  const parts=(layout,type)=>layout.parts.map(p=>prepareGreenPart(p.outer,p.holes,type));
  // 校门实拍中，景观石前为修剪绿篱。把旧植被掩膜采到的三个树点留在源表。
  const obstacles=[rectangleGreenPart(42,-505.5,26,8,0,'paving','gate-hedge')];
  for(const b of buildings)for(const [outer,...holes]of foundationParts.get(b.id)||b.parts||(b.polygon?[[b.polygon]]:[]))obstacles.push(prepareGreenPart(outer,holes,'building',b.id));
  for(const c of land.courts)obstacles.push(prepareGreenPart(c.polygon,[],'court',c.id));
  for(const t of land.tracks)obstacles.push(prepareGreenPart(stadiumPolygon(t,4),[],'track',t.id));
  if(land.grandstand){const s=land.grandstand;obstacles.push(rectangleGreenPart(s.x,s.z,s.depth+0.2,s.length+0.2,s.rotation,'stand'));}
  for(const c of forecourts)for(const p of c.polygons)obstacles.push(prepareGreenPart(p,[],'paving',c.id));
  const waters=land.water.filter(w=>!lake||w.id!==lake.id).map(w=>prepareGreenPart(w.polygon||Array.from({length:64},(_,i)=>[w.x+w.width/2*Math.cos(i*Math.PI/32),w.z+w.depth/2*Math.sin(i*Math.PI/32)]),[],'water',w.id));
  const grassBlockers=[...parts(expanded,'road'),...obstacles,...waters];
  const treeBlockers=[...parts(roads,'road'),...obstacles,...waters];
  if(lake){
    grassBlockers.push(prepareGreenPart(lake.rim,[],'bank'));
    treeBlockers.push(prepareGreenPart(lake.outer,[],'water'));
    for(const stair of lake.stairs){const dx=stair.head[0]-stair.foot[0],dz=stair.head[1]-stair.foot[1],d=Math.hypot(dx,dz),nx=-dz/d*(stair.width/2+0.25),nz=dx/d*(stair.width/2+0.25);treeBlockers.push(prepareGreenPart([[stair.foot[0]+nx,stair.foot[1]+nz],[stair.head[0]+nx,stair.head[1]+nz],[stair.head[0]-nx,stair.head[1]-nz],[stair.foot[0]-nx,stair.foot[1]-nz]],[],'paving'));}
  }
  return {boundary:prepareGreenPart(boundary,[],'boundary'),grassBlockers,treeBlockers};
}

export function createGreenLayout(patches,constraints) {
  const sources=patches.map(p=>prepareGreenPart(roundedGreenRing(p.outer),p.holes.map(roundedGreenRing))).filter(p=>p.outer.length>=3);
  const {boundary,grassBlockers}=constraints;
  const contains=p=>insideGreenPart(p,boundary)&&sources.some(s=>insideGreenPart(p,s))&&!grassBlockers.some(b=>insideGreenPart(p,b));
  const edges=[...sources,boundary,...grassBlockers].flatMap(p=>[p.outer,...p.holes]);
  const layout=unionRoadSections(edges,{contains});
  layout.prepared=layout.parts.map(p=>prepareGreenPart(p.outer,p.holes));
  layout.sourceCount=patches.length;layout.area=layout.rings.reduce((sum,r)=>sum+ringArea(r),0);
  return layout;
}
export const pointOnGreen = (p,layout) => layout.prepared.some(part=>insideGreenPart(p,part));

export function treeClearance(p,size,constraints) {
  const root=0.45*size/7,crown=3.8*size/7;
  let clearance=-greenPartDistance(p,constraints.boundary)-root-0.12;
  for(const part of constraints.treeBlockers){
    const margin=part.type==='building'?crown+0.2:part.type==='stand'?crown*0.75:root+(part.type==='road'?0.7:part.type==='paving'?0.65:0.5);
    if(!inBounds(p,part.bounds,margin+0.01))continue;
    clearance=Math.min(clearance,greenPartDistance(p,part)-margin);
  }
  return clearance;
}
export function createTreeLayout(input,constraints) {
  const trees=[],moved=[],removed=[];
  for(const [sourceIndex,[x,z,size=7]]of input.entries()){
    let point=[x,z],clearance=treeClearance(point,size,constraints);
    if(clearance<0){
      let replacement=null;
      for(let r=0.5;r<=GREEN_SETTINGS.moveLimit&&!replacement;r+=0.5){
        const candidates=Array.from({length:32},(_,k)=>[x+Math.cos(k*Math.PI/16)*r,z+Math.sin(k*Math.PI/16)*r]).map(p=>({p,clearance:treeClearance(p,size,constraints)})).filter(c=>c.clearance>=0);
        if(candidates.length)replacement=candidates.sort((a,b)=>b.clearance-a.clearance)[0].p;
      }
      if(!replacement){removed.push({sourceIndex,x,z,size,clearance});continue;}
      point=replacement;moved.push({sourceIndex,from:[x,z],to:point,distance:length([x,z],point)});
    }
    trees.push({sourceIndex,x:point[0],z:point[1],size,conifer:onGreenHill(...point)});
  }
  return {trees,moved,removed,sourceCount:input.length};
}
