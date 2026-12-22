import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import c02ModelUrl from '../assets/models/C02-xinnian.glb?url';
import buildings from '../../_ref/buildings-v2.json';
import { CAMERA } from './Config.js';
import { Daylight } from './Daylight.js';
import { Precipitation } from './Precipitation.js';
import { Interface } from './Interface.js';
import { Orbit } from '../controls/Orbit.js';
import { Campus } from '../campus/Campus.js';
import { Landscape } from '../campus/Landscape.js';
import { Labels } from '../campus/Labels.js';
import { Gate } from '../campus/Gate.js';
import { Lakes } from '../campus/Lakes.js';
import { Guide } from '../campus/Guide.js';
import { buildTerrain, heightAt } from '../campus/Terrain.js';
import { mergeStatic } from '../campus/mergeStatic.js';
import { makePlaces } from '../campus/Places.js';
import { installDormLod } from '../campus/DormLod.js';
import { addSurroundings } from '../campus/Surroundings.js';
import { getWallPath } from '../campus/WallPath.js';
import { PerimeterWall } from '../campus/PerimeterWall.js';
import { CampusGates } from '../campus/CampusGates.js';
import landscapeData from '../campus/campusLandscape.js';
import { decorateScene } from '../campus/Finishes.js';
import { tuneXinnianModel, addXinnianPlaza } from '../campus/XinnianPlaza.js';

