import * as THREE from 'three';
import land from '../../_ref/landscape-v2.json';
import { walkingGraph } from './Routes.js';
import { heightAt, getLakeLayout } from './Terrain.js';

export class Guide {
  constructor(scene, buildings) {
    this.group=new THREE.Group();
    scene.add(this.group);
    this.calculate=walkingGraph(land,getLakeLayout(),buildings);
  }
  clear() {
    for (const o of this.group.children) {o.geometry.dispose();o.material.dispose();}
    this.group.clear();
    this.result=null;
  }
  show(a,b) {
    this.clear();
    const route=this.calculate(a,b);
    if(!route)return null;
    if(route.meters<5)return {shared:true,meters:route.meters};
    this.result=route;
    const points=[];
    for(let i=1; i<route.points.length; i++) {
      const [x,z]=route.points[i-1], [u,v]=route.points[i];
      const n=Math.ceil(Math.hypot(u-x,v-z)/2);
      for(let j=0; j<n; j++){
        const px=x+(u-x)*j/n,pz=z+(v-z)*j/n;
        points.push(new THREE.Vector3(px,heightAt(px,pz)+.95,pz));
      }
    }
    const [x,z]=route.points.at(-1);
    points.push(new THREE.Vector3(x,heightAt(x,z)+.95,z));
    const curve=new THREE.CatmullRomCurve3(points,false,'centripetal');
    const radius=THREE.MathUtils.clamp(route.meters/280,.57,1.8);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve,Math.max(8,points.length),radius,6,false),
      new THREE.MeshBasicMaterial({color:0x00b795,toneMapped:false,depthTest:false,depthWrite:false,transparent:true,opacity:.94}));
    tube.renderOrder=20;
    this.group.add(tube);
    for(const [index,color] of [[0,0xfafae8],[-1,0xffaf46]]) {
      const marker=new THREE.Mesh(new THREE.SphereGeometry(radius*2.55,16,10),new THREE.MeshBasicMaterial({color,depthTest:false,toneMapped:false,transparent:true}));
      marker.position.copy(points.at(index));
      marker.renderOrder=21;
      this.group.add(marker);
    }
    const bounds=new THREE.Box3().setFromPoints(points);
    bounds.expandByPoint(new THREE.Vector3(a.x,0,a.z));
    bounds.expandByPoint(new THREE.Vector3(b.x,0,b.z));
    const c=bounds.getCenter(new THREE.Vector3()), size=bounds.getSize(new THREE.Vector3());
    return {meters:route.meters,center:c,size};
  }
}
