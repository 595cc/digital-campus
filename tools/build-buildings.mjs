// 生成 _ref/buildings-v2.json：建筑整体平移（不做任何切割）
// 平移量来自标注工具中「移动建筑」拖动的结果（campus-mark.json 的 moves_m）
// 运行：node tools/build-buildings.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const v2 = JSON.parse(fs.readFileSync(`${root}/_ref/campus-v2.json`, 'utf8'));
const mark = JSON.parse(fs.readFileSync(`${root}/_ref/campus-mark.json`, 'utf8'));

const moves = Array.isArray(mark.moves_m) ? mark.moves_m : [];
const round = (v) => Math.round(v * 100) / 100;

import { wenyuanFrame } from '../src/campus/SiteLayout.js';
const survey = JSON.parse(fs.readFileSync(`${root}/_ref/survey-amendments.json`, 'utf8'));

// 手动命名结果：OSM 楼按 osm_id 对应；自绘楼按中心点就近匹配（campus-v2 会重新编号）
const namesOsm = mark.names_osm || {};
const namedCustom = (mark.custom_buildings_m || [])
  .filter((c) => c.name && c.pts && c.pts.length)
  .map((c) => {
    const n = c.pts.length;
    return {
      name: c.name,
      x: c.pts.reduce((a, p) => a + p[0], 0) / n,
      z: c.pts.reduce((a, p) => a + p[1], 0) / n,
    };
  });
const usedNamed = new Set();

function nameFromMark(b) {
  if (b.osm_id != null) {
    const nme = namesOsm[String(b.osm_id)];
    if (nme) return nme;
  } else {
    let best = null;
    for (const c of namedCustom) {
      if (usedNamed.has(c)) continue;
      const d = Math.hypot(c.x - b.x, c.z - b.z);
      if (d <= 20 && (!best || d < best.d)) best = { d, c };
    }
    if (best) {
      usedNamed.add(best.c);
      return best.c.name;
    }
  }
  return b.name || '';
}

// 标注工具按“原位置中心点”记录平移，这里就近匹配到对应建筑
function findMove(b) {
  if (b.osm_id != null) {
    const exact = moves.find((m) => String(m.id) === String(b.osm_id));
    if (exact) return exact;
  }
  let best = null;
  for (const m of moves) {
    const d = Math.hypot(m.x - b.x, m.z - b.z);
    if (d <= 8 && (!best || d < best.d)) best = { d, m };
  }
  return best ? best.m : null;
}

const buildings = v2.buildings.map((b) => {
  const m = findMove(b);
  const dx = m ? m.dx : 0;
  const dz = m ? m.dz : 0;
  const polygon = b.polygon.map(([x, z]) => [round(x + dx), round(z + dz)]);
  return {
    id: b.id,
    kind: b.kind,
    name: nameFromMark(b),
    floors: b.floors,
    height: b.height,
    ...survey.existing[b.id],
    x: round(b.x + dx),
    z: round(b.z + dz),
    shift: [dx, dz],
    polygon,
    parts: [[polygon]],
  };
});

// The cross wings of Zhizhi end exactly at the classroom wings. The independent
// OSM shapes previously overlapped the central wing or stopped short of the end wings.
const byId=Object.fromEntries(buildings.map(b=>[b.id,b]));
for(const id of ['U09','U10','U11','U12']) {
  const b=byId[id],west=(id==='U09'||id==='U10'),north=(id==='U09'||id==='U11');
  const [top,bottom]=north?['U06','U07']:['U07','U08'];
  const edge=(main,idx)=>byId[main].polygon.slice(idx,idx+2);
  const borders=[edge(top,top==='U06'?(west?4:2):(west?6:4)),edge(bottom,west?0:2)];
  for(const p of b.polygon){
    const [a,c]=borders[p[1]<b.z?0:1];
    const x=Math.max(Math.min(a[0],c[0]),Math.min(Math.max(a[0],c[0]),p[0]));
    p[0]=round(x); p[1]=round(a[1]+(x-a[0])*(c[1]-a[1])/(c[0]-a[0]));
  }
}
const wenyuan = buildings.find(b=>b.id==='U15');
wenyuan.parts[0].push(...wenyuanFrame(wenyuan).holes.map(r=>r.map(p=>p.map(round))));
for(const b of survey.additional) {
  const ring=b.polygon.slice(0,-1);
  const mid=k=>round(ring.reduce((sum,p)=>sum+p[k],0)/ring.length);
  buildings.push({...b,kind:'custom',x:mid(0),z:mid(1),shift:[0,0],parts:[[b.polygon]]});
}
const boundary=v2.meta.boundary_m.slice();
const edge=survey.eastEdge;
const locate=p=>boundary.findIndex(q=>p.every((x,i)=>q[i]===x));
const start=locate(edge.from),end=locate(edge.to);
if(start<0 || end<start) throw Error('Campus boundary changed, review east edge alignment');
boundary.splice(start,end-start+1,...edge.vertices);
fs.writeFileSync(`${root}/_ref/buildings-v2.json`, JSON.stringify({
  meta: { ...v2.meta, boundary_m:boundary, building_count:buildings.length },
  buildings,
}, null, 1));

const moved = buildings.filter((b) => b.shift[0] || b.shift[1]).map((b) => `${b.id}(${b.shift[0]},${b.shift[1]})`);
const named = buildings.filter((b) => b.name).map((b) => `${b.id}=${b.name}`);
console.log('buildings', buildings.length, 'manualMoves', moved.length ? moved.join(' ') : 'none');
console.log('named', named.length, named.length ? named.join(' ') : 'none');
