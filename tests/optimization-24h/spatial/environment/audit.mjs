import assert from 'node:assert/strict';
import {inspectPlan} from '../sharing/plan.mjs';
const {planKeySharing}=await import('../../../../../environment/src/shared-keys.mjs');
import {planNetwork} from '../../../../src/network-plan.mjs';
import {same,example,sha,bus} from '../harness.mjs';
import {line,tilted,drifting} from '../cases.mjs';
import {checkDrift,checkDynamic,checkRail,checkTilt,invalidation,invalid,weakLine} from '../audit.mjs';
import {moving} from '../sharing/workloads.mjs';
import {pair,hashes,info} from './pair.mjs';
import {traps} from './traps.mjs';
import {auditStructure} from '../sharing/structure.mjs';
const out={plan:inspectPlan(planKeySharing),utc:new Date(),node:process.version,compiler:hashes,structure:auditStructure(planNetwork),cases:[]};
const clock=p=>p.c.report.relationCache.map(r=>p.w.i32[r.base>>2]);
function trial(label,program,run,opts={}){
  if(process.env.INCLUDE&&!new RegExp(process.env.INCLUDE).test(label))return;
  const duo=pair(program,opts);
  const data=run(duo);
  const [control,current]=duo.map(info);
  same(duo);
  assert.deepEqual(clock(duo[0]),clock(duo[1]));
  assert.deepEqual(duo[0].counters(),duo[1].counters());
  const path=duo[0].c.report.networks[0];
  assert.deepEqual(path,duo[1].c.report.networks[0]);
  const inferred=current.candidates;
  const n=(Math.sqrt(8*inferred+1)-1)/2;
  assert.equal(n,Math.floor(n));
  assert.equal(current.projection.length,Math.max(0,n-1)+Math.max(0,inferred-n-1));
  const sameCode=control.standardSha===current.standardSha;
  out.cases.push({label,control,current,sameCode,...data});
  console.error(label,control.candidates,current.groups.length,control.relationWords,current.relationWords,control.standardBytes,current.standardBytes);
}
for(const label of ['afterheat-active','charge-relay']){
  trial(label,example(label),duo=>{
    const replay=[];
    for(const spin of label==='charge-relay'?[false]:[false,true]){
      for(const p of duo){p.state.set(p.initial);if(label==='afterheat-active')p.write({spin});}
      let accepted=0;
      for(;accepted<5000;accepted++){
        for(const p of duo)p.w.X.tick();
        same(duo);assert.deepEqual(clock(duo[0]),clock(duo[1]));
        if(duo[0].status())break;
      }
      const status=duo[0].status();
      assert.equal(accepted,label==='charge-relay'?1565:5000);
      assert.equal(status,label==='charge-relay'?4:0);
      replay.push({spin,accepted,status,stateSha:sha(duo[0].state)});
    }
    return {replay};
  });
}
trial('rail-5',bus(),checkRail);
trial('tilt-6',{text:tilted(6)},duo=>checkTilt(duo,6));
for(const n of [7,8])trial('drift-'+n,{text:drifting(n)},duo=>checkDrift(duo,n));
for(const heat of [false,true]){
  const label=heat?'heat':'electric';
  for(const n of [6,8,10]){
    trial(label+'-'+n,{text:line(n,{heat})},duo=>checkDynamic(duo,n,heat,800));
  }
  trial(label+'-6-weak',{text:weakLine(6,heat)},duo=>({rejections:invalid(duo,heat)}));
}
trial('invalidation',{text:line(6)},duo=>({trace:invalidation(duo)}));
for(const n of [3,4,5,6,8]){
  const text=line(n,{attribute:'@factor_reuse(off) '});
  trial('electric-'+n+'-disabled',{text},duo=>{
    const remote=[];
    for(const props of [{gap:.25},{mode:1,boost:.625},{custom:.25},{mode:0},{gap:0},{custom:0}]){
      const q=duo[0].step(props);duo[1].step(props);same(duo);
      assert.equal(q.status,0);
      remote.push({props,gain:q.gain,automatic:q.autom,area:q.area,priority:q.priority});
    }
    assert.equal(remote[1].gain,.625);
    assert.equal(remote[1].automatic,0);
    assert.equal(remote[1].area,0);
    assert.equal(remote[3].gain,.25);
    return {remote};
  });
}
for(const heat of [false,true])for(const n of [4,6,8]){
  const label='moving-'+(heat?'heat':'electric')+'-'+n;
  trial(label,{text:moving(n,heat)},duo=>{
    const standard=pair({text:drifting(n,{heat})})[0];
    for(let i=0;i<1026;i++){
      for(const p of [...duo,standard])p.step({churn:true});
      same(duo);
      assert.equal(standard.status(),0);
      assert.deepEqual(standard.link.api.read(),duo[1].link.api.read());
    }
    const changed=clock(duo[1]).slice(0,n*(n-1)/2);
    assert.ok(changed.every(x=>x===1026));
    return {changed,steps:1026};
  });
}
out.traps=[true,false].map(traps);
console.log(JSON.stringify(out));
