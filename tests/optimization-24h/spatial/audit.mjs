import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {line,drifting,tilted} from './cases.mjs';
import {exact,schedule} from './oracle.mjs';
import {sourceId,bus,example,versions,same,sha} from './harness.mjs';

export function checkDynamic(duo,n,heat,steps){
  const [base,next]=duo;
  let previous=Array.from({length:n},(_,i)=>i);
  const errors={potential:0,flow:0,area:0,gain:0,automatic:0};
  for(let t=0;t<steps;t++){
    const x=schedule(t);
    const b=base.step(x);
    next.step(x);same(duo);
    const p=base.link.inputs();
    if(x.renew||x.resetStep)previous=previous.map((_,i)=>i+(x.renew?x.seed:0));
    const q=exact(n,heat,previous,p,t%2?1:-1);
    assert.equal(b.status,0);
    const got=previous.map((_,i)=>b['b'+i+'v']+b['b'+i+'c']);
    errors.potential=Math.max(errors.potential,...got.map((v,i)=>Math.abs(v-q.v[i])));
    errors.flow=Math.max(errors.flow,Math.abs(b.rate-q.flow));
    errors.area=Math.max(errors.area,Math.abs(b.area-q.area));
    errors.gain=Math.max(errors.gain,Math.abs(b.gain-q.g));
    errors.automatic=Math.max(errors.automatic,Math.abs(b.autom-q.auto));
    previous=q.v;
  }
  assert.equal(errors.area,0);
  for(const max of Object.values(errors))assert.ok(max<2e-6,String(max));
  const physical=next.c.report.solutionCache.findIndex(r=>r.stage==='factor');
  assert.ok(physical>=0);
  const factorizations=next.counters()[physical];
  assert.ok(factorizations>1&&factorizations<steps);
  return {steps,errors,factorizations,stateSha:sha(base.state)};
}

export function invalid(duo,heat){
  const [base,next]=duo;
  const normal={seconds:1/32,contact:heat?.25:2,ref:0,leak:.125,source:1,adjust:1,
    mode:0,custom:0,boost:0,material:heat?2:.25,gap:0,dz:0,seed:0,renew:false};
  const readings=[];
  const weak={contact:heat?1e30:1e-30};
  const factor=next.c.report.solutionCache.findIndex(r=>r.stage==='factor');
  assert.ok(factor>=0);
  for(const [label,change,status] of [
    ['default',{},0],['negative dt',{seconds:-1},14],['zero dt',{seconds:0},14],
    ['no storage',{adjust:0},14],['overlap',{gap:-.25},8],
    ['invalid contact',{contact:-1},9],['unknown mode',{mode:4},12],
    ['negative override',{boost:-1,mode:1},12],
    ['tiny pair',weak,3],['repeat failure on new load',{...weak,source:1.5},3],
    ['large gain',{contact:heat?1e-30:1e38,material:heat?1e30:1e38,seconds:1e-38}],
    ['large transfer',{source:1e30}],['resume',{}],['zero material',{material:0}],
    ['nonfinite load',{source:NaN}],['nonfinite capacity',{adjust:Infinity}],
    ['nonfinite dt',{seconds:-Infinity}],['nonfinite material',{material:NaN}],
    ['renew',{renew:true,seed:.125},0]
  ]){
    const old=base.link.api.read();
    for(const app of duo){
      // Host ports reject non-finite numbers. Fault-inject into the raw
      // Wasm input word to exercise the generated solver's own checks.
      app.write(normal);
      for(const [name,v] of Object.entries(change)){
        if(typeof v==='number'&&!Number.isFinite(v))app.w.f32[app.c.meta.state['main.'+name].addr>>2]=v;
        else app.write({[name]:v});
      }
      app.step();
    }
    same(duo);
    const q=base.link.api.read();
    if(status!==undefined)assert.equal(q.status,status,label);
    if(q.status!==0)for(const name of Object.keys(old)){
      if(!['status','residual'].includes(name))assert.equal(q[name],old[name],label+' '+name);
    }
    readings.push({label,status:q.status,generation:next.counters()[factor]});
  }
  const weakHits=readings.filter(r=>r.status===3);
  assert.equal(weakHits[0].generation,weakHits[1].generation);
  return readings;
}
export function weakLine(n,heat){
  return line(n,{heat}).replace('  inject b0=supply','  inject b0=supply\n  rule (b0,b3)=r.replace(1e-30)');
}
// Uniform capacitance and drive keep all nodes in the same mode, so the
// exact update is a single closed form, independent of the contact graph.
export function checkRail(duo){
  let potential=0,maxError=0,maxLeak=0;
  for(let t=0;t<800;t++){
    const drive=t%17/16+.5;
    const sign=t%2?1:-1;
    const controls={drive,churn:t>=400};
    const q=duo[0].step(controls);
    duo[1].step(controls);same(duo);
    assert.equal(q.status,0);
    assert.equal(q.contact,t>=400&&sign<0?0:1);
    potential=(60*potential+.5*drive*sign)/(60+.75);
    maxError=Math.max(maxError,...q.first.concat(q.last).map(v=>Math.abs(v-potential)));
    maxLeak=Math.max(maxLeak,Math.abs(q.current));
  }
  assert.ok(maxError<2e-6&&maxLeak<2e-6);
  return {maxError,maxLeak,plan:duo[1].info.plan,steps:800,stateSha:sha(duo[0].state)};
}

