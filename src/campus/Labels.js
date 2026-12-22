import * as THREE from 'three';
import { primaryLabels } from './Places.js';

// Draw actual accessible buttons at projected anchors. A label always selects its own id.
export class Labels {
  constructor(campus, places, select) {
    this.visible=true;
    this.container=document.getElementById('markers');
    this.items=places.map(p=>{
      const button=document.createElement('button');
      button.type='button';
      button.className='marker';
      const rank=primaryLabels.indexOf(p.id);
      const groupTitle=p.id==='U06'||p.id==='D01';
      button.textContent=groupTitle?p.short:(p.dorm?p.name:p.title);
      button.setAttribute('aria-label',p.title);
      button.dataset.place=p.id;
      button.dataset.kind=p.category;
      button.hidden=true;
      button.addEventListener('click',()=>select(p));
      this.container.appendChild(button);
      const lift=campus.lifts.get(p.id)?.lift??0;
      const anchor=new THREE.Vector3(p.x,lift+p.height+1.4,p.z);
      return {p,button,anchor,projected:new THREE.Vector3(),rank:rank<0?99:rank,groupTitle};
    });
    this.refreshWidths();
  }
  refreshWidths() {
    const ctx=document.createElement('canvas').getContext('2d');
    ctx.font='600 13px "Microsoft YaHei", sans-serif';
    for(const item of this.items) item.width=ctx.measureText(item.button.textContent).width+38;
  }
  setVisible(flag) {
    this.visible=flag;
    this.container.hidden=!flag;
  }
  update(camera, target, active) {
    if(!this.visible)return;
    const w=innerWidth,h=innerHeight, small=w<=835&&h>590, overview=camera.position.distanceTo(target);
    const panels=[...document.querySelectorAll('.info:not([hidden]),#sun-panel:not([hidden]),#presets,.tools,#light:not([hidden]),#results:not([hidden])')].map(el=>el.getBoundingClientRect());
    const panelSig=panels.map(r=>Math.round(r.left)+','+Math.round(r.top)+','+Math.round(r.right)+','+Math.round(r.bottom)).join(';');
    const m=camera.matrixWorld.elements, p=camera.projectionMatrix.elements;
    const pose=[w,h,p[0],p[5],p[8],p[9],m[0],m[1],m[2],m[4],m[5],m[6],m[8],m[9],m[10],m[12],m[13],m[14],target.x,target.y,target.z];
    const prev=this._pose;
    // 镜头、视口、详情卡与环境面板都没变时（例如雨雪常驻渲染），跳过全部投影、排序与 DOM 写入。
    if(this._rendered && active===this._active && panelSig===this._panelSig
      && prev && pose.every((v,i)=>Math.abs(v-prev[i])<1e-4)) return;
    this._pose=pose;this._active=active;this._panelSig=panelSig;this._rendered=true;
    const taken=[], seen=new Set(), candidates=[];
    const limit=small?6:Math.min(12,Math.floor(w/122));
    for(const item of this.items) {
      const {anchor,p,projected:v,button}=item;
      const dist=camera.position.distanceTo(anchor);
      const chosen=active===p.id;
      if (!chosen && ((overview>420 && item.rank===99 && dist>315)|| (overview<155 && dist>260) || (dist>1000 && item.rank>9))) continue;
      v.copy(anchor).project(camera);
      if(v.z< -1||v.z>1)continue;
      const x=Math.round((v.x+1)*w/2), y=Math.round((1-v.y)*h/2);
      const width=item.width;
      if(x<width/2+8||x>w-width/2-8||y< (small?152:126)||y>h-(small?89:94)) continue;
      if(!small && x<210 && y>h-195) continue;

      if(panels.some(panel=>x+width/2>panel.left-6 && x-width/2<panel.right+6 && y>panel.top-5 && y-48<panel.bottom+5))continue;
      const score=chosen?-10000:overview>420?item.rank*23+dist*.065:dist+item.rank*.35;
      candidates.push({item,x,y,score,chosen});
    }
    candidates.sort((a,b)=>a.score-b.score);
    const visible=new Set();
    for (const {item,x,y,chosen} of candidates) {
      const {p,button,width}=item;
      const key=overview>340?p.short:p.id;
      if(seen.has(key) && !chosen) continue;
      if(taken.some(r=>Math.abs(x-r.x)<(width+r.width)/2+14 && Math.abs(y-r.y)<53))continue;
      taken.push({x,y,width});seen.add(key);
      visible.add(button);
      const title=(item.groupTitle && overview>340 && !chosen) || p.dorm?p.short:p.title;
      if(button.textContent!==title) button.textContent=title;
      button.classList.toggle('selected',chosen);
      button.style.transform='translate3d('+x+'px,'+y+'px,0) translate(-50%,calc(-100% - 16px))';
      if(taken.length>=limit)break;
    }
    for (const {button} of this.items) button.hidden=!visible.has(button);
  }
}
