import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT,build,diagnose} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {validate} from '../verify/index.mjs';
import {ports} from '../runtime/ports.js';

const folder=join(ROOT,'tests/retain-circuit');
const legacy=join(ROOT,'tests/transient-charge/main.wl');
const bridge=join(folder,'main.wl');
const contact=join(folder,'contact.wl');
const island=join(folder,'island.wl');
const total=o=>o.volts.map((v,j)=>v+o.low[j]);
const maximum=(a,b)=>Math.max(...a.map((v,j)=>Math.abs(v-b[j])));
function program(file,opt){
  const c=compile(file,{opt,portable:true,verify:validate});
  assert.deepEqual(c.diags.json(),[]);
  if(opt)assert.ok(c.proof.ok);
  return c;
}
function player(c){
  const w=instantiate(c);w.init();
  const {api}=ports(w);
  const raw=new Int32Array(w.X.memory.buffer);
  return {read:api.read,run(inputs={}){
    api.write(inputs);w.tick();return api.read();
  },counts:()=>c.report.relationCache.map(r=>raw[r.base>>2]),
  solves:()=>Object.fromEntries(c.report.solutionCache.map(r=>[r.entry,raw[r.base>>2]]))};
}

// Independent binary64 Cramer's rule. Neither the generated star-mesh
// factorization nor the Thevenin reduction in transient-charge.test.
function reference(old,{amps,gap,farads,shunts,density,delta,reference}){
  const area=Math.max(0,1-Math.abs(gap)),g=density*area;
  const [a,b,c]=farads.map((v,j)=>v/delta+shunts[j]+(j===1?2:1)*g);
  const [p,q,r]=old.map((v,j)=>v*farads[j]/delta+shunts[j]*reference+(j===0?amps:0));
  const det=a*b*c-(a+c)*g*g;
  const x=((b*c-g*g)*p+c*g*q+g*g*r)/det;
  const y=(c*g*p+a*c*q+a*g*r)/det;
  const z=(g*g*p+a*g*q+(a*b-g*g)*r)/det;
  return {volts:[x,y,z],current:[g*(x-y),g*(y-z)],area};
}

for(const opt of [true,false])test('retain and bridge_from preserve the legacy charge experiment, including low words, opt='+opt,t=>{
  const old=program(legacy,opt),next=program(bridge,opt);
  const [n]=next.report.networks;
  assert.equal(n.spatial.module,'e');
  assert.deepEqual(n.retained.bodies,['middle','right','left']);
  assert.deepEqual(n.retained.seedOrder,['left','middle','right']);
  assert.equal(n.retained.clock,'explicit seconds');
  assert.deepEqual(n.retained.publish,{normal:'supply_info.normal',area:'supply_info.area'});
  assert.equal(n.spatial.candidates.length,6);
  assert.deepEqual(old.meta.ports.map(p=>[p.name,p.type,p.mode]),next.meta.ports.map(p=>[p.name,p.type,p.mode]));
  const original=player(old),rewritten=player(next);
  let expected=[5,-3,8],previous=expected,maxV=0,maxA=0,maxBalance=0,maxResidual=0;
  const steps=4096;
  for(let k=0;k<steps;k++){
    const u={initial:[5,-3,8],replace:k===0,amps:[2,-1,0,4][Math.floor(k/53)%4],
      gap:[0,.25,.5,1,1.5,-.25][Math.floor(k/37)%6],delta:[1/64,1/128,1/32][k%3],
      density:[4,0,2][Math.floor(k/59)%3],farads:[1,2,.5],
      shunts:k%89<22?[0,0,0]:[.125,.0625,.25],reference:k%177<93?-2:1};
    const a=original.run(u),b=rewritten.run(u),r=reference(expected,u);
    assert.deepEqual(b,a,'all output words, step '+k);
    assert.equal(b.code,0);
    assert.equal(b.area,r.area);
    assert.equal(b.normal,r.area>0?1:0);
    const v=total(b);
    maxV=Math.max(maxV,maximum(v,r.volts));
    maxA=Math.max(maxA,maximum(b.current,r.current));
    maxResidual=Math.max(maxResidual,b.error);
    const flow=[b.current[0]-u.amps,b.current[1]-b.current[0],-b.current[1]];
    for(let j=0;j<3;j++){
      const balance=u.farads[j]*(v[j]-previous[j])/u.delta+flow[j]+u.shunts[j]*(v[j]-u.reference);
      maxBalance=Math.max(maxBalance,Math.abs(balance));
    }
    expected=r.volts;previous=v;
  }
  t.diagnostic(JSON.stringify({opt,steps,maxV,maxA,maxBalance,maxResidual}));
  assert.ok(maxV<1e-6&&maxA<3e-6&&maxBalance<1e-5&&maxResidual<1e-5);
  assert.deepEqual(rewritten.counts(),original.counts());
});

