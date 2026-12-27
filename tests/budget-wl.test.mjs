import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {deflateSync} from 'node:zlib';
import {stats} from './browser.mjs';
import {compare,summary,image,audit} from './budget-wl-audit.mjs';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {validate} from '../verify/index.mjs';
import {ROOT,run} from './util.mjs';
import {reference} from './budget-wl-reference.mjs';

function open(i,options={verify:validate}){
  const id='10.0'+i;
  const c=compile(join(ROOT,'acceptance','10',id+'.wl'),{portable:true,release:true,...options});
  assert.deepEqual(c.diags.list,[]);
  if(options.verify)assert.ok(c.proof.ok);
  assert.equal(c.meta.universe.adaptive,false);
  const p=instantiate(c);
  p.init();
  const api=ports(p).api;
  const offset=k=>c.meta.layout[k].addr>>2;
  const state=k=>c.meta.state[id+'.'+k].addr>>2;
  function report({frame=16,cpu=4,gpu=-1,memory=10,wait=0}={}){
    // Feed the same read-only slot written by world.report. No clock or
    // GPU is inferred here. Every sample is a deterministic test input.
    assert.equal(c.meta.observe>>2,state('perf'));
    p.f32.set([frame,cpu,gpu,0,0,0,1,-1,memory,0,0,1,1,0,wait],c.meta.observe>>2);
  }
  function view(){
    p.view(0,320,180);
    const n=p.i32[offset('n_dyn')];
    assert.equal(p.i32[offset('stats')],n);
    return {n,lights:p.f32[offset('frame')+39]};
  }
  return {p,api,report,view,state,offset};
}

