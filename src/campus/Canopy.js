import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Shade each cluster from within, then instance the complete tree. Crown dimensions are
// limited by the ground clearances of GreenSite. No alpha cards or downloaded tree meshes.
export function canopy(evergreen) {
  const parts = [];
  function tuft(x,y,z,r,h,seed) {
    const g = new THREE.IcosahedronGeometry(1,0);
    const pos = g.attributes.position;
    const colors = [];
    for(let i=0; i<pos.count; i++) {
      const a=pos.getX(i), b=pos.getY(i), c=pos.getZ(i);
      const d=.95+.125*Math.sin(a*7+b*3+c*4+seed);
      const shade = (.69+.31*b) * (.64+.43*y/8.0) * (1.+.14*Math.sin(seed));
      pos.setXYZ(i,x+a*r*d,y+b*h*d,z+c*r*d);
      colors.push(shade*(.97+.11*b),shade,shade*(1.-.17*b));
    }
    g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    parts.push(g);
  }
  if (evergreen) {
    for(let i=0;i<4;i++) {
      const g = new THREE.ConeGeometry(3.17-i*.57,4.8-i*.53,8,1).toNonIndexed();
      const p=g.attributes.position, colors=[];
      for(let k=0;k<p.count;k++){
        const a=p.getX(k), b=p.getY(k), c=p.getZ(k);
        const d=1+.13*Math.cos(3*a-2*c+i);
        p.setXYZ(k,a*d,4.1+i*1.4+b+.34*Math.sin(a+c),c*d);
        const v=(b>0?1:.55)*(.67+i*.12);
        colors.push(v*.77,v,v*1.05);
      }
      g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
      parts.push(g);
    }
  } else {
    for (let i=0;i<6;i++) {
      const angle=i*2.4;
      tuft(Math.sin(angle)*1.6,5+.33*i,Math.cos(angle)*1.55,1.94,1.84,i*5);
    }
    tuft(.15,7.1,-.2,2.2,1.98,5);
  }
  const crown=mergeGeometries(parts);
  crown.computeVertexNormals();
  parts.forEach(g=>g.dispose());
  return crown;
}