test('candidate initial potentials are transactional, distinct from the persistent low words and scoped to one program',()=>{
  const c=program(bridge,true);
  const one=player(c),two=player(c),old=player(program(legacy,true));
  const run=u=>{
    const actual=one.run(u);
    assert.deepEqual(actual,old.run(u));
    return actual;
  };
  const high=2**24,initial=[high,high,high];
  const accepted=run({replace:true,initial,gap:2,farads:[1,1,1],delta:1,amps:.5,shunts:[0,0,0]});
  assert.deepEqual(total(accepted),[high+.5,high,high]);
  const other=two.run({gap:2,amps:0});
  assert.deepEqual(total(other),[0,0,0]);
  const candidate={replace:true,initial:[34,-6,15],gap:.5,delta:1/32,amps:-3,farads:[2,3,1],density:4,shunts:[0,0,0]};
  for(const [changes,status] of [[{delta:0},14],[{delta:-1},14],[{farads:[1,0,1]},14],[{density:-2},10],[{shunts:[0,-1,0]},10]]){
    const failed=run({...candidate,...changes});
    assert.equal(failed.code,status);
    for(const key of ['volts','low','current','normal','area'])assert.deepEqual(failed[key],accepted[key]);
  }
  const connected=run({replace:false,gap:0,delta:1,amps:0,farads:[1,1,1],density:1,shunts:[0,0,0]});
  assert.deepEqual(total(connected),[high+5/16,high+1/8,high+1/16]);
  assert.deepEqual(connected.current,[3/16,1/16]);
  assert.deepEqual(two.read(),other);
  const replacement=run({...candidate,reference:0});
  assert.ok(maximum(total(replacement),reference(candidate.initial,{...candidate,reference:0}).volts)<2e-6);
  assert.equal(replacement.area,.5);
  assert.deepEqual(two.read(),other);
});

test('changing charge, capacity, explicit time and injection does not invalidate cached contacts',()=>{
  const {run,counts}=player(program(bridge,true));
  const initial=[2**24,5,-2];
  run({initial,replace:true,gap:1.5,shunts:[0,0,0],amps:1,delta:1/64});
  for(let k=2;k<=4096;k++){
    const o=run({replace:false});
    assert.equal(o.code,0);
    assert.deepEqual(total(o),[initial[0]+k/64,5,-2]);
  }
  assert.deepEqual(counts(),[1,1,1,1,1,1]);
  assert.deepEqual(total(run({amps:0,farads:[7,3,.5],delta:1/128})),[initial[0]+64,5,-2]);
  assert.deepEqual(counts(),[1,1,1,1,1,1]);
  run({gap:.5,replace:true,initial:[1,1,1]});
  assert.deepEqual(counts(),[2,2,1,2,2,2]);
});

