import assert from 'node:assert/strict';
import test from 'node:test';
import {diagnose} from '../../util.mjs';
import {validate} from '../../../verify/index.mjs';
import {line,drifting,tilted} from './cases.mjs';
import {schedule} from './oracle.mjs';
import {explainNetwork} from '../../../src/network.mjs';
import {checkTilt,checkDrift,checkRail,checkDynamic,invalid,weakLine} from './audit.mjs';
import {bus,build,same,versions} from './harness.mjs';

const pair=await versions();
const cache=p=>p.c.report.solutionCache.find(r=>r.stage==='factor');
const count=p=>p.w.i32[cache(p).base>>2];
const insert=(text,rows)=>text.replace('  inject b0=supply','  inject b0=supply\n'+rows);

test('one explicit policy per retained network and a precise rejection for each misuse',()=>{
  const directive=attrs=>line(2,{attribute:attrs+' '});
  for(const [code,pattern] of [
    [directive('@factor_reuse()'),/expected a factor reuse policy/],
    [directive('@factor_reuse(1)'),/expected a factor reuse policy/],
    [directive('@factor_reuse(auto,off)'),/expected .\)., found .,./],
    [directive('@factor_reuse(off) @factor_reuse(auto)'),/duplicate @factor_reuse/],
    [directive('@factor_reuse(always)'),/@factor_reuse expects auto or off/],
    ['@factor_reuse(auto) fn f()->f32{return 0.0}',/@factor_reuse requires a network declaration/],
    ['@factor_reuse(off) network x(g:f32){fixed ref=0.0;node b;link c(ref,b)=g;solve b}',
      /@factor_reuse requires a retained network/]
  ])assert.match(diagnose(code)[0].message,pattern);
  for(const policy of ['auto','off'])assert.deepEqual(diagnose(directive('@factor_reuse('+policy+')')),[]);
});

test('same number of stored bodies, different topology and cost decisions',()=>{
  const text=line(5);
  const simple=build({text});
  assert.equal(simple.info.plan.skip,'insufficient pair updates');
  assert.equal(cache(simple),undefined);
  const rows=['fixed pin=1.0',...Array.from({length:5},(_,i)=>'link tap'+i+'(pin,b'+i+')=0.4')];
  const duo=pair({text:insert(text,rows.join('\n'))});
  assert.equal(duo[1].info.plan.skip,null);
  assert.equal(duo[0].info.plan.skip,'author');
  assert.equal(cache(duo[0]),undefined);
  assert.equal(duo[1].info.plan.updates,30);
  assert.equal(duo[1].info.plan.assembled,20);
  // Fixed/fixed updates do not contribute. A free node with no stored
  // diagonal must keep the original per-pivot status checks.
  const mixed=pair({text:insert(line(6),'node spare\nlink wire(spare,b0)=1.0')});
  assert.equal(mixed[1].info.plan.skip,'no positive storage proof');
  assert.equal(cache(mixed[1]),undefined);
  for(let t=0;t<120;t++){
    for(const app of duo)assert.equal(app.step(schedule(t)).status,0);
    same(duo);
    // The unstored leaf can fail the original physical residual check
    // (4). Require the fallback to preserve that diagnostic and state.
    for(const app of mixed)assert.ok([0,4].includes(app.step(schedule(t)).status));
    same(mixed);
  }
});

for(const heat of [false,true]){
  test('warm and cold, opt off, checked lowering and independent dense solve, heat='+heat,()=>{
    const text=line(6,{heat});
    const old=build({text},{off:true,opt:false});
    const current=build({text},{verify:validate,portable:true});
    assert.ok(current.c.proof.ok);
    assert.equal(cache(current).words,current.info.plan.inputs+current.info.plan.outputs+2);
    assert.ok(cache(current).base>=current.c.meta.stateRange[1]);
    checkDynamic([old,current],6,heat,240);
    const next=build({text:line(6,{heat,attribute:'@factor_reuse(auto) '})},{opt:false});
    const cold=build({text});
    for(const p of [current,next,cold])p.state.set(old.state);
    for(let t=240;t<360;t++){
      for(const p of [old,current,next,cold])p.step(schedule(t));
      for(const p of [current,next,cold])same([p,old]);
    }
  });
  test('zero and non-finite inputs, approved and denied contacts, repeated factor failures, heat='+heat,()=>{
    invalid(pair({text:weakLine(6,heat)}),heat);
  });
}

test('same effective matrix, changing rule provenance, then a one-ULP change and generation wrap',()=>{
  const duo=pair({text:line(6)});
  const p=duo[1];
  function step(values){
    for(const q of duo)assert.equal(q.step(values).status,0);
    same(duo);return p.link.api.read();
  }
  const first=step({leak:0});
  const manual=step({mode:1,boost:first.gain,gap:.25});
  assert.equal(first.area,1);
  assert.equal(manual.area,0);
  assert.notEqual(first.priority,manual.priority);
  assert.notEqual(first.autom,manual.autom);
  assert.equal(first.gain,manual.gain);
  assert.equal(count(p),1);
  step({gap:0,mode:0,contact:2+2**-22});
  assert.equal(count(p),2);
  p.w.i32[cache(p).base>>2]=-1;
  step({adjust:1.5});assert.equal(count(p),0);
  step({source:.25});assert.equal(count(p),1);
  step({source:.5,resetStep:true});assert.equal(count(p),1);
  step({resetStep:false,renew:true,seed:.25});assert.equal(count(p),1);
});

test('a load can simultaneously affect a physical gain, forcing invalidation from the value',()=>{
  const duo=pair({text:insert(line(6),'fixed pin=0.0\nlink ext(pin,b0)=supply')});
  for(const source of [1,1,2,2,3,3]){
    for(const p of duo)p.step({renew:true,seed:source,source});
    same(duo);
    // The test program reverses sign on every tick. Negative declared
    // gains are rejected before factorization, positive ones invalidate.
    if(!duo[1].status())assert.equal(count(duo[1]),source);
    else assert.equal(duo[1].status(),2);
  }
  assert.equal(count(duo[1]),3);
});

test('the rail has an independent common-mode solution and visible policy diagnostics',()=>{
  const duo=pair(bus());
  checkRail(duo);
  assert.match(explainNetwork(duo[1].c.report.networks[0]),/factor reuse auto .*bitwise assembled gains/);
  assert.match(explainNetwork(duo[0].c.report.networks[0]),/factor reuse off .*skipped, author/);
});

test('a continuously moving interface stays correct through a full cycle and wrap',()=>{
  checkDrift(pair({text:drifting(7)}),7);
});

test('tilting a solid about its normal changes the clipped area even when the centre is fixed',()=>{
  checkTilt(pair({text:tilted(6)}),6);
});

test('factor reuse does not waive the existing spatial expansion budget',()=>{
  for(const attribute of ['', '@factor_reuse(off) ']){
    const [d]=diagnose(line(32,{attribute}));
    assert.equal(d.code,'E0471');
    assert.match(d.message,/spatial candidate graph exceeds 512 links/);
  }
});
