import * as THREE from 'three';
import bands from '../../_ref/horizon.json';

const moods = [
  // Stylized daylight, late afternoon, blue hour. These are visual presets, not a live sun sensor.
  { name:'晴昼', sky:0x4e9ce0, horizon:0xe3f1f6, sun:0xfff1d3, hemi:0xe2efff, ground:0xecdece, power:2.83, ambient:.92, pos:[665,570,-310], night:0, exposure:.91 },
  { name:'暮色', sky:0x778dca, horizon:0xffca93, sun:0xffb276, hemi:0xcedfff, ground:0xe6b793, power:3.35, ambient:.9, pos:[-720,305,240], night:.22, exposure:.91 },
  { name:'夜景', sky:0x091934, horizon:0x41648e, sun:0xbbd5ff, hemi:0x91b2f2, ground:0x9da5b3, power:.46, ambient:.48, pos:[340,610,-580], night:1, exposure:.89 }
];

// Store the angular elevation and inverse range of each bearing. Reproject as the
// observer rises, without joining adjacent but geographically distant peaks with walls.
function skyline() {
  const data=new Uint8Array(512*3*4);
  bands.forEach((samples,k)=>{
    for(let i=0;i<512;i++) {
      const r=samples[i*2], h=samples[i*2+1], offset=(k*512+i)*4;
      data[offset]=THREE.MathUtils.clamp(Math.round(510*(h/r+.08)),0,255);
      data[offset+1]=Math.round(480000/r);
      data[offset+3]=255;
    }
  });
  const map=new THREE.DataTexture(data,512,3);
  map.wrapS=THREE.RepeatWrapping;
  map.minFilter=map.magFilter=THREE.LinearFilter;
  map.needsUpdate=true;
  return map;
}

