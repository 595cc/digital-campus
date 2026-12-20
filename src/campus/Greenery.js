import * as THREE from 'three';
import { TREE_SPECIES, SHRUB_SPECIES, getTreeLibrary } from './TreeLibrary.js';
import { COLORS } from '../core/Config.js';
import { heightAt, isCampusSlope, reliefBounds } from './Terrain.js';
import { siteSurfaceGeometry } from './SiteSurface.js';
import { GREEN_SETTINGS, createGreenConstraints, createGreenLayout, createTreeLayout, pointOnGreen, insideGreenPart, prepareGreenPart } from './GreenSite.js';

export function treeRootPose(tree, layout, lake, elevation = heightAt) {
  const {x,z,size,sourceIndex}=tree,s=size/7;
  const bank=lake?prepareGreenPart(lake.rim):null;
  const surface=(px,pz)=>elevation(px,pz)+(pointOnGreen([px,pz],layout)||(bank&&insideGreenPart([px,pz],bank))?0.19:0.15);
  const centerY=surface(x,z),radius=0.45*s;
  let low=centerY;
  for(let i=0;i<12;i++){const a=i*Math.PI/6;low=Math.min(low,surface(x+Math.cos(a)*radius,z+Math.sin(a)*radius));}
  const hash=(Math.imul(Math.round(x*100),73856093)^Math.imul(Math.round(z*100),19349663)^Math.imul(sourceIndex+1,83492791))>>>0;
  return {centerY,rootY:low-GREEN_SETTINGS.rootEmbed,s,sy:s*(0.9+(hash%10)/40),rotation:hash/0x100000000*Math.PI*2,hash};
}

// 既有散点树（非山体针叶）按哈希混交：香樟为主，配法桐、银杏、桂花。
const MIX_BROADLEAF = ['camphor', 'camphor', 'camphor', 'camphor', 'camphor', 'camphor', 'plane', 'plane', 'ginkgo', 'osmanthus'];