export class App {
  constructor(canvas) {
    this.canvas=canvas;
    this.places=makePlaces(buildings.buildings);
    this.byId=new Map(this.places.map(p=>[p.id,p]));
    this.coarse=matchMedia('(pointer: coarse)').matches;
    this.renderer=new THREE.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});
    this._quality=1;
    this.pixelRatio=0;
    this._applyPixelRatio();
    this.renderer.setSize(innerWidth,innerHeight);
    this.renderer.toneMapping=THREE.ACESFilmicToneMapping;
    Object.assign(this.renderer.shadowMap,{enabled:true,type:THREE.PCFShadowMap,autoUpdate:false,needsUpdate:true});
    this.scene=new THREE.Scene();
    const pmrem=new THREE.PMREMGenerator(this.renderer);
    const room=new RoomEnvironment();
    this.scene.environment=pmrem.fromScene(room,.04).texture;
    room.dispose();
    pmrem.dispose();

    this.campus=new Campus(this.scene);
    this.landscape=new Landscape(this.scene,this.campus);
    this.gate=new Gate(this.scene,{x:42,z:-482});
    const ground=buildTerrain();
    this.scene.add(ground);
    // 围墙与西南门/南门/东门（墙线已避开道路与步道）
    this.wallPath=getWallPath(buildings.meta.boundary_m);
    this.wall=new PerimeterWall(this.scene,this.wallPath);
    this.gates=new CampusGates(this.scene,this.wallPath,{roads:landscapeData.roads});
    this.outskirts=addSurroundings(this.scene,ground,this.landscape);
    const params=new URLSearchParams(location.search);
    if(!params.has('nomerge'))installDormLod(this.campus);
    const t=performance.now();
    this.batches=params.has('nomerge')?[]:mergeStatic(this.scene);
    this.mergeMs=Math.round(performance.now()-t);
    this.day=new Daylight(this.scene,this.renderer,this.campus.bounds.center);
    this.sun=this.day.sun;
    decorateScene(this.scene,this.day.night);
    this.lakes=new Lakes(this);
    this.guide=new Guide(this.scene,buildings.buildings);
    this.camera=new THREE.PerspectiveCamera(CAMERA.fov,innerWidth/innerHeight,CAMERA.near,CAMERA.far);
    this.invalidate=this.invalidate.bind(this);
    this.orbit=new Orbit(this.camera,canvas,this.campus.bounds,this.invalidate);
    this.precip=new Precipitation(this.scene,this.renderer,this.campus.bounds.center);
    const cam=params.get('cam')?.split(',').map(Number);
    if(cam?.length===6&&cam.every(Number.isFinite))this.orbit.setCamera(...cam);
    this.labels=new Labels(this.campus,this.places,p=>this.select(p));
    this.ui=new Interface(this);
    this.pointer=new THREE.Vector2();
    this.raycaster=new THREE.Raycaster();
    this.bindPicking();
    window.__heightAt=heightAt;
    window.addEventListener('resize',()=>this.resize());
    window.addEventListener('orientationchange',()=>setTimeout(()=>this.resize(),140));
    canvas.addEventListener('webglcontextrestored',()=>{this.renderer.shadowMap.needsUpdate=true;this.invalidate();});
    this.blenderModelPromise=this.loadBlenderC02();
    this.gate.onReady=this.invalidate;
  }
  async loadBlenderC02() {
    try {
      const {scene:root}=await new GLTFLoader().loadAsync(c02ModelUrl);
      const {lift}=this.campus.attachBlenderModel(root,'C02');
      tuneXinnianModel(root);
      addXinnianPlaza(root);
      decorateScene(root,this.day.night);
      this.campus.releaseBlenderFallback('C02');
      this.blenderModelInfo={id:'C02',meshes:root.children.length,lift};
      return root;
    } catch(error) {
      this.blenderModelError=error;
      this.campus.showBlenderFallback('C02');
      console.warn('C02 已启用本地备用模型',error);
      return null;
    } finally {
      this.renderer.shadowMap.needsUpdate=true;
      this.lakes?.invalidateReflections();
      this.invalidate();
    }
  }
  _applyPixelRatio() {
    const cap=this.coarse?1.4:1.8;
    const ratio=Math.max(.8,Math.min(devicePixelRatio,cap)*this._quality);
    if(Math.abs(ratio-this.pixelRatio)<.01) return;
    this.pixelRatio=ratio;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(innerWidth,innerHeight);
    this.lakes?.invalidateReflections();
  }
  bindPicking() {
    const c=this.canvas;
    const down=new Set();
    let start;
    c.addEventListener('pointerdown',e=>{
      down.add(e.pointerId);
      start=down.size===1&&e.button===0?{x:e.clientX,y:e.clientY}:null;
    });
    c.addEventListener('pointercancel',e=>{down.delete(e.pointerId);start=null;});
    c.addEventListener('pointermove',e=>{
      if(start&&Math.hypot(e.clientX-start.x,e.clientY-start.y)>5)start=null;
      if(!e.buttons&&e.pointerType==='mouse')c.style.cursor=this.pick(e)?'pointer':'grab';
    });
    c.addEventListener('pointerup',e=>{
      down.delete(e.pointerId);
      if(!start)return;
      const d=Math.hypot(e.clientX-start.x,e.clientY-start.y);
      start=null;
      if(d>5)return;
      const p=this.pick(e);
      if(p)this.select(p);
      else this.hideInfoCard();
    });
  }
  pick(e) {
    const rect=this.canvas.getBoundingClientRect();
    this.pointer.set((e.clientX-rect.left)/rect.width*2-1,1-(e.clientY-rect.top)/rect.height*2);
    this.raycaster.setFromCamera(this.pointer,this.camera);
    const hit=this.raycaster.intersectObjects(this.campus.pickProxies,false)[0];
    return this.byId.get(hit?.object.userData.id);
  }
  select(place,focus=false) {
    this.active=place;
    this.ui.card(place);
    this.highlight(place);
    if(focus)this.focus();
    this.invalidate();
  }
  focus() {
    if(!this.active)return;
    const p=this.active;
    this.ui.frameDetails();
    this.orbit.focus(p,this.campus.lifts.get(p.id)?.lift??heightAt(p.x,p.z));
  }
  highlight(p) {
    if(this.halo){
      this.halo.removeFromParent();
      this.halo.geometry.dispose();
      this.halo.material.dispose();
      this.halo=null;
    }
    if(!p)return;
    const ring=p.polygon??Array.from({length:48},(_,i)=>[p.x+16*Math.cos(i*Math.PI/24),p.z+16*Math.sin(i*Math.PI/24)]);
    const shape=new THREE.Shape(ring.map(([x,z])=>new THREE.Vector2(x,-z)));
    for(const hole of p.parts?.[0]?.slice(1)??[]) {
      shape.holes.push(new THREE.Path(hole.map(([x,z])=>new THREE.Vector2(x,-z))));
    }
    const geo=new THREE.ShapeGeometry(shape).rotateX(-Math.PI/2);
    const mat=new THREE.MeshBasicMaterial({color:0x29cfa7,transparent:true,opacity:.26,side:THREE.DoubleSide,depthWrite:false,depthTest:false,toneMapped:false});
    this.halo=new THREE.Mesh(geo,mat);
    this.halo.position.y=(this.campus.lifts.get(p.id)?.lift??0)+p.height+.25;
    this.halo.renderOrder=11;
    this.scene.add(this.halo);
  }
  hideInfoCard() {
    this.active=null;
    this.camera.clearViewOffset();
    this.highlight(null);
    document.getElementById('info-card').hidden=true;
    this.ui.clearRoute();
    this.invalidate();
  }
  start() {this.invalidate();}
  invalidate() {
    if(this.frame)return;
    this.frame=requestAnimationFrame(()=>{
      this.frame=0;
      const now=performance.now();
      const dt=now-(this._lastFrame||0);
      this._lastFrame=now;
      if(this.coarse&&this.ready&&dt>0&&dt<220){
        // 移动端自适应：连续掉帧时逐级降低渲染分辨率，优先保住镜头操控的跟手度。
        this._frameAvg=this._frameAvg?this._frameAvg*.88+dt*.12:dt;
        this._slowFrames=dt>25?(this._slowFrames||0)+1:0;
        if(this._slowFrames>=45&&this._frameAvg>25&&this._quality>.74){
          this._quality=Math.max(.74,this._quality*.87);
          this._applyPixelRatio();
          this._slowFrames=0;this._frameAvg=0;
        }
      }else if(dt>=220){this._slowFrames=0;}
      this.orbit.update();
      const target=this.orbit.controls.target;
      this.day.update(this.camera,target);
      this.precip.update(this.camera,target,this.day.night.value);
      this.lakes.update(this.camera);
      this.labels.update(this.camera,target,this.active?.id);
      this.ui.update();
      this.renderer.render(this.scene,this.camera);
      if(this.precip.active)this.invalidate();
      if(!this.ready){
        this.ready=true;
        document.getElementById('loader').classList.add('done');
      }
    });
  }
  resize() {
    this._applyPixelRatio();
    this.camera.aspect=innerWidth/innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth,innerHeight);
    this.lakes?.invalidateReflections();
    if(this.ui.current)this.orbit.preset(this.ui.current,false);
    if (this.active && !document.querySelector("#route").hidden) this.ui.route();
    else if (this.active && this.camera.view?.enabled) this.ui.frameDetails();
    this.invalidate();
  }
}
