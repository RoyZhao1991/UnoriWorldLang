import test from 'node:test';
import assert from 'node:assert/strict';
import {build,diagnose,run,mem,src,VIEW} from './util.mjs';
import {createCheckSession,checkOnly} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {validate} from '../verify/index.mjs';

test('typed imports are independent even with equal capacities, including forwarded configuration',()=>{
  const code=`
use scalar from "std/window" with {CAPACITY:2}
use vector from "std/series" with {Item:vec2,CAPACITY:2,EVERY:3}
use counter from "std/window" with {Item:i32,CAPACITY:1}
use other from "std/window" with {Item:i32,CAPACITY:1}
input level=0.0
input point=vec2(0.0)
input eventId=0
input age=0
input reset=false
input collect=true
output volts=0.0
output trail=vec2(0.0)
output events=vec2(0.0)
output sizes=vec3(0.0)
on tick(dt){
  if reset{scalar.clear();vector.clear();counter.clear()}
  if collect{scalar.push(level);vector.record(point);counter.push(eventId)}
  volts=scalar.recent(age)
  trail=vector.recent(age)
  events=vec2(f32(counter.recent(age)),f32(other.recent(age)))
  sizes=vec3(f32(scalar.size()),f32(vector.size()),f32(counter.size()))
}`;
  for (const opt of [false,true]){
    const c=build(code,{opt,...(opt?{verify:validate}:{})});
    if(opt)assert.ok(c.proof.ok);
    const p=instantiate(c);p.init();
    const io=ports(p).api;
    let s=[],t=[],k=0,elapsed=0;
    for(let i=1;i<=300;i++){
      const collect=i%7!==0,reset=i%37===0,age=[0,1,0,-1,2,2147483647,-2147483648][i%7];
      io.write({level:i*.5,point:[i,-i],eventId:i,collect,reset,age});
      if(reset){s=[];t=[];elapsed=k=0;}
      if(collect){
        s=[i*.5,...s].slice(0,2);k=i;
        if(++elapsed===3){t=[[i,-i],...t].slice(0,2);elapsed=0;}
      }
      p.tick();
      const out=io.read();
      assert.equal(out.volts,s[age]??0);
      assert.deepEqual(out.trail,t[age]??[0,0]);
      assert.deepEqual(out.events,[age===0?k:0,0]);
      assert.deepEqual(out.sizes,[s.length,t.length,k?1:0]);
    }
  }
});

test('the same module specializes arithmetic, records and functions for CPU and GPU',()=>{
  const generic=`@option pub type Value=f32
pub struct Pair {lo:Value,hi:Value}
pub fn clamp01(x:Value)->Value{return clamp(x,Value(0.0),Value(1.0))}
pub fn fade(p:Pair,t:f32=0.5)->Value{return mix(p.lo,p.hi,t)}`;
  const code=`
use gain from "mix.wl" with {Value:f32}
use rgb from "mix.wl" with {Value:vec3}
type Pair=vec2
state amount:gain.Value=0.0
state point:Pair=Pair(0.25)
state tone:rgb.Value=rgb.Value(0.0)
on start{
  amount=gain.fade(gain.Pair{lo:0.5,hi:1.0})
  tone=rgb.clamp01(rgb.fade(rgb.Pair{lo:vec3(-2.0,0.0,1.0),hi:vec3(1.0,0.5,2.0)}))
}
sky(d){return rgb.clamp01(d*gain.clamp01(d.x))}`;
  const explicit=code.replace('with {Value:f32}','').replace('use rgb from "mix.wl" with {Value:vec3}','use rgb from "rgb.wl"')
    .replaceAll('gain.Value','f32').replaceAll('rgb.Value','vec3');
  for(const opt of [true,false]){
    const a=build(code,{opt},{'mix.wl':generic}),p=instantiate(a);p.init();
    assert.equal(p.state('main.amount'),.75);
    assert.deepEqual(p.state('main.tone'),[0,.25,1]);
    assert.deepEqual(p.state('main.point'),[.25,.25]);
    const literal=type=>generic.split('\n').slice(1).join('\n').replaceAll('Value',type);
    const b=build(explicit,{opt},{'mix.wl':literal('f32'),'rgb.wl':literal('vec3')});
    // WGSL identifiers include module instance names. Compare with the same
    // configured module graph below, without editing generated source.
    const q=instantiate(b);q.init();
    assert.equal(p.hash(),q.hash());
    assert.ok(a.wgsl.includes('vec3'));
  }
});