export function checkDrift(duo,n){
  let previous=Array.from({length:n},(_,i)=>i),error=0;
  const steps=1026;
  for(let t=0;t<steps;t++){
    const q=duo[0].step({churn:true});
    duo[1].step({churn:true});same(duo);
    assert.equal(q.status,0);
    const dz=((t+1)%1024)/1024;
    assert.equal(q.area,1-dz);
    const p={...duo[0].link.inputs(),dz};
    const ref=exact(n,false,previous,p,t%2?1:-1);
    for(let j=0;j<n;j++)error=Math.max(error,Math.abs(q['b'+j+'v']+q['b'+j+'c']-ref.v[j]));
    previous=ref.v;
  }
  assert.ok(error<2e-6);
  return {n,steps,error,stateSha:sha(duo[0].state)};
}
export function invalidation(duo){
  const tally=app=>app.c.report.relationCache.reduce((n,r)=>n+app.w.i32[r.base>>2],0);
  const result=[];
  for(const change of [{},{material:.5},{gap:.25},{mode:1,boost:.625},{adjust:.75},{source:1.5}]){
    const old=duo.map(tally);
    for(const app of duo)assert.equal(app.step(change).status,0);
    same(duo);
    result.push({change,relationCalls:duo.map((app,i)=>tally(app)-old[i]),factorGeneration:duo[1].counters().at(-1)});
  }
  return result;
}
export function checkTilt(duo,n){
  let previous=Array.from({length:n},(_,i)=>i),error=0,areaError=0;
  const steps=160;
  for(let t=0;t<steps;t++){
    const change={churn:true,gap:t%9<2?.25:0,mode:t%19<3?1:0,boost:.625};
    const q=duo[0].step(change);
    duo[1].step(change);same(duo);
    assert.equal(q.status,0);
    // Four right triangles are cut from the square by its 45-degree copy.
    const area=change.gap?0:t%2?1:1-2*(1-Math.SQRT1_2)**2;
    areaError=Math.max(areaError,Math.abs(q.area-area));
    const ref=exact(n,true,previous,duo[0].link.inputs(),t%2?1:-1,area);
    for(let j=0;j<n;j++)error=Math.max(error,Math.abs(q['b'+j+'v']+q['b'+j+'c']-ref.v[j]));
    previous=ref.v;
  }
  assert.ok(error<2e-6&&areaError<2e-6);
  return {steps,error,areaError,stateSha:sha(duo[0].state)};
}
async function main(archive){
  const pair=await versions(archive);
  const audit={utc:new Date(),node:process.version,compiler:[sourceId(archive),sourceId()],control:archive?'external archive (see source digests)':'@factor_reuse(off)',real:[],dynamic:[],rejections:[]};
  for(const label of ['afterheat-active','charge-relay']){
    const duo=pair(example(label));
    const [old,next]=duo;
    if(archive){
      assert.equal(next.info.candidates,old.info.candidates);
      assert.ok(next.info.keyWords<=old.info.keyWords);
      if(next.info.keyWords===old.info.keyWords)assert.equal(old.info.standardSha,next.info.standardSha);
    }
    const replay=[];
    for(const spin of label==='charge-relay'?[false]:[false,true]){
      for(const p of duo){p.state.set(p.initial);if(label==='afterheat-active')p.write({spin});}
      let accepted=0,status;
      for(;accepted<5000;accepted++){
        for(const app of duo)app.w.X.tick();
        same(duo);
        status=old.status();
        if(status)break;
      }
      const record={spin,accepted,status,stateSha:sha(old.state)};
      if(label==='charge-relay'&&accepted>=180){
        // Independent eigenmodes. Through step 179, only the left pair
        // conducts. From step 180, the three-node graph has rates 0,1,3.
        const delta=3*(60/62)**179;
        const alpha=(3+delta)/2*(60/61)**(accepted-179);
        const beta=(-3+3*delta)/6*(60/63)**(accepted-179);
        const q=old.link.api.read();
        record.outgoing={last:q.current,reference:alpha-3*beta,referenceNext:alpha*60/61-3*beta*60/63};
      }
      replay.push(record);
    }
    audit.real.push({label,replay,keyWords:duo.map(x=>x.info.keyWords),relationWords:duo.map(x=>x.info.relationWords),standardSha:duo.map(x=>x.info.standardSha),plan:next.info.plan});
  }
  audit.invalidation=invalidation(pair({text:line(6)}));
  audit.rail=checkRail(pair(bus()));
  audit.tilt=checkTilt(pair({text:tilted(6)}),6);
  audit.drift=[7,8].map(n=>checkDrift(pair({text:drifting(n)}),n));
  for(const heat of [false,true]){
    for(const n of [6,8]){
      const duo=pair({text:line(n,{heat})});
      audit.dynamic.push({n,heat,...checkDynamic(duo,n,heat,800),standardSha:duo.map(x=>x.info.standardSha),plan:duo[1].info.plan});
    }
    audit.rejections.push({heat,readings:invalid(pair({text:weakLine(6,heat)}),heat)});
  }
  console.log(JSON.stringify(audit));
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await main(process.argv[2]);
