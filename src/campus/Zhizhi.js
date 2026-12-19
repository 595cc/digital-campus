import * as THREE from 'three';

// 致知楼（U06–U12）白模：按实景照片与 OSM 轮廓还原的「日」字形双院落教学楼群。
// 平面由三道东西向长条主楼（U06 北 / U07 中 / U08 南）与四道南北向侧翼
// （U09/U10 西、U11/U12 东）围合出北、南两个内院。
// 面向内院的一侧为开放外廊：白色楼板带 + 金属栏杆 + 竖向砖柱；廊后为灰玻璃。
// 中部主楼（U07）两端共用一座高出屋面的砖砌楼梯间，正对两个内院各开入口门洞与竖排小窗。
// 白模只用白/浅灰墙体与灰玻璃，不使用贴图与彩色材质。
const HEIGHT = 20.5; // 与 OSM 高度一致
const FLOORS = 5;
const FH = HEIGHT / FLOORS; // 每层 4.1m
const CORRIDOR = 1.5; // 内廊外挑深度

// 两个内院的中心（世界坐标），用于判定外廊朝向
const NORTH_YARD = [-128.5, -394.5];
const SOUTH_YARD = [-129.5, -345.5];

// 每栋楼面向内院的一侧：轮廓节点索引区间（含首尾）与对应院落
const INNER = {
  U06: [{ range: [3, 4], yard: NORTH_YARD }],
  U07: [
    { range: [1, 2], yard: NORTH_YARD },
    { range: [5, 6], yard: SOUTH_YARD },
  ],
  U08: [{ range: [1, 2], yard: SOUTH_YARD }],
  U09: [{ range: [0, 1], yard: NORTH_YARD }],
  U10: [{ range: [0, 1], yard: SOUTH_YARD }],
  U11: [{ range: [2, 3], yard: NORTH_YARD }],
  U12: [{ range: [2, 3], yard: SOUTH_YARD }],
};

// 外立面（不朝内院的可见面）节点索引区间
const OUTER = {
  U06: [[0, 1], [1, 2], [5, 6]],
  U07: [[3, 4], [7, 8]],
  U08: [[3, 4], [4, 5], [5, 6]],
  U09: [[2, 3]],
  U10: [[2, 3]],
  U11: [[0, 1]],
  U12: [[0, 1]],
};

export class Zhizhi {
  constructor(parts) {
    this.group = new THREE.Group();
    this.meshes = [];
    this.parts = parts;

    // 白模材质
    this.wall = new THREE.MeshStandardMaterial({ color: 0xe7e4dd, roughness: 0.92 });
    this.wallLight = new THREE.MeshStandardMaterial({ color: 0xf2f0ea, roughness: 0.9 });
    this.trim = new THREE.MeshStandardMaterial({ color: 0xf9f8f5, roughness: 0.85 });
    this.glass = new THREE.MeshStandardMaterial({ color: 0x8a969d, roughness: 0.32, metalness: 0.18 });
    this.darkGlass = new THREE.MeshStandardMaterial({ color: 0x59666d, roughness: 0.38, metalness: 0.16 });
    this.pillar = new THREE.MeshStandardMaterial({ color: 0xdcd8d0, roughness: 0.92 });
    this.roof = new THREE.MeshStandardMaterial({ color: 0xa9adad, roughness: 0.95 });
    this.base = new THREE.MeshStandardMaterial({ color: 0xb6b5b0, roughness: 0.95 });

    this.mats = {
      trim: this.trim,
      glass: this.glass,
      dark: this.darkGlass,
      pillar: this.pillar,
      base: this.base,
      panel: new THREE.MeshStandardMaterial({color:0x384960,roughness:.51}),
    };
    this.batch = new Map();

    for (const part of parts) this.buildPart(part);
    this.flush();
    this.buildStairTower(parts.find((p) => p.id === 'U07'));
  }

