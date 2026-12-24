import { icon } from './Icons.js';
import { setupTime } from './TimePanel.js';
import { Locator } from './Locator.js';
import { presets } from '../campus/Places.js';

const byId=id=>document.getElementById(id);
const galleries={gate:82998,jing:82997,track:59716,U13:59715,U14:59714};
const types=['全部','教学','生活','餐饮','运动','景观','公共'];
const categories={教学:'dorm',生活:'dorm',运动:'ball',景观:'lake',公共:'gate',餐饮:'pin'};
const normalize=s=>s.toUpperCase().replace(/[\s·栋号-]/g,'');
const button=(label,name,click)=>{
  const b=document.createElement('button');
  if(name)b.append(icon(name));
  b.append(label);
  b.onclick=click;
  return b;
};
export class Interface {
  constructor(app) {
    this.app=app;
    document.addEventListener("animationend",e=>{if(e.target.closest?.(".pane"))app.invalidate();});
    this.locator=new Locator(app);
    this.presets=new Map();
    document.querySelectorAll('[data-icon]').forEach(el=>el.prepend(icon(el.dataset.icon)));
    for(const p of presets) {
      const b=button(p.name,p.icon,()=>{
        this.dismiss();
        app.orbit.preset(p.key);
        this.markPreset(p.key);
      });
      this.presets.set(p.key,b);
      byId('presets').append(b);
    }
    this.markPreset(location.search.includes('cam=')?null:'home');
    app.orbit.onManual=()=>this.markPreset(null);
    byId('in').onclick=()=>app.orbit.zoom(.73);
    byId('out').onclick=()=>app.orbit.zoom(1.37);
    byId('north').onclick=()=>{app.orbit.north();this.markPreset(null);};
    byId('plan').onclick=()=>{this.dismiss();this.markPreset(null);app.orbit.overview();};
    byId('label-toggle').onclick=()=>{
      app.labels.setVisible(!app.labels.visible);
      byId('label-toggle').setAttribute('aria-pressed',app.labels.visible);
      app.invalidate();
    };
    this.environment=setupTime(app);
    const full=byId('fullscreen');
    full.hidden=!document.fullscreenEnabled;
    full.onclick=async()=>{
      try {
        if(document.fullscreenElement){await document.exitFullscreen();return;}
        await document.documentElement.requestFullscreen();
        // 手机端进入全屏后尝试锁定横屏：Android Chrome 有效，iOS Safari 等不支持则静默保持普通全屏
        if(this.app.coarse&&screen.orientation?.lock){
          try{await screen.orientation.lock('landscape');}catch{}
        }
      } catch {this.notify('当前窗口暂不支持全屏');}
    };
    document.addEventListener('fullscreenchange',()=>{
      const on=!!document.fullscreenElement;
      full.title=full.ariaLabel=on?'退出全屏':'全屏';
      if(!on)try{screen.orientation?.unlock?.();}catch{}
    });
    byId('info-close').onclick=()=>app.hideInfoCard();
    byId('focus').onclick=()=>{this.clearRoute();app.focus();};
    byId('directions').onclick=()=>{
      if(!byId('route').hidden){this.clearRoute();app.focus();return;}
      byId('route').hidden=false;
      byId('directions').setAttribute('aria-pressed','true');
      this.route();
    };
    byId('origin').onchange=()=>this.route();
    this.search();
    addEventListener('keydown',e=>{
      if(e.key==='Escape'){
        if(!byId('results').hidden)this.closeSearch();
        else if(!this.locator.panel.hidden)this.locator.close();
        else app.hideInfoCard();
      }
      if (e.key==='/'&&!e.ctrlKey&&document.activeElement!==byId('query')) {
        e.preventDefault();byId('query').focus();
      }
    });
  }
  markPreset(key) {
    this.current=key;
    const nav=byId("presets");
    nav.style.setProperty("--slot", Math.max(0,presets.findIndex(p=>p.key===key)));
    nav.classList.toggle("has-selection",Boolean(key));
    this.presets.forEach((b,k)=>b.setAttribute('aria-pressed',key===k));
  }
  dismiss() {
    this.environment.show(false);
    this.app.hideInfoCard();
    this.locator.close();
    this.closeSearch();
  }
  notify(text) {
    const el=byId('notice');
    clearTimeout(this.notifyTimer);
    el.textContent=text;el.classList.add('show');
    this.notifyTimer=setTimeout(()=>el.classList.remove('show'),1900);
  }
  search() {
    const results=byId('results'), input=byId('query'), matches=byId('matches');
    let filter=types[0];
    const render=()=>{
      const q=normalize(input.value);
      this.environment.show(false);
      results.hidden=false;
      input.setAttribute('aria-expanded','true');
      this.locator.close();
      matches.replaceChildren();
      const score=p=>[p.name,p.id,p.title].some(v=>normalize(v||'')===q)?0:p.dorm?3:2;
      const list=this.app.places.filter(p=> (filter===types[0]||p.category===filter)
        && normalize([p.title,p.id,p.aliases,p.category].join(' ')).includes(q)).sort((a,b)=>score(a)-score(b));
      for (const p of list) {
        const b=button(p.title,categories[p.category],()=>this.app.select(p,true));
        const span=document.createElement('span');
        span.textContent=p.category;b.append(span);
        matches.appendChild(b);
      }
      if(!list.length){
        const msg=document.createElement('p');msg.textContent='没有匹配的地点，试试“图书馆”或“D4”';matches.append(msg);
      }
      matches.scrollTop=0;
      for(const c of byId('filters').children)c.setAttribute('aria-pressed',c.textContent===filter);
    };
    for(const type of types)byId('filters').append(button(type,null,()=>{filter=type;render();}));
    input.onfocus=()=>{filter=types[0];render();};
    input.oninput=()=>{filter=types[0];render();};
    input.onkeydown=e=>{
      if(e.key==='ArrowDown'){e.preventDefault();matches.querySelector('button')?.focus();}
    };
    input.form.onsubmit=e=>{e.preventDefault();matches.querySelector('button')?.click();};
    byId('directory').onclick=()=>{if(results.hidden)input.focus();else this.closeSearch();};
    document.addEventListener('pointerdown',e=>{
      if(!byId('finder').contains(e.target)&&!results.hidden)this.closeSearch();
      if(!this.locator.panel.contains(e.target)&&!e.target.closest('.locator'))this.locator.close();
    });
  }
  closeSearch() {
    byId('results').hidden=true;
    const input=byId('query');
    input.setAttribute('aria-expanded','false');
    input.value='';
    input.blur();
  }
  clearRoute() {
    this.app.guide.clear();
    byId('route').hidden=true;
    byId('directions').setAttribute('aria-pressed','false');
    this.app.invalidate();
  }
  frameDetails() {
    const w=innerWidth,h=innerHeight;
    const card=byId('info-card').getBoundingClientRect();
    const below=w<=700&&h>590;
    const left=below?48:card.right+8;
    const right=w-(below?52:108);
    const top=below?136:(h>590?102:55);
    const bottom=below?card.top-8:h-(h>590?106:62);
    this.app.camera.setViewOffset(w,h,(w-left-right)/2,(h-top-bottom)/2,w,h);
    return {width:right-left,height:bottom-top};
  }
  route() {
    const app=this.app;
    const src=app.byId.get(byId('origin').value);
    const trip=app.guide.show(src,app.active);
    byId('route-status').textContent=!trip?'缺少连续路段，暂无路线。':trip.shared?'两处地点共用附近路段，实际入口请以现场为准。':
      '道路段约 '+Math.round(trip.meters/5)*5+' 米 · 仅供方位参考，起终点取附近道路。';
    if(trip?.center) {
      const {width,height}=this.frameDetails();
      const {center:c,size}=trip;
      const d=Math.min(3280,Math.max((size.x+36)/width,(size.z+36)/height,105/innerHeight)*innerHeight*1.48);
      app.orbit.fly([c.x,d,c.z+d*.08,c.x,c.y,c.z]);
    }else app.focus();
    app.invalidate();
  }
  card(p) {
    this.environment.show(false);
    this.clearRoute();
    this.app.camera.clearViewOffset();
    this.closeSearch();
    this.locator.close();
    this.markPreset(null);
    byId('info-card').hidden=false;
    byId('info-card').scrollTop=0;
    byId('info-name').textContent=p.title;
    byId('info-kind').textContent=p.category+' · 濂溪校区';
    byId('info-desc').textContent=p.about;
    byId('details').textContent=p.polygon?'模型参考　'+p.floorText+'　'+p.heightText:'';
    const from=byId('origin');
    from.replaceChildren();
    for(const loc of this.app.places) {
      if(loc.id!==p.id)from.add(new Option(loc.title,loc.id));
    }
    from.value=p.id==='gate'?'U14':'gate';
    const src=byId('source');
    src.hidden=!galleries[p.id];
    if(!src.hidden){
      src.href='https://www.jjvu.jx.cn/xxgk/xyfg/content_'+galleries[p.id];
      src.textContent='查看校方实景  ↗';
    }
  }
  update() {
    const {camera,orbit}=this.app;
    const t=orbit.controls.target;
    const angle=(orbit.controls.getAzimuthalAngle()*180/Math.PI).toFixed(2);
    if(angle!==this._needleAngle){
      byId('needle').style.transform='rotate('+angle+'deg)';
      this._needleAngle=angle;
    }
    const px=innerHeight/(2*Math.tan(camera.fov*Math.PI/360)*t.distanceTo(camera.position));
    const metres=[1,2,5,10,20,50,100,200,500,1000].find(v=>v*px>=46)??1000;
    const width=metres*px;
    if(Math.abs(width-(this._scaleWidth??-1))>.05){
      byId('scale').style.width=width+'px';
      this._scaleWidth=width;
    }
    const label=metres+' m';
    if(label!==this._scaleLabel){
      byId('scale').textContent=label;
      this._scaleLabel=label;
    }
    this.locator.update();
  }
}