test('memoized solves distinguish low words, re-commit seed hits and reject repeated invalid steps',t=>{
  const {run,solves,counts}=player(program(bridge,true));
  const high=2**24;
  const seed={initial:[high,0,0],replace:true,delta:1/64,gap:2,shunts:[0,0,0],amps:1};
  const first=run(seed);
  for(let i=0;i<128;i++)assert.deepEqual(run(),first);
  assert.deepEqual(solves(),{bridge_from:1,bridge:0});
  for(let i=1;i<=32;i++){
    const next=run({replace:false});
    assert.deepEqual(next.volts,first.volts);
    assert.equal(total(next)[0],high+(i+1)/64);
  }
  assert.deepEqual(solves(),{bridge_from:1,bridge:32});
  assert.deepEqual(run(seed),first);
  assert.deepEqual(solves(),{bridge_from:1,bridge:32});
  for(let i=0;i<16;i++){
    const failed=run({replace:false,delta:0});
    assert.equal(failed.code,14);
    assert.deepEqual(failed.low,first.low);
  }
  assert.deepEqual(solves(),{bridge_from:1,bridge:33});
  for(let i=0;i<128;i++){
    const still=run({delta:1/64,amps:0});
    assert.equal(still.code,0);
    assert.deepEqual(still.low,first.low);
  }
  assert.deepEqual(solves(),{bridge_from:1,bridge:34});
  assert.deepEqual(counts(),[1,1,1,1,1,1]);
  t.diagnostic(JSON.stringify({calls:306,solutions:solves(),relations:counts()}));
});

for(const opt of [true,false])test('reverse probe, policy priority, implicit clock and hidden states, opt='+opt,t=>{
  const c=program(contact,opt),{read,run,counts}=player(c);
  const [n]=c.report.networks;
  assert.equal(n.retained.clock,'program tick');
  assert.deepEqual(n.retained.queries,['seam']);
  assert.deepEqual(n.retained.seedOrder,['source','sink']);
  assert.equal(n.retained.publish.priority,'seam_info.source');
  assert.equal(c.meta.tick,1/32);
  const initial=read();
  let difference=4,maxA=0,accepted=0,rejected=0;
  function step(u,area,normal,auto,gain,priority,kind=3){
    const o=run(u);
    assert.equal(o.code,0);
    if(u.resetState)difference=4;
    // Exact difference-mode recurrence. Both capacities are unity.
    difference/=1+2*gain/32;
    maxA=Math.max(maxA,Math.abs(o.amps-gain*difference));
    assert.deepEqual([o.area,o.normal,o.automatic,o.gain,o.priority,o.kind],[area,normal,auto,gain,priority,kind]);
    accepted++;
  }
  function fail(u,code){
    const prior=u.resetState?initial:read();
    if(u.resetState)difference=4;
    assert.deepEqual(run(u),{...prior,code});
    rejected++;
  }
  step({},1,1,2,2,1);
  step({localScale:.5},1,1,2,1,2);
  step({replace:true,contact:0},1,1,2,0,3);
  step({replace:false},1,1,2,1,2);
  assert.deepEqual(counts(),[1,1,1]);
  fail({offset:[.75,0,0],replace:true},8);
  fail({density:-1,offset:[1,0,0],replace:false},9);
  step({replace:true,contact:1},1,1,0,1,3);
  fail({density:2,localScale:-1,replace:false},12);
  fail({replace:true,contact:-1},12);
  step({replace:true,contact:.75},1,1,2,.75,3);
  step({localScale:1,replace:false,offset:[1,.25,.5]},.375,1,.75,.75,1);
  step({offset:[1,1,0]},0,0,0,0,1,2);
  step({offset:[1,1,1]},0,0,0,0,1,1);
  step({offset:[1+2**-23,0,0]},0,0,0,0,1,0);
  for(const axis of [0,1,2])for(const sign of [1,-1]){
    const p=[0,0,0];p[axis]=sign;
    step({offset:p},1,sign*(axis+1),2,2,1);
  }
  fail({resetState:true,offset:[0,0,0]},8);
  step({resetState:false,offset:[1,0,0]},1,1,2,2,1);
  t.diagnostic(JSON.stringify({opt,accepted,rejected,maxA}));
  assert.ok(maxA<2e-6);
});

