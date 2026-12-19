import * as THREE from 'three';
import { solarArc } from './SolarArc.js';
import { installGlass } from './Glass.js';
import geo from '../../_ref/georef.json';
import { chinaClock, sunPosition } from './Solar.js';
import { icon } from './Icons.js';

const get=id=>document.getElementById(id);
const pad=n=>String(n).padStart(2,'0');
const seasons=['春','夏','秋','冬'];
const weather=['晴朗','多云','薄雾','雨天','飘雪'];
const symbols=['sun','cloud','mist','rain','snow'];
const palettes=[
  [0x95bf66,0x6f9e50,0xc3d76a,0xe99da7,0x83b866],
  [0x357652,0x709e3c,0x468145,0x5f914b,0x93ad45],
  [0xc85025,0xe19329,0x918237,0x9e3822,0xffb530],
  [0x8b9180,0x7e8172,0xb7ae91,0x6e847d,0x98a49d]
];

// Composite precipitation separately so an idle camera does not redraw the campus.
function precipitation(){
  const canvas=get('precipitation'), ctx=canvas.getContext('2d');
  const particles=Array.from({length:950},()=>[Math.random(),Math.random(),Math.random()]);
  let frame;
  return (kind,amount)=>{
    cancelAnimationFrame(frame);
    canvas.hidden=kind<3;
    if(canvas.hidden)return;
    const snow=kind===4;
    const reduced=matchMedia('(prefers-reduced-motion:reduce)').matches;
    function draw(t){
      const w=innerWidth,h=innerHeight;
      if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
      ctx.clearRect(0,0,w,h);
      ctx.fillStyle=ctx.strokeStyle=snow?'#ffffffd4':'#ecf7ff93';
      ctx.beginPath();
      for(let i=0;i<Math.min(950,w*h/1200)*amount;i++){
        const [a,b,c]=particles[i], v=(.55+c)*t;
        const x=(a*w+(snow?Math.sin(v*.001+i)*23:-v*.16)+w*100000)%w;
        const y=(b*h+v*(snow ? .058 : .87))%h;
        ctx.moveTo(x,y);
        if(snow)ctx.arc(x,y,.6+1.8*c,0,Math.PI*2);
        else ctx.lineTo(x-3*c,y+17*c);
      }
      if(snow)ctx.fill();else ctx.stroke();
      if(!reduced)frame=requestAnimationFrame(draw);
    }
    draw(performance.now());
  };
}

export function setupTime(app){
  const panel=get('sun-panel'),toggle=get('light'),date=get('date'),minute=get('minute');
  const liveBtn=get('live-time'),strength=get('strength');
  const rain=precipitation(),trees=[],lawns=new Set();
  app.scene.traverse(m=>{
    if(m.isInstancedMesh&&m.instanceColor&&/crown|vegetation/.test(m.name))trees.push(m);
    if(m.material?.userData?.surface==='grass')lawns.add(m.material);
  });
  let kind=0,live=false,timer,lastColour;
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
    stop();date.value=date.value.slice(0,4)+'-'+['04','07','10','01'][i]+'-15';update();
  });
  const conditions=group('weather',weather,symbols,i=>{kind=i;update();});
  function update(){

    if(!date.value)date.value=chinaClock().date;
    const month=Number(date.value.slice(5,7)),season=Math.floor((month+9)%12/3);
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
    day.sun.intensity*=1-cloud;
    day.hemi.intensity*=1+cloud*.33;
    const mist=new THREE.Color(kind===4?0xdceaf4:0xb2c2cb).multiplyScalar(1-.85*day.night.value);
    day.sky.material.uniforms.zenith.value.lerp(mist,cloud);
    day.scene.fog.color.lerp(mist,cloud);
    day.sky.material.uniforms.haze.value.copy(day.scene.fog.color);
    day.haze=[0,.12,.88,.55,.52][kind]*amount;
    document.body.classList.toggle('night',day.night.value>.57);
    const snow=kind===4?amount:0;
    const key=season+'-'+snow;
    if(lastColour!==key){
      const color=new THREE.Color(),ice=new THREE.Color(0xeaf5ff);
      for(const mesh of trees){
        for(let i=0;i<mesh.count;i++){
          color.setHex(palettes[season][(i*17+Math.floor(i/7))%5]).lerp(ice,snow*.8);
          mesh.setColorAt(i,color);
        }
        mesh.instanceColor.needsUpdate=true;
      }
      for(const mat of lawns){
        mat.userData.baseTint??=mat.color.clone();
        mat.color.copy(mat.userData.baseTint).multiply(color.setHex([0xeaffc9,0xbeebde,0xffc984,0xd6c8b0][season]));
        mat.emissive.copy(ice).multiplyScalar(snow*.56);
      }
      lastColour=key;
    }
    for(const mat of lawns)mat.emissiveIntensity=1-.83*day.night.value;
    rain(kind,amount);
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
