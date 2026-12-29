import assert from 'node:assert/strict';
import test from 'node:test';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {checkOnly,createCheckSession} from '../src/compile.mjs';
import {editSession,replaceAnchors} from '../src/edit-session.mjs';
import {ROOT,mem,overlay,VIEW} from './util.mjs';

function checked(files,options={}){
  const opts={readFile:overlay(files),explain:true,...options};
  const run=createCheckSession(mem,opts);
  return ()=>{
    const d=run(),fresh=checkOnly(mem,opts);
    assert.deepEqual(d.json(),fresh.json());
    assert.deepEqual(d.files,fresh.files);
    assert.deepEqual(d.list,fresh.list);
    return d;
  };
}
const result=(d,name)=>d.incremental.semantic.functions.find(e=>e.name===name)?.result;
const functions=`fn slope(v:vec2)->f32{
  let a=normalize(v)
  var n=0.0
  for i in 0..3{
    if i==2{continue}
    n+=dot(a,v)*f32(i)
  }
  return n+sin(a.y)
}
fn increment(x:i32)->i32{return x+1}
fn pick(x:f32)->f32{return if x<0.0 {-x} else {x}}
fn forward(x:i32)->i32{return increment(x)}
state index=1
fn get()->i32{return index}
on tick(_dt){index=forward(index)}
sky(d){return vec3(slope(d.xy)+pick(d.z))}`;
test('a local edit reuses only closed typed helpers and recomputes effects',()=>{
  const files={'main.wl':functions+VIEW};
  const run=checked(files);
  assert.equal(result(run(),'slope'),'cold');
  const warm=run();
  assert.equal(result(warm,'increment'),'reused');
  assert.equal(result(warm,'slope'),'reused');
  assert.equal(result(warm,'pick'),'reused');
  assert.equal(result(warm,'forward'),'dependencies');
  assert.equal(result(warm,'get'),'dependencies');
  files['main.wl']=files['main.wl'].replace('x+1','x+2');
  const local=run();
  assert.equal(result(local,'increment'),'edited');
  assert.equal(result(local,'slope'),'reused');
  assert.equal(result(local,'pick'),'reused');
  files['main.wl']='// shifted\n'+files['main.wl'];
  assert.equal(result(run(),'pick'),'moved');
  files['main.wl']=files['main.wl'].replace('x+2','x+false');
  const bad=run();
  assert.ok(bad.errors.length);
  assert.equal(result(bad,'increment'),'diagnostic');
  bad.list[0].sp[1]=-1;
  run();
  files['main.wl']=functions.replace('x+1','index+x')+VIEW;
  assert.equal(result(run(),'increment'),'dependencies');
  files['main.wl']=functions.replace('return n+sin(a.y)','return n+sin(a.y)+f32(index)')+VIEW;
  assert.ok(run().errors.length);
});

test('no stale closure across module reordering, configured instances or edited constants',()=>{
  const files={
    'main.wl':`use a from "unit.wl"
use b from "unit.wl" with {K:2}
state s=0
on tick(dt){s=a.next()+b.next()}`+VIEW,
    'unit.wl':`@option pub const K=1
pub fn twice(v:i32)->i32{return v*2}
pub fn next(x:i32=K)->i32{return twice(x)}`,
    'older.wl':'pub const Y=0'
  };
  const run=checked(files);
  assert.deepEqual(run().json(),[]);
  const hits=run().incremental.semantic.functions.filter(f=>f.name==='twice');
  assert.deepEqual(hits.map(f=>f.result),['reused','outside-cache']);
  files['main.wl']='use z from "older.wl"\n'+files['main.wl'];
  assert.equal(result(run(),'twice'),'moved');
  files['unit.wl']=files['unit.wl'].replace('K=1','K=3');
  const changed=run();
  assert.equal(result(changed,'twice'),'reused');
  assert.equal(result(changed,'next'),'signature');
  files['unit.wl']=files['unit.wl'].replace('x:i32=K','x:i32=K/0');
  assert.ok(run().errors.length);
  files['unit.wl']=files['unit.wl'].replace('K/0','K');
  assert.deepEqual(run().json(),[]);
});

test('control, default expressions, imported operators and diagnostics stay fresh',()=>{
  const files={'main.wl':`fn watch(t:f32=1.0)->f32{return t}
fn spin(q:quat,v:vec3)->vec3{return q*v}
fn noisy(x:f32)->f32{let unused=1.0;return x}
fn effect()->f32{return now()}
fn tag()->bool{return key("KeyG")}
fn reset(){restart()}
fn sample(x:f32)->f32{return x*2.0}
@equation fn law(x:f32,k:f32=4.0)->f32{return sample(x)-k}
state output=0.0
on tick(_dt){output=law_eval(1.0).dx}`+VIEW};
  const run=checked(files);run();
  const d=run();
  assert.equal(d.errors.length,0,JSON.stringify(d.json()));
  for(const n of ['watch','spin','noisy','effect','tag','reset','law'])assert.notEqual(result(d,n),'reused');
  assert.equal(result(d,'sample'),'reused');
  assert.ok(d.list.some(e=>e.code==='W0300'));
  files['main.wl']=files['main.wl'].replace('sample(x)-k','sample(x)-watch()');
  run();
  files['main.wl']=files['main.wl'].replace('sample(x)-watch()','effect()-k');
  assert.ok(run().errors.length);
});

