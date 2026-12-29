// Non-font controls include shallow angles, rotated rings, aligned and
// staggered features, and transitions approaching the direct scan fallback.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {profile,kernels,names} from './kernels.mjs';
assert.ok(process.argv[2],'specify the output JSON path');
const init=Function('inkProgram',profile+';return inkProfile');
const js=init(undefined),runs=kernels.map(k=>init(k));
const rows=[];
const w=733,h=563,n=12288,side=768,points=new Float32Array(n*4);
for(let k=0;k<n;k++){points[k*4]=(k+.5)/n;points[k*4+1]=(k*997%n+.5)/n;}
const m=(x,y)=>Math.abs(Math.hypot(x-w/2,y-h/2)%88-44);
for(const [name,fn] of Object.entries({
  full:()=>255,bar:(x,y)=>x<360?255:0,
  hollow:(x,y)=>255*(96-Math.abs(x-367)),diagonal:(x,y)=>255*(20-Math.abs(x-y-70)),
  ring:(x,y)=>255*(8-m(x,y)),vortex:(x,y)=>255*(.7+Math.cos((x+y)*.05)-.04*m(x,y)),
  oval:(x,y)=>255*(1.8-Math.abs(Math.hypot((x-362)*.6,y-284)-200)),
  depth:(x,y)=>255*(1.1+Math.cos(x*.07)-1.9*Math.sin(y*.09)),
  grid:(x,y)=>255*((x%9<2||y%9<2)?1:0),dust:(x,y)=>(x*71+y*97)%251>232?255:0,
  dense:(x,y)=>(x+y)&1?255:0
})){
  const mask=new Uint8ClampedArray(w*h*4),bounds=new Uint16Array(2*h);
  let area=0;
  for(let y=0;y<h;y++){
    let lo=w,hi=0;
    for(let x=0;x<w;x++){
      const p=(y*w+x)*4+3;mask[p]=fn(x,y);
      area+=mask[p];
      if(mask[p]){lo=Math.min(lo,x);hi=x+1;}
    }
    bounds.set([lo,hi],2*y);
  }
  const g=new Float32Array(side*side),ref=new Float32Array(g.length);
  const result=js(mask,w,h,points,ref);
  const measure=f=>f(mask,w,h,points,g,bounds,area);
  const eq=(a,b)=>assert.equal(Buffer.compare(Buffer.from(a.buffer),Buffer.from(b.buffer)),0);
  for(const f of runs){eq(measure(f),result);eq(g,ref);}
  const ms=[];
  for(let round=-4;round<16;round++){
    const row=[];
    for(let id of [0,1,3,2].map(i=>(i+round)&3)){
      const start=performance.now(),out=measure(runs[id]);
      row[id]=performance.now()-start;eq(out,result);eq(g,ref);
    }
    if(round>=0)ms.push(row);
  }
  const median=r=>{const a=r.toSorted((a,b)=>a-b);return (a[7]+a[8])*.5;};
  const med=runs.map((_,i)=>median(ms.map(x=>x[i])));
  console.log(name,med.map(t=>+t.toFixed(3)).join(' '),+(med[0]/med[3]).toFixed(4));
  rows.push({name,ms});
}
writeFileSync(process.argv[2],JSON.stringify({names,w,h,n,side,rows})+'\n',{flag:'wx'});
