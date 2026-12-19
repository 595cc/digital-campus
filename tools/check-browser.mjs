// Render the current build in an isolated Chromium profile. No external server or CDP port.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { build } from 'vite';

const binary=process.env.CHROME_PATH??'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const output=path.resolve('.screenshots');
fs.mkdirSync(output,{recursive:true});
const buildingCount=JSON.parse(fs.readFileSync('_ref/buildings-v2.json','utf8')).buildings.length;
const audit=process.argv.includes('--audit');
const built=await build({build:{write:false,...(audit?{rolldownOptions:{input:'tools/audit/index.html'}}:{})},logLevel:'error'});
const files=new Map(built.output.map(item=>['/'+item.fileName,item.source??item.code]));
const server=http.createServer((req,res)=>{
  let url=req.url.split('?')[0];
  if(url==='/')url='/index.html';
  if(!files.has(url)){res.writeHead(404);res.end();return;}
  res.setHeader('Content-Type',({html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css',glb:'model/gltf-binary',png:'image/png',jpg:'image/jpeg',svg:'image/svg+xml'})[url.split('.').pop()]||'application/octet-stream');
  res.end(files.get(url));
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const origin='http://127.0.0.1:'+server.address().port;
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'campus-render-'));
const browser=spawn(binary,['--headless=new','--remote-debugging-pipe','--user-data-dir='+profile,
  '--disable-background-networking','--disable-extensions','--disable-sync','--no-first-run','--no-default-browser-check',
  '--enable-unsafe-swiftshader','--use-angle=swiftshader','about:blank'],
  {stdio:['ignore','ignore','pipe','pipe','pipe'],windowsHide:true});
let seq=0,tab,buf='',stderr='',closed=false;
const pending=new Map(), errors=[];
browser.stderr.on('data',d=>stderr=(stderr+d).slice(-1500));
function stop(err) {
  closed=true;
  for(const p of pending.values())p.reject(err);
  pending.clear();
}
browser.on('error',stop);
browser.on('exit',code=>stop(Error('Browser closed: '+code+' '+stderr)));
browser.stdio[4].setEncoding('utf8');
browser.stdio[4].on('data',data=>{
  buf+=data;
  for(let idx;(idx=buf.indexOf('\0'))>=0;){
    const m=JSON.parse(buf.slice(0,idx));buf=buf.slice(idx+1);
    if(m.id && pending.has(m.id)){
      const p=pending.get(m.id);pending.delete(m.id);
      if(m.error)p.reject(Error(m.error.message));else p.resolve(m.result);
    }
    if(m.method==='Runtime.consoleAPICalled'&&m.params.type==='error')
      errors.push(m.params.args.map(v=>v.description??v.value).join(' '));
    if(m.method==='Runtime.exceptionThrown')
      errors.push(m.params.exceptionDetails.exception?.description??m.params.exceptionDetails.text);
  }
});
function call(method,params={}) {
  return new Promise((resolve,reject)=>{
    if(closed)return reject(Error('Browser stopped '+stderr));
    const id=++seq;
    pending.set(id,{resolve,reject});
    browser.stdio[3].write(JSON.stringify({id,method,params,sessionId:tab})+'\0');
    setTimeout(()=>{if(pending.delete(id))reject(Error('Timeout '+method+' '+stderr));},55000).unref();
  });
}
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function ev(expression) {
  const r=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
  if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);
  return r.result?.value;
}
const ready=()=>ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
async function shot(label) {
  await ready();
  const sh=await call('Page.captureScreenshot',{format:'png'});
  fs.writeFileSync(path.join(output,'review-'+label+'.png'),Buffer.from(sh.data,'base64'));
}
async function resize(width,height) {
  await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
  await ready();
}
async function nav(suffix='') {
  await call('Page.navigate',{url:origin+'/'+suffix});
  await delay(470);
  for(let i=0;i<60;i++){
    if(errors.length)throw Error(errors.join('\n'));
    if(await ev('!!window.__app?.ready && location.search==='+JSON.stringify(suffix)))break;
    await delay(160);
  }
  assert(await ev('!!window.__app?.ready'), 'Campus initialization failed');
  await ev('window.__app.blenderModelPromise.then(()=>true)');
  await ready();await delay(420);
  assert.equal(await ev('__app.campus.pickProxies.length'),buildingCount);
  assert.equal(await ev('__app.blenderModelInfo?.meshes'),7);
}
async function clickAt(x,y) {
  for(const type of ['mousePressed','mouseReleased'])await call('Input.dispatchMouseEvent',{type,button:'left',buttons:type==='mousePressed'?1:0,clickCount:1,x,y});
  await ready();
}
async function click(selector) {
  const xy=await ev('(()=>{const el=document.querySelector('+JSON.stringify(selector)+');if(!el||el.hidden)return null;const b=el.getBoundingClientRect();return[b.x+b.width/2,b.y+b.height/2]})()');
  assert(xy,selector);await clickAt(...xy);
}
async function key(key) {
  for(const type of ['keyDown','keyUp'])await call('Input.dispatchKeyEvent',{type,key,code:key});
  await ready();
}
async function stats(label) {
  await ev('__app.invalidate()');await ready();
  const render=await ev('__app.renderer.info.render');
  console.log(label,render);
}
async function auditBuildings() {
  await call('Page.navigate',{url:origin+'/tools/audit/index.html'});
  for(let i=0;i<180;i++) {
    await delay(500);
    if(errors.length)throw Error(errors.join('\\n'));
    if(await ev('!!window.audit'))break;
  }
  assert.equal(await ev('window.audit?.entries.length'),buildingCount);
  const report=await ev('window.audit.report');
  const site=await ev('window.audit.site');
  fs.writeFileSync(path.join(output,'site-findings.json'),JSON.stringify(site,null,2));
  console.log('Site checks',JSON.stringify(site));
  assert.equal(site.missing.length,0);
  assert(report.every(row=>row.meshes>0&&row.iou>0&&row.top>0));
  fs.writeFileSync(path.join(output,'buildings-review.json'),JSON.stringify(report,null,2));
  const save=async(name,code)=>{
    const png=await ev('('+code+').toDataURL("image/png").split(",")[1]');
    fs.writeFileSync(path.join(output,name+'.png'),Buffer.from(png,'base64'));
  };
  await save('site-review','document.querySelector("#layout")');
  for(let i=0;i<report.length;i+=9) {
    await save('blocks-'+i,`(()=>{
      const canvas=document.createElement("canvas");canvas.width=1740;canvas.height=780;
      const ctx=canvas.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,1740,780);
      ctx.font="bold 18px Microsoft YaHei";ctx.fillStyle="#123f38";
      audit.entries.slice(${i},${i+9}).forEach((e,j)=>{
        const x=j%3*580,y=Math.floor(j/3)*260;
        ctx.fillText(e.p.id+"  "+e.p.title+"    "+e.scan.metrics.iou+"%",x+4,y+30);
        ctx.drawImage(e.top,x+3,y+45,285,186);
        ctx.drawImage(e.front,x+290,y+45,285,186);
      });return canvas;
    })()`);
  }
  console.log(report.length, 'model footprints checked',report.toSorted((a,b)=>a.iou-b.iou).slice(0,12).map(b=>[b.id,b.iou,b.offsetX,b.offsetZ,b.top]));
}
async function controls() {
  await nav();assert.equal(await ev('document.querySelector("#seasons [aria-pressed=true]").textContent'),'夏');await delay(500); await shot('dock');
  const pos=await ev('(()=>{const r=document.querySelector("#minute").getBoundingClientRect();return [r.x,r.y,r.width,r.height]})()');
  const drag=async(type,u,v)=>call('Input.dispatchMouseEvent',{type,x:pos[0]+pos[2]*u,y:pos[1]+pos[3]*v,buttons:type==='mouseReleased'?0:1,button:'left',clickCount:1});
  await drag('mousePressed',.5,.14);await drag('mouseMoved',.93,.83);await drag('mouseReleased',.93,.83);await ready();
  console.log('drag',await ev('document.querySelector("#clock-text").textContent'));
  assert(await ev('document.body.classList.contains("night")'));
  await key('Home');assert.equal(await ev('document.querySelector("#clock-text").textContent'),'00:00');
  await key('ArrowRight');assert.equal(await ev('document.querySelector("#clock-text").textContent'),'00:10');

  await click('#seasons button:nth-child(3)');await click('#hours button:nth-child(3)');assert.equal(await ev('document.querySelector("#seasons [aria-pressed=true]").textContent'),'秋');await delay(430);await shot('fall');
  await click('#weather button:nth-child(4)');await click('#hours button:nth-child(4)');await shot('rain');
  await click('#time-close');await resize(390,844);await delay(430);await shot('small');
  await click('#light');await delay(320);await click('#seasons button:nth-child(4)');await click('#weather button:nth-child(5)');await click('#hours button:nth-child(2)');await delay(430);await shot('snow');await resize(844,390);await delay(380);await shot('wide');await resize(390,844);await delay(360);
  await click('#reset-env');await click('#live-time');assert(await ev('document.querySelector("#live-time").getAttribute("aria-pressed")==="true"'))
  await delay(420);
  await click('#time-close');
  await delay(380);
  await ev('__app.orbit.reduce=true');
  await click('#presets button:nth-child(2)');
  assert.equal(await ev('__app.ui.current'),'gate');
  await click('#presets button:nth-child(1)');
  assert.equal(await ev('__app.ui.current'),'home');
  await resize(1366,768);
  await click('#light');await delay(410);
  const layout=await ev('["sun-panel","presets","minute"].map(id=>document.getElementById(id).getBoundingClientRect().toJSON())');
  assert(Math.abs(layout[0].x+layout[0].width/2-683)<1);
  assert(layout[1].left>layout[0].right && layout[0].bottom<768);
  await shot('desktop-final');
}
async function views() {
  await nav();
  await ev('__app.orbit.reduce=true');
  for(const name of ['home','gate','lake','field','living']) {
    await ev('__app.ui.presets.get("'+name+'").click()');
    await stats(name);
    await shot(name);
  }
  await ev('__app.orbit.setCamera(157.63,16,-221.23,94.27,7,-196.47)');
  await stats('C02');await shot('c02');
}
try {
  const {targetId}=await call('Target.createTarget',{url:'about:blank'});
  tab=(await call('Target.attachToTarget',{targetId,flatten:true})).sessionId;
  await call('Page.enable');await call('Runtime.enable');
  await resize(1440,900);
  if(audit)await auditBuildings();
  else if(process.argv.includes('--ui'))await controls();
  else await views();
  assert.deepEqual(errors,[]);
} finally {
  if(errors.length)console.error(errors.slice(0,4));
  if(!closed) {
    browser.stdio[3].write(JSON.stringify({id:++seq,method:'Browser.close'})+'\0');
    const timer=setTimeout(()=>browser.kill(),3500);
    await once(browser,'exit');clearTimeout(timer);
  }
  server.close();
  if(path.dirname(profile)===path.resolve(os.tmpdir()) && path.basename(profile).startsWith('campus-render-'))
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:3});
}
