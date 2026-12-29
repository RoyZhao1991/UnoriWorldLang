import test from 'node:test';
import assert from 'node:assert/strict';
import {mem,VIEW,overlay,build,run,diagnose} from './util.mjs';
import {checkOnly,createCheckSession} from '../src/compile.mjs';
import {editSession} from '../src/edit-session.mjs';
import {explainImpact} from '../src/impact.mjs';
const bad=(src,code,files)=>{
  const ds=diagnose(src+VIEW,files);
  const d=ds.find(d=>d.code===code);
  assert.ok(d,JSON.stringify({src,ds}));
  return d;
};

test('stable names follow permutations while numeric positions and array layout stay ordinary',()=>{
  const values=['steel "钢":7850.0','water "水":998.0','glass "玻璃":2460.0'];
  for(const order of [[0,1,2],[1,2,0],[2,0,1],[0,2,1],[2,1,0],[1,0,2]]){
    const code=`const density:[f32]=[${order.map(i=>values[i]).join(',')}]
@choices(density.labels) @keys("ArrowRight","ArrowLeft") @reset("KeyR") output phase:i32=density.index.water
output result=vec2(0.0)
on tick(dt){
  result=(density[density.index.water],density[0])
  print("{phase.label}/{density.labels[density.index.glass]}")
}`;
    const p=run(code);
    assert.equal(p.state('main.phase'),order.indexOf(1));
    assert.deepEqual(p.state('main.result'),[998,[7850,998,2460][order[0]]]);
    assert.deepEqual(p.drain().prints,['水/玻璃']);
    p.key('ArrowRight',1);p.key('ArrowRight',0);p.tick();
    assert.equal(p.state('main.phase'),(order.indexOf(1)+1)%3);
    p.key('KeyR',1);p.key('KeyR',0);p.tick();
    assert.equal(p.state('main.phase'),order.indexOf(1));
    const translated=run(code.replace('"水"','"water"'));
    assert.equal(translated.state('main.phase'),order.indexOf(1));
    assert.deepEqual(translated.drain().prints,['water/玻璃']);
  }
});

test('reading mutable array metadata is pure while reading its data in a shader is rejected',()=>{
  const src=`state lit:[bool]=[deck "甲板":true, bridge "驾驶台":false, radar "雷达":true,]
const palette:[vec3;3]=[first:(1,0,0),second:(0,1,0),third:(0,0,1)]
fn slot()->i32{return lit.index.bridge}
@choices(lit.labels) output current:i32=lit.index.deck
output n=0
on tick(dt){
  lit[slot()]=!lit[slot()]
  n+=if lit[slot()] {1}else{0}
  print("{lit.labels[slot()]}")
}
sky(d){return palette[lit.index.radar]}`;
  for(const opt of [false,true]){
    const p=run(src,0,{opt});
    for(let i=1;i<6;i++){
      p.tick();assert.equal(p.state('main.n'),Math.ceil(i/2));
      assert.deepEqual(p.drain().prints,['驾驶台']);
    }
    p.init();p.tick();assert.equal(p.state('main.n'),1);
  }
  const ds=diagnose(src.replace('palette[lit.index.radar]','if lit[0] {vec3(1.0)} else {vec3(0.0)}')+VIEW);
  assert.ok(ds.some(d=>/reads state|state.read/.test(d.message)),JSON.stringify(ds));
});

test('a mutable column contributes static length and metadata without runtime state reads',()=>{
  const src=`state flags:[i32]=[left "L":12,right "R":25]
const n:i32=len(flags)
state values:[f32;n]=[0.0;n]
@choices(flags.labels) output selected:i32=flags.index.right
on tick(dt){print("{flags.labels[selected]}")}`;
  const c=build(src);
  const report=explainImpact(c.prog,c.diags,'flags');
  assert.equal(c.meta.state['main.values'].words,2);
  assert.deepEqual(report.direct,[]);
  assert.deepEqual(report.rows.keys.map(k=>[k.name,k.index]),[['left',0],['right',1]]);
  assert.deepEqual(report.rows.staticUses.map(r=>[r.kind,r.at.line]),[
    ['length',2],['index',4],['choices',4],['label',5]
  ]);
  bad(src.replace('len(flags)','flags[0]'),'E0211');
});

test('shared imports, private declarations and lexical shadows resolve by identity',()=>{
  const mod=`@option pub const N=2
pub const periods:[i32]=[origin:0,step:N]
pub fn get()->i32{return periods[periods.index.step]}`;
  const files={'mod.wl':mod};
  const src=`use a from "mod.wl"
use b from "mod.wl" with {N:8}
const periods:[i32]=[step:5,origin:9]
output sample=0
on tick(dt){sample=a.periods[a.periods.index.step]+b.get()+periods[periods.index.step]}`;
  assert.equal(run(src,1,{},files).state('main.sample'),15);
  bad('use a from "mod.wl"\nconst x:i32=a.periods.index.step','E0204',
    {'mod.wl':mod.replace('pub const periods','const periods')});
  const shadow=`struct Inner{step:i32}
struct Outer{index:Inner}
const periods:[i32]=[origin:4,step:9]
fn read(periods:Outer)->i32{return periods.index.step}
output result=0
on tick(dt){result=read(Outer{index:Inner{step:17}})}`;
  assert.equal(run(shadow).state('main.result'),17);
});

