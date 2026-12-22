// Keep the original modelling classes and their material roles. This palette is based on
// local photos and the university's public gallery. Unseen elevations share the same palette.
const roofs = new Map();
const palettes = {
  U14: { white: 0xb5b4ad, stone: 0xc9a88b, stoneLight: 0xdecbb7, brick: 0xac523c,
    gold: 0xd69941, meshSeam: 0x909390, seam: 0x526570, light: 0xe3ded0, dark: 0x47535c },
  U15: { brick: 0xbc5941, brickDark: 0x994631, white: 0xfff3d9, light: 0xe4d6c4 },
  U13: { wall: 0xb94e33, wallLight: 0xc16145 },
  U16: { wall: 0xbb533c, glass: 0x7398aa },
  U05: { wall: 0x964235, glass: 0x406c7a },
  U06: { pillar: 0xb9553a, trim: 0xf8efde },
  U01: { wall: 0xc27254, wallLight: 0xe1bb94, roof: 0xe1ddd3 },
  U02: { wall: 0xc96b4e },
  C01: { wall: 0xb3543d, wallLight: 0xb95540 },
  C02: { wall: 0xb74c38, roof: 0xbfbab0 },
  C07: { wall: 0xd06546 },
  C10: { wall: 0xc78a63, pier: 0xb05a44 },
  C20: { wall: 0xdca578, wallLight: 0xfff0d3 },
  U17: { wall: 0xbd5939, pier: 0xa85039 },
  C12: { wall: 0xbd6850 },
};
const glass = { glass: 0x537d8c, curtain: 0x4986a4, blueGlass: 0x40809e, darkGlass: 0x263f4d,
  coreGlass: 0x49859a, curtainGlass: 0x257697, window: 0x28495a, skyGlass: 0x36637b };
const defaults = { wall: 0xb5553d, wallLight: 0xf4ebd9, trim: 0xfaf2de, pillar: 0xae5036,
  base: 0xb9af9f, roof: 0x918e85, ...glass };

export function finishArchitecture(model, id) {
  // 屋面材质先打标记（供冬季降雪覆白），自带写实材质的标杆楼也适用
  for (const mat of [model.roof, ...(Array.isArray(model.roofs) ? model.roofs : [])]) {
    if (mat?.isMeshStandardMaterial) mat.userData.roof = true;
  }
  // 已单独做写实材质的标杆楼（自带贴图/招牌）不再套统一调色板
  if (model.customFinish) return;
  const palette = {...defaults, ...palettes[id]};
  if (id === 'C01') palette.glass = 0x227aa5;
  for (const [role, color] of Object.entries(palette)) {
    const mat = model[role];
    if (!mat?.isMeshStandardMaterial) continue;
    mat.color.setHex(color);
    if (role === 'roof') mat.userData.roof = true;
    if (role in glass) {
      mat.roughness = .23;
      mat.metalness = .22;
      mat.userData.surface = 'glass';
    } else if (role === 'wall' || role.startsWith('brick') || role === 'pillar') {
      mat.userData.surface = 'brick';
    }
  }
}

// Sampled roof colours are slightly lightened to avoid baking the sun twice.
export function applyRoofColours(meshes, colors) {
  for (const mesh of meshes) {
    const id = mesh.userData.id;
    if (!colors.has(id) || palettes[id]?.roof) continue;
    function tone(mat) {
      if (!mat?.userData.roof) return mat;
      const key = id + mat.uuid;
      if (!roofs.has(key)) {
        const roof = mat.clone();
        roof.userData = { ...mat.userData, roof: true };
        roof.color.set(colors.get(id)).lerp(mat.color, .47);
        roofs.set(key, roof);
      }
      return roofs.get(key);
    }
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(tone) : tone(mesh.material);
  }
}

// World-space detail works for custom extrusions, instances and static batches alike.
export function decorateScene(root, night) {
  const seen = new Set();
  root.traverse(object => {
    if (!object.isMesh) return;
    for (const m of [].concat(object.material)) {
      if (seen.has(m) || !m?.isMeshStandardMaterial || !m.userData.surface) continue;
      seen.add(m);
      const type = m.userData.surface;
      const effect = effects[type];
      if (!effect) continue;
      m.customProgramCacheKey = () => 'campus-' + type;
      m.onBeforeCompile = shader => {
        shader.uniforms.uNight = night;
        shader.vertexShader = 'attribute vec2 aWalk;\nvarying vec2 vWalk;\nvarying vec3 siteP;\n' + shader.vertexShader.replace('#include <project_vertex>', `
          vec4 siteLocal = vec4(transformed, 1.);
          #ifdef USE_INSTANCING
            siteLocal = instanceMatrix * siteLocal;
          #endif
          siteP = (modelMatrix * siteLocal).xyz;
          vWalk = aWalk;
          #include <project_vertex>
        `);
        shader.fragmentShader = `varying vec3 siteP;
          varying vec2 vWalk;
          uniform float uNight;
          float siteHash(vec2 p) { vec3 q = fract(p.xyx * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx+33.33); return fract((q.x+q.y)*q.z); }
          float grain(vec2 p) { vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
            return mix(mix(siteHash(i),siteHash(i+vec2(1,0)),f.x),mix(siteHash(i+vec2(0,1)),siteHash(i+1.),f.x),f.y); }
          float seam(float v, float width) { float f=max(fwidth(v),.0001); return (1.-smoothstep(width,width+f,abs(fract(v+.5)-.5))) * (1.-smoothstep(.15,.65,f)); }
        ` + shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + effect);
      };
    }
  });
}

