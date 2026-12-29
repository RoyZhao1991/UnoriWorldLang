import assert from 'node:assert/strict';
import test from 'node:test';
import {build,run,diagnose,VIEW,mem,src,overlay} from './util.mjs';
import {compile,checkOnly,createCheckSession} from '../src/compile.mjs';
import {explainImpact} from '../src/impact.mjs';
import {dependencies} from '../src/dependency-graph.mjs';
import {headless} from '../src/contracts.mjs';
import {instantiate} from '../wl.mjs';

const hit=(p,k)=>{p.key(k,1);p.key(k,0);p.tick();return p.drain().prints;};
const story=`@range(0.125,1.0,0.125) @keys("ArrowUp","ArrowDown") @reset("Digit0") output k=0.5
@choices("三次","五次") @keys("KeyM") @reset("Digit0") output fifth=false
@choices("靛蓝","青瓷","赤铜") @keys("KeyP") output coating=0
state count=0
on start{k=0.75}
on key "KeyR" down {count+=1;restore fifth,k;print("{fifth.label} {k:.3} {coating.label} {count}")}
on tick(dt){print("{k:.3} {fifth.label} {coating.label}")}`;

test('ordered named writes use declaration values and preserve key/reset groups, labels and other state',()=>{
  for(const opt of [true,false]){
    const p=run(story,0,{opt});
    assert.deepEqual(hit(p,'ArrowUp'),['0.875 三次 靛蓝']);
    hit(p,'KeyM');hit(p,'KeyP');
    assert.deepEqual(hit(p,'KeyR'),['三次 0.500 青瓷 1','0.500 三次 青瓷']);
    hit(p,'ArrowDown');hit(p,'KeyM');
    assert.deepEqual(hit(p,'Digit0'),['0.500 三次 青瓷']);
    assert.deepEqual(hit(p,'KeyR'),['三次 0.500 青瓷 2','0.500 三次 青瓷']);
  }
});

test('constants in the initializer retain their original scope, including signed values and configured imports',()=>{
  const code=`use a from "./part.wl" with {Level:3}
use b from "./part.wl" with {Level:9}
const base=4
state x:i32=base+2
state tint=#2773af
state p=vec3(-2.8,0.07,25.5)
state z= -0.0
state v=vec4(vec2(1.0),0.0,1.0)
on tick(dt){
  let base=18
  tint=vec3(0.0);x=base;p=vec3(1.0);v=vec4(2.0);z=1.0
  restore tint,p,x,v,z
  print("{x} {a.clear()} {b.clear()}")
}`;
  const part=`@option pub const Level:i32=1
state cell:i32=Level
pub fn clear()->i32{cell=42;restore cell;return cell}`;
  for(const opt of [false,true]){
    const p=run(code,0,{opt},{'part.wl':part});
    const state=()=>Object.fromEntries(Object.keys(p.meta.state).map(key=>[key,p.state(key)]));
    const before=state(),oldHash=p.hash();
    assert.ok(Object.is(p.state('main.z'),-0));
    p.tick();
    assert.deepEqual(p.drain().prints,['6 3 9']);
    assert.deepEqual(state(),before);
    // A local restore leaves the simulation tick counter running.
    assert.notEqual(p.hash(),oldHash);
    assert.ok(Object.is(p.state('main.z'),-0));
  }
});

test('restore remains a contextual statement beside ordinary functions, fields, variables and checkpoints',()=>{
  const p=run(`fn restore(x:i32)->i32{return x*2}
struct Item{restore:i32}
state box:Item=Item{restore:1}
state x=3
on tick(dt){box.restore=restore(x);x=7;restore x;print("{box.restore} {x}")}`);
  assert.deepEqual(p.drain().prints,['6 3']);
  const q=run('state restore=2\non tick(dt){restore+=2;print("{restore}");restore restore;print("{restore}")}');
  assert.deepEqual(q.drain().prints,['4','2']);
  assert.equal(diagnose('state save=false\nstate load=false\ncheckpoint when save restore when load\non tick(dt){restore save,load}'+VIEW).length,0);
});

test('static effects, impact and dependency chains track writes and guard dependence without reading the old value',()=>{
  const code=`state enabled=true
state x=1
state y=0
state other=0
fn home(){restore x,y}
on key "KeyR" down{if enabled {home()}}
on tick(dt){other=x}`;
  const c=build(code),info=explainImpact(c.prog,c.diags,'x'),g=dependencies(c.prog,c.diags);
  const writer=info.direct.find(e=>e.fn==='main.home');
  assert.deepEqual(writer.write,[5]);
  assert.equal(writer.read,undefined);
  assert.equal(info.restores[0].initial.line,2);
  assert.equal(info.restores[0].line,5);
  assert.equal(info.restores[0].col,19);
  assert.equal(explainImpact(c.prog,c.diags,'y').restores[0].col,21);
  assert.equal(g.through('enabled','x').found,true);
  assert.equal(g.through('enabled','other').found,true);
  assert.equal(g.through('x','y').found,false);
  assert.match(JSON.stringify(diagnose('state x=1\nfn home(){restore x}\non view(a){home()}')),/read-only|state.write/);
});

