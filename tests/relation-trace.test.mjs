import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT,mem,src} from './util.mjs';
import {line} from './optimization-24h/spatial/cases.mjs';
import {compile} from '../src/compile.mjs';
import {encode} from '../src/wasm.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {observationOptions,observe,observeTicks} from '../src/relation-trace.mjs';

function prepare(text,files){
  const c=compile(mem,{opt:false,...src(text,files)});
  assert.deepEqual(c.diags.json(),[]);
  return c;
}

// Compare every byte below the diagnostic pages, including unpublished
// state, trap sites and cache validity bits. Never read another call's row.
function pair(c,selector,capacity){
  const a=observe(c,selector,instantiate,capacity),w=instantiate(c);
  const input=ports(w),mirror=ports(a.w);
  const base=Buffer.from(w.X.memory.buffer),actual=Buffer.from(a.w.X.memory.buffer,0,a.originalBytes);
  function dispatch(method){
    let diagnostic;
    try{w[method]();}catch(e){diagnostic=e.message;}
    const o=a.dispatch(method);
    assert.equal(o.diagnostic,diagnostic);
    assert.ok(base.equals(actual),method+' memory divergence');
    return o;
  }
  assert.deepEqual(dispatch('init').events,[]);
  return {metadata:a.metadata,tick(p){
    input.api.write(p);mirror.api.write(p);
    const r=dispatch('tick');
    return {...r,out:input.api.read()};
  }};
}

function loop(n,changing){
  let code=line(4,{heat:true});
  if(changing)code=code.replaceAll('source*signWord','source*signWord+f32(i)').replace('seed+0.0','seed+f32(i)');
  return code.replace('  let q=if renew{','  for i in 0..'+n+' {\n  let q=if renew||i%2==0{')
    .replace('}\non view','  if churn&&i==2{status=1/(2-i)}\n  }\n}\non view');
}

test('a bounded trace preserves repeated stateful calls, traps and recovery',()=>{
  const c=prepare(loop(5,true)),plain=()=>encode(c.ir,{memBytes:c.ir.memBytes});
  const original=plain(),full=pair(c,'flow1',8),short=pair(c,'gain',3);
  assert.deepEqual(plain(),original);
  assert.deepEqual(full.metadata.calls.map(x=>x.callee),['main.chain_from','main.chain']);
  for(const p of [{},{churn:true},{churn:false,mode:6},{mode:0,seconds:0},{renew:true,seconds:.1}]){
    const r=full.tick(p),t=short.tick(p);
    assert.deepEqual(t.events,r.events.slice(0,3));
    assert.equal(t.truncated,r.events.length>3);
    assert.equal(r.events.length,p.churn?3:5);
    assert.equal(r.interrupted,!!p.churn);
    if(p.churn)assert.match(r.diagnostic,/division by zero.*main.wl:/);
    assert.equal(r.truncated,false);
    assert.ok(r.events.every(e=>e.phase==='returned'));
    assert.equal(new Set(r.events.map(e=>e.caller)).size,p.renew?1:2);
    const failed=p.mode===6||p.seconds===0;
    assert.ok(r.events.every(e=>failed?e.status!==0&&e.diagnostic:e.status===0));
  }
});

test('a whole-solution hit has status but no invented local values',()=>{
  const c=prepare(loop(65,false)),a=pair(c,'flow1',65);
  const r=a.tick({});
  assert.equal(r.events.length,65);
  assert.deepEqual(r.events.slice(0,5).map(e=>e.caller),[1,2,1,2,1]);
  assert.ok(r.events.slice(0,2).every(e=>e.phase==='returned'));
  for(const e of r.events.slice(2)){
    assert.equal(e.phase,'reused');
    assert.equal(e.status,0);
    assert.ok(!e.automatic&&!e.effective);
  }
  const truncated=observeTicks(c,{selector:'flow1',changes:[{}]},instantiate);
  assert.equal(truncated.captured,64);
  assert.ok(!truncated.complete&&!truncated.ok&&truncated.steps[1].truncated);
  assert.equal(truncated.completed,1);
});

