import assert from 'node:assert/strict';
import {compile as reference} from '../../../../src/compile.mjs';
import {candidate} from './source.mjs';
import {hashes} from './source.mjs';
import {line} from '../cases.mjs';
import {exact,schedule} from '../oracle.mjs';
import {build,same,sha} from '../harness.mjs';
const n=6,steps=800;
const program={text:line(n,{heat:true})};
const duo=[reference,candidate].map(compiler=>build(program,{compiler}));
const [old,next]=duo;
const counters=p=>p.c.report.relationCache.map(r=>p.w.i32[r.base>>2]);
assert.deepEqual(old.c.report.networks,next.c.report.networks);
const calls=next.info.candidates;
assert.equal(calls,n*(n+1)/2);
function advance(x){
  const q=old.step(x);next.step(x);
  same(duo);
  assert.deepEqual(counters(old),counters(next));
  assert.deepEqual(old.counters(),next.counters());
  return q;
}
const errors={temperature:0,flow:0,gain:0};
const far={inferred:0,custom:0,author:0,silent:0,active:0};
let previous=Array.from({length:n},(_,i)=>i);
const gaps=[0,1,1.5,1.5000009536743164,4,65536,0,524288];
for(let i=0;i<steps;i++){
  const controls={...schedule(i),gap:gaps[i%gaps.length]};
  const q=advance(controls);
  assert.equal(q.status,0);
  const x=old.link.inputs();
  if(x.renew||x.resetStep)previous=previous.map((_,i)=>i+(x.renew?x.seed:0));
  const ref=exact(n,true,previous,x,i%2?1:-1);
  assert.equal(q.priority,x.mode!==0?3:x.custom!==0?2:1);
  assert.equal(q.area,ref.area);
  if(x.gap>1.5){
    assert.equal(q.area,0);assert.equal(q.autom,0);
    far[['','inferred','custom','author'][q.priority]]++;
    far[q.gain===0?'silent':'active']++;
  }
  errors.gain=Math.max(errors.gain,Math.abs(q.gain-ref.g));
  errors.flow=Math.max(errors.flow,Math.abs(q.rate-ref.flow));
  errors.temperature=Math.max(errors.temperature,...ref.v.map((v,i)=>Math.abs(v-q['b'+i+'v']-q['b'+i+'c'])));
  previous=ref.v;
}
for(const error of Object.values(errors))assert.ok(error<2e-6);
for(const count of Object.values(far))assert.ok(count>0);
const invalid=[];
for(const [change,status] of [
  [{gap:65536,custom:0,mode:1,boost:1,material:1},0],
  [{boost:-1},12],[{mode:4,boost:1},12],[{mode:1,material:0},10],
  [{mode:0,material:1},0],[{gap:0,dz:0,mode:0},0]
]){
  const before=old.link.api.read();
  const q=advance(change);
  assert.equal(q.status,status);
  if(status!==0)for(const k of Object.keys(q))if(!['status','residual'].includes(k))assert.equal(q[k],before[k],k);
  invalid.push({change,status:q.status,area:q.area,gain:q.gain,priority:q.priority});
}
console.log(JSON.stringify({utc:new Date(),node:process.version,hashes,steps,calls,errors,far,invalid,sha:sha(next.state),counters:counters(next),factor:next.counters()}));
