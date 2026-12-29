// CPU-only complete tick loop, no rendering. Run on an otherwise idle host.
import {cpus,release} from 'node:os';
import assert from 'node:assert/strict';
import {line,drifting} from './cases.mjs';
import {sourceId,bus,example,same,sha,versions} from './harness.mjs';
const archive=process.argv.slice(2).find(x=>!x.startsWith("--"));
const reverse=process.argv.includes("--reverse");
const tail=process.argv.includes("--tail");
const pair=await versions(archive,reverse);
const out={utcStart:new Date(),platform:process.platform,arch:process.arch,
  cpu:cpus()[0].model,os:release(),node:process.version,
  compiler:[sourceId(archive),sourceId()],control:archive?'external archive (see source digests)':'current compiler @factor_reuse(off)',
  timeUnit:'ms',order:reverse?'old-new, new-old, new-old, old-new, cycle':'new-old, old-new, old-new, new-old, cycle',cases:[]};
const median=a=>{const sorted=a.slice().sort((a,b)=>a-b);return (sorted[a.length>>1]+sorted[(a.length-1)>>1])/2;};
const sum=a=>a.reduce((s,x)=>s+x,0);

function test(label,program,n,modes=[false,true]){
  if(tail&&!['afterheat-active','heat-6','electric-10'].includes(label))return;
  const duo=pair(program);
  const trials=[];
  const count=n?Math.floor(1.6e5/n):40000;
  const run=(idx,steps)=>{
    const p=duo[idx],tick=p.w.X.tick;
    if(n){
      const start=performance.now();
      for(let i=0;i<steps;i++)tick();
      const ms=performance.now()-start;
      assert.equal(p.status(),0);
      return ms;
    }
    // The real battery example has a known residual rejection after
    // 1,565 accepted steps. Time only valid complete 1,000-step segments.
    let ms=0;
    for(let j=0;j<steps;j+=1000){
      p.state.set(p.reset);
      const start=performance.now();
      for(let i=0;i<1000;i++)tick();
      ms+=performance.now()-start;
      assert.equal(p.status(),0);
    }
    return ms;
  };
  for(const churn of tail?[true]:modes){
    if(churn&&label==='charge-relay')break;
    const controls=n?{churn}:label==='afterheat-active'?{spin:churn}:{};
    // Match every tick through the live state before running bulk samples.
    for(const p of duo){
      p.state.set(p.initial);
      p.write(controls);
      p.reset=Buffer.from(p.state);
    }
    for(let i=0;i<1000;i++){
      for(const p of duo){p.w.X.tick();assert.equal(p.status(),0);}
      same(duo);
    }
    for(const idx of reverse?[1,0]:[0,1])run(idx,20000);
    same(duo);
    const start=duo.map(a=>a.counters()),raw=[[],[]];
    for(let r=0;r<(tail?80:16);r++){
      for(const j of (r%4===0||r%4===3)!==reverse?[1,0]:[0,1])raw[j].push(run(j,count));
      same(duo);
    }
    const end=duo.map(a=>a.counters());
    const ns=raw.map(row=>median(row)*1e6/count);
    const ratios=raw[0].map((v,i)=>v/raw[1][i]);
    const ratio=sum(raw[0])/sum(raw[1]);
    trials.push({controls,start,end,raw,ns,ratio,pairedMedian:median(ratios),
      wins:ratios.filter(x=>x>1).length,stateSha:sha(duo[0].state)});
    console.error(label,churn,'ns',ns.map(x=>x.toFixed(1)).join(' / '),'ratio',ratio.toFixed(3),'median',median(ratios).toFixed(3));
  }
  out.cases.push({label,count,builds:duo.map(v=>v.info),trials});
}
for(const name of ['afterheat-active','charge-relay'])test(name,example(name));
test('rail-5',bus(),5);
for(const n of [5,6,7,8,10])test('electric-'+n,{text:line(n)},n);
for(const n of [7,8])test('drift-'+n,{text:drifting(n)},n,[true]);
for(const n of [6,8])test('heat-'+n,{text:line(n,{heat:true})},n);
console.log(JSON.stringify({...out,utcEnd:new Date()}));