test('a custom law can trap at each observation stage without leaking a prior result',()=>{
  const law=readFileSync(join(ROOT,'lib/circuit.wl'),'utf8')
    .replace('  let f=geo.relate','  if density==9.0{return Exchange{kind:1/(9-i32(density))}}\n  let f=geo.relate')
    .replace('  let d=rules.resolve','  if explicit.value==9.0{return Exchange{kind:1/(9-i32(explicit.value))}}\n  let d=rules.resolve')
    .replace('  let free=geo.surface','  if leakage==9.0{return Exchange{kind:1/(9-i32(leakage))}}\n  let free=geo.surface');
  const c=prepare(line(4).replace('std/circuit','custom.wl'),{'custom.wl':law});
  const {tick}=pair(c,'flow1');
  for(const [p,phase] of [[{},'returned'],[{boost:9},'automatic'],[{boost:0,contact:9},'entered'],
    [{contact:2,leak:9},'effective'],[{leak:.125},'returned']]){
    const {events:[e],interrupted,diagnostic}=tick(p);
    assert.equal(e.phase,phase);
    assert.equal(interrupted,phase!=='returned');
    if(interrupted)assert.match(diagnostic,/division by zero.*custom.wl:/);
    assert.equal('automatic' in e,phase!=='entered');
    assert.equal('effective' in e,['returned','effective'].includes(phase));
    assert.equal('status' in e,phase==='returned');
  }
  const r=observeTicks(c,{selector:'flow1',changes:[{},{boost:9},{}]},instantiate);
  assert.ok(!r.ok&&!r.complete);
  assert.equal(r.completed,1);
  assert.equal(r.steps.length,3);
});

test('inferred roles, reversed probes, side effects, ambiguous sites and exact nonfinite diagnostics',()=>{
  const text=line(4).replace('std/circuit','custom.wl').replace('  body b0,b1,b2,b3\n','')
    .replace('on tick','output seen:i32=0\nfn supply(x:f32)->f32{seen+=1;return x}\non tick')
    .replaceAll('source*signWord','supply(source*signWord)')
    .replace('} else {chain(b0','} else if churn {chain(b0,b1,b2,b3,bath,seconds,supply(source*signWord),command,choice)} else {chain(b0');
  const law=readFileSync(join(ROOT,'lib/circuit.wl'),'utf8')
    .replace('  let f=geo.relate',`  if density==3.0{return Exchange{kind:3,gain: -0.0}}
  if density==4.0{return Exchange{kind:3,gain:0.0/(density-4.0),status:9}}
  let f=geo.relate`);
  const c=prepare(text,{'custom.wl':law});
  const {metadata:m,tick}=pair(c,'main.chain.gain');
  assert.deepEqual(m.canonical,['b1','b2']);
  assert.deepEqual(m.reported,['b2','b1']);
  assert.equal(m.law,'custom.between');
  assert.ok(m.rule.line<m.override.line);
  assert.match(m.definition.path,/custom.wl$/);
  assert.deepEqual(m.calls.map(x=>!!x.location),[true,false,false]);
  const events=[{},{contact:3,churn:true},{contact:4},{contact:2,renew:true}].map((p,i)=>{
    const {events:[e],out}=tick(p);
    assert.equal(out.seen,i+1);
    return e;
  });
  assert.deepEqual(events.map(e=>e.caller),[3,2,2,1]);
  assert.deepEqual(events[1].automatic.gain,{value:'-0',bits:2147483648});
  assert.equal(events[2].automatic.gain.value,'NaN');
  assert.equal(events[2].status,9);
  assert.equal(events[3].status,0);
});

test('reject invalid selections, flags, unreachable runs and unsupported execution requirements',()=>{
  const c=prepare(line(4));
  const flags=['--equations','--focus','flow1','--observe'];
  for(const json of ['[]','{}','[42]','[null]','[[]]','?'])assert.throws(()=>observationOptions([...flags,json]));
  for(const suffix of [['--impact'],['--equations'],['--focus','b'],['--observe','[{}]']])
    assert.throws(()=>observationOptions([...flags,'[{}]',...suffix]));
  assert.throws(()=>observationOptions(['--observe','[{}]']),/--focus/);
  assert.throws(()=>observe(c,'b2',instantiate),/single spatial pair/);
  assert.throws(()=>observe(c,'flow1',instantiate,0),/capacity/);
  assert.throws(()=>observe(compile(mem,src(line(4))),'flow1',instantiate),/opt:false/);
  for(const meta of [{compute:{readbacks:[{}]}},{checkpoint:{}},{residency:{}}])
    assert.throws(()=>observe({...c,meta},'flow1',instantiate),/GPU/);
  assert.throws(()=>observeTicks(c,{selector:'flow1',changes:[{},{mode:false}]},instantiate),/tick 2: mode expects/);
  const conditional=prepare(line(4).replace('if resetStep','if renew{return}\n  if resetStep'));
  const idle=observeTicks(conditional,{selector:'flow1',changes:[{renew:true}]},instantiate);
  assert.ok(idle.complete&&!idle.captured&&!idle.ok);
  const r=observeTicks(c,{selector:'flow1',changes:[{mode:6},{mode:0}]},instantiate);
  assert.ok(!r.ok&&r.complete);
  assert.equal(r.completed,2);
});