export class Daylight {
  constructor(scene,renderer,center) {
    this.scene=scene;
    this.renderer=renderer;
    this.night={value:0};
    this.sun=new THREE.DirectionalLight();
    this.sun.target.position.copy(center);
    this.hemi=new THREE.HemisphereLight();
    const shadow=this.sun.shadow;
    const touch=matchMedia('(pointer:coarse)').matches;
    shadow.mapSize.setScalar(touch?2048:Math.min(renderer.capabilities.maxTextureSize,4096));
    Object.assign(shadow.camera,{left:-700,right:700,top:700,bottom:-700,near:8,far:2000});
    shadow.camera.updateProjectionMatrix();
    shadow.bias=-.00015;
    shadow.normalBias=.27;
    shadow.radius=1.6;
    this.sun.castShadow=true;

    const uniforms={profile:{value:skyline()},zenith:{value:new THREE.Color()},haze:{value:new THREE.Color()},light:{value:new THREE.Vector3()},night:this.night};
    this.sky=new THREE.Mesh(new THREE.SphereGeometry(22500,48,22),new THREE.ShaderMaterial({
      uniforms,side:THREE.BackSide,depthWrite:false,
      vertexShader:`varying vec3 ray;
        void main(){ray=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:`varying vec3 ray;
        uniform vec3 zenith,haze,light;
        uniform float night;
        uniform sampler2D profile;
        float noise(vec2 p){
          vec2 f=fract(p); f=f*f*(3.-2.*f); vec2 q=floor(p);
          float n=dot(q,vec2(1.,57.));
          vec4 h=fract(sin(n+vec4(0.,1.,57.,58.))*43758.54);
          return mix(mix(h.x,h.y,f.x),mix(h.z,h.w,f.x),f.y);
        }
        void main(){
          vec3 dir=normalize(ray);
          vec3 col=mix(haze,zenith,pow(smoothstep(-.04,.72,dir.y),.54));
          float s=max(0.,dot(dir,light));
          col+=(1.-night)*vec3(1.,.81,.57)*(.38*pow(s,18.)+.65*pow(s,280.)+smoothstep(.9998,.99996,s));
          vec2 sky=dir.xz/max(.065,dir.y+.13)*vec2(3.1,5.7);
          float clouds=noise(sky)*.51+noise(sky*2.17)*.27+noise(sky*4.88)*.15+noise(sky*9.8)*.07;
          col=mix(col,haze,smoothstep(.48,.77,clouds)*.5*smoothstep(.05,.24,dir.y));
          float az=atan(dir.z,dir.x)/6.283185+.000977;
          float slope=dir.y/max(.001,length(dir.xz));
          for (int i=2; i>=0; i--){
            vec2 sampleRG=texture2D(profile,vec2(az,(float(i)+.5)/3.)).rg;
            float alt=sampleRG.r*.5-.08-cameraPosition.y*sampleRG.g/1882.35;
            float mask=smoothstep(-.002,.002,alt-slope);
            float shade=(.16-.035*float(i)) * smoothstep(-.055, .082, slope+.06) * (1.-smoothstep(120.,490.,cameraPosition.y));
            vec3 ridge=mix(haze,vec3(.07,.275,.39)*(1.-night*.9),shade*(2.1-.25*float(i)));
            col=mix(col,ridge,mask);
          }
          gl_FragColor=vec4(col,1.);
          #include <colorspace_fragment>
        }`
    }));
    this.sky.renderOrder=-100;
    scene.add(this.hemi,this.sun,this.sun.target,this.sky);
    scene.fog=new THREE.Fog(0xe3f1f6,340,1850);
    this.set(0);
  }
  set(index) {
    this.index=index;
    return this.apply(moods[index]);
  }
  useSun({vector,elevation}) {
    this.index=-1;
    const [noon,dusk,night]=moods;
    const day=THREE.MathUtils.smoothstep(elevation,1,26);
    const dark=1-THREE.MathUtils.smoothstep(elevation,-6,4);
    const lit=THREE.MathUtils.smoothstep(elevation,-.8,9);
    const m={name:'太阳位置',night:Math.max(dark,(1-day)*.12)};
    for(const key of ['sky','horizon','sun','hemi','ground']) {
      m[key]=new THREE.Color(dusk[key]).lerp(new THREE.Color(noon[key]),day)
        .lerp(new THREE.Color(night[key]),dark).getHex();
    }
    for(const key of ['exposure','ambient']) {
      m[key]=THREE.MathUtils.lerp(THREE.MathUtils.lerp(dusk[key],noon[key],day),night[key],dark);
    }
    // After sunset only a dim, cool fill is active.
    m.pos=elevation>0 ? vector.map(v=>930*v) : night.pos;
    m.power=elevation>0 ? (2.6+.28*day)*lit : night.power*dark;
    this.apply(m);
  }
  apply(m) {
    this.night.value=m.night;
    this.scene.fog.color.setHex(m.horizon);
    this.scene.background=this.scene.fog.color;
    const u=this.sky.material.uniforms;
    u.haze.value.copy(this.scene.fog.color);
    u.zenith.value.setHex(m.sky);
    u.light.value.fromArray(m.pos).normalize();

    this.hemi.color.setHex(m.hemi);
    this.hemi.groundColor.setHex(m.ground);
    this.hemi.intensity=m.ambient;
    this.sun.color.setHex(m.sun);
    this.sun.intensity=m.power;
    this.sun.position.fromArray(m.pos).add(this.sun.target.position);
    this.renderer.toneMappingExposure=m.exposure;
    this.scene.environmentIntensity=.18-.13*m.night;
    this.renderer.shadowMap.needsUpdate=true;
    document.body.dataset.mood=this.index;
    return m.name;
  }
  update(camera,target) {
    this.sky.position.copy(camera.position);
    const d=camera.position.distanceTo(target);
    const haze=this.haze||0;
    // 雾的起点始终在注视点之后：镜头拉远时校园主体不会被雾越拉越白，只有目标后方的远景渐隐；
    // 雨雪天只把雾起点略前移、雾程略压短，保留空气感但不吞掉主体。
    this.scene.fog.near=d+420*(1-.62*haze);
    this.scene.fog.far=this.scene.fog.near+(1500+d*.55)*(1-.42*haze);
  }
}
