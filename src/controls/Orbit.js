import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CAMERA } from '../core/Config.js';
import { heightAt } from '../campus/Terrain.js';
import { presets } from '../campus/Places.js';

export class Orbit {
  constructor(camera, dom, bounds, invalidate) {
    this.camera = camera;
    this.invalidate = invalidate;
    this.bounds = bounds;
    this.controls = new OrbitControls(camera, dom);
    Object.assign(this.controls, {
      enableDamping:true, dampingFactor:.11, screenSpacePanning:false,
      minDistance:CAMERA.minDistance, maxDistance:CAMERA.maxDistance, maxPolarAngle:CAMERA.maxPolarAngle,
      zoomSpeed:1.12, rotateSpeed:.74, panSpeed:.82,
    });
    this.controls.addEventListener('change', invalidate);
    this.controls.addEventListener('start', () => {
      this.flight = null;
      this.onManual?.();
    });
    this.reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.preset('home',false);
  }
  preset(key, motion=true) {
    const cam = presets.find(p=>p.key===key)?.cam;
    if (!cam) return;
    const [x,y,z,a,b,c]=cam;
    const f = Math.max(1, Math.min(1.65,.95/this.camera.aspect));
    const overview=key==='home';
    this.fly([a+(x-a)*f,b+(y-b)*f*(overview&&f>1?1.18:1),c+(z-c)*f,a,b,c],motion);
  }
  overview(motion=true) {
    const {x,z}=this.bounds.center;
    const h=Math.max(1560,1240/this.camera.aspect);
    this.fly([x,Math.min(3370,h),z+3,x,0,z],motion);
  }
  focus(p, base) {
    const f = Math.max(1,Math.min(2.1,1.05/this.camera.aspect));
    const [dx,dy,dz]=p.eye;
    const aim = base + (p.height ? p.height*.45 : 0);
    this.fly([p.x+dx*f,base+dy*f,p.z+dz*f,p.x,aim,p.z]);
  }
  zoom(factor) {
    const t=this.controls.target;
    const delta=this.camera.position.clone().sub(t);
    const length=THREE.MathUtils.clamp(delta.length()*factor,CAMERA.minDistance,CAMERA.maxDistance);
    this.fly([...delta.setLength(length).add(t).toArray(),...t.toArray()],true,260);
  }
  north() {
    const t=this.controls.target, pos=this.camera.position;
    const r=Math.hypot(pos.x-t.x,pos.z-t.z);
    this.fly([t.x,pos.y,t.z+r,...t.toArray()],true,570);
  }
  fly(cam, motion=true, duration) {
    this.controls.enableDamping=false;
    this.controls.update();
    this.controls.enableDamping=true;
    this.flight=null;
    if (!motion || this.reduce) return this.setCamera(...cam);
    const target=new THREE.Vector3(...cam.slice(3)), dest=new THREE.Vector3(...cam);
    const start=this.camera.position.clone(), from=this.controls.target.clone();
    const length=start.distanceTo(dest);
    this.flight={start,from,dest,target,time:performance.now(), duration:duration??Math.min(1450,680+length*.95), lift:duration?0:Math.min(255,length*.26)};
    this.invalidate();
  }
  setCamera(x,y,z,a,b,c) {
    this.camera.position.set(x,y,z);
    this.controls.target.set(a,b,c);
    this.controls.update();
    this.invalidate();
  }
  update() {
    const f=this.flight;
    if(f) {
      const t=Math.min(1,(performance.now()-f.time)/f.duration);
      const u=t*t*(3-2*t);
      this.camera.position.lerpVectors(f.start,f.dest,u);
      this.camera.position.y+=Math.sin(Math.PI*u)*f.lift;
      this.controls.target.lerpVectors(f.from,f.target,u);
      if(t===1)this.flight=null;
      this.invalidate();
    }
    this.controls.update();
    const eye=this.camera.position;
    const minEye=heightAt(eye.x,eye.z)+3.6;
    if (eye.y<minEye) {
      eye.y=minEye;
      this.camera.lookAt(this.controls.target);
    }
    this.camera.updateMatrixWorld();
  }
}
