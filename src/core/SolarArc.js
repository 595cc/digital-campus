export function solarArc(control,solar,date,onChange){
  const canvas=control.querySelector('canvas'),ctx=canvas.getContext('2d');
  ctx.scale(3,3);
  const fmt=t=>String(Math.floor(t/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let cached,points,rise,set,peak,drag=null,apex;
  let frame,displayed,drawnPeak,currentWeather=0,aspect=1;
  new ResizeObserver(()=>{
    if(!canvas.offsetWidth)return;
    aspect=(canvas.offsetHeight*300)/(canvas.offsetWidth*129);
    if(displayed!==undefined)draw(displayed,drawnPeak,currentWeather);
  }).observe(canvas);
  function sample(){
    if(cached===date.value)return;
    cached=date.value;
    peak=0;
    let high=-90;
    points=Array.from({length:1440},(_,t)=>{
      const a=solar(t).elevation;
      if(a>high){peak=t;high=a;}
      return {a};
    });
    rise=points.findIndex(p=>p.a>=0);
    set=points.findLastIndex(p=>p.a>=0);
    // A single quadratic spans midnight to midnight. Redistribute minutes along
    // it so that both horizon crossings and the apex match the solar ephemeris.
    apex=36-20*high/90;
    const crossing=134*Math.sqrt((87-apex)/(113-apex));
    const knots=[[0,16],[rise,150-crossing],[peak,150],[set,150+crossing],[1439,284]];
    for(let i=1;i<knots.length;i++){
      const [a,x0]=knots[i-1], [b,x1]=knots[i];
      for(let j=a;j<=b;j++){
        const x=x0+(x1-x0)*(j-a)/(b-a);
        points[j].x=x;
        points[j].y=height(x,apex);
      }
    }
    document.querySelector('#rise').textContent='日出 '+fmt(rise);
    document.querySelector('#set').textContent='日落 '+fmt(set);
  }
  function disk(x,y,r,fill){
    ctx.beginPath();ctx.ellipse(x,y,r*aspect,r,0,0,Math.PI*2);ctx.fillStyle=fill;ctx.fill();
  }
  function height(x,top){
    return top+(113-top)*((x-150)/134)**2;
  }
  function paint(t,weather){
    sample();
    control.setAttribute('aria-valuenow',t);
    cancelAnimationFrame(frame);
    const from=displayed,top=drawnPeak,end=points[t].x;
    if(from==null || reduced.matches || drag!==null || Math.abs(from-end)<3){
      draw(end,apex,weather);return;
    }
    const start=performance.now();
    function step(now){
      const p=Math.min(1,(now-start)/380);
      const u=1-(1-p)**3;
      draw(from+(end-from)*u,top+(apex-top)*u,weather);
      if(p<1)frame=requestAnimationFrame(step);
    }
    frame=requestAnimationFrame(step);
  }
  function draw(x,top,weather){
    displayed=x;drawnPeak=top;currentWeather=weather;
    const y=height(x,top),dark=y>87.001;
    ctx.clearRect(0,0,300,129);
    if(dark)for(let j=1;j<=48;j++) disk(j*97%300,j*53%73,.35+j%4*.18,'#ffffff93');
    const glow=ctx.createRadialGradient(x,y,0,x,y,70);
    glow.addColorStop(0,dark?'#9de3ff66':'#fff4abcf');glow.addColorStop(1,dark?'#9de3ff00':'#fff4ab00');
    ctx.fillStyle=glow;ctx.fillRect(0,0,300,129);
    if(weather){
      for(let i=0;i<6;i++){
        const m=ctx.createRadialGradient(0,0,0,0,0,1);
        m.addColorStop(0,'#fffd');m.addColorStop(1,'#fff0');
        ctx.save();ctx.translate(i*63,19+(i*17)%49);ctx.scale(75,12);ctx.globalAlpha=.38;disk(0,0,1,m);ctx.restore();
      }
    }
    for(let j=0;j<3;j++){
      ctx.beginPath();ctx.moveTo(0,90);
      for(let i=0;i<=300;i+=2){
        const h=50+j*10+Math.sin(i*.042+j)*6+Math.sin(i*.126+5*j)*2+Math.sin(i*.32)*1.1+12*Math.sin(i*.011);
        ctx.lineTo(i,h);
      }
      ctx.lineTo(300,90);ctx.closePath();
      ctx.fillStyle=['#243f671f','#15365630','#14364e66'][j];ctx.fill();
    }
    ctx.fillStyle='#102d4d66';ctx.fillRect(0,87,300,42);
    ctx.fillStyle='#fff7';ctx.fillRect(0,87,300,.65);
    for(let i=0;i<28;i++)ctx.fillRect(i*71%300,89+i*19%38,i%11+3,.28);
    function trace(from,to,color,dash){
      ctx.strokeStyle=color;ctx.lineWidth=1.55;ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.moveTo(from,height(from,top));
      const mid=(from+to)/2;
      ctx.quadraticCurveTo(mid,2*height(mid,top)-(height(from,top)+height(to,top))/2,to,height(to,top));
      ctx.stroke();ctx.setLineDash([]);
    }
    trace(16,284,'#ffffffad',[2,3.5]);
    trace(16,x,'#fff',[]);
    const offset=134*Math.sqrt((87-top)/(113-top));
    for(const xx of [150-offset,150,150+offset])disk(xx,height(xx,top),2.5,'white');
    ctx.save();
    ctx.shadowBlur=32;ctx.shadowColor=dark?'#bcdeff':'#ffb543';
    disk(x,y,14,'#ffffff41');
    ctx.lineWidth=1;ctx.strokeStyle='#fffc';ctx.stroke();
    disk(x,y,9,dark?'#f1f7ff':'#fff6bd');
    if(dark)disk(x+3*aspect,y-2,7,'#43537b');
    ctx.restore();
  }
  function change(t){
    control.value=Math.max(0,Math.min(1439,Math.round(t)));
    onChange();
  }
  function move(e){
    const r=control.getBoundingClientRect();
    const x=(e.clientX-r.left)*300/r.width,y=(e.clientY-r.top)*129/r.height;
    let best=Infinity,time=0;
    for(let i=0;i<1440;i++){
      const p=points[i],d=(x-p.x)**2+(y-p.y)**2;
      if(d<best){best=d;time=i;}
    }
    change(time);
  }
  control.onpointerdown=e=>{
    if(drag!==null||e.button!==0)return;
    drag=e.pointerId;control.setPointerCapture(drag);move(e);
  };
  control.onpointermove=e=>{if(e.pointerId===drag)move(e);};
  control.onpointerup=e=>{if(e.pointerId===drag){move(e);drag=null;}};
  control.onlostpointercapture=()=>{drag=null;};
  control.onkeydown=e=>{
    const t=Number(control.value),step=e.shiftKey?1:10;
    const times={ArrowLeft:t-step,ArrowDown:t-step,ArrowRight:t+step,ArrowUp:t+step,PageUp:t+60,PageDown:t-60,Home:0,End:1439};
    if(Object.hasOwn(times,e.key)){e.preventDefault();change(times[e.key]);}
  };
  return {paint,noon:()=>{sample();return peak;}};
}