test('a type parameter can forward booleans, quaternions and type aliases without casts',()=>{
  const files={'identity.wl':'@option pub type V=f32\npub fn identity(x:V)->V{return x}'};
  const p=run(`
type Flag=bool
use enabled from "identity.wl" with {V:Flag}
use rotation from "identity.wl" with {V:quat}
state yes:enabled.V=false
state turn:rotation.V=quat(1.0,0.0,0.0,0.0)
on tick(dt){yes=enabled.identity(true);turn=rotation.identity(quat(0.0,0.0,0.0,1.0))}
`,1,{},files);
  assert.equal(p.state('main.yes'),1);
  assert.deepEqual(p.state('main.turn'),[0,0,0,1]);
});

test('changing a type option invalidates dependent signatures, constructors and local declarations',()=>{
  const generic=`@option pub type V=f32
pub fn id(q:V)->V{return q}
pub fn conversion()->f32{return V(1.0)}
pub fn variable()->f32{let x:V=2.0;return x}`;
  const files={'cell.wl':generic};
  let type='f32';
  const opts={...src('',files),semantic:true,explain:true};
  const read=opts.readFile;
  opts.readFile=p=>p===mem?'use a from "cell.wl" with {V:'+type+'}\nstate x=0.0\non start{x=a.id(1.0)}'+VIEW:read(p);
  const check=createCheckSession(mem,opts);
  for(type of ['f32','f32','vec3','f32','i32','f32']){
    const d=check();
    assert.deepEqual(d.list,checkOnly(mem,opts).list);
    if(type==='f32')assert.deepEqual(d.json(),[]);
    else assert.ok(d.errors.length>=3);
    assert.ok(!d.incremental.semantic.functions.some(f=>f.path.endsWith('cell.wl')&&f.result==='reused'));
  }
});

test('type options reject numeric constraints, value arguments, wrong imports and unsupported operations',()=>{
  const files={'cell.wl':'@option pub type V=f32\npub fn negate(v:V)->V{return -v}'};
  for(const code of [
    '@option type T=f32','@option(1) pub type T=f32','type T=[f32;4]','type T=NoSuchType',
    'type V=f32\ntype V=vec4','type T=bool\nstate b:T=T(1.0)',
    'use c from "cell.wl" with {V:2.0}','use c from "cell.wl" with {V:true}',
    'use c from "cell.wl" with {V:unknown}','use c from "cell.wl" with {V:bool}',
    'use c from "cell.wl" with {V:f32,V:vec3}','use c from "std/series" with {EVERY:0}',
    'use c from "std/window" with {CAPACITY:0}','use c from "cell.wl" with {V:vec3}\non start{c.negate(0.0)}'
  ])assert.ok(diagnose(code+VIEW,files).some(d=>d.severity==='error'),code);
});

test('specialization keeps machine code and shader text identical to explicit value types',()=>{
  for(const opt of [false,true])for(const type of ['f32','vec3']){
    const code=`use a from "math.wl" with {Scale:2 ,Value:${type}}
output value:${type}=${type}(0.0)
on start{value=a.adjust(value)}
sky(d){return vec3(a.adjust(${type}(d.x)))}`;
    const body=`@option pub const Scale=1
@option pub type Value=f32
pub fn adjust(x:Value)->Value{return x*Value(f32(Scale))+Value(0.5)}`;
    const explicit=body.replace('@option pub type Value=f32','').replaceAll('Value',type);
    const a=build(code,{opt,portable:true},{'math.wl':body}),
          b=build(code.replace(' ,Value:'+type,''),{opt,portable:true},{'math.wl':explicit});
    assert.equal(a.wgsl,b.wgsl);
    assert.deepEqual(a.meta,b.meta);
    assert.ok(Buffer.from(a.wasm).equals(Buffer.from(b.wasm)));
  }
});

test('an invalid specialization points back through a type forwarded by another module',()=>{
  const files={
    'inner.wl':'@option pub type Item=f32\npub fn inc(x:Item)->Item{return x+x}',
    'outer.wl':'@option pub type Value=vec2\nuse inner from "inner.wl" with {Item:Value}'
  };
  const ds=diagnose('use parent from "outer.wl" with {Value:bool}'+VIEW,files);
  const problem=ds.find(d=>d.code==='E0217');
  assert.ok(problem,JSON.stringify(ds));
  assert.match(problem.file,/inner.wl$/);
  assert.deepEqual(problem.notes.map(n=>n.path),['mem/outer.wl','mem/main.wl']);
  assert.deepEqual(problem.notes.map(n=>n.line),[2,1]);
});
