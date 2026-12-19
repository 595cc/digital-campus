import * as THREE from 'three';

// C02 fallback white model, matched to the supplied front and oblique photographs.
// The building reads as one continuous volume with a deep centered recess, a nested white portal,
// a glazed rear wall, and sparse punched openings on the photographed side facade.
const PLINTH = 0.5;
const BODY_HEIGHT = 19;
const OUTER_OPENING_HEIGHT = 12;
const OUTER_OPENING_BOTTOM_RATIO = 0.90;
const RECESS_DEPTH = 8.2;
const INNER_PORTAL_HEIGHT = 10.3;
const INNER_PORTAL_DEPTH = 3.8;
const INNER_JAMB = 0.85;
const INNER_PORTAL_BOTTOM_RATIO = 0.94;
const DOOR_HEIGHT = 5.2;
const PARAPET_HEIGHT = 0.7;
const SIDE_WINDOWS = [
  [-7.0, 15.0, .95, 1.05],
  [-13.0, 11.5, 1.05, 1.15],
  [-17.0, 16.1, .82, .92],
  [-23.5, 8.3, 1.0, 1.1],
  [-27.5, 13.2, .88, .92],
  [-32.0, 5.6, 1.1, 1.0],
  [-36.0, 14.2, .95, 1.05],
];

export class Xinnian {
  constructor(building) {
    this.group = new THREE.Group();
    this.meshes = [];
    this.building = building;

    this.wall = new THREE.MeshStandardMaterial({ color: 0xe6e3dc, roughness: 0.92 });
    this.wallLight = new THREE.MeshStandardMaterial({ color: 0xf2f0ea, roughness: 0.9 });
    this.trim = new THREE.MeshStandardMaterial({ color: 0xf9f8f5, roughness: 0.85 });
    this.glass = new THREE.MeshStandardMaterial({ color: 0x97a3a9, roughness: 0.28, metalness: 0.22 });
    this.darkGlass = new THREE.MeshStandardMaterial({ color: 0x394248, roughness: 0.36, metalness: 0.12 });
    this.roof = new THREE.MeshStandardMaterial({ color: 0xa9adad, roughness: 0.95 });
    this.base = new THREE.MeshStandardMaterial({ color: 0xb8b7b2, roughness: 0.95 });

    const fit = fitFootprint(building.polygon, building);
    this.W = fit.depth;
    this.Dp = fit.length;
    this.group.rotation.y = fit.angle;
    this.group.position.set(building.x + fit.cx, 0, building.z + fit.cz);

    this.body = new THREE.Group();
    this.body.rotation.y = -Math.PI / 2;
    this.group.add(this.body);
    this.build();
  }