test('unsafe or ambiguous targets and unavailable initializers have localized diagnostics',()=>{
  for(const [code,match] of [
    ['input x=0\non start{restore x}',/writable/],
    ['uniform x=0\non start{restore x}',/writable/],
    ['const x=0\non start{restore x}',/writable/],
    ['state x=0\non tick(dt){var x=1;restore x}',/writable/],
    ['state x=0\nfn test(x:i32){restore x}',/writable/],
    ['state x=vec2(1.0)\non start{restore x.x}',/whole state/],
    ['state x:[i32;2]=[1,2]\non start{restore x[0]}',/whole state/],
    ['state x:[i32;2]=[1,2]\non start{restore x}',/constant scalar/],
    ['fn init()->i32{return 4}\nstate x:i32=init()\non start{restore x}',/constant scalar/],
    ['state x:f32=1.0\/0.0\non start{restore x}',/constant scalar/],
    ['state x=0\non start{restore missing}',/unknown/],
    ['state x=0\non start{restore x,}',/state or output/]
  ])assert.match(JSON.stringify(diagnose(code+VIEW)),match,code);
  const errors=diagnose('state x=1\non start{restore x,x}'+VIEW);
  const dup=errors.find(d=>d.code==='E0484');
  assert.equal(dup.line,2);
  assert.equal(dup.notes[0].line,2);
  assert.ok(dup.col>dup.notes[0].col);
  const imported=diagnose('use dep from "./dep.wl"\non start{restore dep.x}'+VIEW,{'dep.wl':'pub state x=1'});
  assert.match(JSON.stringify(imported),/whole state/);
});

test('rechecking edits and undo refreshes initializer diagnostics and leaves older reports unchanged',()=>{
  const code='state x=1\non start{x=7;restore x;print("{x}")}'+VIEW;
  const files={'main.wl':code},readFile=overlay(files);
  const check=createCheckSession(mem,{readFile,semantic:true});
  let prior,archived;
  for(const text of [code,code.replace('x=1','x=9'),code.replace('state','input'),code.replace('restore x','restore x,x'),code]){
    files['main.wl']=text;
    const d=check();
    assert.deepEqual(d.json(),checkOnly(mem,{readFile}).json());
    if(!d.errors.length){
      const p=instantiate(compile(mem,{readFile}));p.init();
      assert.deepEqual(p.drain().prints,[text.includes('x=9')?'9':'1']);
    }else if(!prior){prior=d;archived=structuredClone(d.json());}
  }
  assert.deepEqual(prior.json(),archived);
});

test('ordinary write permissions and explicit key conflicts still apply to every target',()=>{
  const errors=diagnose('@reset("KeyR") state x=1\non key "KeyR" down{restore x}'+VIEW);
  const conflict=errors.find(e=>e.code==='E0482');
  assert.equal(conflict.line,1);
  assert.equal(conflict.notes[0].line,2);
  const denied=diagnose('input x=1\ninput y=true\non start{restore x,y}'+VIEW);
  assert.deepEqual(denied.filter(e=>e.code==='E0484').map(d=>d.notes[0].line),[1,2]);
  const mixed=diagnose('state first=1\ninput second=2\non start{restore first,second}'+VIEW);
  const readonly=mixed.find(e=>e.code==='E0484');
  assert.equal(readonly.line,3);
  assert.equal(readonly.notes[0].line,2);
  const program='state first=1\nstate second=2\non start{first=8;second=9;restore first,\nsecond;print("{first} {second}")}';
  assert.deepEqual(run(program).drain().prints,['1 2']);
});

test('a named restore and story bookmark undo remain independent',()=>{
  const code=`input clear=false
output data=12
output counter=0
on tick(dt){counter+=1;data+=3;if clear {restore data}}
presentation {chapters:[{id:"demo",title:"{outputs.data}"}]}`;
  const {story:{send,api},step}=headless(compile(mem,src(code)));
  const apply=(op,args)=>assert.equal(send(op,args).status,'applied');
  step(3);
  const snap=api.state();
  apply('save',{key:'mark'});
  apply('set',{changes:{clear:true}});step(1);
  assert.deepEqual(api.state().outputs,{counter:4,data:12});
  apply('restore',{key:'mark'});
  assert.deepEqual(api.state().outputs,snap.outputs);
  assert.deepEqual(api.state().values,snap.values);
  step(1);assert.deepEqual(api.state().outputs,{counter:4,data:24});
});

test('cache invalidation follows changed state while exclusive writers reject competing restores',()=>{
  const code=`state x=1
output y=0
output n=0
@on_change fn update(){n+=1;y=x+1}
on key "KeyS" down{x=7}
on key "KeyR" down{restore x}
on tick(dt){update();print("{y} {n}")}`;
  const p=run(code);
  assert.deepEqual(p.drain().prints,['2 1']);
  assert.deepEqual(hit(p,'KeyS'),['8 2']);
  assert.deepEqual(hit(p,'KeyR'),['2 3']);
  assert.deepEqual(hit(p,'KeyR'),['2 3']);
  const conflict=diagnose(code.replace('restore x','restore y')+VIEW);
  assert.ok(conflict.some(d=>d.code==='E0465'&&/exclusive write/.test(d.message)));
  const impure=diagnose('state x=1\n@equation(8) fn power(a:f32)->f32{restore x;return a}'+VIEW);
  assert.ok(impure.some(d=>d.code==='E0461'));
});

test('a constant edit in another module can invalidate restore inside an unchanged function',()=>{
  const main='use settings from "./settings.wl"\nstate x:i32=settings.Level\nfn home(){restore x}\non start{x=3;home()}'+VIEW;
  const files={'main.wl':main,'settings.wl':'pub const Level=1'},readFile=overlay(files);
  const runCheck=createCheckSession(mem,{readFile,semantic:true,explain:true});
  for(const [value,ok] of [['1',true],['3',true],['value()',false],['1',true]]){
    files['settings.wl']='fn value()->i32{return 8}\npub const Level:i32='+value;
    const d=runCheck(),fresh=checkOnly(mem,{readFile});
    assert.deepEqual(d.json(),fresh.json());
    assert.equal(!d.errors.length,ok);
    if(ok){
      const p=instantiate(compile(mem,{readFile}));p.init();
      assert.equal(p.state('main.x'),Number(value));
    }else assert.equal(d.errors[0].code,'E0484');
  }
});
