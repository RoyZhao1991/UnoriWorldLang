// Compare changed algorithms on the same compiler. A full loop ends with
// the initial state. Wall time includes one tick and one 4K view evaluation,
// excluding driver, GPU, readback and display. Browser checks are separate.
import {resolve} from 'node:path';
import {cpus} from 'node:os';
import assert from 'node:assert/strict';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {ROOT,overlay} from './util.mjs';

const previous=overlay({
  [resolve(ROOT,'lib/planet.wl')]:s=>s.replace(/  \/\/ Evaluate the quintic[\s\S]*?\n}/,
    '  let t=u*u*u*(10.0+u*(6.0*u-15.0))\n  return exp(mix(log(start),log(end),t))\n}'),
  [resolve(ROOT,'lib/rigcam.wl')]:s=>s.replace(/  let stop=sweep\(previous,visible[\s\S]*?\n}/,
    '  return sweep(previous,visible,obstacle,clearance)\n}')
});
const cases={'03.03':2880,'06.01':960,'06.02':720,'06.03':240,'06.04':960,
  '06.05':720,'06.06':720,'06.07':960,'06.08':1440};
const report={cpu:cpus()[0].model,node:process.version,units:'ms per tick plus view, 60-frame batches',
  width:3840,height:2160,rounds:4,results:{}};
function instance(id,options){
  const c=compile(resolve(ROOT,'acceptance',id.slice(0,2),id+'.wl'),options);
  const p=instantiate(c);p.init();
  return {p,bytes:c.wasm.length,compileMs:c.ms.total,mem:c.report.memoryBytes,ms:[]};
}
function cycle(v,frames,timed){
  for(let start=0;start<frames;start+=60){
    const t=performance.now();
    for(let k=0;k<60;k++){v.p.tick();v.p.view(0,3840,2160);}
    if(timed)v.ms.push((performance.now()-t)/60);
  }
}
function quality(id,frames,p){
  const read=k=>p.state(id+'.'+k);
  if(id==='03.03'){
    let maxReverse=0,maxRelativeError=0,reversals=0,last=read('metres');
    for(let i=1;i<=frames;i++){
      p.tick();
      const m=read('metres'),u=Math.min(i,frames-i)*2/frames;
      const step=(i<=frames/2?last/m:m/last)-1;
      if(step>0)reversals++;
      maxReverse=Math.max(maxReverse,step);last=m;
      const ideal=1e-6*10**(10*u**3*(10+u*(6*u-15)));
      maxRelativeError=Math.max(maxRelativeError,Math.abs(m/ideal-1));
    }
    return {maxReverse,reversals,maxRelativeError};
  }
  if(id==='06.05'){
    let minSight=Infinity,minTravel=Infinity,blocked=0,prev=read('eye');
    function gap(a,b){
      const delta=b.map((x,i)=>x-a[i]),origin=[a[0],a[1],a[2]-3];
      const u=Math.min(1,Math.max(0,-delta.reduce((s,x,k)=>s+x*origin[k],0)/Math.max(1e-12,Math.hypot(...delta)**2)));
      return Math.hypot(...origin.map((x,i)=>x+u*delta[i]));
    }
    for(let i=0;i<frames;i++){
      p.tick();const eye=read('eye');
      const d=gap([0,0,0],eye);
      if(d<1.09999)blocked++;
      minSight=Math.min(minSight,d);minTravel=Math.min(minTravel,gap(prev,eye));
      prev=eye;
    }
    return {minSight,minTravel,blocked};
  }
}

for(const [id,frames] of Object.entries(cases)){
  const changed=id==='03.03'||id==='06.05';
  const reference=changed?'before':'unoptimized';
  const variants={[reference]:instance(id,changed?{readFile:previous}:{opt:false}),current:instance(id,{})};
  for(const v of Object.values(variants)){
    v.quality=quality(id,frames,v.p);
    cycle(v,frames,false);
  }
  for(let j=0;j<report.rounds;j++){
    const order=Object.values(variants);
    if(j%2)order.reverse();
    for(const v of order)cycle(v,frames,true);
  }
  if(changed){
    assert.ok(id==='03.03'?variants.before.quality.reversals>0:variants.before.quality.blocked>0);
    assert.equal(id==='03.03'?variants.current.quality.reversals:variants.current.quality.blocked,0);
  }
  for(const v of Object.values(variants)){
    delete v.p;
    const a=v.ms.slice().sort((a,b)=>a-b);
    v.samples=a.length;
    for(const q of [50,95,99])v['p'+q]=a[Math.ceil(a.length*q/100)-1];
  }
  report.results[id]={frames,variants};
}
console.log(JSON.stringify(report,null,2));
