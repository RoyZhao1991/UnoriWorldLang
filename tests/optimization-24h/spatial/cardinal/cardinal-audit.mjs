import assert from 'node:assert/strict';
import {same,example,sha} from '../harness.mjs';
import {line,tilted} from '../cases.mjs';
import {checkTilt,checkDynamic,invalid,weakLine} from '../audit.mjs';
import {pair,hashes,info} from '../sharing/pair.mjs';
const out={utc:new Date(),node:process.version,compiler:hashes,cases:[]};
const clock=p=>p.c.report.relationCache.map(r=>p.w.i32[r.base>>2]);
function trial(label,program,run){
  const duo=pair(program);
  const data=run(duo);
  same(duo);
  assert.deepEqual(clock(duo[0]),clock(duo[1]));
  assert.deepEqual(duo[0].counters(),duo[1].counters());
  out.cases.push({label,builds:duo.map(info),...data});
  console.error(label,data.steps??'ok');
}
trial('afterheat-active',example('afterheat-active'),duo=>{
  const steps=12000;
  for(let t=0;t<steps;t++){
    const controls={spin:(Math.floor(t/1500)%2)===1};
    for(const p of duo){
      if(t%1500===0)p.write(controls);
      p.w.X.tick();assert.equal(p.status(),0);
    }
    same(duo);assert.deepEqual(clock(duo[0]),clock(duo[1]));
  }
  return {steps,stateSha:sha(duo[0].state)};
});
trial('tilt-6',{text:tilted(6)},d=>checkTilt(d,6));
trial('heat-6',{text:line(6,{heat:true})},d=>checkDynamic(d,6,true,800));
trial('heat-6-weak',{text:weakLine(6,true)},d=>({rejections:invalid(d,true)}));
console.log(JSON.stringify(out));
