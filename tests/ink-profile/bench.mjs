import {readFileSync} from 'node:fs';
import {inkProfile as before} from './old.js';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto'
import {performance} from 'node:perf_hooks';
const {inkProfile:after}=await import('../../runtime/ink-profile.js');
const runs=+process.argv[2]||12;
const create=(mask,w,h,clusters,count=12288)=>{
 const out={points:new Float32Array(count*4)};
 const ink=Array.from({length:clusters},(_,ordinal)=>({ordinal,left:ordinal*w/clusters,right:(ordinal+1)*w/clusters,mass:0}));
 const width=w;
 const columns=new Uint32Array(w);
 for(let x=0;x<w;x++)columns[x]=Math.floor((x+.5)*clusters/w);
 let total=0;
 for(let y=0,p=3;y<h;y++)for(let x=0;x<w;x++,p+=4){
   const alpha=mask[p];if(alpha){total+=alpha;ink[columns[x]].mass+=alpha;}
 }
 if(!total)throw Error('empty');
 const visible=ink.reduce((n,g)=>n+(g.mass>0),0);
 const reserve=count>=visible?visible:0;
 let sum=0,used=0,at=0;
 for(const g of ink){
   if(!g.mass)continue;
   sum+=g.mass;
   const target=Math.round(sum*(count-reserve)/total);
   g.start=at;g.quota=target-used+(reserve?1:0);g.seen=0;g.written=0;
   used=target;at+=g.quota;
 }
 const frac=x=>x-Math.floor(x);
 for(let y=0,p=3;y<h;y++)for(let x=0;x<w;x++,p+=4){
   const alpha=mask[p];if(!alpha)continue;
   const g=ink[columns[x]];g.seen+=alpha;
   while(g.written<g.quota){
     const i=g.start+g.written;
     if((g.written+frac(.5+i*.61803398875))*g.mass>=g.seen*g.quota)break;
     const k=4*i;
     out.points[k]=(x+frac(.5+i*.75487766625))/w;
     out.points[k+1]=(y+frac(.5+i*.569840291))/h;
     out.points[k+2]=alpha/255;out.points[k+3]=g.ordinal;
     g.written++;
   }
 }
 return out.points;
};
const summary=[];
for(const [name,g,w=887,h=887] of [['shape',1],['order',1],['thirty',2],['digit',2],['shanghai',2,1254,627]]){
 const mask=new Uint8ClampedArray(readFileSync(name+'.rgba')),points=create(mask,w,h,g);
 const inputs=[mask,w,h,points];
 const a=before(...inputs),b=after(...inputs);
 for(let i=0;i<a.length;i++)if(!Object.is(a[i],b[i]))throw Error('diff '+i+' '+a[i]+' '+b[i]+' '+points.slice(i&~3,(i&~3)+4))
 const durations=[[],[]];
 for(let trial=-4;trial<runs;trial++){
   for(let j=0;j<2;j++){
    const label=(trial+j)&1;
    const run=label?after:before;
    const start=performance.now(),r=run(...inputs),dt=performance.now()-start;
    assert.ok(Buffer.from(a.buffer).equals(Buffer.from(r.buffer)));
    if(trial>=0)durations[label].push(dt)
   }
 }
 const stat=d=>{d=d.slice().sort((a,b)=>a-b);return [(d[(d.length-1)>>1]+d[d.length>>1])/2,d[Math.ceil(.95*d.length)-1]].map(v=>+v.toFixed(3))};
 const o=stat(durations[0]),n=stat(durations[1]);
 console.error(name,o,n,(o[0]/n[0]).toFixed(2));
 summary.push({name,w,h,clusters:g,fontTest:'CoreText',n:points.length/4,sha:createHash('sha256').update(Buffer.from(a.buffer)).digest('hex'),durations,old:o,new:n})
}
console.log(JSON.stringify(summary))