test('compile-time positions and records produce the same data, CPU and GPU bytes',()=>{
  const named=`struct Material{tint:vec3,density:f32}
const material:[Material]=[
  blue:((0,0,1),0.5),
  amber:((1,0.5,0),2.0)
]
state temps:[f32]=[left:27.0,right:32.0]
output heat=0.0
on tick(dt){heat=material[material.index.amber].density*temps[temps.index.left]}
sky(d){return material[material.index.blue].tint}`;
  const plain=named.replace('blue:((','((').replace('amber:((','((')
    .replace('[f32]=[left:27.0,right:32.0]','[f32;2]=[27.0,32.0]')
    .replace('material.index.amber','1').replace('temps.index.left','0').replace('material.index.blue','0');
  for(const opt of [true,false]){
    const a=build(named,{release:true,opt}),b=build(plain,{release:true,opt});
    assert.equal(a.wgsl,b.wgsl);
    assert.ok(Buffer.from(a.wasm).equals(Buffer.from(b.wasm)));
    assert.equal(run(named,1,{opt}).state('main.heat'),54);
  }
});

test('bad keys, missing values, duplicate names, missing labels, grouping and widths have locations',()=>{
  const d=bad('const a:[i32]=[one:1,\none:2]','E0487');
  assert.equal(d.line,2);
  assert.equal(d.notes[0].line,1);
  for(const decl of [
    'const a:[i32]=[one:1,2]',
    'state a:[i32]=[1,two:2]',
    'const a:[i32]=[one "一":1,two:2]',
    'const a:[i32]=[one:1,two "二":2]',
    'const a:[i32]=[one:,two:2]'
  ])bad(decl,'E0110');
  bad('state a:[bool;3]=[one:true,two:false]','E0203');
  bad('const a:[i32]=[one "一":1,two "一":2]','E0485');
  bad('const a:[i32]=[one:1,two:2]\n@choices(a.labels) state x=0','E0485');
  bad('state a:[bool]=[green:true]\nconst id:i32=a.index.blue','E0487');
  bad('const a:[i32]=[one:1]\non tick(dt){a.index.one=1}','E0226');
});

test('incremental checks retain the source dependency after lowering a key reference',()=>{
  const files={'main.wl':`use table from "rows.wl"
fn id()->i32{return table.rows.index.two}
output answer=0
on tick(dt){answer=id()}`+VIEW,'rows.wl':''};
  const options={readFile:overlay(files),explain:true};
  const check=createCheckSession(mem,options);
  const edit=editSession(mem,{...options,semantic:true});
  for(const rows of ['one:1,two:2','two:2,one:1','one:1,bad:2','one:1,two:2']){
    files['rows.wl']='pub const rows:[i32]=['+rows+']';
    for(let i=0;i<2;i++){
      const d=check();
      assert.deepEqual(d.json(),checkOnly(mem,options).json());
      assert.equal(d.errors.length>0,rows.includes('bad'));
      assert.ok(!d.incremental.semantic.functions.some(f=>f.name==='id'&&f.result==='reused'));
    }
    const query=edit({context:'table.rows'}).context;
    if(!rows.includes('bad')){
      assert.ok(query.sites.some(s=>s.role==='row index'),JSON.stringify(query));
      assert.equal(run(files['main.wl'],1,{},files).state('main.answer'),rows.startsWith('two')?0:1);
    }
  }
});

test('references inside struct defaults retain their source spans after key resolution',()=>{
  for(const intro of ['const','state']){
    const files={'main.wl':intro+` a:[i32]=[left "L":12,right "R":25]
struct Config{which:i32=a.index.right}
output result=0
on tick(dt){let q=Config{};result=q.which}`+VIEW};
    const edit=editSession(mem,{readFile:overlay(files),semantic:true});
    const c=edit({context:'a'}).context;
    assert.ok(c.sites.some(r=>r.role==='row index'&&r.at[1]===2));
    const site=edit({context:{at:['main.wl',2,26]}}).context;
    assert.ok(site.ok&&site.focus.some(s=>s.name==='main.a'),JSON.stringify(site));
  }
});

test('cyclic sizes point to the closing reference and a row number does not require its type',()=>{
  const src='state data:[i32;len(rack)]=[left:1,right:2]\nstate rack:[i32;len(data)]=[lo:3,hi:4]';
  const d=bad(src,'E0208');
  assert.equal(d.line,2);
  assert.equal(d.notes[0].line,1);
  for(const intro of ['state','const']){
    for(const entries of ['left:1,right:2','1,2']){
      const ds=diagnose(intro+' data:[i32;len(data)]=['+entries+']'+VIEW);
      assert.deepEqual(ds.map(d=>d.code),['E0208']);
    }
  }
  const code='state data:[i32;data.index.right+1]=[left:1,right:2]\noutput n=0\non tick(dt){n=len(data)}';
  assert.equal(run(code).state('main.n'),2);
});
