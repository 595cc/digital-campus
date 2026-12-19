import * as THREE from 'three';
import { roadMix } from './RoadSite.js';
import { SITE_GRADE } from './SiteGrade.js';

function clipAxis(polygon, axis, value, sign) {
  const result = [];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    const da = (a[axis] - value) * sign, db = (b[axis] - value) * sign;
    if (da >= -1e-9) result.push(a);
    if ((da > 1e-9 && db < -1e-9) || (da < -1e-9 && db > 1e-9)) result.push(roadMix(a, b, da / (da - db)));
  }
  return result;
}

// 在共用网格内裁剪三角形，使道路、草地使用相同的地面采样间距。
export function siteSurfaceGeometry(parts, elevation, cellSize = 2, gradeOnly = false, reliefBounds = null) {
  const positions = [];
  const vertex = p => [p[0], elevation(...p), p[1]];
  const emit = (poly) => {
    for(let i=1; i+1<poly.length; i++) {
      let [a,b,c] = [poly[0], poly[i], poly[i+1]].map(p=>p.map(Math.fround));
      const area = (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0]);
      if(Math.abs(area)<1e-8)continue;
      if(area>0)[b,c]=[c,b];
      positions.push(...vertex(a),...vertex(b),...vertex(c));
    }
  };
  // Away from the two optional hills and the lake cut-out, only Z affects height.
  // Make strips in the transition, and retain the original triangles on the flat plateaus.
  const north = Math.floor(SITE_GRADE.northZ/cellSize)*cellSize;
  const south = Math.ceil(SITE_GRADE.southZ/cellSize)*cellSize;
  for (const { outer, holes } of parts) {
    const vectors = ring => ring.map(([x, z]) => new THREE.Vector2(x, -z));
    const vertices = [outer, ...holes].flat();
    const faces = THREE.ShapeUtils.triangulateShape(vectors(outer), holes.map(vectors));
    for (const face of faces) {
      const triangle = face.map(i => vertices[i]);
      const minZ = Math.min(...triangle.map(p => p[1])), maxZ = Math.max(...triangle.map(p => p[1]));
      if (gradeOnly) {
        if (maxZ <= north || minZ >= south) { emit(triangle); continue; }
        if (minZ < north) emit(clipAxis(triangle, 1, north, -1));
        if (maxZ > south) emit(clipAxis(triangle, 1, south, 1));
      }
      const lo = gradeOnly ? Math.max(north,minZ) : minZ;
      const hi = gradeOnly ? Math.min(south,maxZ) : maxZ;
      for (let row = Math.floor(lo / cellSize); row < Math.ceil(hi / cellSize); row++) {
        const strip = clipAxis(clipAxis(triangle, 1, row * cellSize, 1), 1, (row + 1) * cellSize, -1);
        if (strip.length < 3) continue;
        if (gradeOnly) { emit(strip); continue; }
        const minX = Math.min(...strip.map(p => p[0])), maxX = Math.max(...strip.map(p => p[0]));
        let left=minX, right=maxX;
        if(reliefBounds){
          const bounds=reliefBounds(row*cellSize,(row+1)*cellSize);
          if(maxX<=bounds.left || minX>=bounds.right){emit(strip);continue;}
          if(minX<bounds.left)emit(clipAxis(strip,0,bounds.left,-1));
          if(maxX>bounds.right)emit(clipAxis(strip,0,bounds.right,1));
          left=Math.max(minX,bounds.left);right=Math.min(maxX,bounds.right);
        }
        for (let col = Math.floor(left / cellSize); col < Math.ceil(right / cellSize); col++) {
          const cell = clipAxis(clipAxis(strip, 0, col * cellSize, 1), 0, (col + 1) * cellSize, -1);
          emit(cell);
        }
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

