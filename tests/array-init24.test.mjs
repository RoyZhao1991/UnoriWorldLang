import assert from 'node:assert/strict';
import test from 'node:test';
import {build,diagnose,VIEW} from './util.mjs';
import {instantiate} from '../wl.mjs';
import {initialArrays} from '../src/initial-arrays.mjs';

const observe='\nstate result=0\non tick(dt){result=earlier[0]}';
const render='\nsky(d){return vec3(f32(earlier[0]))}';
const example=`const earlier:[i32;1]=[lookup(0)]
const later:[i32;1]=[17]
fn lookup(i:i32)->i32{return later[i]}`;
function replay(code,value,more){
  for(const opt of [true,false]){
    const c=build(code+observe,{opt},more);
    const p=instantiate(c);
    for(let n=0;n<3;n++){
      p.init();p.tick();
      assert.equal(p.state('main.result'),value);
    }
    const visible=s=>s.mod===c.prog.main&&s.ty.k==='array';
    const entries=c.prog.consts.filter(visible);
    assert.equal(entries[0].name,'earlier');
    for(let i=1;i<entries.length;i++)assert.ok(entries[i].addr>entries[i-1].addr);
  }
}

test('array init follows reads across direct access, scalar aliases, calls and multiple hops',()=>{
  for(const code of [
    example,
    example.replace('lookup(0)','later[0]'),
    example.replace('lookup(0)','selected')+'\nconst selected:i32=lookup(0)',
    example.replace('return later[i]','return extra(i)')+'\nfn extra(i:i32)->i32{return later[i]}',
    example.replace('return later[i]','if i<0 {return lookup(i+1)};return later[i]'),
    example.replace('[17]','[source[0]]')+'\nconst source:[i32;1]=[17]',
    example.replace('lookup(0)','lookup(indexes[0])')+'\nconst indexes:[i32;1]=[0]',
  ])replay(code,17);
});

test('shape and literal guards do not load unselected arrays',()=>{
  replay(`const earlier:[i32;1]=[len(earlier)]`,1);
  replay('const earlier:[i32;1]=[if true {42} else {earlier[0]}]',42);
  replay('const earlier:[i32;1]=[choose()]\nfn choose()->i32{if false {return earlier[0]};return 8}',8);
  replay('const earlier:[i32;1]=[if false&&earlier[0]>0 {1} else {7}]',7);
});

test('omitted field defaults, index expressions, loop bounds and bodies contribute reads',()=>{
  replay(`struct Box{v:i32=later[0]}
const earlier:[i32;1]=[Box{}.v+record[0].v]
const record:[Box;1]=[Box{v:later[pos[0]]}]
const later:[i32;2]=[3,12]
const pos:[i32;1]=[1]`,15);
  replay(`const earlier:[i32;1]=[sum()]
fn sum()->i32{var subtotal=0;for i in 0..count[0]{subtotal+=later[i]};return subtotal}
const later:[i32;2]=[11,16]
const count:[i32;1]=[2]`,27);
});

test('qualified reads use symbol identity across independent modules',()=>{
  const more={
    'red.wl':'pub fn pick()->i32{return shared[0]}\nconst shared:[i32;1]=[2]',
    'blue.wl':'pub const shared:[i32;1]=[16]'
  };
  replay(`use red from "./red.wl"
use blue from "./blue.wl"
const earlier:[i32;1]=[red.pick()+blue.shared[0]+shared[0]]
const shared:[i32;1]=[32]`,50,more);
});

test('array cycles report the closing read and all declarations',()=>{
  for(const [code,count] of [
    ['const a:[i32;1]=[a[0]+1]',1],
    ['const a:[i32;1]=[next(0)]\nfn next(i:i32)->i32{return a[i]+1}',1],
    ['const a:[i32;1]=[b[0]]\nconst b:[i32;1]=[a[0]]',2],
    ['const a:[i32;1]=[b[0]]\nconst b:[i32;1]=[lookup()]\nfn lookup()->i32{return c[0]}\nconst c:[i32;1]=[a[0]]',3]
  ]){
    const errors=diagnose(code+VIEW).filter(d=>d.code==='E0208');
    assert.equal(errors.length,1);
    assert.equal(errors[0].line,code.split('\n').length);
    assert.equal(errors[0].notes.length,count);
    assert.match(errors[0].message,/main\.a.* -> main\.a/);
  }
});

test('array order does not silence side effects, bounds, shape cycles or scalar cycles',()=>{
  for(const [code,error] of [
    [example.replace('return later[i]','return mutableValue')+'\nstate mutableValue=0','E0240'],
    [example.replace('lookup(0)','later[2]'),'E0216'],
    [example.replace('later:[i32;1]','later:[i32;2]'),'E0203'],
    ['const n:i32=n\nconst earlier:[i32;n]=[0]','E0208'],
    ['const user:[i32;len(user)]=[1]','E0208'],
    ['const a:[i32;1]=[1]\nfn f()->[i32;1]{return a}','E0218'],
    ['const a:[i32;1]=[1]\nconst b:[i32;1]=if true {a} else {a}','E0218']
  ])assert.ok(diagnose(code+VIEW).some(d=>d.code===error),code);
});

test('GPU initializer expansion checks nested calls and follows constant aliases',()=>{
  const prelude='fn pick()->i32{return 17}\n';
  for(const row of [
    'const earlier:[i32;1]=[pick()]',
    'const earlier:[i32;1]=[pick();1]',
    'const earlier:[i32;1]=[k]\nconst k:i32=pick()',
    'const earlier:[i32;1]=[if pick()>0 {7} else {0}]',
    'const earlier:[i32;1]=[k[pick()]]\nconst k:[i32;1]=[42]',
    'struct Box{value:i32}\nconst earlier:[i32;1]=[row[0].value]\nconst row:[Box;1]=[Box{value:pick()}]'
  ])assert.throws(()=>build(prelude+row+render),/constant arrays used by GPU code cannot call functions/);
  const code=example.replace('[lookup(0)]','later');
  replay(code,17);
  assert.match(build(code+render).wgsl,/const init_c_\d+_later/);
  assert.doesNotMatch(build(example+render.replace('earlier[0]','len(earlier)')).wgsl,/_earlier:/);
});

test('independent storage preserves signed zero, component offsets and reset',()=>{
  const code=`struct Cell{p:vec2,level:i32}
const copy:[Cell;2]=source
const source:[Cell;2]=[Cell{p:vec2(-0.0,1.0),level:2},Cell{p:vec2(1.0,2.0),level:7}]
state cells:[Cell;2]=copy
state result=0
state signWord=0
on tick(dt){
  signWord=bits(cells[0].p.x)
  cells[1].level+=1
  result=100*cells[1].level+10*copy[1].level+source[1].level
}`;
  for(const opt of [false,true]){
    const p=instantiate(build(code,{opt}));
    for(let n=0;n<2;n++){
      p.init();p.tick();
      assert.equal(p.state('main.result'),877);
      assert.equal(p.state('main.signWord'),-2147483648);
      p.tick();assert.equal(p.state('main.result'),977);
    }
  }
});

test('long chains of distinct storage declarations do not recurse on the host stack',()=>{
  const arrays=Array.from({length:24000},()=>({k:'const',ty:{k:'array'},decl:{attrs:{}}}));
  for(const [i,s] of arrays.entries())s.decl.e={k:'array',items:[{ref:arrays[i+1]}]};
  assert.deepEqual(initialArrays(arrays,assert.fail).map(s=>s===arrays[0]),arrays.map((_,i)=>i===arrays.length-1));
});
