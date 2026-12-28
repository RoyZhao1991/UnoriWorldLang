import assert from 'node:assert/strict';
import test from 'node:test';
import {build,diagnose,VIEW} from './util.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {validate} from '../verify/index.mjs';

function program(src,opt=true,more={}){
  const c=build(src,{opt,portable:true,verify:validate},more);
  assert.deepEqual(c.diags.json(),[]);
  if(opt)assert.ok(c.proof.ok);
  const p=instantiate(c);p.init();
  const {api}=ports(p);
  return {p,c,api,step(v={}){api.write(v);p.tick();return api.read();}};
}
const lab=`universe {adaptive:false}
optics sheet slab {front:0.0,back:2.0,receiver:4.0,ior:1.5,center:vec2(0.0),half:vec2(5.0)}
input angle:i32=0
input display:i32=0
output revisions:i32=0
output hit:vec2=vec2(0.0)
output power:f32=0.0
state d:vec3=vec3(0.0)
state frames:i32=0
@on_change fn measure(){
  revisions+=1
  let a=f32(angle)*1deg
  d=vec3(sin(a),0.0,cos(a))
  hit=sheet(vec2(0.0),d)
  power=sheet_transmission(hit,d)
}
on start {measure()}
on tick(_dt){frames+=1;measure();measure()}`;

test('one declared angle drives a measurement independent of frame state and duplicate calls',()=>{
  for(const opt of [false,true]){
    const {p,c,api,step}=program(lab,opt);
    const [plan]=c.report.onChange;
    assert.deepEqual(plan,{module:'main',name:'measure',inputs:['main.angle'],
      writes:['main.revisions','main.d','main.hit','main.power'],snapshotBytes:8});
    assert.equal(Object.keys(p.meta.state).length,7);
    assert.equal(api.read().revisions,1);
    for(let i=0;i<100;i++)assert.equal(step({display:i}).revisions,1);
    const first=step({angle:40});
    assert.equal(first.revisions,2);assert.ok(first.hit[0]>2);
    assert.deepEqual(step({angle:40}),first);
    assert.equal(step({angle:0}).revisions,3);
    assert.equal(p.state('main.frames'),103);
  }
});

test('rewind, re-init and restart include validity and the last input words',()=>{
  const {p,api,step}=program(lab+'\non key "KeyR" down {restart()}');
  const [a,b]=p.meta.rewind;
  assert.deepEqual([a,b],p.meta.stateRange);
  const mem=new Uint8Array(p.X.memory.buffer,a,b-a);
  const start=mem.slice();
  step({angle:42});
  const saved=mem.slice();
  const expected=step();
  const after=p.hash();
  step({angle:35});
  mem.set(saved);
  assert.deepEqual(step(),expected);
  assert.equal(p.hash(),after);
  p.init();assert.deepEqual(mem,start);
  step({angle:35});p.key('KeyR',1);p.key('KeyR',0);p.tick();
  assert.deepEqual(mem,start);
  assert.equal(api.read().revisions,1);
});

test('transitive reads and explicit call order, including normal early returns',()=>{
  const lib='pub state gain:i32=2\npub fn change(){gain+=1}\npub fn factor()->i32{return gain}';
  const {c,p,step}=program(`use source from "./gain.wl"
input enabled:bool=false
output value:i32=0
output n:i32=0
fn product()->i32{return 5*source.factor()}
@on_change fn read(){
  n+=1
  if !enabled {return}
  value=product()
}
on tick(_dt){read()}
on key "Space" down {source.change()}`,true,{'gain.wl':lib});
  assert.deepEqual(c.report.onChange[0].inputs,['main.enabled','gain.gain']);
  assert.deepEqual(step(),{n:1,value:0});assert.equal(step().n,1);
  p.key('Space',1);
  assert.equal(p.state('main.n'),1);
  assert.deepEqual(step(),{n:2,value:0});
  assert.deepEqual(step({enabled:true}),{n:3,value:15});
  assert.equal(step().n,3);
});

