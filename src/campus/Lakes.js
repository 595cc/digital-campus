import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import data from '../../_ref/landscape-v2.json';

// The far material is cheap and casts no secondary camera rays. Only the nearest
// lake can render a reflected camera, and only when it occupies real screen area.
const shader = {
  name: 'CampusLake',
  uniforms: { ...Reflector.ReflectorShader.uniforms, night: {value:0} },
  vertexShader: `
    uniform mat4 textureMatrix;
    varying vec4 reflectionUV;
    varying vec3 world;
    void main() {
      world=(modelMatrix*vec4(position,1.)).xyz;
      reflectionUV=textureMatrix*vec4(position,1.);
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`,
  fragmentShader: `
    varying vec4 reflectionUV;
    varying vec3 world;
    uniform sampler2D tDiffuse;
    uniform float night;
    float hash(vec2 p) {
      vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
      q+=dot(q,q.yzx+33.33);
      return fract((q.x+q.y)*q.z);
    }
    float noise(vec2 p) {
      vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
      return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
    }
    void main() {
      vec3 viewDir=normalize(cameraPosition-world);
      vec2 p=world.xz;
      float wind=noise(p*.45)*.7 + noise(p*vec2(1.8,6.5))*.3;
      float ripples=noise(p*vec2(2.,7.)+wind*2.)-.5;
      vec2 distortion=vec2(noise(p*.97)-.5,.9*ripples+wind-.5);
      vec2 uv=reflectionUV.xy/reflectionUV.w+distortion*vec2(.004,.019);
      vec3 mirrored=texture2D(tDiffuse,uv).rgb;
      float fresnel=pow(1.-abs(viewDir.y),2.6);
      vec3 water=mix(vec3(.027,.106,.102),vec3(.053,.194,.168),wind)*(1.-night*.87);
      vec3 tint=mix(vec3(.42,.66,.66),vec3(.8,.9,.97),fresnel);
      vec3 result=mix(water,mirrored*tint,.21+.53*fresnel);
      result+=vec3(.95,.93,.85)*smoothstep(.39,.51,ripples)*.19*(1.-night);
      gl_FragColor=vec4(result,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`
};

export class Lakes {
  constructor(app) {
    this.items=[];
    if (!app.renderer.extensions.has('EXT_color_buffer_float')) return;
    const ming=app.campus.lakeLayout;
    const configs=[
      ['library-water',data.water.find(p=>p.id==='library-pond').polygon,.26],
      ['ming-lake-water',ming.shore,ming.waterY]
    ];
    for(const [name,points,y] of configs) {
      const far=app.scene.getObjectByName(name);
      if(!far)continue;
      const center=new THREE.Vector3();
      for(const [x,z] of points)center.add(new THREE.Vector3(x,0,z));
      center.divideScalar(points.length);
      center.y=y;
      const shape=new THREE.Shape(points.map(([x,z])=>new THREE.Vector2(x-center.x,center.z-z)));
      const width=matchMedia('(pointer:coarse)').matches ? 512 : 840;
      const near=new Reflector(new THREE.ShapeGeometry(shape),{
        textureWidth:width,textureHeight:width,clipBias:.00008,multisample:0,shader
      });
      near.material.uniforms.night=app.day.night;
      near.position.copy(center);
      near.rotation.x=-Math.PI/2;
      near.visible=false;
      near.name=name+'-reflection';
      app.scene.add(near);
      this.items.push({far,near,center});
    }
  }
  update(camera) {
    for(const {near,far,center} of this.items) {
      near.visible=camera.position.y<85 && camera.position.distanceTo(center)<155;
      far.visible=!near.visible;
    }
  }
}
