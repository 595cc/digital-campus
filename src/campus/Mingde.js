import { Architecture } from './Architecture.js';
import { entranceLayout } from './SiteLayout.js';

// 校方全景「明德楼」与北门航拍。九楼有会议室，按九层表现，层高和屋顶升高为估值。
// 局部 -Z 为文远楼方向，正面的大理石门套和台阶共用前广场中线。
export class Mingde extends Architecture {
  constructor(b) {
    const {origin,tangent:[dx,dz],length}=entranceLayout(b);
    super(b,Math.atan2(-dz,dx),origin);
    this.stone=this.material(0x725856,.48);
    this.cornice=this.material(0xd9bb90);
    this.slate=this.material(0x355467,.64);
    this.lobby=this.material(0xbb9861,.42);
    const h=b.height, w=length, d=19.8;
    const center=w*.5, wing=w*.25;
    this.box(this.base,0,0,d*.5,w,.58,d);
    this.box(this.stone,0,.58,d*.5,w,4.1,d);
    this.box(this.wall,0,4.68,d*.5,w,h-4.68,d);
    this.box(this.trim,0,4.53,d*.5,w+.4,.18,d+.5);
    this.box(this.cornice,0,4.76,d*.5,w+.55,.12,d+.64);
    for(const side of [-1,1]) {
      const z=side<0?0:d;
      const strip=(m,x,y,out,width,height,depth)=>this.box(m,x,y,z+side*out,width,height,depth);
      for(let j=0;j<29;j++) {
        const x=(j-14)*w/29;
        const outer=Math.abs(x)>center/2;
        if(outer) {
          strip(this.trim,x,4.9,.02,3.15,h-4.85,.19);
          strip(this.cornice,x-1.52,4.9,.18,.29,h-4.9,.46);
          strip(this.cornice,x+1.52,4.9,.18,.29,h-4.9,.46);
        }
        for(let f=0;f<b.floors;f++) {
          if(side<0 && Math.abs(x)<10 && f<3)continue;
          const sill=f===0?1.01:4.76+(f-1)*3.55+.96;
          const top=f===0?3.22:1.98;
          const ww=outer?1.74:2.15;
          strip(this.darkGlass,x,sill,.16,ww,top,.16);
          strip(this.glass,x,sill+.08,.255,ww-.14,top-.2,.055);
          strip(this.cornice,x,sill,.29,.07,top,.08);
          strip(this.frame,x,sill+top*.76,.31,ww,.075,.08);
          strip(this.trim,x,sill-.1,.26,ww+.31,.13,.45);
          if(f>0) {
            strip(this.trim,x,sill+top,.25,ww+.34,.13,.42);
            strip(this.cornice,x,sill-.77,.14,ww-.12,.6,.13);
            for(let k=0;k<3;k++)strip(this.trim,x,sill-.68+k*.18,.23,ww-.12,.055,.1);
          }
        }
      }
      for(const x of [-w*.25,w*.25])strip(this.wall,x,0,.1,.94,h+1.08,1.02);
    }
    for(const side of [-1,1]){
      for(const z of [6,13.5])for(let f=0;f<8;f++){
        this.box(this.glass,side*w/2,5.8+f*3.55,z,.17,1.95,1.68);
        this.box(this.trim,side*w/2,5.65+f*3.55,z,.46,.14,1.94);
      }
      this.hip(this.slate,side*(w-wing)/2,d/2,h+.22,wing+1.25,d+1.6,2.32,4.1);
    }
    this.box(this.trim,0,h,d/2,center,.95,d);
    this.hip(this.slate,0,d/2,h+1.1,center+1.45,d+2,3.12,5.4);
    this.buildPortal();
    this.finish();
  }

  buildPortal() {
    this.box(this.darkGlass,0,.94,-.16,17.6,8.4,.42);
    this.box(this.lobby,0,1,-.4,10.4,5.25,.1);
    for(let i=-5;i<=5;i++)this.box(this.frame,i*1.52,.94,-.46,.096,7.7,.08);
    for(const y of [3.9,5.6,7.7])this.box(this.frame,0,y,-.48,16.4,.13,.13);
    for(const sign of [-1,1]) {
      this.box(this.stone,sign*8.1,.88,-1.42,3.1,7.32,3.45);
      this.box(this.frame,sign*6.62,.94,-1.66,.18,6.61,2.91);
    }
    this.box(this.stone,0,7.5,-1.68,19.3,1.65,3.44);
    this.box(this.frame,0,9.15,-1.68,20,.18,3.6);
    this.box(this.stone,0,9.33,-1.72,20.65,.98,3.85);
    this.sign('明德楼',0,9.8,-3.69,4.45,1.1,Math.PI);
    this.box(this.base,0,0,-1.65,21,.95,3.3);
    for(let i=0;i<5;i++)this.box(this.base,0,0,-3.58-i*.56,21.5+i*.48,.95-(i+1)*.146,.56);
  }
}
