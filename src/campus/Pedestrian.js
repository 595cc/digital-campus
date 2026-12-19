import * as THREE from 'three';
import { roadMix } from './RoadSite.js';
import { heightAt } from './Terrain.js';
import { MING_LAKE } from './LakeSite.js';
import { JING_WALK } from './Routes.js';

// Approximate crossing locations at the gate plaza and the opposing academic entrances.
// Derive both kerb cuts from the actual street orientation and width.
export function crossings(roads, forecourts) {
  const mingde=forecourts.find(c=>c.id==='U16');
  const anchors=[[42,-444],roadMix(...mingde.connection,.5)];
  const road=roads[2];
  return anchors.map(anchor=>{
    let best;
    for(let j=1;j<road.points.length;j++){
      const [x,z]=road.points[j-1],[u,v]=road.points[j];
      const l=Math.hypot(u-x,v-z),dx=(u-x)/l,dz=(v-z)/l;
      const t=Math.max(0,Math.min(l,(anchor[0]-x)*dx+(anchor[1]-z)*dz));
      const cx=x+dx*t,cz=z+dz*t,dist=Math.hypot(cx-anchor[0],cz-anchor[1]);
      if(!best||dist<best.dist)best={dist,at:(a,b)=>[cx+dx*a-dz*b,cz+dz*a+dx*b]};
    }
    const {at}=best;
    const half=road.width/2;
    return {at,half,openings:[-half,half].map(b=>[at(-2.6,b),at(2.6,b)])};
  });
}

export function addPedestrianDetails(site, crossings) {
  const paint=new THREE.MeshStandardMaterial({color:0xf1edda,roughness:.88,side:THREE.DoubleSide});
  const path=new THREE.MeshStandardMaterial({color:0xbeb7a5,roughness:.98,side:THREE.DoubleSide});
  path.userData.surface='paving';
  // Draw short panels instead of spanning bends or slopes with a single plane.
  const vertices=[];
  for(const {at,half} of crossings) {
    for(let b=-half+.53;b<half-.3;b+=.85) {
      const ring=[at(-2.1,b-.22),at(2.1,b-.22),at(2.1,b+.22),at(-2.1,b+.22)];
      for(const i of [0,1,2,0,2,3]){
        const [x,z]=ring[i];vertices.push(x,heightAt(x,z)+MING_LAKE.roadLift+.016,z);
      }
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  geo.computeVertexNormals();
  const stripes=new THREE.Mesh(geo,paint);
  stripes.name='plaza-crossings';
  stripes.receiveShadow=true;
  site.group.add(stripes);

  const walk=JING_WALK.slice(1,-1);
  // Cut the north end at the edge of the carriageway.
  walk[0]=crossings[0].at(0,crossings[0].half);
  const cycle=site.addRibbon(walk,4,path,{y:.206});
  cycle.name='jing-lake-path';
  cycle.receiveShadow=true;
  // Short, contrasting border on the hardscape around Mirror Lake.
  const border=new THREE.MeshStandardMaterial({color:0xaaa596,roughness:1,side:THREE.DoubleSide});
  const edge=site.addRibbon(site.mirrorShore,1.35,border,{y:.28,closed:true});
  edge.receiveShadow=true;
}