  addMesh(mesh, part) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = part;
    this.group.add(mesh);
    this.meshes.push(mesh);
    return mesh;
  }

  box(w, h, d, material, x, y, z, part) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    return this.addMesh(mesh, part);
  }

  // 重复构件按「楼栋 + 材质」聚合为 InstancedMesh，减少 draw call
  item(part, kind, x, y, z, w, h, d, rotY) {
    const key = `${part.id}|${kind}`;
    let entry = this.batch.get(key);
    if (!entry) {
      entry = { part, kind, items: [] };
      this.batch.set(key, entry);
    }
    entry.items.push({ x, y, z, w, h, d, rotY });
  }

  flush() {
    for (const entry of this.batch.values()) {
      if (!entry.items.length) continue;
      const geometry = new THREE.BoxGeometry(1, 1, 1);
      const mesh = new THREE.InstancedMesh(geometry, this.mats[entry.kind], entry.items.length);
      const dummy = new THREE.Object3D();
      entry.items.forEach((it, index) => {
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(0, it.rotY, 0);
        dummy.scale.set(it.w, it.h, it.d);
        dummy.updateMatrix();
        mesh.setMatrixAt(index, dummy.matrix);
      });
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData = entry.part;
      this.group.add(mesh);
      this.meshes.push(mesh);
    }
  }

  uniquePoints(polygon) {
    const pts = [];
    for (const p of polygon) {
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 0.01) {
        pts.push([p[0], p[1]]);
      }
    }
    if (pts.length > 1) {
      const a = pts[0];
      const b = pts[pts.length - 1];
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.01) pts.pop();
    }
    return pts;
  }

  buildPart(part) {
    const pts = this.uniquePoints(part.polygon);
    if (part.height < HEIGHT) return this.buildPracticeWing(part,pts);
    this.buildBody(part, pts);
    this.buildParapet(part, pts);
    for (const cfg of INNER[part.id] || []) this.buildInner(part, pts, cfg);
    for (const [s, e] of OUTER[part.id] || []) this.buildOuter(part, pts, s, e);
  }

  // 卫星图浅色低屋面。全景内院西端明显低于两侧教学楼，连接处不再堆叠五层走廊。
  buildPracticeWing(part,pts) {
    const h=part.height;
    const shape=new THREE.Shape(pts.map(([x,z])=>new THREE.Vector2(x,-z)));
    const shell=new THREE.ExtrudeGeometry(shape,{depth:h,bevelEnabled:false}).rotateX(-Math.PI/2);
    this.addMesh(new THREE.Mesh(shell,[this.wallLight,this.wall]),part);
    for(const index of [0,2]) {
      const s=this.segment(pts,index);
      const nx=Math.sign(s.mx-part.x)*Math.abs(s.dz/s.len);
      const nz=-nx*s.dx/s.dz;
      const at=(kind,t,off,y,w,height,depth)=>this.item(part,kind,
        s.ax+t*s.dx+nx*off,y,s.az+t*s.dz+nz*off,w,height,depth,s.rotY);
      at('trim',.5,.04,h-.84,s.len,.18,.29);
      at('trim',.5,.04,5.35,s.len,2.3,.21);
      const n=Math.max(3,Math.round(s.len/5));
      for(let j=0;j<n;j++) {
        const t=(j+.5)/n;
        at('dark',t,.05,2.08,s.len/n-.66,3.37,.14);
        at('base',t,.14,2.1,.12,3.41,.12);
        at('pillar',t,.16,3.4,s.len/n-.62,.11,.22);
      }
      at('base',.5,1.1,3.93,8,.24,2.35);
    }
  }

  // 主体：按真实轮廓拉伸，顶面用屋面材质，侧面用墙色
  buildBody(part, pts) {
    const shape = new THREE.Shape();
    pts.forEach(([x, z], index) => {
      if (index === 0) shape.moveTo(x, -z);
      else shape.lineTo(x, -z);
    });
    shape.closePath();

    const geometry = new THREE.ExtrudeGeometry(shape, { depth: HEIGHT, bevelEnabled: false });
    geometry.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geometry, [this.roof, this.wall]);
    this.addMesh(mesh, part);
    // 卫星图可见三列双排深色屋面阵列，避开居中楼梯间。
    const line=this.segment(pts,part.id==='U08'?4:0);
    for(const side of [-1,1])for(let i=0;i<11;i++)for(const offset of [-3.1,3.1]){
      const u=side*(10+3.85*i);
      this.item(part,'panel',part.x+u,HEIGHT+.19,part.z+offset+line.dz/line.dx*u,3.68,.25,4.25,line.rotY);
    }
  }

  // 屋顶女儿墙：沿整圈轮廓压顶
  buildParapet(part, pts) {
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 0.3) continue;
      this.item(
        part,
        'trim',
        (a[0] + b[0]) / 2,
        HEIGHT + 0.38,
        (a[1] + b[1]) / 2,
        len + 0.1,
        0.76,
        0.42,
        Math.atan2(-dz, dx)
      );
    }
  }

  segment(pts, i) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    return {
      ax: a[0],
      az: a[1],
      dx,
      dz,
      len,
      mx: (a[0] + b[0]) / 2,
      mz: (a[1] + b[1]) / 2,
      rotY: Math.atan2(-dz, dx),
    };
  }

  // 内院一侧：开放外廊（楼板带 + 栏杆 + 竖向砖柱 + 廊后玻璃）
  buildInner(part, pts, cfg) {
    const segs = [];
    for (let i = cfg.range[0]; i < cfg.range[1]; i++) {
      const s = this.segment(pts, i);
      if (s.len < 0.3) continue;
      // 外法线指向内院
      let nx = -s.dz / s.len;
      let nz = s.dx / s.len;
      if (nx * (cfg.yard[0] - s.mx) + nz * (cfg.yard[1] - s.mz) < 0) {
        nx = -nx;
        nz = -nz;
      }
      s.nx = nx;
      s.nz = nz;
      segs.push(s);
    }

    for (const s of segs) {
      // 廊后玻璃（每层）
      for (let f = 0; f < FLOORS; f++) {
        const y = f * FH;
        this.item(part, 'glass', s.mx + s.nx * 0.08, y + 2.1, s.mz + s.nz * 0.08, s.len - 0.1, 2.2, 0.12, s.rotY);
        this.item(part, 'trim', s.mx + s.nx * 0.12, y + 3.16, s.mz + s.nz * 0.12, s.len, 0.18, 0.16, s.rotY);
      }

      // 楼板带：每层楼面与屋面外挑
      for (let f = 1; f <= FLOORS; f++) {
        const level = f === FLOORS ? HEIGHT : f * FH;
        this.item(
          part,
          'trim',
          s.mx + s.nx * (CORRIDOR / 2),
          level - 0.2,
          s.mz + s.nz * (CORRIDOR / 2),
          s.len + 0.08,
          0.4,
          CORRIDOR,
          s.rotY
        );
      }

      // 栏杆：二至五层廊边
      for (let f = 1; f < FLOORS; f++) {
        this.item(
          part,
          'trim',
          s.mx + s.nx * (CORRIDOR - 0.12),
          f * FH + 0.54,
          s.mz + s.nz * (CORRIDOR - 0.12),
          s.len,
          1.05,
          0.1,
          s.rotY
        );
      }

      // 底部基座
      this.item(part, 'base', s.mx + s.nx * 0.12, 0.3, s.mz + s.nz * 0.12, s.len, 0.6, 0.26, s.rotY);
    }

    // 竖向砖柱：沿外廊外沿按约 6.6m 间隔布置
    let total = 0;
    const cum = [];
    for (const s of segs) {
      cum.push(total);
      total += s.len;
    }
    const step = 6.6;
    const positions = [];
    for (let d = 0.9; d < total - 0.2; d += step) positions.push(d);
    if (total > 1.6) positions.push(total - 0.6);
    for (const d of positions) {
      let k = 0;
      while (k < segs.length - 1 && cum[k + 1] <= d) k++;
      const s = segs[k];
      const t = Math.max(0, Math.min(1, (d - cum[k]) / s.len));
      const px = s.ax + s.dx * t + s.nx * (CORRIDOR - 0.3);
      const pz = s.az + s.dz * t + s.nz * (CORRIDOR - 0.3);
      this.item(part, 'pillar', px, HEIGHT / 2, pz, 0.72, HEIGHT, 0.72, s.rotY);
    }
  }

  // 外立面：横向窗带 + 窗台/窗楣白线 + 基座
  buildOuter(part, pts, s, e) {
    const cx = part.x;
    const cz = part.z;
    for (let i = s; i < e; i++) {
      const g = this.segment(pts, i);
      if (g.len < 0.3) continue;
      let nx = -g.dz / g.len;
      let nz = g.dx / g.len;
      if (nx * (g.mx - cx) + nz * (g.mz - cz) < 0) {
        nx = -nx;
        nz = -nz;
      }
      for (let f = 0; f < FLOORS; f++) {
        const y = f * FH;
        this.item(part, 'glass', g.mx + nx * 0.06, y + 2.0, g.mz + nz * 0.06, g.len - 0.8, 2.0, 0.12, g.rotY);
        this.item(part, 'trim', g.mx + nx * 0.1, y + 0.92, g.mz + nz * 0.1, g.len, 0.22, 0.22, g.rotY);
        this.item(part, 'trim', g.mx + nx * 0.1, y + 3.06, g.mz + nz * 0.1, g.len, 0.16, 0.2, g.rotY);
      }
      const bays=Math.max(2,Math.round(g.len/3.45));
      for(let j=0;j<=bays;j++) {
        this.item(part,'pillar',g.ax+j*g.dx/bays+nx*.16,HEIGHT/2,g.az+j*g.dz/bays+nz*.16,.32,HEIGHT,.34,g.rotY);
      }
      this.item(part, 'base', g.mx + nx * 0.12, 0.35, g.mz + nz * 0.12, g.len, 0.7, 0.3, g.rotY);
    }
  }

  // 中部共用楼梯间：贯穿 U07 进深、两端外挑，正对两个内院开门洞与竖排小窗
  buildStairTower(part) {
    if (!part) return;
    const cx = -129;
    const cz = -370.8;
    const tw = 9;
    const td = 19; // 比 U07 进深略大，前后各外挑约 2m
    const th = HEIGHT + 3.7;

    this.box(tw, th, td, this.wall, cx, th / 2, cz, part);
    this.box(tw + 0.5, 0.32, td + 0.5, this.wallLight, cx, th + 0.16, cz, part);

    // 顶部女儿墙一圈
    for (const side of [-1, 1]) {
      this.box(tw + 0.5, 0.6, 0.4, this.wallLight, cx, th + 0.62, cz + side * (td / 2 + 0.05), part);
    }
    for (const side of [-1, 1]) {
      this.box(0.4, 0.6, td + 0.5, this.wallLight, cx + side * (tw / 2 + 0.05), th + 0.62, cz, part);
    }

    // 两个内院立面
    for (const side of [-1, 1]) {
      const faceZ = cz + side * (td / 2);
      const out = side * 0.06;

      // 入口门洞 + 白框
      this.box(3.6, 4.4, 0.16, this.darkGlass, cx, 2.25, faceZ + out, part);
      this.box(4.4, 0.32, 0.3, this.trim, cx, 4.56, faceZ + out * 1.6, part);
      for (const u of [-2.05, 2.05]) {
        this.box(0.32, 4.5, 0.3, this.trim, cx + u, 2.3, faceZ + out * 1.6, part);
      }

      // 竖向小窗：二至五层，顶部再补一扇
      for (let f = 1; f <= FLOORS; f++) {
        const y = f * FH + 2.1;
        if (y > th - 1.4) continue;
        this.box(1.5, 1.5, 0.1, this.trim, cx, y, faceZ + out * 0.35, part);
        this.box(1.15, 1.15, 0.16, this.glass, cx, y, faceZ + out, part);
      }
      this.box(1.5, 1.7, 0.1, this.trim, cx, HEIGHT + 2.35, faceZ + out * 0.35, part);
      this.box(1.15, 1.35, 0.16, this.glass, cx, HEIGHT + 2.35, faceZ + out, part);
    }
  }
}
