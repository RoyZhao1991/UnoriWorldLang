import assert from 'node:assert/strict';
import {cpus,loadavg,release} from 'node:os';
import {appendFileSync} from 'node:fs';
import {direct,texts,execution} from './laws.mjs';
import {drift,fixture} from './network.mjs';
import {example,sha} from './base/tests/optimization-24h/spatial/harness.mjs';
const reverse=process.argv.includes('--reverse'),verify=process.argv.includes('--check'),variant=process.env.CANDIDATE??'nested';
const kinds=['old',variant],repeats=64,single=16000,warm=16000;
const root={utc:new Date(),reverse,variant,repeats,single,warm,os:release(),cpu:cpus()[0].model,node:process.version,programs:kinds.map(k=>sha(texts[k])),cases:[]};
const order=i=>(i%4===0||i%4===3)!==reverse?[0,1]:[1,0];
const arms=producer=>{const list=[];for(const i of order(0))list[i]=producer(kinds[i]);return list;};
const sorted=x=>x.slice().sort((a,b)=>a-b);
const median=x=>{const y=sorted(x);return (y[(x.length-1)>>1]+y[x.length>>1])/2};
function hist(data){
 const b=new Map;
 for(const v of data)b.set(v,(b.get(v)??0)+1);
 return [...b.entries()].sort(([a],[b])=>a-b);
}
const same=duo=>assert.ok(duo[0].state.equals(duo[1].state));
function test(label,duo,run,count,extra={}){
 const record={label,count,extra,utc:new Date(),load:loadavg()};
 for(let t=0;t<1024;t++){
  run[0](t);run[1](t);same(duo);
 }
 record.before=sha(duo[0].state);
 if(verify){console.log(JSON.stringify(record));return;}
 function batch(f,n){
  const cpu=process.threadCpuUsage(),start=performance.now();
  for(let i=0;i<n;i++)f(i);
  const ms=performance.now()-start,end=process.threadCpuUsage(cpu);
  return [ms,(end.user+end.system)/1000];
 }
 for(const i of order(0))batch(run[i],warm);
 same(duo);
 const raw=[[],[]],cpu=[[],[]];
 for(let t=0;t<repeats;t++){
  for(const i of order(t)){
   const [ms,used]=batch(run[i],count);
   raw[i].push(ms);cpu[i].push(used);
  }
  same(duo);
 }
 const pairs=raw[0].map((v,i)=>v/raw[1][i]);
 const ns=[new Uint32Array(single),new Uint32Array(single)],now=performance.now.bind(performance);
 const layout=Array.from({length:4},(_,i)=>order(i));
 for(let t=0;t<single;t++){
  const dst=layout[t&3];
  for(let j=0;j<2;j++){
   const i=dst[j],f=run[i],a=now();f(t);const b=now();
   ns[i][t]=Math.round(1e6*(b-a));
  }
  if((t&255)===255)same(duo);
 }
 same(duo);
 Object.assign(record,{raw,cpu,ns:ns.map(hist),ratio:median(pairs),wins:pairs.filter(x=>x>1).length,after:sha(duo[0].state),end:new Date(),loadEnd:loadavg()});
 if(process.env.JOURNAL)appendFileSync(process.env.JOURNAL,JSON.stringify(record)+'\n');
 root.cases.push(record);
 console.error(label,record.ratio.toFixed(3),record.wins);
}
const d=arms(k=>direct(k)),unit=[0,0,0,1,1,1];
const inputs={};
for(let i=0;i<3;i++)for(const n of [2,-2]){
 const lo=[0,0,0];lo[i]=n;
 inputs['apart-'+'xyz'[i]+(n<0?'-':'+')]=lo.concat(lo.map(v=>v+1));
}
Object.assign(inputs,{point:[1,1,1,2,2,2],edge:[0,1,1,1,2,2],faceX:[1,0,0,2,1,1],faceY:[0,1,0,1,2,1],faceZ:[0,0,1,1,1,2],overlap:[.25,.25,.25,2,2,2],inside:[-.5,-.5,-.5,2,2,2],same:unit,invalid:[0,0,0,-1,1,1]});
for(const [label,box] of Object.entries(inputs)){
 const q=d.map(p=>p.run(unit.concat(box)));assert.deepEqual(q[0],q[1]);
 test('direct/'+label,d,d.map(p=>p.w.X.tick),140000,{out:q[0],bytes:d.map(p=>p.c.wasm.length)});
}
const mixtures=Object.values(inputs);
test('direct/mixed',d,d.map(p=>{
 const tick=p.w.X.tick,low=p.input[2],high=p.input[3],f=p.w.f32;
 return i=>{
  const v=mixtures[(i*37)%mixtures.length];
  for(let j=0;j<3;j++){f[low+j]=v[j];f[high+j]=v[j+3];}tick();
 };
}),80000);
for(const [label,program,count] of [
 ['heat-contact',example('heat-contact'),20000],
 ['wiper',fixture('spatial-library/wiper.wl'),20000],
 ['charge-relay',example('charge-relay'),12000],
 ['afterheat-active',example('afterheat-active'),12000],
 ...[0,1,2].map(axis=>['motion-'+'xyz'[axis],drift(axis),8000]),
 ['hot',drift(0),8000]]){
 const duo=arms(k=>execution(program,k));
 const run=duo.map(p=>{
  const m=p.c.meta.state,id=s=>m[(label==='wiper'?'wiper.':'main.')+s].addr>>2,w=p.w.i32,f=p.w.f32,tick=p.w.X.tick;
  if(label==='heat-contact'){
   const x=id('slide'),y=id('lift'),material=id('ceramic'),over=id('isolate');
   return i=>{w[x]=i%46;w[y]=(i%7===0)?10:0;w[material]=i>>5&1;w[over]=i>>6&1;tick();};
  }
  if(label==='wiper'){
   const x=id('position'),g=id('gap');
   return i=>{f[x]=(i%64-8)/8;f[g]=i%5?0:.25;tick();};
  }
  if(label==='charge-relay'){
   const reset=Buffer.from(p.state);
   return i=>{if(i%1000===0)p.state.set(reset);tick();};
  }
  if(label==='afterheat-active')p.write({spin:true});
  else p.write({churn:label!=='hot'});
  return tick;
 });
 if(label==='afterheat-active')assert.equal(duo[0].info.standardSha,duo[1].info.standardSha);
 const extra=duo.map(p=>({bytes:p.info.standardBytes,hash:p.info.standardSha,memory:p.info.memory,raw:p.info.srcSha,ir:p.c.report.ir,candidates:p.info.candidates}));
 assert.equal(extra[0].memory,extra[1].memory);
 test('world/'+label,duo,run,count,extra);
 for(const p of duo)assert.equal(p.w.i32[p.c.meta.state[label==='wiper'?'wiper.code':'main.status'].addr>>2],0);
}
if(!verify)console.log(JSON.stringify({...root,peakRss:process.resourceUsage().maxRSS,end:new Date()}));
