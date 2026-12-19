import * as THREE from 'three';

// A shared facade atlas. Window spacing, paired panes and end bays correspond to PhotoDormitory.
// In the distance no individual railings, fans, or window mullions are submitted.
function makeAtlas() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const ctx = c.getContext('2d');
  function fill(col, x, y, w, h) {
    ctx.fillStyle = col;
    ctx.fillRect(x,y,w,h);
  }
  fill('#b85a42',0,0,1024,512);
  for (let b = 0; b < 9; b++) {
    const x = b * 96 + 80;
    fill('#efe4ce',x,0,91,498);
    if (b === 6) {
      fill('#315064',x+8,0,74,498);
      fill('#a7b5b0',x+43,0,4,498);
      for (let y=0; y<498; y+=41) fill('#9baaad',x+8,y,74,3);
      continue;
    }
    for (let y=0; y<495; y+=82) {
      fill('#958f84',x+36,y+5,17,68);
      for (let w of [x+4,x+57]) {
        fill('#354858',w,y+13,30,47);
        fill('#5e8393',w+1,y+18,28,32);
        fill('#acb5b1',w+14,y+13,2,47);
      }
      fill('#d3cabb',x+37,y+41,16,15);
      fill('#fffaea',x,y+72,95,9);
    }
  }
  fill('#eee4cf',0,0,1024,10);
  fill('#a69282',0,498,1024,14);
  for (const x of [22,969]) for(let y=0;y<495;y+=82) fill('#365564',x,y+15,30,45);
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function distant(b, atlas, roof) {
  const points = b.polygon.filter(([x,z],i,p) => Math.hypot(x-p[(i+1)%p.length][0],z-p[(i+1)%p.length][1]) > .5)
    .map(([x,z])=>[x-b.x,z-b.z]);
  const h = b.height, parts = new THREE.Group();
  const lens = points.map(([x,z],i)=>Math.hypot(x-points[(i+1)%points.length][0],z-points[(i+1)%points.length][1]));
  const positions=[], uv=[];
  points.forEach(([x,z],i) => {
    const [a,d]=points[(i+1)%points.length];
    const u = lens[i] > Math.max(...lens)*.65 ? 1 : .074;
    const v = 1 - b.floors/6;
    positions.push(x,0,z,a,0,d,a,h,d, x,0,z,a,h,d,x,h,z);
    uv.push(0,v,u,v,u,1, 0,v,u,1,0,1);
  });
  const walls = new THREE.BufferGeometry();
  walls.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  walls.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  walls.computeVertexNormals();
  const body = new THREE.Mesh(walls,atlas);
  const outline = new THREE.Shape(points.map(([x,z])=>new THREE.Vector2(x,-z)));
  const cap = new THREE.Mesh(new THREE.ShapeGeometry(outline).rotateX(-Math.PI/2),roof);
  cap.position.y = h+.06;
  body.castShadow = cap.castShadow = body.receiveShadow = cap.receiveShadow = true;
  parts.add(body,cap);
  return parts;
}

export function installDormLod(campus) {
  const material = new THREE.MeshStandardMaterial({map:makeAtlas(),side:THREE.DoubleSide,roughness:.92});
  const parent = campus.dormitory.group;
  for (const inner of [...parent.children]) {
    if (!inner.name.startsWith('photo-dormitory-')) continue;
    const building = inner.children[0].userData;
    const {lift} = campus.lifts.get(building.id);
    const roof = inner.children.find(m=>m.material?.userData.roof)?.material ?? campus.dormitory.roof;
    const lod = new THREE.LOD();
    lod.name = 'residence-' + building.id;
    lod.position.copy(inner.position);
    inner.position.set(0,0,0);
    const far = distant(building,material,roof);
    far.position.y = lift;
    lod.addLevel(inner,0);
    lod.addLevel(far,165,.12);
    parent.add(lod);
  }
}
