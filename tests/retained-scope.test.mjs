import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {build,diagnose,VIEW} from './util.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {validate} from '../verify/index.mjs';
const box='e.Cell{box:g.Box{lo:vec3(0.0),hi:vec3(1.0)},farads:1.0}';
const library=`use e from "std/circuit"
use g from "std/spatial"
@option pub const startV:f32=2.0
pub network stored(a:e.Cell,room:e.Bath,x:f32){
  body a
  environment room
  advance tick
  retain a=startV
  inject a=x
  solve a
}
pub fn shift(x:f32)->f32{
  return stored(${box},e.Bath{potential:0.0},x).a
}`;
const island=readFileSync(new URL('retain-circuit/island.wl',import.meta.url),'utf8');
function run(code,files={},opt=true){
  const c=build(code,{opt,portable:true,verify:validate},files);
  if(opt)assert.ok(c.proof.ok);
  const p=instantiate(c);p.init();
  const {api}=ports(p);
  return {p,c,read:api.read,step(v={}){api.write(v);p.tick();return api.read();}};
}
test('the implicit clock cannot capture an author constant or make state visible to the network',()=>{
  const simple=island.replace(',dt:f32,j:f32','').replace('advance dt','advance tick')
    .replace('inject a=j','inject a=tick').replace(',dt,amps)',')');
  const clock=run(simple.replace('network discharge','const tick:f32=6.0\nnetwork discharge'));
  assert.equal(clock.step().x,Math.fround(2.1));
  assert.deepEqual(clock.c.report.networks[0].inputs,['a','room']);
  for(const s of [simple,simple.replace('network discharge','state tick:f32=6.0\nnetwork discharge')])
    assert.ok(diagnose(s+VIEW).some(d=>d.code==='E0471'&&d.message.includes('explicit f32')));
  const explicit=run(simple.replace('room:e.Bath)','room:e.Bath,tick:f32)').replace('potential:0.0})','potential:0.0},0.5)'));
  assert.equal(explicit.step().x,2.25);
});
test('separately configured libraries have distinct clocks, storage, resets, and cache keys',()=>{
  const app=run(`use left from "unit.wl" with {startV:1.0}
    use right from "unit.wl" with {startV:7.0}
    program "paired" {tick_rate:2hz}
    output result:vec2=vec2(0.0)
    input restartLeft:bool=false
    on tick(dt){
      if restartLeft{left.stored_reset()}
      result=vec2(left.shift(2.0),right.shift(-2.0))
    }`,{'unit.wl':library});
  assert.deepEqual(app.step().result,[2,6]);
  assert.deepEqual(app.step().result,[3,5]);
  assert.deepEqual(app.step({restartLeft:true}).result,[2,4]);
  assert.deepEqual(app.step({restartLeft:false}).result,[3,3]);
  const caches=app.c.report.solutionCache;
  assert.equal(caches.length,2);
  assert.ok(caches.every(row=>row.base>=app.c.meta.stateRange[1]));
  assert.equal(new Set(caches.map(c=>c.base)).size,2);
});
test('retained calls and initial values obey ordinary effect restrictions',()=>{
  const named=library.replace('@option ','');
  const cases=['on view(t){let _v=shift(2.0)}','const q:f32=shift(2.0)'+VIEW,
    'sky(d){return vec3(shift(2.0))}'+VIEW];
  for(const code of cases){
    const ds=diagnose(named+'\n'+code);
    assert.ok(ds.some(d=>d.code==='E0240'),JSON.stringify(ds));
  }
  assert.ok(diagnose(island.replace('retain a=2.0','retain a=amps')+VIEW).some(d=>d.code==='E0240'));
});
for(const opt of [true,false])test('an isolated stored correction cannot overflow a redundant multiply, opt='+opt,()=>{
  const app=run(island.replace('retain a=2.0','retain a=1e20')
    .replace('input amps','input seconds:f32=1.0\ninput amps').replace('},dt,amps)','},seconds,amps)'),{},opt);
  const expected=app.step({amps:1e11});
  assert.equal(expected.code,0);
  assert.equal(expected.tail,Math.fround(1e11));
  for(const seconds of [1,1e-28,1e-30,1e-27,1e30])
    assert.deepEqual(app.step({amps:0,seconds}),expected);
});

test('atomic vector publication preserves all fields across faults, resets, replays and replacements',t=>{
  const source=readFileSync(new URL('retain-circuit/main.wl',import.meta.url),'utf8');
  const a=run(source),b=run(readFileSync(new URL('retain-circuit/packed.wl',import.meta.url),'utf8'));
  let failures=0,ok=0;
  for(let i=0;i<4096;i++){
    const u={gap:(Math.floor(i/37)%6-1)*.25,initial:[5,-3,8],replace:i%277===0,amps:[2,-1,0,4][Math.floor(i/53)%4],
      delta:i%97===0?0:1/64,density:i%107===0?-1:4,farads:[1,2,.5],reference:i%177<93?-2:1};
    const original=a.step(u),packed=b.step(u);
    assert.deepEqual(packed,original);
    if(packed.code)failures++;else ok++;
  }
  assert.ok(ok>3900&&failures>42);
  t.diagnostic(JSON.stringify({ok,failures}));
});
