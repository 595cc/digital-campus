import * as THREE from 'three';

// Architectural components in a building-local frame. All height inputs are metres
// above the same finished slab. Apply the site elevation just once in Campus.
export class Architecture {
  constructor(building, angle = 0, origin = [building.x, building.z]) {
    this.building = building;
    this.group = new THREE.Group();
    this.group.name = building.id;
    this.group.position.set(origin[0], 0, origin[1]);
    this.group.rotation.y = angle;
    this.meshes = [];
    this.parts = new Map();
    this.wall = this.material(0xb35038);
    this.trim = this.material(0xf4e6cf);
    this.frame = this.material(0x505e62, .54);
    this.glass = this.material(0x4c778e, .25);
    this.darkGlass = this.material(0x223d4a, .21);
    this.roof = this.material(0x77787a);
    this.base = this.material(0xaaa798);
    this.solar = this.material(0x344962,.48);
  }
  material(color,roughness=.9) {
    return new THREE.MeshStandardMaterial({color,roughness});
  }
  add(mesh,name) {
    mesh.name=this.building.id+'-'+name;
    mesh.userData=this.building;
    mesh.receiveShadow=mesh.castShadow=true;
    this.group.add(mesh);
    this.meshes.push(mesh);
    return mesh;
  }
  // x and z refer to the centre of the box, y is the bottom.
  box(mat,x,y,z,w,h,d,yaw=0) {
    if(!this.parts.has(mat)) this.parts.set(mat,[]);
    this.parts.get(mat).push([x,y+h/2,z,w,h,d,yaw]);
  }
  finish() {
    const dummy=new THREE.Object3D();
    for(const [material,items] of this.parts) {
      const mesh=new THREE.InstancedMesh(new THREE.BoxGeometry(),material,items.length);
      items.forEach(([x,y,z,w,h,d,angle],i)=>{
        dummy.position.set(x,y,z);
        dummy.scale.set(w,h,d);
        dummy.rotation.y=angle;
        dummy.updateMatrix();
        mesh.setMatrixAt(i,dummy.matrix);
      });
      mesh.computeBoundingBox();
      mesh.computeBoundingSphere();
      this.add(mesh,Object.keys(this).find(k=>this[k]===material)??'detail');
    }
    this.parts.clear();
  }
  hip(mat,x,z,y,w,d,rise,inset) {
    const corners=(h,k)=>[[-1,-1],[-1,1],[1,1],[1,-1]].map(([a,b])=>[x+a*(w/2-k),h,z+b*(d/2-k)]);
    const eave=corners(y,0),ridge=corners(y+rise,Math.min(w*.49,d*.49,inset));
    const vertices=[];
    for(let i=0;i<4;i++) {
      const j=(i+1)%4;
      vertices.push(...eave[i],...eave[j],...ridge[j],...eave[i],...ridge[j],...ridge[i]);
    }
    vertices.push(...ridge[0],...ridge[1],...ridge[2],...ridge[0],...ridge[2],...ridge[3]);
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
    geo.computeVertexNormals();
    this.add(new THREE.Mesh(geo,mat),'hip');
    this.box(this.trim,x,y-.24,z,w,.24,d);
  }
  sign(text,x,y,z,w,h,angle=0,color='#be2423') {
    const canvas=document.createElement('canvas');
    canvas.width=768;
    canvas.height=192;
    const ctx=canvas.getContext('2d');
    ctx.font='bold 148px "Microsoft YaHei",sans-serif';
    ctx.textAlign='center';
    ctx.textBaseline='middle';
    ctx.fillStyle=color;
    [...text].forEach((ch,i)=>ctx.fillText(ch,768*(i+.5)/text.length,98,735/text.length));
    const map=new THREE.CanvasTexture(canvas);
    map.colorSpace=THREE.SRGBColorSpace;
    const mesh=new THREE.Mesh(new THREE.PlaneGeometry(w,h),new THREE.MeshBasicMaterial({map,transparent:true,depthWrite:false}));
    mesh.position.set(x,y,z);
    mesh.rotation.y=angle;
    this.add(mesh,'sign').castShadow=false;
  }
}