  add(mesh) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = this.building;
    this.body.add(mesh);
    this.meshes.push(mesh);
    return mesh;
  }

  box(w, h, d, material, x, y, z, name) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    mesh.name = name;
    return this.add(mesh);
  }

  profile(points, depth, material, z, name, baseY = PLINTH) {
    const shape = new THREE.Shape();
    shape.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i++) shape.lineTo(points[i][0], points[i][1]);
    shape.closePath();
    const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, steps: 1, curveSegments: 1 });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(0, baseY, z);
    mesh.name = name;
    return this.add(mesh);
  }

  build() {
    const W = this.W;
    const D = this.Dp;
    const front = D / 2;
    const openingW = W * 0.60;
    const openingBottomW = openingW * OUTER_OPENING_BOTTOM_RATIO;
    const openingH = OUTER_OPENING_HEIGHT;
    const innerW = openingW * 0.62;
    const innerBottomW = innerW * INNER_PORTAL_BOTTOM_RATIO;
    const innerH = INNER_PORTAL_HEIGHT;
    const recessRear = front - RECESS_DEPTH;
    const recessCenter = front - RECESS_DEPTH / 2;
    this.box(W + 0.8, PLINTH, D + 0.8, this.base, 0, PLINTH / 2, 0, 'C02-main-plinth');
    this.box(W, BODY_HEIGHT, D - RECESS_DEPTH, this.wall, 0,
      PLINTH + BODY_HEIGHT / 2, -RECESS_DEPTH / 2, 'C02-main-rear-volume');
    this.profile([[-W / 2, 0], [-openingBottomW / 2, 0], [-openingW / 2, openingH], [-W / 2, openingH]],
      RECESS_DEPTH, this.wall, front - RECESS_DEPTH, 'C02-front-left-pier');
    this.profile([[openingBottomW / 2, 0], [W / 2, 0], [W / 2, openingH], [openingW / 2, openingH]],
      RECESS_DEPTH, this.wall, front - RECESS_DEPTH, 'C02-front-right-pier');
    const headH = BODY_HEIGHT - openingH;
    this.box(W, headH, RECESS_DEPTH, this.wall, 0,
      PLINTH + openingH + headH / 2, recessCenter, 'C02-front-head-beam');

    this.profile([[-openingBottomW / 2 - .28, 0], [-openingBottomW / 2, 0],
      [-openingW / 2, openingH], [-openingW / 2 - .28, openingH]],
    RECESS_DEPTH, this.wallLight, front - RECESS_DEPTH, 'C02-recess-left-return');
    this.profile([[openingBottomW / 2, 0], [openingBottomW / 2 + .28, 0],
      [openingW / 2 + .28, openingH], [openingW / 2, openingH]],
    RECESS_DEPTH, this.wallLight, front - RECESS_DEPTH, 'C02-recess-right-return');
    this.box(openingW, .24, RECESS_DEPTH, this.wallLight,
      0, PLINTH + openingH - .12, recessCenter, 'C02-recess-soffit');

    const curtainH = openingH - .28;
    const curtainZ = recessRear + .2;
    this.box(openingW - .45, curtainH, .14, this.darkGlass,
      0, PLINTH + curtainH / 2, curtainZ, 'C02-recess-curtain-wall');
    for (let i = 1; i < 9; i++) {
      const x = -(openingW - .45) / 2 + (openingW - .45) * i / 9;
      this.box(.075, curtainH, .18, this.trim, x,
        PLINTH + curtainH / 2, curtainZ + .015, `C02-curtain-mullion-v-${i}`);
    }
    [3.1, 6.0, 8.9].forEach((y, i) => {
      this.box(openingW - .45, .075, .18, this.trim, 0,
        PLINTH + y, curtainZ + .015, `C02-curtain-mullion-h-${i + 1}`);
    });

    const portalZ = front - 3.5;
    this.profile([[-innerBottomW / 2, 0], [-innerBottomW / 2 + INNER_JAMB, 0],
      [-innerW / 2 + INNER_JAMB, innerH], [-innerW / 2, innerH]],
    INNER_PORTAL_DEPTH, this.wallLight, portalZ, 'C02-inner-left-jamb');
    this.profile([[innerBottomW / 2 - INNER_JAMB, 0], [innerBottomW / 2, 0],
      [innerW / 2, innerH], [innerW / 2 - INNER_JAMB, innerH]],
    INNER_PORTAL_DEPTH, this.wallLight, portalZ, 'C02-inner-right-jamb');
    const lintelBottomW = innerBottomW + (innerW - innerBottomW) * (innerH - INNER_JAMB) / innerH;
    this.profile([[-lintelBottomW / 2, innerH - INNER_JAMB], [lintelBottomW / 2, innerH - INNER_JAMB],
      [innerW / 2, innerH], [-innerW / 2, innerH]],
    INNER_PORTAL_DEPTH, this.wallLight, portalZ, 'C02-inner-portal-lintel');

    const doorW = 7.2;
    const doorZ = recessRear + .31;
    this.box(doorW, DOOR_HEIGHT, .14, this.darkGlass,
      0, PLINTH + DOOR_HEIGHT / 2, doorZ, 'C02-entrance-doors');
    for (let i = 1; i < 5; i++) {
      this.box(.08, DOOR_HEIGHT, .18, this.trim,
        -doorW / 2 + doorW * i / 5, PLINTH + DOOR_HEIGHT / 2, doorZ + .03,
        `C02-door-mullion-${i}`);
    }
    this.box(doorW, .12, .18, this.trim, 0,
      PLINTH + DOOR_HEIGHT - .06, doorZ + .03, 'C02-door-transom');
    this.box(innerBottomW, .08, .6, this.base, 0, PLINTH + .04, front - .1,
      'C02-entrance-threshold');

    SIDE_WINDOWS.forEach(([zOffset, y, width, height], i) => {
      this.box(.10, height, width, this.darkGlass,
        W / 2 + .035, PLINTH + y, front + zOffset, `C02-side-window-${i + 1}`);
    });
    this.box(.12, 2.7, 2.2, this.darkGlass,
      W / 2 + .04, PLINTH + 1.35, front - 4.0, 'C02-side-service-opening');

    const roofTop = PLINTH + BODY_HEIGHT + .3;
    this.box(W, .3, D, this.roof, 0, roofTop - .15, 0, 'C02-main-roof-slab');
    const parapets = [
      ['front', W, .28, 0, front - .14],
      ['back', W, .28, 0, -front + .14],
      ['left', .28, D, -W / 2 + .14, 0],
      ['right', .28, D, W / 2 - .14, 0],
    ];
    for (const [edge, w, d, x, z] of parapets) {
      this.box(w, .7, d, this.wall, x, roofTop + .35, z, `C02-main-parapet-${edge}`);
    }
    this.box(3.5, .5, 2.6, this.wallLight,
      W * .28, roofTop + .25, -D * .18, 'C02-roof-equipment');

    for (let i = 0; i < 3; i++) {
      const h = PLINTH * (i + 1) / 3;
      this.box(innerW + 2, h, .42, this.base, 0, h / 2,
        front + .36 + (2 - i) * .42, `C02-entrance-step-${i}`);
    }
  }
}

// Fit the longest footprint axis and derive a stable facade frame for the campus placement.
function fitFootprint(polygon, building) {
  let bestLen2 = 0;
  let angle = 0;
  let cos = 1;
  let sin = 0;
  for (let i = 0; i < polygon.length; i++) {
    const [x1, z1] = polygon[i];
    const [x2, z2] = polygon[(i + 1) % polygon.length];
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len2 = dx * dx + dz * dz;
    if (len2 > bestLen2) {
      bestLen2 = len2;
      const len = Math.sqrt(len2);
      cos = dx / len;
      sin = -dz / len;
      angle = Math.atan2(-dz, dx);
    }
  }

  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const [x, z] of polygon) {
    const dx = x - building.x;
    const dz = z - building.z;
    const u = dx * cos - dz * sin;
    const v = dx * sin + dz * cos;
    minU = Math.min(minU, u);
    maxU = Math.max(maxU, u);
    minV = Math.min(minV, v);
    maxV = Math.max(maxV, v);
  }

  const cu = (minU + maxU) / 2;
  const cv = (minV + maxV) / 2;
  return {
    length: maxU - minU,
    depth: maxV - minV,
    angle,
    cx: cu * cos + cv * sin,
    cz: -cu * sin + cv * cos,
  };
}