import * as THREE from 'three';
import { solarArc } from './SolarArc.js';
import { installGlass } from './Glass.js';
import geo from '../../_ref/georef.json';
import { chinaClock, sunPosition } from './Solar.js';
import { icon } from './Icons.js';
import { createSeasonController, applySeasonAtmosphere } from './Season.js';

const get=id=>document.getElementById(id);
const pad=n=>String(n).padStart(2,'0');
const seasons=['春','夏','秋','冬'];
const weather=['晴朗','多云','薄雾','雨天','飘雪'];
const symbols=['sun','cloud','mist','rain','snow'];

// World-space volumetric rain/snow lives in Precipitation.js; no screen-space overlay canvas.
export function setupTime(app){
  const panel=get('sun-panel'),toggle=get('light'),date=get('date'),minute=get('minute');
  const liveBtn=get('live-time'),strength=get('strength');
  const seasonCtrl=createSeasonController(app);
  let kind=0,live=false,timer,lastSeason=-1;
  function group(id,titles,icons,choose){
    return titles.map((title,i)=>{
      const b=document.createElement('button');
      if(icons)b.append(icon(icons[i]));
      b.append(title);b.onclick=()=>choose(i);get(id).append(b);
      return b;
    });
  }
  const mark=(items,n)=>{
    const group=items[0].parentElement;
    if(n>=0)group.style.setProperty('--slot',n);
    group.classList.toggle('has-selection',n>=0);
    items.forEach((b,i)=>b.setAttribute('aria-pressed',i===n));
  };
  const solar=t=>sunPosition(date.value,t,geo.origin_lat,geo.origin_lon);
  const arc=solarArc(minute,solar,date,()=>{stop();update();});
  function hourFor(i){
    if(i===1)return arc.noon();
    if(i===3)return 1290;
    let lo=i===0?240:750,hi=i===0?720:1230;
    for(let n=0;n<11;n++){
      const mid=(lo+hi)/2;
      if((solar(mid).elevation>3)===(i===2))lo=mid;else hi=mid;
    }
    return Math.round(hi);
  }
  const hours=group('hours',['清晨','正午','黄昏','夜晚'],null,i=>{
    stop();minute.value=hourFor(i);update();
  });
  const seasonButtons=group('seasons',seasons,['spring','leaf','fall','snow'],i=>{
    stop();date.value=date.value.slice(0,4)+'-'+['04','07','10','01'][i]+'-15';
    if(i===3)kind=4; // 点冬季按钮（即使本来就在冬季）也直接切到飘雪
    update();
  });
  const conditions=group('weather',weather,symbols,i=>{kind=i;update();});
  function update(){

    if(!date.value)date.value=chinaClock().date;
    const month=Number(date.value.slice(5,7)),season=Math.floor((month+9)%12/3);
    // 入冬自动切到飘雪（只在跨入冬季时触发，冬季里手动改天气后不被强制改回）；
    // 离开冬季时把自动带出的雪收掉（切到夏季保留给下面的“太热啦”提示处理）
    if(lastSeason===3&&season!==3&&season!==1&&kind===4)kind=0;
    if(season===3&&lastSeason!==3)kind=4;
    lastSeason=season;
    // 夏天不下雪：无论是先点飘雪再切夏季，还是夏季里点飘雪，都回落到晴朗并弹提示
    if(season===1&&kind===4){kind=0;app.ui?.notify('太热啦');}
    const t=+minute.value,sun=solar(t),amount=+strength.value/100;
    const time=pad(Math.floor(t/60))+':'+pad(t%60);
    const phase=sun.elevation< -6?3:sun.elevation>16?1:t<720?0:2;
    get('clock-text').textContent=time;
    get('phase').textContent=seasons[season]+'季 · '+weather[kind]+' · '+(phase===1?'白天':hours[phase].textContent);
    get('sky-card').dataset.phase=phase;
    arc.paint(t,kind);
    minute.setAttribute('aria-valuetext',time);
    liveBtn.setAttribute('aria-pressed',live);
    if(liveBtn.dataset.live!==String(live)){
      liveBtn.dataset.live=live;liveBtn.replaceChildren(icon('clock'),live?'同步中':'此刻');
    }
    liveBtn.title=live?'停止同步':'同步九江日期和时间';
    mark(hours,phase===1&&Math.abs(t-arc.noon())>65 ? -1 : phase);mark(seasonButtons,season);mark(conditions,kind);
    toggle.dataset.weather=kind;
    toggle.replaceChildren(icon(kind===0&&phase===3?'moon':symbols[kind]),seasons[season]+'季 · '+weather[kind],Object.assign(document.createElement('b'),{textContent:time}),icon('sliders'));
    get('strength-row').hidden=!kind;
    get('amount').textContent=strength.value+'%';
    app.day.useSun(sun);
    const day=app.day,cloud=[0,.72,.45,.97,.78][kind]*amount;
    applySeasonAtmosphere(day,season);
    day.sun.intensity*=1-cloud;
    day.hemi.intensity*=1+cloud*.33;
    const mist=new THREE.Color(kind===4?0xc2d2e0:0xb2c2cb).multiplyScalar(1-.85*day.night.value);
    day.sky.material.uniforms.zenith.value.lerp(mist,cloud);
    day.scene.fog.color.lerp(mist,cloud);
    day.sky.material.uniforms.haze.value.copy(day.scene.fog.color);
    day.haze=[0,.12,.88,.55,.52][kind]*amount;
    document.body.classList.toggle('night',day.night.value>.57);
    const snow=kind===4?amount:0;
    seasonCtrl.apply(season,snow,day.night.value);
    app.precip.setWeather(kind,amount,day.night.value);
    app.lakes?.invalidateReflections();
    app.invalidate();
  }
  function stop(){live=false;clearTimeout(timer);}
  function tick(){
    const now=chinaClock();date.value=now.date;minute.value=now.minutes;
    update();timer=setTimeout(tick,60050-Date.now()%60000);
  }
  liveBtn.onclick=()=>{if(live){stop();update();}else{live=true;tick();}};
  date.onchange=()=>{stop();update();};
  strength.oninput=update;
  function reset(){
    stop();kind=0;strength.value=65;date.value=chinaClock().date.slice(0,4)+'-07-15';minute.value=560;update();
  }
  get('reset-env').onclick=reset;
  function show(open){
    if(open===!panel.hidden && toggle.hidden===open)return;
    if(open && app.active)app.hideInfoCard();
    if(open){app.ui?.closeSearch();app.ui?.locator.close();}
    panel.hidden=!open;
    toggle.hidden=open;
    if(open)document.body.style.setProperty('--panel-height',panel.offsetHeight+'px');
    toggle.setAttribute('aria-expanded',open);
    app.invalidate();
    setTimeout(app.invalidate,390);
  }
  toggle.onclick=()=>{show(true);minute.focus({preventScroll:true});};
  get('time-close').onclick=()=>{show(false);toggle.focus({preventScroll:true});};
  document.addEventListener('pointerdown',e=>{
    if(!panel.hidden&&!panel.contains(e.target)&&!toggle.contains(e.target)&&!e.target.closest('#scene,#presets,.tools,.identity'))show(false);
  });
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!panel.hidden){show(false);e.stopImmediatePropagation();toggle.focus();}
  },true);
  new ResizeObserver(()=>{
    if(!panel.hidden)document.body.style.setProperty('--panel-height',panel.offsetHeight+'px');
    app.invalidate();
  }).observe(panel);
  installGlass();
  reset();
  show(innerWidth>=950&&innerHeight>=640);
  return {show};
}