const effects = {
  brick: `
    float h = siteP.y * 8.5;
    float u = (siteP.x+siteP.z)*3.6+.5*mod(floor(h),2.);
    float joint = max(seam(h,.035),seam(u,.014));
    diffuseColor.rgb *= (0.82 + .18*smoothstep(.0,3.,siteP.y)) * (0.95+.1*grain(siteP.xz*.17)+.11*joint);
  `,
  glass: `
    vec2 bay = floor(vec2((siteP.x+siteP.z)/3.,siteP.y/3.5));
    float k = siteHash(bay);
    float fresnel = pow(1.-abs(dot(normalize(vNormal),normalize(vViewPosition))),3.);
    diffuseColor.rgb *= (.76 + k*.48);
    totalEmissiveRadiance += vec3(.22,.39,.51)*(.11+.38*fresnel)*(1.-uNight);
    totalEmissiveRadiance += uNight * step(.45,k) * vec3(1.1,.59,.22)*(.33+.7*k);
  `,
  grass: `
    diffuseColor.rgb *= .76+.30*grain(siteP.xz*.11)+.14*grain(siteP.xz*.84)+.065*grain(siteP.xz*6.);
    float patchy = grain(siteP.xz*.027);
    diffuseColor.rgb *= vec3(1.+.07*patchy, 1.+.03*patchy, 1.-.06*patchy);
  `,
  asphalt: `
    float aggregate=grain(siteP.xz*18.);
    float fade=1.-smoothstep(.04,.35,length(fwidth(siteP.xz)));
    diffuseColor.rgb *= .94+.12*grain(siteP.xz*.29)+(.23*aggregate-.115)*fade;
    diffuseColor.rgb *= 1.-uNight*.17;
  `,
  paving: `
    float line = max(seam(siteP.x*.66,.012),seam(siteP.z*.66,.012));
    diffuseColor.rgb *= .94 + .075*grain(siteP.xz*.43) - line*.22;
  `,
  // 人行步道：按实景照片的席纹（篮席拼）灰色步道砖 —— 200×100 水泥砖两两成组横竖交错，
  // 深炭灰 / 中灰 / 浅灰 / 暖米灰混铺，砖面颗粒与污渍、深色砖缝，靠草坪外沿与砖缝处带青苔。
  sidewalk: `
    vec2 w = vWalk;
    vec2 cell = w / .2;
    vec2 mi = floor(cell), fc = fract(cell);
    float odd = mod(mi.x + mi.y, 2.);
    float sv = mix(fc.x, fc.y, odd);
    float brick = floor(sv * 2.);
    float jw = .034;
    float joint = max(max(seam(cell.x, jw), seam(cell.y, jw)), seam(sv + .5, jw * 2.));
    float fade = 1. - smoothstep(.05, .24, length(fwidth(cell)));
    float bid = siteHash(vec2(mi.x * 1.7 + brick * 13.1 + odd * 5.3, mi.y * 1.9 + brick * 7.7 + odd * 3.1));
    vec3 cDark = vec3(.185,.195,.20), cMid = vec3(.355,.365,.36), cLight = vec3(.53,.525,.50), cWarm = vec3(.47,.445,.40);
    vec3 bc = bid < .24 ? mix(cDark, cMid, bid / .24 * 1.5) : bid < .7 ? mix(cMid, cLight, (bid - .24) / .46) : mix(cLight, cWarm, (bid - .7) / .3);
    float mott = .84 + .22*grain(w*41. + bid*17.) + .13*grain(w*6.3 + bid*5.);
    bc *= mott;
    float stain = grain(siteP.xz * .21 + 3.7);
    bc *= .68 + .42*stain;
    bc *= 1. - .22*smoothstep(.5,.8,grain(siteP.xz*.11+9.));
    bc = mix(bc, vec3(.105,.105,.10), joint*.88);
    float moss = smoothstep(.48,.75,grain(siteP.xz*1.9+5.)) * smoothstep(1.0,1.42,w.x) * (.4+.6*joint);
    bc = mix(bc, vec3(.27,.34,.17), moss*.55);
    vec3 avg = vec3(.35,.36,.355) * (.68 + .42*stain);
    bc *= 1. - uNight*.15;
    diffuseColor.rgb = mix(avg, bc, fade);
  `,
  field: `
    float pitch = dot(siteP.xz,vec2(.42262,.90631));
    diffuseColor.rgb *= .9+.13*smoothstep(-.08,.08,sin((pitch+28.76)*.61))+.07*grain(siteP.xz*.76);
  `,
  water: `
    vec2 p = siteP.xz;
    float ripples = grain(p*vec2(1.1,5.6))*.14 + grain(p*vec2(2.3,9.))*.07;
    float gleam = pow(1.-abs(normalize(cameraPosition-siteP).y),3.);
    diffuseColor.rgb *= (.76+ripples+.38*grain(p*.049));
    totalEmissiveRadiance += (vec3(.14,.24,.31)*(.1+ripples+gleam)+vec3(.13)*smoothstep(.167,.218,ripples))*(1.-uNight);
  `,
};