export class Greenery {
  constructor(parent,{land,buildingData,greenData,campus,roadNetwork,forecourts,lake}) {
    this.group=new THREE.Group();this.group.name='campus-greenery';parent.add(this.group);this.lake=lake;
    this.constraints=createGreenConstraints({land,buildings:buildingData.buildings,boundary:buildingData.meta.boundary_m,lake,forecourts,foundationParts:campus?.foundationParts,roadLayout:roadNetwork.layout});
    this.layout=createGreenLayout(isCampusSlope()?greenData.lawnsFlat:greenData.lawns,this.constraints);
    const geometry=siteSurfaceGeometry(this.layout.parts,(x,z)=>heightAt(x,z)+0.19,2,!isCampusSlope(),reliefBounds);
    this.lawns=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({color:COLORS.lawn,roughness:1}));
    this.lawns.material.userData.surface='grass';this.lawns.name='greenery-lawns';this.lawns.receiveShadow=true;this.group.add(this.lawns);
    this.addSoilEdges();
  }

  addSoilEdges() {
    const positions=[];
    for(const ring of this.layout.rings)for(let i=0;i<ring.length;i++){
      const a=ring[i],b=ring[(i+1)%ring.length],length=Math.hypot(b[0]-a[0],b[1]-a[1]),steps=Math.max(1,Math.ceil(length/2));
      const point=(t,h)=>{const x=a[0]+(b[0]-a[0])*t,z=a[1]+(b[1]-a[1])*t;return[x,heightAt(x,z)+h,z]};
      for(let k=0;k<steps;k++){const p=point(k/steps,0.19),q=point((k+1)/steps,0.19),r=point((k+1)/steps,0.13),s=point(k/steps,0.13);positions.push(...p,...q,...r,...p,...r,...s);}
    }
    const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geometry.computeVertexNormals();
    const mesh=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({color:0x7d6c52,roughness:1,side:THREE.DoubleSide}));mesh.name='greenery-soil';mesh.receiveShadow=true;this.group.add(mesh);
  }

  // 既有树 + 路侧方案行道树：按树种 × 变体分组实例化「木质部 + 叶簇」两套 InstancedMesh。
  addTrees(input, roadside = null) {
    this.treeLayout=createTreeLayout(input,this.constraints);this.treePoses=[];
    const lib=getTreeLibrary();
    const trees=[];
    for(const t of this.treeLayout.trees){
      const species=t.conifer&&t.sourceIndex%4===0?'cedar':MIX_BROADLEAF[(Math.imul(t.sourceIndex+17,2654435761)>>>0)%MIX_BROADLEAF.length];
      trees.push({...t,species});
    }
    for(const [i,st] of (roadside?.streetTrees||[]).entries()){
      if(!TREE_SPECIES[st.species])continue;
      trees.push({sourceIndex:input.length+i,x:st.x,z:st.z,size:st.size,species:st.species,road:st.road});
    }
    const groups=new Map();
    for(const tree of trees){
      const pose=treeRootPose(tree,this.layout,this.lake);
      const variants=lib.hero[tree.species].length, variant=pose.hash%variants;
      const key=tree.species+'|'+variant;
      if(!groups.has(key))groups.set(key,{species:tree.species,variant,items:[]});
      groups.get(key).items.push({tree,pose});
      this.treePoses.push({...tree,...pose,kind:tree.species});
    }
    const matrix=new THREE.Matrix4(),position=new THREE.Vector3(),scale=new THREE.Vector3(),quaternion=new THREE.Quaternion(),axis=new THREE.Vector3(0,1,0),color=new THREE.Color();
    for(const {species,variant,items} of groups.values()){
      const archetype=lib.hero[species][variant];
      const wood=new THREE.InstancedMesh(archetype.wood,lib.matWood,items.length);
      const leaves=new THREE.InstancedMesh(archetype.leaves,lib.matLeaf[species],items.length);
      wood.name='tree-'+species+'-wood-'+variant;leaves.name='tree-'+species+'-leaves-'+variant;
      wood.castShadow=wood.receiveShadow=leaves.castShadow=leaves.receiveShadow=true;
      items.forEach(({tree,pose},index)=>{
        quaternion.setFromAxisAngle(axis,pose.rotation);
        position.set(tree.x,pose.rootY,tree.z);scale.set(pose.s,pose.sy,pose.s);matrix.compose(position,quaternion,scale);
        wood.setMatrixAt(index,matrix);leaves.setMatrixAt(index,matrix);
        // 每株轻微色差：偏黄/偏深 10% 以内
        const t=pose.hash/0x100000000;
        color.setRGB(0.9+0.16*t,0.94+0.1*((pose.hash>>>8&255)/255),0.86+0.16*((pose.hash>>>16&255)/255));
        leaves.setColorAt(index,color);
      });
      wood.instanceMatrix.needsUpdate=true;leaves.instanceMatrix.needsUpdate=true;if(leaves.instanceColor)leaves.instanceColor.needsUpdate=true;
      wood.computeBoundingSphere();leaves.computeBoundingSphere();
      this.group.add(wood,leaves);
    }
  }

  // 路侧绿篱/灌木带：灌木球实例（基准冠幅 0.72m，按方案半径缩放），落在草坪面上（+0.19m）。
  addShrubs(shrubs) {
    if(!shrubs?.length)return;
    const lib=getTreeLibrary();
    const groups=[[],[]];
    const hash=(x,z)=>{const v=Math.sin(x*127.1+z*311.7)*43758.5453;return v-Math.floor(v);};
    shrubs.forEach((s,i)=>{groups[hash(s.x,s.z)>.5?1:0].push({...s,index:i});});
    const matrix=new THREE.Matrix4(),position=new THREE.Vector3(),scale=new THREE.Vector3(),quaternion=new THREE.Quaternion(),axis=new THREE.Vector3(0,1,0),color=new THREE.Color();
    groups.forEach((items,variant)=>{
      if(!items.length)return;
      const mesh=new THREE.InstancedMesh(lib.shrub.hero[variant].leaves,lib.matLeaf.shrub,items.length);
      mesh.name='roadside-shrub-'+variant;mesh.castShadow=true;mesh.receiveShadow=true;
      items.forEach((s,index)=>{
        const t=hash(s.x*1.7,s.z*0.3), k=(s.r/SHRUB_SPECIES.R)*(0.92+0.22*t);
        position.set(s.x,heightAt(s.x,s.z)+0.19,s.z);
        quaternion.setFromAxisAngle(axis,t*Math.PI*2);
        scale.set(k,k*(0.82+0.3*hash(s.z,s.x)),k);matrix.compose(position,quaternion,scale);
        mesh.setMatrixAt(index,matrix);color.setRGB(0.88+0.18*t,0.92+0.1*hash(s.z*2,s.x),0.84+0.16*hash(s.x,s.z*2));mesh.setColorAt(index,color);
      });
      mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;mesh.computeBoundingSphere();
      this.group.add(mesh);
    });
  }
}