test('10.02 integer grants bound work actually performed in three systems',t=>{
  const {p,api,view,state,report}=open(2);
  const loc=state('positions');
  const cost=[26,32,56];
  let trials=0;
  function sample(pool,demand,priority,signal){
    report(signal);
    const [agents,columns,lamps]=demand;
    api.write({pool,agents,columns,lamps,priority});
    const before=p.f32.slice(loc,loc+288);
    const start=api.read().cursor;
    p.tick();
    const x=api.read(),given=[x.refreshed,x.built,x.lit];
    assert.deepEqual(x.charges,given.map((v,i)=>v*cost[i]));
    assert.equal(x.available,x.unspent+x.charges.reduce((a,b)=>a+b,0));
    assert.ok(x.unspent>=0&&x.available<=pool);
    for(let i=0;i<3;i++){
      assert.ok(given[i]>=0&&given[i]<=demand[i]);
      assert.ok(given[i]===demand[i]||cost[i]>x.unspent,'idle usable capacity');
    }
    for(let i=0;i<96;i++){
      const moved=[0,1,2].some(k=>before[3*i+k]!==p.f32[loc+3*i+k]);
      assert.equal(moved,(i-start+96)%96<x.refreshed);
    }
    assert.equal(x.cursor,(start+x.refreshed)%96);
    assert.deepEqual(view(),{n:96+x.built,lights:x.lit});
    trials++;
    return x;
  }
  const busy=[96,80,24],weights=[4,3,1];
  const free=sample(3200,busy,weights,{});
  const bound=sample(3200,busy,weights,{gpu:33.334});
  assert.equal(free.available,3200);
  assert.equal(bound.available,1600);
  assert.equal(sample(3200,busy,weights,{cpu:19,wait:14.334}).available,1600);
  assert.equal(sample(3200,busy,weights,{frame:500,cpu:300}).available,3200);
  assert.equal(sample(0,busy,weights,{}).unspent,0);
  assert.deepEqual(sample(3200,[0,80,0],weights,{}).charges,[0,2560,0]);
  assert.deepEqual(sample(100000,busy,weights,{}).charges,[2496,2560,1344]);
  for(let k=0;k<201;k++)sample((k*391)%7103,[k%97,(k*17)%81,(k*5)%25],[1+k%8,17,3],{});
  t.diagnostic(JSON.stringify({trials,free:free.charges,bound:bound.charges}));
});
test('10.02 weighted service, whole-unit contention, invalid inputs and reset',t=>{
  const {p,api,report}=open(2);
  report();
  function charge(pool,priority){
    const sums=[0,0,0];
    api.write({priority,pool});
    for(let k=0;k<600;k++){
      p.tick();
      const x=api.read();
      x.charges.forEach((v,i)=>sums[i]+=v);
    }
    const total=sums.reduce((a,b)=>a+b);
    const w=priority.reduce((a,b)=>a+b);
    for(let i=0;i<3;i++)assert.ok(Math.abs(sums[i]/total-priority[i]/w)<.003);
    return sums;
  }
  const normal=charge(2400,[4,3,1]);
  const reversed=charge(2400,[1,3,4]);
  const tiny=charge(56,[1,1,1]);
  t.diagnostic(JSON.stringify({normal,reversed,tiny}));
  const check=run(`use b from "std/budget" with {SYSTEMS:2}
    state ok:bool=false
    on tick(_dt){
      b.begin(40)
      if b.request(-1,1,1,1) || b.request(2,1,1,1) || b.request(0,1,0,1) || b.request(1,1,1,257){return}
      if !b.request(0,42,20,1) || b.request(0,42,1,1){return}
      b.settle()
      if b.request(1,4,5,1) || b.granted(0)!=2 || b.charged(0)!=40{return}
      b.reset()
      ok=b.unused()==0 && b.granted(0)==0 && b.charged(4)==0
    }`);
  assert.equal(check.state('main.ok'),1);
});
test('10.03 explicit opt-in, consecutive pressure, cooldown, hysteresis and full recovery',t=>{
  const {p,api,view,report}=open(3);
  const table=[512,384,288,192,128,96];
  const transitions=[];
  let previous=0,step=0;
  function feed(n,signal){
    report(signal);
    for(let k=0;k<n;k++){
      p.tick();step++;
      const x=api.read();
      assert.equal(x.samples,table[x.level]);
      if(previous!==x.level){
        assert.equal(Math.abs(previous-x.level),1);
        assert.equal(view().n,x.samples);
        transitions.push({step,level:x.level});
        previous=x.level;
      }
    }
    return api.read();
  }
  const hot={gpu:32},idle={gpu:-1};
  assert.equal(feed(120,hot).active,false);
  assert.equal(view().n,512);
  api.write({enabled:true});
  for(let k=0;k<20;k++){
    feed(10,hot);
    assert.equal(feed(1,{cpu:16}).level,0);
  }
  assert.equal(feed(15,hot).level,0);
  assert.equal(feed(6,hot).level,1);
  assert.equal(feed(25,hot).level,1);
  assert.equal(feed(240,hot).level,5);
  assert.equal(feed(500,{frame:0}).level,5);
  assert.equal(feed(300,{cpu:15.6}).level,5);
  assert.equal(feed(100,idle).level,5);
  assert.equal(feed(720,idle).level,0);
  assert.deepEqual(transitions.map(v=>v.level),[1,2,3,4,5,4,3,2,1,0]);
  for(let i=1;i<5;i++)assert.ok(transitions[i].step-transitions[i-1].step>=47);
  for(let i=6;i<10;i++)assert.ok(transitions[i].step-transitions[i-1].step>=155);
  assert.equal(feed(40,{memory:530}).level,1);
  assert.equal(feed(250,{memory:505}).level,1);
  assert.equal(feed(200,idle).level,0);
  assert.equal(feed(60,{wait:28}).level,1);
  api.write({enabled:false});
  assert.equal(feed(1,hot).level,0);
  assert.equal(view().n,512);
  t.diagnostic(JSON.stringify({transitions}));
});
test('10.05 every cell and emitted transform agree with independent integer trajectories across 12000 steps and reset',t=>{
  const a=open(5),b=open(5,{opt:false});
  const saved=new Map();
  function check(steps){
    const ref=reference(steps);
    assert.equal(a.p.hash(),b.p.hash());
    assert.deepEqual(a.api.read(),ref.totals);
    for(const name of ['position','speed']){
      const lo=a.state(name);
      assert.deepEqual([...a.p.i32.subarray(lo,lo+576)],ref[name]);
    }
    assert.equal(a.view().n,576);
    const start=a.offset('insts');
    for(let i=0;i<576;i++){
      const half=.0625+.25*Math.abs(ref.position[i]*2-65520)/65536;
      assert.equal(a.p.f32[start+i*16+1],half);
      assert.equal(a.p.f32[start+i*16+9],half);
    }
    // KeyR rewinds the application. The engine's unrelated global tick
    // counter continues, so compare the complete emitted scene on replay.
    const packets=a.p.i32.slice(start,start+16*576);
    if(saved.has(steps))assert.deepEqual(packets,saved.get(steps));
    else saved.set(steps,packets);
  }
  for(let pass=0;pass<2;pass++){
    if(pass)for(const {p} of [a,b]){p.key('KeyR',1);p.key('KeyR',0);}
    check(0);
    const marks=new Set([1,17,60,360,1200,3600,12000]);
    for(let i=1;i<=12000;i++){
      a.p.tick();b.p.tick();
      if(marks.has(i))check(i);
    }
  }
  t.diagnostic(JSON.stringify(a.api.read()));
});

