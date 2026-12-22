// Generate a signed-distance bevel for each rounded surface. Only the
// background is displaced. Text and icons remain on the original pixel grid.
function lens(w,h,r){
  const canvas=document.createElement('canvas');
  canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d'),pixels=ctx.createImageData(w,h);
  const rim=Math.min(13,r*.63);
  for(let i=0;i<w*h;i++){
    const x=i%w+.5-w/2,y=Math.floor(i/w)+.5-h/2;
    const dx=Math.max(0,Math.abs(x)-w/2+r),dy=Math.max(0,Math.abs(y)-h/2+r);
    const len=Math.hypot(dx,dy),depth=Math.max(0,r-len);
    const k=len>0?111*Math.max(0,1-depth/rim)**2/len:0;
    pixels.data[i*4]=128-k*dx*Math.sign(x);
    pixels.data[i*4+1]=128-k*dy*Math.sign(y);
    pixels.data[i*4+3]=255;
  }
  ctx.putImageData(pixels,0,0);
  return canvas.toDataURL();
}

export function installGlass(){
  const svgNode=name=>document.createElementNS('http://www.w3.org/2000/svg',name);
  const svg=svgNode('svg'),defs=svgNode('defs');
  svg.style.cssText='position:fixed;width:0;height:0;pointer-events:none';
  svg.setAttribute('aria-hidden','true');svg.append(defs);document.body.append(svg);
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  // 触屏设备跳过昂贵的 SVG 位移折射层，只保留普通磨砂玻璃，减少雨雪连续渲染时的合成开销。
  const coarse=matchMedia('(pointer:coarse)').matches;
  document.querySelectorAll('.pane').forEach((pane,index)=>{
    if(!reduced.matches&&!coarse)pane.addEventListener('pointermove',e=>{
      const box=pane.getBoundingClientRect();
      pane.style.setProperty('--shine',((e.clientX-box.left)/box.width*100)+'%');
    });
    if(coarse||!CSS.supports('backdrop-filter','url(#lens)')||!navigator.userAgent.includes('Chrom'))return;
    const filter=svgNode('filter'),map=svgNode('feImage'),bend=svgNode('feDisplacementMap');
    filter.id='glass-'+index;
    filter.setAttribute('color-interpolation-filters','sRGB');
    for(const [key,value] of Object.entries({x:'0%',y:'0%',width:'100%',height:'100%'}))filter.setAttribute(key,value);
    map.setAttribute('preserveAspectRatio','none');map.setAttribute('result','field');
    for(const [key,value] of Object.entries({in:'SourceGraphic',in2:'field',xChannelSelector:'R',yChannelSelector:'G',scale:26}))bend.setAttribute(key,value);
    filter.append(map,bend);defs.append(filter);
    let size='';
    new ResizeObserver(()=>{
      const w=pane.offsetWidth,h=pane.offsetHeight;
      if(!w||!h||size===w+'x'+h)return;
      size=w+'x'+h;
      const radius=Math.min(parseFloat(getComputedStyle(pane).borderTopLeftRadius),w/2,h/2);
      map.setAttribute('href',lens(w,h,radius));
      pane.style.setProperty('--bend','url(#'+filter.id+')');
    }).observe(pane);
  });
}
