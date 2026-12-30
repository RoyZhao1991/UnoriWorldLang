import assert from 'node:assert/strict';
import test from 'node:test';
import {build,diagnose,overlay,mem,VIEW} from './util.mjs';
import {checkOnly} from '../src/compile.mjs';
import {editSession} from '../src/edit-session.mjs';
import {instantiate} from '../wl.mjs';

const library=`@option pub type Value=f32
pub struct Unit { amount:Value, open:bool=true }
pub struct Counter { seed:Unit, step:i32=2 }`;
const code=`use a from "cell.wl" with {Value:i32}
use b from "cell.wl" with {Value:f32}
const first:a.Unit=(a.Unit{amount:7})
state current:a.Counter=a.Counter{seed:first}
state scale:b.Unit=b.Unit{amount:1.5}
const rest:Pair=Pair{x:1}
state point:Pair=Pair{x:4,y:9}
struct Pair { x:i32,y:i32=5 }
output total=0.0
on tick(dt){
  current.seed.amount+=current.step
  point.x+=rest.y
  total=f32(current.seed.amount*point.x)*scale.amount
}`;
const compact=code.replace(/:(a\.Unit|a\.Counter|b\.Unit|Pair)=/g,'=');
test('local, forward and configured record values have the explicit ABI, default fields and storage',()=>{
  assert.notEqual(compact,code);
  for(const opt of [false,true]){
    const options={opt,portable:true},extra={'cell.wl':library};
    const a=build(code,options,extra),b=build(compact,options,extra);
    assert.deepEqual(b.diags.json(),[]);
    assert.deepEqual(a.meta,b.meta);
    assert.deepEqual(a.wasm,b.wasm);
    assert.equal(a.wgsl,b.wgsl);
    const p=instantiate(b);
    p.init();
    for(let i=1;i<=16;i++){
      p.tick();
      assert.equal(p.state('main.total'),(7+2*i)*(4+5*i)*1.5);
    }
  }
});

test('qualified constructor use follows visibility, structure and defaults after an edit',()=>{
  const files={'main.wl':compact+VIEW,'cell.wl':library};
  const options={readFile:overlay(files)};
  const run=editSession(mem,{...options,semantic:true,contextCache:'checks'});
  for(const [text,expected] of [
    [library,null],
    [library.replace('pub struct Counter','struct Counter'),'E0204'],
    [library.replace('step:i32=2','step:i32'),'E0219'],
    [library.replace('amount:Value','amount:bool'),'E0203'],
    [library.replace('step:i32=2','step:i32=3'),null]
  ]){
    files['cell.wl']=text;
    const d=run({});
    assert.deepEqual(d.json(),checkOnly(mem,options).json());
    if(expected)assert.ok(d.errors.some(e=>e.code===expected),d.render());
    else assert.deepEqual(d.json(),[]);
    const hit=run({context:'current'});
    assert.equal(!!hit.incremental.contextReused,!expected);
    assert.deepEqual(hit.context,editSession(mem,options)({context:'current'}).context);
  }
});

test('constructor sites, explicit annotations and values remain distinct sources',()=>{
  const source=`use m from "cell.wl"
const a=m.Unit{amount:2.0}
state b:m.Unit=m.Unit{amount:4.0}
fn reset(){ b=m.Unit{amount:a.amount} }
on tick(dt){reset()}`+VIEW;
  const readFile=overlay({'main.wl':source,'cell.wl':library});
  const query=editSession(mem,{readFile,semantic:true,contextCache:'checks'});
  assert.equal(query({}).errors.length,0);
  const definition=query({context:'m.Unit'}).context;
  assert.ok(definition.sites.some(r=>r.role==='constructor'&&r.text==='const a=m.Unit{amount:2.0}'));
  assert.ok(definition.sites.some(r=>r.role==='constructor'&&r.text==='b=m.Unit{amount:a.amount}'));
  for(const [line,col] of [[2,10],[3,10],[3,17],[4,16]]){
    const q=query({context:{at:['main.wl',line,col]}}).context;
    assert.equal(q.match,'reference',JSON.stringify(q));
    assert.deepEqual(q.focus,definition.focus);
  }
  assert.equal(query({context:{at:['main.wl',2,7]}}).context.focus[0].name,'main.a');
});

test('implicit record names preserve diagnostics and cannot infer a record from an arbitrary value',()=>{
  for(const [s,code] of [
    ['state p=Box{x:2.0}','E0203'],['state p=Box{}','E0219'],
    ['const p=Box{x:1,x:2}','E0202'],['const p=Box{z:1}','E0206'],
    ['state p=missing.Box{x:1}','E0212'],['type Item=f32\nstate p=Item{}','E0212'],
    ['const a=Box{x:1}\nstate p=a','E0110'],
    ['fn make()->Box{return Box{x:1}}\nstate p=make()','E0110'],
    ['state p=if true {Box{x:1}} else {Box{x:2}}','E0110'],
    ['input p=Box{x:2}','E0110'],['uniform p=Box{x:2}','E0110'],
    ['state x=1\nconst p=Box{x:x}','E0240'],
    ['const p=Box{x:p.x}','E0208']
  ]){
    const ds=diagnose('struct Box{x:i32}\n'+s+VIEW);
    assert.ok(ds.some(d=>d.code===code),s+' '+JSON.stringify(ds));
  }
});
