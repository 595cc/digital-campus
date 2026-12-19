import { Architecture } from './Architecture.js';
import { wenyuanFrame } from './SiteLayout.js';

// 北门航拍、卫星长边及校方全景「文远楼」。由南北教学翼、两道横向连廊、
// 东西端翼围成三个露天内院。走廊宽度和挑板进深依据画面比例估算。
export class Wenyuan extends Architecture {
  constructor(building) {
    const {angle,center}=wenyuanFrame(building);
    super(building,angle,center);
    this.brick=this.material(0xae4e39);
    this.brickDark=this.material(0x8f4232);
    this.white=this.material(0xfff8e8);
    this.rail=this.material(0x859597,.4);
    this.soil=this.material(0x607c3a);
    this.floorH=(building.height-1)/building.floors;
    const h=building.height;
    this.box(this.base,0,0,0,162,1,53.5);
    for(const sign of [-1,1]) {
      const z=sign*20.5;
      // 柱下通道贯通庭院。两端玻璃楼梯间保留实心基座。
      this.box(this.brick,0,1+this.floorH,z+sign,160,h-1-this.floorH,10);
      this.box(this.roof,0,h,z,161,.35,12.9);
      for(let x=-76; x<=76;x+=8){
        for(const dz of [-4,4])this.box(this.trim,x,1,z+dz,.7,this.floorH,.7);
      }
      for(let i=-11;i<=11;i++){
        const x=6.68*i;
        this.box(this.brick,x,1,sign*26.55,.85,h-1,.74);
        this.box(this.brick,x,1,sign*14.55,.56,h-1,.56);
      }
      for(let f=1;f<building.floors;f++) {
        const y=1+f*this.floorH;
        this.box(this.white,0,y-.3,z,160,.38,12.67);
        for(let i=0;i<22;i++){
          const x=(i-10.5)*6.68;
          this.box(this.glass,x,y+.85,sign*26.56,5.91,2.12,.16);
          this.box(this.trim,x,y+.72,sign*26.66,6,.14,.36);
          for(let k=-2;k<=2;k++)this.box(this.frame,x+k*1.02,y+.85,sign*26.68,.067,2.12,.12);
          this.box(this.frame,x,y+2.31,sign*26.68,5.91,.085,.1);
          this.box(this.darkGlass,x,y+.75,sign*16.43,5.45,2.25,.17);
          this.box(this.white,x,y,sign*14.51,3.12,1.16,.23);
          this.box(this.rail,x,y+1.08,sign*14.53,6.7,.085,.09);
          for(const d of [-2.9,-2.42,-1.94,1.94,2.42,2.9])
            this.box(this.rail,x+d,y+.05,sign*14.53,.052,1.05,.053);
        }
      }
      for(const side of [-1,1]) {
        this.box(this.darkGlass,side*77,1,sign*26.57,5.55,h-1,.19);
        this.box(this.brick,side*73.81,1,sign*26.5,.82,h,.81);
        this.box(this.brick,side*79.75,1,sign*26.5,.65,h,.81);
      }
      // Two long arrays with a light-coloured centre strip, divided at the stair cores.
      this.box(this.trim,0,h+.35,sign*26.58,161,.56,.3);
      for(let n=-20;n<=20;n++) {
        this.box(this.solar,n*3.82,h+.38,z,3.72,.16,9.9);
        for(const dz of [-2.5,0,2.5])this.box(this.rail,n*3.82,h+.54,z+dz,3.73,.025,.044);
      }
      for(const side of [-1,1])this.box(this.brick,side*28,h+.35,z,3.8,1.75,6.4);
      // End wings have glazed corners and a regular grid of paired windows.
      const x=sign*74.5;
      this.box(this.brick,x,1,0,11,h-1,33);
      this.box(this.roof,x,h,0,11.6,.35,29);
      for(let f=0;f<building.floors;f++){
        const y=1+f*this.floorH;
        this.box(this.white,sign*80,y,0,.62,.34,51);
        this.box(this.glass,sign*80.04,y+.92,0,.22,2.14,46);
        this.box(this.glass,sign*68.96,y+.92,0,.2,2.14,27.5);
        for(let j=-5;j<=5;j++)this.box(this.brickDark,sign*80.25,y,j*4.5,.81,this.floorH,.73);
      }
      for(let j=-3;j<=3;j++)this.box(this.solar,x,h+.35,j*3.84,9.75,.16,3.72);
      const bridge=sign*27;
      for(const dx of [-1.52,1.52])for(const dz of [-12,0,12])
        this.box(this.brick,bridge+dx,1,dz,.64,h-1,.68);
      for(let f=1;f<=building.floors;f++){
        const y=1+f*this.floorH;
        this.box(this.white,bridge,y-.31,0,3.96,.31,29.5);
        if(f<building.floors)for(const dx of [-1.8,1.8])
          this.box(this.trim,bridge+dx,y,0,.16,1.1,29);
      }
      this.box(this.trim,sign*45,1,0,14,.55,6);
      this.box(this.soil,sign*45,1.55,0,13.65,.62,5.64);
    }
    // Same landing edge as the forecourt and route graph.
    this.box(this.trim,0,0,27.48,30,1.01,1.94);
    for(let k=0;k<4;k++)this.box(this.base,0,0,28.675+k*.45,32+k*3,.82-k*.2,.45);
    this.box(this.glass,0,5,26.91,23,h-5,.36);
    for(let f=1;f<building.floors;f++)
      this.box(this.white,0,1+f*this.floorH,27.08,23,.18,.27);
    this.box(this.brick,0,h-.56,27.2,24,1.53,.57);
    this.sign('文远楼',0,h+.16,27.52,5.3,1.4,0,'#f4e5bc');
    this.finish();
  }
}