test('a disconnected capacitor with a sub-ULP tail remains exactly stationary after the two input pulses',()=>{
  for(const opt of [true,false]){
    const {run}=player(program(island,opt));
    assert.equal(run({amps:153e-9}).code,0);
    const saved=run({amps:1e-8});
    assert.equal(saved.code,0);
    assert.equal(saved.x,2);
    assert.ok(Math.abs(saved.tail-163e-9/60)<5e-16);
    for(let i=0;i<4096;i++)assert.deepEqual(run({amps:0}),{...saved,err:0});
  }
});

test('small steps, prolonged separation, explicit replacement and failed replacement at a large bias',()=>{
  const high=2**24,delta=2**-17;
  const c=program(bridge,true),{run,counts}=player(c);
  const nominal={gap:1+2**-23,delta,farads:[1,1,1],shunts:[0,0,0]};
  for(const sign of [1,-1,1,-1]){
    const initial=[sign*high,sign*high,-sign*high];
    const u={...nominal,initial,replace:true,amps:sign};
    let saved=run(u);
    for(let k=1;k<=1024;k++){
      if(k>1)saved=run({replace:false});
      assert.equal(saved.code,0);
      assert.deepEqual(total(saved),[initial[0]+k*sign*delta,initial[1],initial[2]]);
      assert.deepEqual(saved.current.map(Math.abs),[0,0]);
    }
    const failed=run({...u,initial:[4,5,6],delta:0});
    assert.equal(failed.code,14);
    assert.deepEqual(total(failed),total(saved));
    for(let k=0;k<256;k++){
      const o=run({replace:false,amps:0,delta:k%2?1/60:1/1000});
      assert.equal(o.code,0);
      assert.deepEqual(o.volts,saved.volts);
      assert.deepEqual(o.low,saved.low);
    }
  }
  assert.deepEqual(counts(),[1,1,1,1,1,1]);
});

test('a retained network can be imported and advances once per call, on the caller’s clock',()=>{
  const library=readFileSync(island,'utf8').split('input amps')[0]
    .replace('network discharge(a:e.Cell,room:e.Bath,dt:f32,j:f32)','pub network discharge(a:e.Cell,room:e.Bath,j:f32)')
    .replace('advance dt','advance tick');
  const source=`use g from "std/spatial"
    use e from "std/circuit"
    use lib from "island.wl"
    program "reuse" {tick_rate:16hz}
    output v:vec3=vec3(0.0)
    on tick(_dt){
      let a=e.Cell{box:g.Box{lo:vec3(0.0),hi:vec3(1.0)},farads:1.0}
      let room=e.Bath{potential:0.0}
      let one=lib.discharge(a,room,1.0)
      let two=lib.discharge(a,room,2.0)
      lib.discharge_reset()
      let three=lib.discharge_from(a,room,3.0,4.0)
      v=vec3(one.a,two.a,three.a)
    }`;
  const {run}=player(build(source,{}, {'island.wl':library}));
  assert.deepEqual(run().v,[2+1/16,2+3/16,4+3/16]);
  assert.deepEqual(run().v,[4+4/16,4+6/16,4+3/16]);
});

test('retention, publication and reset reject contradictory ownership or ambiguous wiring',()=>{
  const text=readFileSync(contact,'utf8');
  for(const [from,to,pattern] of [
    ['source=5.0,sink=1.0','source=5.0',/missing initial state/],
    ['source=5.0,sink=1.0','source=5.0,source=2.0',/conflicting initial/],
    ['source=5.0,sink=1.0','wrong=5.0,sink=1.0',/requires a declared body/],
    ['advance tick','',/requires advance/],
    ['retain source=5.0,sink=1.0','',/publish requires retain/],
    ['amps=seam','amps=seam,amps=seam',/conflicting publication/],
    ['amps=seam','localScale=seam',/unshadowed state or output/],
    ['amps=seam','amps=seam+1.0',/expects a result field/],
    ['input offset','fn strip_from(){}\ninput offset',/reserved replacement function/],
    ['input offset','fn strip_reset(){}\ninput offset',/reserved reset function/]
  ]){
    const ds=diagnose(text.replace(from,to));
    assert.ok(ds.some(d=>d.code==='E0471'&&pattern.test(d.message)),JSON.stringify(ds));
  }
});
