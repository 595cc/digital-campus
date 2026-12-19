import { entranceLayout, forecourtLayout } from './SiteLayout.js';
import { createTrackFenceLayout } from './TrackSite.js';

// Split surveyed centre lines at crossings, including T junctions where a centre line
// ends on the edge of the other road. Only the road portion of a trip is displayed.
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const cross=([x,z],[u,v])=>x*v-z*u;
const diff=(a,b)=>[a[0]-b[0],a[1]-b[1]];
const at=(s,t)=>[s.a[0]+s.d[0]*t,s.a[1]+s.d[1]*t];
function nearest(s,p) {
  const [x,z]=diff(p,s.a);
  const t=Math.max(0,Math.min(1,(x*s.d[0]+z*s.d[1])/s.len**2));
  return {s,t,p:at(s,t),distance:dist(p,at(s,t))};
}
export function roadGraph(roads) {
  const list=[], joins=[];
  for(const road of roads) for(let i=1; i<road.points.length;i++) {
    const a=road.points[i-1], b=road.points[i], len=dist(a,b);
    if(len>.01)list.push({a,b,d:diff(b,a),len,width:road.width,cuts:[0,1]});
  }
  function join(a,t,b,u) {
    a.cuts.push(t);
    b.cuts.push(u);
    joins.push([at(a,t),at(b,u)]);
  }
  for(let i=0;i<list.length;i++) for (let j=i+1;j<list.length;j++) {
    const a=list[i], b=list[j], delta=diff(b.a,a.a);
    const det=cross(a.d,b.d);
    if (Math.abs(det)>.00001) {
      const t=cross(delta,b.d)/det, u=cross(delta,a.d)/det;
      if(t>=0&&t<=1&&u>=0&&u<=1){join(a,t,b,u);continue;}
    }
    for(const [s,t] of [[a,b],[b,a]]) for (const k of [0,1]) {
      const n=nearest(t,at(s,k));
      if(n.distance<=t.width*.5+.2)join(s,k,t,n.t);
    }
  }
  const nodes=new Map();
  function node(p) {
    const id=p.map(v=>Math.round(v*100)).join(',');
    if(!nodes.has(id))nodes.set(id,{p,links:new Map()});
    return nodes.get(id);
  }
  function link(p,q) {
    const a=node(p), b=node(q);
    if(a===b)return;
    a.links.set(b,dist(a.p,b.p));
    b.links.set(a,dist(a.p,b.p));
  }
  for (const s of list) {
    s.cuts=[...new Set(s.cuts)].sort((a,b)=>a-b);
    for(let i=1;i<s.cuts.length;i++)link(at(s,s.cuts[i-1]),at(s,s.cuts[i]));
  }
  joins.forEach(([a,b])=>link(a,b));
  function snap({x,z}) {
    const best=list.map(s=>nearest(s,[x,z])).sort((a,b)=>a.distance-b.distance)[0];
    const {s,t,p}=best;
    const before=s.cuts.findLast(v=>v<=t), after=s.cuts.find(v=>v>=t);
    const links=[before,after].map(v=>node(at(s,v)));
    return {p,links,s};
  }
  return function route(from,to) {
    const a=snap(from), b=snap(to);
    if(a.s===b.s)return {points:[a.p,b.p],meters:dist(a.p,b.p)};
    const queue=new Set(nodes.values()), costs=new Map(), prev=new Map();
    for(const n of a.links)costs.set(n,dist(a.p,n.p));
    while(queue.size) {
      let n,score=Infinity;
      for(const item of queue) if(costs.get(item)<score){n=item;score=costs.get(item);}
      if(!n)break;
      queue.delete(n);
      for(const [q,w] of n.links) if(score+w<(costs.get(q)??Infinity)){
        costs.set(q,score+w);prev.set(q,n);
      }
    }
    const total=n=>(costs.get(n)??Infinity)+dist(n.p,b.p);
    let last=b.links.sort((p,q)=>total(p)-total(q))[0];
    const meters=total(last);
    if(!Number.isFinite(meters))return null;
    const points=[b.p];
    for(;last;last=prev.get(last))points.push(last.p);
    points.push(a.p);
    return {points:points.reverse().filter((p,i,ps)=>i===0||dist(p,ps[i-1])>.04),meters};
  };
}

export const JING_WALK=[[42,-482],[42,-444],[72,-433],[82,-414],[86,-392],[87,-372],[96,-345],[112,-329],[143,-312],[106,-265]];
// Gate plaza and Mirror Lake footpath, approximate from the aerial reference.
// The Ming Lake path uses the exact modelled promenade instead of its legacy trace.
export function walkingGraph(land,lake,buildings) {
  const roads=land.roads.filter((_,i)=>i!==lake.promenadeRoad);
  const promenade=lake.outer.map(([x,z],i)=>[(x+lake.inner[i][0])/2,(z+lake.inner[i][1])/2]);
  roads.push({width:3,points:promenade.concat([promenade[0]])});
  for(const stair of lake.stairs) roads.push({width:3,points:[stair.foot,stair.head]});
  roads.push({width:4,points:JING_WALK});
  const graph=roadGraph(roads);
  const mid=([a,b])=>[(a[0]+b[0])/2,(a[1]+b[1])/2];
  const track=createTrackFenceLayout(land.tracks[0],land.grandstand,land.roads);
  const anchors={ U14:[90,-379],U13:[-16,-378],C02:[102,-198], track:mid(track.gate.roadEnds),jing:[42,-433],ming:[167,78] };
  for(const b of buildings) {
    const front=entranceLayout(b);
    if(front)anchors[b.id]=mid(forecourtLayout(front,land.roads).connection);
  }
  const entry=p=>anchors[p.id]?{x:anchors[p.id][0],z:anchors[p.id][1]}:p;
  return (from,to)=>graph(entry(from),entry(to));
}

