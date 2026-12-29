import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT,run,diagnose,VIEW} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {explainImpact} from '../src/impact.mjs';

const hit=(p,k)=>{p.key(k,1);p.key(k,0);p.tick();return p.drain().prints;};
test('labels, forward/backward wrap and shared reset use only declared keys',()=>{
  const p=run(`@choices("早","午","晚") @keys("ArrowRight","ArrowLeft") @reset("Digit0") state day:i32=1
@choices("不动","走") @keys("KeyM") @reset("Digit0") state live:bool=true
state ticks:i32=0
on tick(dt){ticks+=1; print("{day.label} {day.keys} {live.keys} {live.label} {day.reset}")}`,0);
  for(const [key,value] of [['ArrowRight','晚'],['ArrowRight','早'],['ArrowLeft','晚']])
    assert.deepEqual(hit(p,key),[value+' →← M 走 0']);
  assert.deepEqual(hit(p,'KeyM'),['晚 →← M 不动 0']);
  assert.deepEqual(hit(p,'Digit0'),['午 →← M 走 0']);
  assert.equal(p.state('main.ticks'),5);
});
test('numeric bounds handle constant expressions, large signed integers, saturation and partial steps',()=>{
  const p=run(`const top:i32=2147483647
@range(-top,top,1500000000) @keys("KeyX","KeyZ") state x:i32=2000000000
@range(-0.5,0.5,0.375) @keys("KeyA","KeyB") @reset("Digit9") state y:f32=-0.125`,0);
  for(const [k,v] of [['KeyX',2147483647],['KeyX',2147483647],['KeyZ',647483647],['KeyZ',-852516353],['KeyZ',-2147483647],['KeyZ',-2147483647]]){
    hit(p,k);assert.equal(p.state('main.x'),v);
  }
  for(const [k,v] of [['KeyA',.25],['KeyA',.5],['KeyB',.125],['KeyB',-.25],['KeyB',-.5],['Digit9',-.125]]){
    hit(p,k);assert.equal(p.state('main.y'),v);
  }
});
test('explicit assignments remain explicit and bad indices never read arbitrary string ids',()=>{
  const p=run(`@choices("散","聚") @reset("Digit0") state mode:i32=0
on key "KeyA" down {mode=123}
on tick(dt){print("{mode.label}")}`,0);
  assert.deepEqual(hit(p,'KeyA'),['?']);
  assert.deepEqual(hit(p,'Digit0'),['散']);
});
test('domain mistakes get localized diagnostics and conflicts have both positions',()=>{
  for(const [decl,code='E0480'] of [
    ['@choices("a","a") state x:i32=1'],['@choices("a","b","c") state x:bool=true'],
    ['@choices("a","b") state x:i32=-1'],['@keys("KeyA") state x:i32=0'],
    ['@range(0,1,1) state x:i32=2'],['@range(0,4,0) state x:i32=1'],
    ['@range(0.0,1.0,1e-12) state x:f32=0.0'],
    ['@keys("KeyA","KeyB") state x:bool=true'],['@keys("KeyAA") state x:bool=true','E0225'],
    ['@keys("KeyA") state x:bool=true\non tick(dt){print("{x.label}")}','E0481'],
    ['@keys("KeyA") state x:bool=true\n@reset("KeyA") state y:bool=true','E0482'],
    ['@keys("Space") state x:bool=true\non key "Space" down {x=false}','E0482']
  ]){
    const errors=diagnose(decl+VIEW),match=errors.find(d=>d.code===code);
    assert.ok(match,decl+' '+JSON.stringify(errors));
    if(code==='E0482')assert.notEqual(match.line,match.notes[0].line);
  }
});
test('public output hints are checked and traced without exposing private memory',()=>{
  const file=join(ROOT,'examples/signal-gain/main.wl'),c=compile(file);
  assert.deepEqual(c.diags.json(),[]);
  assert.equal(c.meta.presentation.outputHints['outputs.gain.keys'],'↑↓');
  assert.deepEqual(explainImpact(c.prog,c.diags,'band').presentation.map(p=>p.id),['reading','guide','sum']);
  assert.ok(diagnose(readFileSync(file,'utf8').replace('outputs.band.label','outputs.gain.label')).some(d=>d.code==='E0270'));
});
test('CLI keeps a bounded lexical cache while diagnosing and reverting in-memory edits',()=>{
  const file=join(ROOT,'examples/orbit-domains/world/main.wl');
  const src=readFileSync(file,'utf8');
  const requests=[{},{text:src.replace('state k:f32=0.5','state k:f32=1.5')},{text:null},{}];
  const r=spawnSync(process.execPath,[join(ROOT,'wl.mjs'),'check',file,'--session'],
    {input:requests.map(r=>JSON.stringify(r)).join('\n'),encoding:'utf8'});
  assert.equal(r.status,0,r.stderr);
  const [a,b,c,d]=r.stdout.trim().split('\n').map(x=>JSON.parse(x));
  assert.ok(a.ok&&c.ok&&d.ok&&!b.ok);
  assert.ok(b.diagnostics.some(x=>x.code==='E0480'));
  assert.equal(b.lexed.length,1);assert.equal(c.reused.length,a.lexed.length-1);
  assert.equal(d.lexed.length,0);assert.equal(readFileSync(file,'utf8'),src);
});
test('large ordered and shared literal tables agree on wrapping and negative explicit writes',()=>{
  for(const shared of [false,true]){
    const choices=Array.from({length:256},(_,i)=>'"option'+i+'"').join(',');
    const p=run(`@choices(${choices}) @keys("KeyC") state slot:i32=255
on key "KeyD" down {slot=-1}
on tick(dt){${shared?'print("option13");':''} print("{slot.label}")}`,1);
    assert.equal(p.drain().prints.at(-1),'option255');
    assert.equal(hit(p,'KeyC').at(-1),'option0');
    assert.equal(hit(p,'KeyD').at(-1),'?');
  }
});
test('universe pause controls cannot shadow a declaration and labels have no numeric precision',()=>{
  assert.ok(diagnose('universe {adaptive:false,pauseKey:"Space"}\n@keys("Space") state x:bool=true'+VIEW)
    .some(d=>d.code==='E0482'));
  assert.ok(diagnose('@choices("a","b") state x:i32=1\non tick(dt){print("{x.label:.3}")}'+VIEW)
    .some(d=>d.code==='E0481'));
});
test('generated actions restore explicit escapes and reject half-gap stalls in the interior',()=>{
  const p=run(`@range(0,2,1) @keys("KeyA","KeyB") state x:i32=0
@range(-2.0,2.0,0.25) @keys("KeyC","KeyD") state y:f32=0.0
@choices("a","b","c") @keys("KeyE","KeyF") state z:i32=1
on start {x=10;y=-3.0;z=-7}`,0);
  const values=()=>['x','y','z'].map(k=>p.state('main.'+k));
  assert.deepEqual(values(),[10,-3,-7]);
  for(const key of ['KeyB','KeyC','KeyE'])hit(p,key);
  assert.deepEqual(values(),[2,-2,0]);
  assert.ok(diagnose('@range(1.0000001192092896,1.0000005960464478,5.9604644775390625e-8) @keys("KeyA","KeyB") state x:f32=1.0000001192092896'+VIEW)
    .some(d=>d.code==='E0480'));
});
test('removal of the last declaration is diagnosed even for isolated metric and list hints',()=>{
  const file=join(ROOT,'examples/signal-gain/main.wl');
  const s=readFileSync(file,'utf8').replace(/\{id:"guide".*?\}\]\},$/m,
    '{id:"guide",kind:"metric",label:"{outputs.band.keys}",value:"1",note:"{outputs.gain.keys}"},'+
    '{id:"hints",kind:"list",items:["{outputs.gain.reset}"]}]},');
  assert.ok(s.includes('kind:"list"'));
  const c=compile(file,{readFile:f=>f===file?s:readFileSync(f,'utf8')});
  assert.deepEqual(c.diags.json(),[]);
  assert.equal(c.meta.presentation.outputHints['outputs.gain.reset'],'0');
  assert.equal(c.meta.presentation.outputHints['outputs.band.keys'],'→←');
  assert.equal(c.meta.presentation.outputHints['outputs.gain.keys'],'↑↓');
  const errors=diagnose(s.replace(/^@.*? output /gm,'output '));
  assert.ok(errors.some(e=>e.code==='E0270'&&e.message.includes('outputs.gain.reset')));
});