test('exact vector dependencies include signed zero and NaN payloads',()=>{
  for(const opt of [false,true]){
    const {p,step,c}=program(`input v:vec4=vec4(0.0)
output count:i32=0
output bitsSeen:i32=0
@on_change fn sample(){bitsSeen=bits(v.y);count+=1}
on tick(_dt){sample()}`,opt);
    assert.equal(c.report.onChange[0].snapshotBytes,20);
    assert.equal(step().count,1);
    assert.equal(step({v:[0,-0,0,0]}).bitsSeen,-2147483648);
    assert.equal(step({v:[0,-0,0,1]}).count,3);
    const k=(p.meta.state['main.v'].addr>>2)+1;
    p.i32[k]=0x7fc00001;
    assert.deepEqual(step(),{bitsSeen:0x7fc00001,count:4});
    assert.equal(step().count,4);
    p.i32[k]=0x7fc00002;
    assert.deepEqual(step(),{bitsSeen:0x7fc00002,count:5});
  }
});

test('a trap does not commit a successful observation',()=>{
  const {step}=program(`input divisor:i32=2
output result:i32=0
output count:i32=0
@on_change fn divide(){count+=1;result=6/divisor}
on tick(_dt){divide()}`);
  assert.equal(step().count,1);
  assert.throws(()=>step({divisor:0}),/trap/);
  assert.throws(()=>step(),/trap/);
  assert.deepEqual(step({divisor:2}),{result:3,count:4});
});

test('unsupported effects, invisible writes and ambiguous ownership fail at check time',()=>{
  const pre='input x:i32=1\noutput y:i32=0\n';
  for(const [code,reason] of [
    ['@on_change on tick(_dt){y=x}','function'],
    ['@on_change(1) fn run(){y=x}','no parameters'],
    ['@on_change fn run(q:i32){y=x+q}','no parameters'],
    ['@on_change fn run()->i32{return x}','return value'],
    ['@on_change fn run(){y+=1}','read-only state'],
    ['@on_change fn run(){y=x}\non tick(_dt){y+=1}','exclusive write'],
    ['@on_change fn run(){y=x}\n@on_change fn run2(){y=x}','exclusive write'],
    ['fn read()->i32{return i32(now())}\n@on_change fn run(){y=x+read()}','clock'],
    ['@on_change fn run(){y=x+i32(key("Space"))}','keyboard'],
    ['@on_change fn run(){restart();y=x}','restarts'],
    ['@on_change fn run(){print("x");y=x}','prints'],
    ['fn write(){y=x}\n@on_change fn run(){write()}','helpers cannot write'],
    ['fn recurse(){recurse()}\n@on_change fn run(){recurse();y=x}','recursive'],
    ['state save:bool=false\nstate reset:bool=false\ncheckpoint when save restore when reset\n@on_change fn run(){save=x==0}','exclusive write'],
    ['state values:[i32;2]=[1,2]\n@on_change fn run(){y=values[x]}','vector state'],
    ['storage z:[i32;1]\ncompute ready(i) tick -> z{return i}\nreadback tick -> y = z[0]\n@on_change fn run(){y=x}','exclusive write']
  ]){
    const ds=diagnose(pre+code+VIEW);
    assert.ok(ds.some(e=>e.code==='E0465'&&e.message.includes(reason)),code+' '+JSON.stringify(ds));
  }
});

test('explicit chains only propagate an observable change, even within a single tick',()=>{
  const {step}=program(`input x:i32=0
state bucket:i32=0
output a:i32=0
output b:i32=0
output value:i32=0
@on_change fn group(){bucket=x/10;a+=1}
@on_change fn refresh(){value=bucket*2;b+=1}
on tick(_dt){group();refresh()}`);
  assert.deepEqual(step(),{a:1,b:1,value:0});
  assert.deepEqual(step({x:4}),{a:2,b:1,value:0});
  assert.deepEqual(step({x:10}),{a:3,b:2,value:2});
  assert.deepEqual(step({x:13}),{a:4,b:2,value:2});
});
