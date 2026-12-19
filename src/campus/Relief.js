import campus from '../../_ref/buildings-v2.json' with { type: 'json' };
import land from '../../_ref/landscape-v2.json' with { type: 'json' };
import { pointInPolygon, stadiumPolygon } from './SiteLayout.js';

// Smooth the DSM residuals between the modelled platforms. All bounds are relative
// to the existing north/south datum. They are visual estimates, not survey heights.
const X=72,Z=-464,N=145,M=182,STEP=4;
export function gradedRelief(sample) {
  const base=new Float32Array(N*M),upper=new Float32Array(N*M).fill(Infinity);
  const lower=new Float32Array(N*M);
  const index=(i,j)=>i+N*j;
  for(let j=0;j<M;j++)for(let i=0;i<N;i++){
    const h=sample(X+i*STEP,Z+j*STEP);
    base[index(i,j)]=h*.78;
    if(i===0||j===0||i===N-1||j===M-1)upper[index(i,j)]=0;
  }
  function pad(poly,level,margin=10){
    const xs=poly.map(p=>p[0]),zs=poly.map(p=>p[1]);
    const i0=Math.max(0,Math.floor((Math.min(...xs)-margin-X)/STEP));
    const i1=Math.min(N-1,Math.ceil((Math.max(...xs)+margin-X)/STEP));
    const j0=Math.max(0,Math.floor((Math.min(...zs)-margin-Z)/STEP));
    const j1=Math.min(M-1,Math.ceil((Math.max(...zs)+margin-Z)/STEP));
    for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
      const x=X+i*STEP,z=Z+j*STEP;
      if(!pointInPolygon([x,z],poly)&&!poly.some(([a,b],k)=>{
        const [u,v]=poly[(k+1)%poly.length],dx=u-a,dz=v-b;
        const t=Math.max(0,Math.min(1,((x-a)*dx+(z-b)*dz)/(dx*dx+dz*dz||1)));
        return (x-a-t*dx)**2+(z-b-t*dz)**2<=margin**2;
      }))continue;
      lower[index(i,j)]=upper[index(i,j)]=level;
    }
  }
  for(const b of campus.buildings){
    const high=['U02','U03','U04'].includes(b.id);
    const east=['S01','S02','S03'].includes(b.id);
    pad(b.polygon,high?6.4:east?3:0,b.id==='U01'?23:11);
  }
  for(const c of land.courts)pad(c.polygon,c.polygon[0][0]>400?6.4:0);
  for(const t of land.tracks)pad(stadiumPolygon(t,6),0,18);
  for(const w of land.water)pad(w.polygon,0,26);
  // Bound the height change in the eight grid directions, then soften creases.
  function sweep(grid,limit){
    for(const dir of [1,-1])for(let z=0;z<M;z++)for(let x=0;x<N;x++){
      const i=dir===1?x:N-x-1,j=dir===1?z:M-z-1,k=index(i,j);
      const d=limit*STEP,diag=d*Math.SQRT2;
      if(x)grid[k]=Math.min(grid[k],grid[k-dir]+d);
      if(z){
        const row=k-dir*N;
        grid[k]=Math.min(grid[k],grid[row]+d);
        if(i)grid[k]=Math.min(grid[k],grid[row-1]+diag);
        if(i<N-1)grid[k]=Math.min(grid[k],grid[row+1]+diag);
      }
    }
  }
  sweep(upper,.095);
  const neg=lower.map(h=>-h);
  sweep(neg,.095);
  for(let k=0;k<base.length;k++)base[k]=Math.min(upper[k],Math.max(-neg[k],base[k]));
  sweep(base,.095);
  for(const stride of [1,N,1,N]){
    const old=base.slice();
    for(let j=1;j<M-1;j++)for(let i=1;i<N-1;i++){
      const k=index(i,j);
      base[k]=(old[k-stride]+2*old[k]+old[k+stride])*.25;
    }
  }
  // Cache the horizontal range of non-flat cells per grid row. Outside it the
  // plateaus need no further subdivision along X.
  const rows=Array.from({length:M},(_,j)=>{
    let left=Infinity,right=-Infinity;
    for(let i=0;i<N;i++)if(base[index(i,j)]>0){
      left=Math.min(left,X+(i-1)*STEP);right=Math.max(right,X+(i+1)*STEP);
    }
    return {left,right};
  });
  function sampleHeight(x,z){
    const a=(x-X)/STEP,b=(z-Z)/STEP,i=Math.floor(a),j=Math.floor(b);
    if(i<0||j<0||i>=N-1||j>=M-1)return 0;
    const u=a-i,v=b-j,k=index(i,j);
    return (base[k]*(1-u)+base[k+1]*u)*(1-v)+(base[k+N]*(1-u)+base[k+N+1]*u)*v;
  }
  sampleHeight.bounds=(from,to)=>{
    let left=Infinity,right=-Infinity;
    for(let j=Math.max(0,Math.floor((from-Z)/STEP));j<=Math.min(M-1,Math.ceil((to-Z)/STEP));j++){
      left=Math.min(left,rows[j].left);right=Math.max(right,rows[j].right);
    }
    return {left,right};
  };
  return sampleHeight;
}
