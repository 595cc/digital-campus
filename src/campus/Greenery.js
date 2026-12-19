import * as THREE from 'three';
import { canopy } from './Canopy.js';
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
    const mesh=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({color:COLORS.lawn,roughness:1,side:THREE.DoubleSide}));mesh.name='greenery-soil';mesh.receiveShadow=true;this.group.add(mesh);
  }

  addTrees(input) {
    this.treeLayout=createTreeLayout(input,this.constraints);this.treePoses=[];
    const coniferCrown=canopy(true), broadleafCrown=canopy(false);
    const crownMaterial=new THREE.MeshStandardMaterial({roughness:1,vertexColors:true}),trunkMaterial=new THREE.MeshStandardMaterial({color:0x694e36,roughness:1});
    const matrix=new THREE.Matrix4(),position=new THREE.Vector3(),scale=new THREE.Vector3(),quaternion=new THREE.Quaternion(),color=new THREE.Color(),axis=new THREE.Vector3(0,1,0);
    for(const [kind,conifer,crown,height]of [['conifer',true,coniferCrown,2.4],['broadleaf',false,broadleafCrown,4.4]]){
      const trees=this.treeLayout.trees.filter(t=>(t.conifer && t.sourceIndex%4===0)===conifer);
      const trunk=new THREE.CylinderGeometry(0.3,conifer?0.42:0.45,height,5).translate(0,height/2,0);
      const crownMesh=new THREE.InstancedMesh(crown,crownMaterial,trees.length),trunkMesh=new THREE.InstancedMesh(trunk,trunkMaterial,trees.length);
      crownMesh.name='tree-'+kind+'-crown';trunkMesh.name='tree-'+kind+'-trunk';
      crownMesh.castShadow=true;crownMesh.receiveShadow=true;trunkMesh.castShadow=true;trunkMesh.receiveShadow=true;
      trees.forEach((tree,index)=>{
        const pose=treeRootPose(tree,this.layout,this.lake);quaternion.setFromAxisAngle(axis,pose.rotation);
        position.set(tree.x,pose.centerY,tree.z);scale.set(pose.s,pose.sy,pose.s);matrix.compose(position,quaternion,scale);crownMesh.setMatrixAt(index,matrix);
        // 树冠按树干落点定位；树干向坡地下方延伸，根部嵌入地面，避免整棵树悬空。
        const trunkScaleY=(height*pose.sy+pose.centerY-pose.rootY)/height;
        position.y=pose.rootY;scale.y=trunkScaleY;matrix.compose(position,quaternion,scale);trunkMesh.setMatrixAt(index,matrix);
        color.setHex(COLORS.trees[pose.hash%COLORS.trees.length]);crownMesh.setColorAt(index,color);
        this.treePoses.push({...tree,...pose,trunkScaleY,trunkHeight:height,instanceIndex:index,kind});
      });
      crownMesh.instanceMatrix.needsUpdate=true;trunkMesh.instanceMatrix.needsUpdate=true;if(crownMesh.instanceColor)crownMesh.instanceColor.needsUpdate=true;
      crownMesh.computeBoundingSphere();trunkMesh.computeBoundingSphere();this.group.add(crownMesh,trunkMesh);
    }
  }
}