// Use the two committed same-host captures. All corruptions below are
// in-memory negative cases only. These tests never create device reports.
const evidence=name=>join(ROOT,'evidence','budget-wl-'+name+'.json');
const recorded=name=>JSON.parse(readFileSync(evidence(name),'utf8'));
test('10.05 legacy comparison stays useful without counting repeat runs as new machines',()=>{
  const a=recorded('timed'),b=recorded('12000');
  const report=compare(a,b);
  assert.equal(report.visualPass,true);
  assert.equal(report.hardwareReview.eligible,false);
  assert.deepEqual(report.timings,[a.timing,b.timing]);
  assert.equal(report.profiles[1].overBudget,b.measurements.filter(ms=>ms>16.667).length);
  const same=compare(b,{...b,label:a.label});
  assert.ok(same.hardwareReview.reasons.includes('duplicate timing trace'));
  const fallback=compare(a,{...b,adapter:{...b.adapter,fallback:true}});
  assert.ok(fallback.hardwareReview.reasons.some(r=>r.includes('software fallback')));
  for(const mode of ['compare','cross']){
    const result=spawnSync(process.execPath,[join(ROOT,'tests/budget-wl-device.mjs'),mode,
      evidence('timed'),evidence('12000')],{encoding:'utf8'});
    assert.equal(result.status,mode==='cross'?1:0,result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).hardwareReview,report.hardwareReview);
  }
});
test('10.05 rejects frozen checkpoints and detects local drift missed by the global RGB threshold',()=>{
  const a=recorded('timed'),b=recorded('12000'),f=b.frames[2];
  const pixels=image(f);
  function invert(width,height){
    for(let y=0;y<height;y++)for(let x=0;x<width;x++)for(let k=0;k<3;k++)
      pixels[4*(320*y+x)+k]^=255;
    f.rgba=deflateSync(pixels).toString('base64');
    f.visual=stats(pixels);
  }
  invert(20,20);
  const local=compare(a,b);
  assert.equal(local.visualPass,true);
  assert.ok(local.hardwareReview.reasons.includes('localized image drift'));
  invert(320,180);
  assert.equal(compare(a,b).visualPass,false);
  f.rgba=b.frames[0].rgba;
  assert.throws(()=>audit(b),/visual summary differs/);
  f.visual=b.frames[0].visual;
  assert.throws(()=>audit(b),/frozen or repeated/);
});
test('10.05 rejects stale trajectories, incompatible builds, invalid samples and timing summaries',()=>{
  const a=recorded('timed'),b=recorded('12000');
  b.frames[1].speed[20]++;
  assert.throws(()=>compare(a,b));
  b.frames[1].speed[20]--;
  assert.throws(()=>compare(a,recorded('device')),/different builds/);
  assert.throws(()=>audit({...b,timing:a.timing}),/timing summary/);
  assert.throws(()=>audit({...b,measurements:undefined}),/missing raw timing/);
  assert.deepEqual(summary(Array.from({length:100},(_,i)=>100-i)),{frames:100,medianMs:50,p95Ms:95,p99Ms:99});
  assert.throws(()=>summary([1,2,3]));
  for(const v of [0,-1,null,Infinity,NaN])assert.throws(()=>summary([...a.measurements,v]));
});
test('10.05 a relabeled legacy report cannot bypass raw replay and snapshot recovery requirements',()=>{
  const a=recorded('timed'),b=recorded('12000');
  b.version=2;
  assert.throws(()=>audit(b),/missing raw replay/);
  for(let i=0;i<b.frames.length;i++)b.frames[i].repeated=a.frames[i];
  assert.throws(()=>audit(b),/missing post-run snapshot recovery/);
  // A checksum over RGB alone misses alpha drift in replay.
  const f=a.frames[0],pixels=image(f);
  pixels[3]^=1;
  f.rgba=deflateSync(pixels).toString('base64');
  assert.throws(()=>audit(b),/non-opaque alpha/);
});
test('10.05 authentic recovery rejects matching transparent frames and one-pixel post-run motion',()=>{
  const r=recorded('recovery');
  const result=audit(r);
  assert.equal(result.timing.frames,r.requestedFrames);
  assert.ok(result.post);
  const first=r.frames[0],good=first.rgba;
  const transparent=image(first);
  transparent[3]=0;
  first.rgba=first.repeated.rgba=deflateSync(transparent).toString('base64');
  assert.throws(()=>audit(r),/non-opaque alpha/);
  first.rgba=first.repeated.rgba=good;
  // Keep the endpoint integers intact. A frozen image with a one-pixel
  // edit remains invalid even when its replay and visual summary agree.
  const frozen=image(r.frames.at(-1));
  frozen[0]^=255;
  const rgba=deflateSync(frozen).toString('base64');
  for(const frame of [r.recovery.final,r.recovery.replayed]){
    frame.rgba=rgba;
    frame.visual=stats(frozen);
  }
  assert.throws(()=>audit(r),/frozen post-run image/);
});