test('bounded source budgets and opt out also bound retained checked bodies',()=>{
  const files={'main.wl':functions+VIEW};
  for(const options of [{maxCachedFiles:0},{maxCachedChars:0}]){
    const run=checked(files,options);
    assert.equal(run().incremental.semantic.retained,0);
    assert.equal(run().incremental.semantic.reused,0);
  }
  const off=checked(files,{semantic:false});
  off();
  const warm=off();
  assert.ok(warm.incremental.reused.length);
  assert.equal(warm.incremental.semantic,undefined);
});

test('patches use the current text snapshot, fail atomically and never update disk sources',()=>{
  const files={'main.wl':'use a from "unit.wl"\nstate v=1\non start{v=a.next(v)}'+VIEW,
    'unit.wl':'pub fn next(v:i32)->i32{return v+2}'};
  const run=editSession(mem,{readFile:overlay(files)});
  const text=d=>d.files.find(f=>f.path.endsWith('unit.wl')).text;
  assert.equal(text(run({})),files['unit.wl']);
  const patch=replace=>run({file:'unit.wl',replace});
  const bad=patch([['v+2','v+true']]);
  assert.ok(bad.errors.length);
  assert.throws(()=>patch([['v+true','v+2'],['+true','+false']]),/overlap/);
  assert.throws(()=>patch([['v+true','v+2'],['v+2','v+3']]),/did not match/);
  assert.throws(()=>patch([['i32','f32']]),/more than once/);
  assert.throws(()=>replaceAnchors('aaa',[['aa','x']]),/more than once/);
  assert.equal(text(run({})),text(bad));
  assert.deepEqual(patch([['v+true','v+3']]).json(),[]);
  assert.match(text(run({})),/v\+3/);
  assert.equal(text(run({file:'unit.wl',text:null})),files['unit.wl']);
  assert.equal(replaceAnchors('ab中cd',[['cd',''],['ab','cd']]),'cd中');
  assert.equal(replaceAnchors('Ａ $ 😄',[['😄','$&']]),'Ａ $ $&');
  for(const edit of [{other:true},{text:null,replace:[]},{replace:[]},{replace:[['','a']]},{replace:[['a',null]]},{file:''}])
    assert.throws(()=>run(edit));
});

test('CLI explains scoped changes and accepts another request after a bad anchor',()=>{
  const lines=[{text:functions+VIEW},{replace:[['x+1','x+3']]},{replace:[['x+1','x+2']]},{}];
  const c=spawnSync(process.execPath,[join(ROOT,'wl.mjs'),'check',mem,'--session','--explain'],
    {encoding:'utf8',input:lines.map(v=>JSON.stringify(v)).join('\n')+'\n'});
  assert.equal(c.status,0,c.stderr);
  const [a,b,e,d]=c.stdout.trim().split('\n').map(JSON.parse);
  assert.ok(a.ok&&b.ok&&d.ok);
  assert.match(e.error,/did not match/);
  assert.ok(b.semantic.functions.some(f=>f.name==='increment'&&f.result==='edited'));
  assert.ok(d.semantic.functions.some(f=>f.name==='increment'&&f.result==='reused'));
});

test('skip exact closed blocks only and resume at the current token boundary',()=>{
  const signature='fn turn(x:f32)->f32';
  const body='{let a=x*x\nif a>1.0{return x/a}\nreturn sin(x)}';
  const file=prefix=>prefix+signature+body+'\non start{print("{turn(0.25)}")}'+VIEW;
  const prefix='// const y=2.5  \n';
  const files={'main.wl':file(prefix)};
  const run=checked(files);
  assert.equal(run().incremental.semantic.skippedBlocks,0);
  const warm=run();
  assert.ok(warm.incremental.semantic.skippedBlocks>0);
  assert.equal(warm.incremental.semantic.reparsed,0);
  const changed='const y=2.5     \n';
  assert.equal(changed.length,prefix.length);
  files['main.wl']=file(changed);
  assert.equal(result(run(),'turn'),'reused');
  for(const [before,after] of [
    ['x*x','x+x'],['x*x','x*true'],['return sin(x)','return sin()'],
    ['x/a','x/'],['return sin(x)}','return sin(x)'],['return x/a','fn faulty(){}'],
    ['f32)->f32','i32)->i32'],['{turn(0.25)}','{turn(0.25):.2}']
  ]){
    files['main.wl']=file(changed).replace(before,after);
    const d=run();
    if(!before.startsWith('{turn'))assert.notEqual(result(d,'turn'),'reused');
    files['main.wl']=file(changed);
    assert.equal(run().errors.length,0);
    assert.equal(result(run(),'turn'),'reused');
  }
});

test('a binding introduced after a provisional match is checked with fresh syntax',()=>{
  const files={'main.wl':'fn pulse(x:f32)->f32{return sin(x)}\non start{print("{pulse(0.5)}")}' + VIEW};
  const run=checked(files);
  const saved=files['main.wl'];
  assert.equal(run().errors.length,0);
  assert.equal(result(run(),'pulse'),'reused');
  files['main.wl']+='\nfn sin(x:i32)->i32{return x}\n';
  const d=run();
  assert.ok(d.errors.length);
  // A declaration after the body may invalidate a builtin reference.
  // Whether or not the module has other errors, compare every diagnostic.
  assert.ok(d.incremental.semantic.reparsed>0);
  files['main.wl']=saved;
  assert.equal(run().errors.length,0);
  assert.equal(result(run(),'pulse'),'reused');
});
