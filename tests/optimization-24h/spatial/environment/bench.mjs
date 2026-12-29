// CPU-only differential loop. Timings are batches, never GPU frame times.
import assert from 'node:assert/strict';
import {cpus,release} from 'node:os';
import {same,sha} from '../harness.mjs';
import {pair,hashes,info,plate} from './pair.mjs';
import {workloads} from '../sharing/workloads.mjs';

const profile=process.argv.includes('--thread');
if(profile)assert.equal(typeof process.threadCpuUsage,'function');
const reverse=process.argv.includes('--reverse');
const filter=process.env.SELECT?new RegExp(process.env.SELECT):null;
const repeats=Number(process.env.REPEATS??24);
const out={utcStart:new Date(),platform:process.platform,arch:process.arch,
  cpu:cpus()[0].model,os:release(),node:process.version,
  compiler:hashes,timeUnit:'ms per batch',repeats,order:reverse?'old-new, new-old, new-old, old-new, cycle':'new-old, old-new, old-new, new-old, cycle',cases:[]};
const sorted=list=>list.slice().sort((a,b)=>a-b);
const median=list=>{const s=sorted(list);return (s[list.length>>1]+s[(list.length-1)>>1])/2;};
const sum=list=>list.reduce((s,x)=>s+x,0);
const quantile=(list,p)=>sorted(list)[Math.ceil(list.length*p)-1];
const stats=list=>({median:median(list),p95:quantile(list,.95),p99:quantile(list,.99)});
const order=r=>(r%4===0||r%4===3)!==reverse?[1,0]:[0,1];
const clock=p=>p.c.report.relationCache.map(r=>p.w.i32[r.base>>2]);
function test({label,program,n,modes}){
  const duo=pair(program,{},reverse);
  const trials=[];
  const measured=start=>{
    const {user,system}=process.threadCpuUsage(start);
    return (user+system)/1000;
  };
  const run=(idx,steps,cpu)=>{
    const p=duo[idx],tick=p.w.X.tick;
    if(n){
      const mark=cpu&&process.threadCpuUsage();
      const start=performance.now();
      for(let i=0;i<steps;i++)tick();
      const ms=performance.now()-start;
      if(cpu)cpu.push(measured(mark));
      assert.equal(p.status(),0);
      return ms;
    }
    // Keep every step before the known charge-relay rejection at 1,566.
    let ms=0,used=0;
    for(let j=0;j<steps;j+=1000){
      p.state.set(p.reset);
      const mark=cpu&&process.threadCpuUsage();
      const start=performance.now();
      for(let i=0;i<1000;i++)tick();
      ms+=performance.now()-start;
      if(cpu)used+=measured(mark);
      assert.equal(p.status(),0);
    }
    if(cpu)cpu.push(used);
    return ms;
  };
  const warm=20000;
  for(const controls of modes){
    const expensive=controls.churn&&/(heat|tilt)/.test(label);
    const divisor=process.argv.includes('--short')?10:1;
    const count=n?Math.ceil((expensive?9e3:1.6e5)/(n*divisor)):40000/divisor;
    for(const p of duo){
      p.state.set(p.initial);p.write(controls);p.reset=Buffer.from(p.state);
    }
    for(let i=0;i<1024;i++){
      for(const p of duo){p.w.X.tick();assert.equal(p.status(),0);}
      same(duo);
    }
    for(const idx of order(1))run(idx,warm);
    same(duo);
    const start=duo.map(clock),raw=[[],[]],cpu=profile?[[],[]]:undefined;
    for(let r=0;r<repeats;r++){
      for(const j of order(r))raw[j].push(run(j,count,cpu?.[j]));
      same(duo);
    }
    const end=duo.map(clock);
    assert.deepEqual(start[0],start[1]);assert.deepEqual(end[0],end[1]);
    const ns=raw.map(row=>stats(row.map(t=>t*1e6/count)));
    const ratios=raw[0].map((v,i)=>v/raw[1][i]);
    const ratio=sum(raw[0])/sum(raw[1]);
    trials.push({controls,start,end,raw,cpu,count,ns,ratio,pairedMedian:median(ratios),
      wins:ratios.filter(x=>x>1).length,stateSha:sha(duo[0].state)});
    console.error(label,Object.values(controls)[0]??'',ns.map(x=>x.median.toFixed(1)).join('/'),'ratio',ratio.toFixed(3),'median',median(ratios).toFixed(3),'wins',ratios.filter(v=>v>1).length+'/'+repeats);
  }
  out.cases.push({label,builds:duo.map(v=>({...info(v),ms:v.c.ms,elapsed:v.info.compileMs})),trials});
}
for(const item of [{label:"parallel",program:plate,n:5,modes:[{churn:false},{churn:true}]},...workloads()])if(!filter||filter.test(item.label))test(item);
console.log(JSON.stringify({...out,utcEnd:new Date()}));
