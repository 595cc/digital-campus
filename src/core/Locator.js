import land from '../campus/campusLandscape.js';
import data from '../../_ref/buildings-v2.json';
import { stadiumPolygon, pointInPolygon } from '../campus/SiteLayout.js';
import { primaryLabels } from '../campus/Places.js';

const el=id=>document.getElementById(id);
export class Locator {
  constructor(app) {
    this.app=app;
    this.mini=el('mini');
    this.map=el('bigmap');
    this.panel=el('atlas');
    document.querySelector('.locator').onclick=()=>{
      this.panel.hidden=false;
      this.draw(this.map,true);
      this._bigShown=true;
      this._bigActive=app.active?.id??'';
      this._bigRoute=app.guide.result;
      this._bigSize=this.map.clientWidth+'x'+this.map.clientHeight;
    };
    el('map-close').onclick=()=>this.close();
    this.map.onclick=e=>{
      const box=this.map.getBoundingClientRect();
      const {sx,sy,k}=this.transform;
      const x=((e.clientX-box.left)*this.map.width/box.width-sx)/k;
      const z=((e.clientY-box.top)*this.map.height/box.height-sy)/k;
      const places=app.places;
      const nearest=this.tags.find(t=>Math.abs(t.x-x)<t.w/2 && Math.abs(t.z-z)<19)?.p
        ??places.find(p=>p.polygon&&pointInPolygon([x,z],p.polygon))
        ??places.filter(p=>Math.hypot(p.x-x,p.z-z)<43).sort((a,b)=>Math.hypot(a.x-x,a.z-z)-Math.hypot(b.x-x,b.z-z))[0];
      this.close();
      if(nearest)app.select(nearest,true);
      else app.orbit.fly([x,200,z+138,x,0,z]);
    };
  }
  close() {this.panel.hidden=true;this._bigShown=false;}
  update() {
    const app=this.app, ctrl=app.orbit.controls, t=ctrl.target, route=app.guide.result;
    const active=app.active?.id??'';
    // 小地图只在目标/朝向/选中/路线真正变化时重绘，雨雪常驻渲染时不再每帧重画整张 2D 地图。
    const miniKey=t.x.toFixed(1)+','+t.z.toFixed(1)+','+Math.round(ctrl.getAzimuthalAngle()*1000)+','+active;
    if(!this._miniDrawn || miniKey!==this._miniKey){
      if(this.mini.offsetWidth){
        this.draw(this.mini,false);
        this._miniDrawn=true;this._miniKey=miniKey;
      }
    }
    if(!this.panel.hidden){
      const size=this.map.clientWidth+'x'+this.map.clientHeight;
      if(!this._bigShown || this._bigActive!==active || this._bigRoute!==route || this._bigSize!==size){
        this.draw(this.map,true);
        this._bigShown=true;this._bigActive=active;this._bigRoute=route;this._bigSize=size;
      }
    }
  }
  draw(canvas,big) {
    if(big){
      canvas.width=canvas.clientWidth*2;
      canvas.height=canvas.clientHeight*2;
      this.tags=[];
    }
    const w=canvas.width,h=canvas.height,ctx=canvas.getContext('2d');
    const k=Math.min(w/1020,h/1250);
    const sx=w/2-220*k,sy=h/2+14*k;
    if(big)this.transform={sx,sy,k};
    ctx.setTransform(k,0,0,k,sx,sy);
    ctx.fillStyle='#e1eade';ctx.fillRect(-sx/k,-sy/k,w/k,h/k);
    ctx.lineJoin=ctx.lineCap='round';
    const draw=(points,color,width=0)=>{
      ctx.beginPath();
      for (const [x,z] of points)ctx.lineTo(x,z);
      if(width){ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();}
      else{ctx.fillStyle=color;ctx.fill();}
    };
    draw(data.meta.boundary_m,'#fcfaf1');
    for(const area of land.courts)draw(area.polygon,'#c2cead');
    for(const road of land.roads)draw(road.points,'#d7d9c9',big?road.width:10);
    for(const lake of land.water)draw(lake.polygon,'#73baba');
    draw(stadiumPolygon(land.tracks[0]),'#ce8467');
    draw(stadiumPolygon(land.tracks[0],-11),'#a2bf87');
    const selected=this.app.active?.id;
    for(const p of this.app.places)if(p.polygon)draw(p.polygon,p.id===selected?'#dc763c':p.dorm?'#bc8d72':'#578777');
    const route=this.app.guide.result;
    if(route)draw(route.points,'#008361',big?9:16);
    const {x,z}=this.app.orbit.controls.target;
    if(!big) {
      const angle=-this.app.orbit.controls.getAzimuthalAngle();
      ctx.save();ctx.translate(x,z);ctx.rotate(angle);
      draw([[0,0],[-135,-240],[135,-240]],'#146a574c');
      ctx.beginPath();ctx.arc(0,0,37,0,Math.PI*2);ctx.fillStyle='white';ctx.fill();
      ctx.beginPath();ctx.arc(0,0,26,0,Math.PI*2);ctx.fillStyle='#0b634d';ctx.fill();
      ctx.restore();
      return;
    }
    ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.font='600 '+Math.round(23/k)+'px "Microsoft YaHei",sans-serif';
    for(const p of this.app.places.toSorted((a,b)=>Number(a.dorm)-Number(b.dorm))) {
      if(!primaryLabels.includes(p.id)&&!p.dorm&&p.id!==selected)continue;
      const label=p.short;
      const width=ctx.measureText(label).width+17;
      if(this.tags.some(t=>Math.abs(t.z-p.z)<31/k&&Math.abs(t.x-p.x)<(t.w+width)/2))continue;
      ctx.lineWidth=7;ctx.strokeStyle='#fffef3';ctx.strokeText(label,p.x,p.z);
      ctx.fillStyle='#123f35';ctx.fillText(label,p.x,p.z);
      this.tags.push({p,x:p.x,z:p.z,w:width});
    }
  }
}
