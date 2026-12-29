import assert from 'node:assert/strict';
import test from 'node:test';
import {parameterReads} from '../../../src/opt.mjs';
import {src} from '../../util.mjs';
import {build,versions} from './harness.mjs';
import {line} from './cases.mjs';
import {invalidation} from './audit.mjs';

const fixture=`use e from "transfer.wl"
network grid(a:e.Cell,b:e.Cell,air:e.Bath){
  body a,b
  environment air
  inject a=1.0
  probe bridge(a,b)
  solve a,b,bridge
}
input active:bool=false
input via:f32=1.0
input live:f32=0.0
input tag:i32=1
input trap:i32=1
output status:i32=0
output contact:f32=0.0
output value:f32=0.0
on tick(_dt){
  let a=e.Cell{live:live,via:via,active:active,tag:tag,unused:5/trap}
  let q=grid(a,e.Cell{live:0.0,via:1.0,active:false,tag:1,unused:0},e.Bath{g:1.0})
  status=q.status
  contact=q.bridge_info.gain
  value=q.a
}
on view(_a){camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}}`;
const law=body=>`pub struct Cell {live:f32,via:f32,active:bool,tag:i32,unused:i32}
pub struct Bath {g:f32}
pub struct Exchange {area:f32=0.0,gain:f32=0.0,status:i32=0}
pub fn reference(r:Bath)->f32{return 0.0}
pub fn jointProperties(r:Bath)->f32{return r.g}
pub fn surfaceProperties(r:Bath)->f32{return r.g}
pub fn exposed(c:Cell,d:f32,masked:f32)->Exchange{
  return Exchange{gain:c.via*d}
}
fn extra(p:Cell)->f32{return p.via}
pub fn between(a:Cell,b:Cell,d:f32)->Exchange{
  ${body}
}`;
function trial(body,opt=true){
  const p=build({text:fixture},{...src(fixture,{'transfer.wl':law(body)}),opt});
  p.clock=()=>p.c.report.relationCache.map(r=>p.w.i32[r.base>>2]);
  return p;
}
for(const opt of [true,false]){
  test('relation keys include guards, late branches, checks and zero signs, opt='+opt,()=>{
    const p=trial(`let _check=6/a.tag
      if a.active{return Exchange{gain:f32(a.tag)}}
      return Exchange{gain:if bits(a.live)<0 {2.0} else {d}}`,opt);
    const [joint,edge]=p.c.report.relationCache;
    assert.equal(joint.operands,11);
    assert.deepEqual(joint.keyLanes,[0,2,3,10]);
    assert.deepEqual(edge.keyLanes,[1,5]);
    const first=p.step({});
    assert.equal(first.status,0);
    assert.equal(first.contact,1);
    assert.deepEqual(p.clock(),[1,1,1]);
    const changed=p.step({via:2});
    assert.notEqual(changed.value,first.value);
    assert.deepEqual(p.clock(),[1,2,1]);
    p.w.f32[p.c.meta.state['main.live'].addr>>2]=-0;
    assert.equal(p.step({}).contact,2);
    assert.deepEqual(p.clock(),[2,2,1]);
    assert.equal(p.step({tag:3}).contact,2);
    assert.deepEqual(p.clock(),[3,2,1]);
    assert.equal(p.step({active:true}).contact,3);
    assert.deepEqual(p.clock(),[4,2,1]);
    assert.throws(()=>p.step({tag:0}),/division by zero/);
    assert.deepEqual(p.clock(),[4,2,1]);
    assert.equal(p.step({tag:3}).contact,3);
    assert.deepEqual(p.clock(),[4,2,1]);
    // Every key would hit, but computing an unread argument must still trap.
    assert.throws(()=>p.step({trap:0}),/division by zero/);
    assert.deepEqual(p.clock(),[4,2,1]);
  });
}

test('the sole read of a checked operand can be a discarded expression',()=>{
  const p=trial('let _q=7/a.tag;return Exchange{gain:1.0}');
  assert.deepEqual(p.c.report.relationCache[0].keyLanes,[3]);
  assert.equal(p.step({}).status,0);
  assert.throws(()=>p.step({tag:0}),/division by zero/);
  assert.deepEqual(p.clock(),[1,1,1]);
});
test('direct forwarding follows the resolved helper and explicit copies retain all words',()=>{
  const direct=trial('return Exchange{gain:extra(a)}');
  assert.deepEqual(direct.c.report.relationCache[0].keyLanes,[1]);
  assert.equal(direct.step({}).contact,1);
  assert.equal(direct.step({via:2.0}).contact,2);
  for(const code of ['let c=a;return Exchange{gain:extra(c)}',
    'var c=a;c.live=1.0;return Exchange{gain:c.live+c.via}']){
    const p=trial(code);
    assert.deepEqual(p.c.report.relationCache[0].keyLanes,[0,1,2,3,4]);
    assert.equal(p.step({}).status,0);
    p.step({trap:2});
    assert.deepEqual(p.clock(),[2,1,1]);
  }
});
test('unknown IR has no safe projection',()=>{
  assert.equal(parameterReads({params:1,body:[{o:'future'}]}),null);
  assert.equal(parameterReads({params:1,body:[{o:'ret',es:[{o:'future'}]}]}),null);
});

test('a shunt affects one exposed surface and the matrix, a contact override only the matrix',async()=>{
  const pair=await versions();
  const records=invalidation(pair({text:line(6)}));
  assert.deepEqual(records.map(x=>x.relationCalls[1]),[21,1,16,0,0,0]);
  assert.deepEqual(records.map(x=>x.factorGeneration),[1,2,3,4,5,5]);
});

test('an input-independent relation still computes its first observation and evaluates all arguments',()=>{
  const p=trial('return Exchange{gain:1.0}');
  const [joint]=p.c.report.relationCache;
  assert.deepEqual(joint.keyLanes,[]);
  assert.equal(joint.inputs,0);
  assert.equal(p.step({}).contact,1);
  assert.equal(p.step({live:1,tag:3,active:true}).contact,1);
  assert.deepEqual(p.clock(),[1,1,1]);
  assert.throws(()=>p.step({trap:0}),/division by zero/);
});

test('direct forwarding is transitive but cannot hide an unknown target, cycle or expression',()=>{
  const loc=id=>({o:'l',id,t:'i32'});
  const leaf={params:3,body:[{o:'ret',es:[loc(1)]}]};
  const wrapper=target=>({params:3,body:[{o:'call',fn:target,args:[loc(0),loc(1),loc(2)]}]});
  const resolve=f=>f;
  assert.deepEqual(parameterReads(wrapper(wrapper(leaf)),resolve),[1]);
  assert.deepEqual(parameterReads(wrapper(leaf)),[0,1,2]);
  assert.deepEqual(parameterReads(wrapper({params:3,body:[{o:'unknown'}]}),resolve),[0,1,2]);
  const cycle=wrapper(null);
  cycle.body[0].fn=cycle;
  assert.deepEqual(parameterReads(cycle,resolve),[0,1,2]);
  const derived=wrapper(leaf);
  derived.body[0].args[0]={o:'b',op:'i32.add',a:loc(0),b:loc(2)};
  assert.deepEqual(parameterReads(derived,resolve),[0,1,2]);
});
