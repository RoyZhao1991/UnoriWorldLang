import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {compile} from '../src/compile.mjs';
import {dependencies} from '../src/dependency-graph.mjs';
import {build,ROOT} from './util.mjs';

function graph(c){
  assert.deepEqual(c.diags.json().filter(d=>d.severity==='error'),[]);
  return dependencies(c.prog,c.diags);
}
const route=(g,from,to)=>g.through(from,to).steps.map(x=>x.to);
function example(path){return graph(compile(join(ROOT,'examples',path)));}
test('call results bind individual arguments per call site, including imported functions',()=>{
  const g=graph(build(`use util from "./util.wl"
state alpha:f32=1.0
state beta:f32=2.0
state warm:f32=0.0
state cool:f32=0.0
state mixed:f32=0.0
on tick(dt){
  let a=util.take(alpha,beta)
  warm=a
  cool=util.take(beta,alpha)
  mixed=warm+cool
}`,{},{'util.wl':`fn twice(x:f32)->f32{return x+x}
pub fn take(x:f32,_y:f32)->f32{return twice(x)}`}));
  assert.deepEqual(route(g,'alpha','mixed'),['main.warm','main.mixed']);
  assert.equal(g.through('alpha','cool').found,false);
  assert.equal(g.through('beta','warm').found,false);
  assert.deepEqual(route(g,'beta','mixed'),['main.cool','main.mixed']);
  assert.throws(()=>g.through('beta','missing'),/unknown dependency/);
});
test('early exit controls a transitive event dispatch without coupling unrelated writes',()=>{
  const g=graph(build(`event Pulse(v:i32)
state enabled:bool=true
state level:i32=0
state outValue:i32=0
state other:i32=1
state unrelated:i32=1
fn send(x:i32){if !enabled {return};emit Pulse(x)}
on Pulse(v){outValue=v+1}
on tick(dt){send(level);unrelated=other}`));
  for(const k of ['enabled','level'])assert.deepEqual(route(g,k,'outValue'),['main.outValue']);
  assert.equal(g.through('other','outValue').found,false);
  assert.equal(g.through('level','unrelated').found,false);
});
test('mutual recursion, loop-carried locals, indexed writes and cycle termination',()=>{
  const g=graph(build(`state startValue:i32=0
state counter:i32=0
state prev:i32=0
state sumValue:i32=0
state data:[i32;8]=[0;8]
fn first(x:i32,n:i32)->i32{if n<1{return x};return second(x,n-1)}
fn second(x:i32,n:i32)->i32{return first(x,n)}
on tick(dt){
  var value=0
  for i in 0..3 {
    sumValue+=value
    value=second(startValue,1)
  }
  data[counter]=4
  counter=prev
  prev=counter+1
}`));
  assert.deepEqual(route(g,'startValue','sumValue'),['main.sumValue']);
  assert.deepEqual(route(g,'prev','data'),['main.counter','main.data']);
  assert.equal(g.through('prev','startValue').found,false);
  assert.ok(g.through('counter').steps.length<=g.nodes.size);
});
test('public state, dynamic chart fields and static keyboard hints have distinct data dependencies',()=>{
  const g=example('signal-gain/main.wl');
  assert.deepEqual(route(g,'band','presentation.bands'),['main.bass','presentation.bands']);
  assert.deepEqual(route(g,'band','presentation.reading'),['presentation.reading']);
  assert.equal(g.through('band','presentation.guide').found,false);
  assert.deepEqual(route(g,'gain','presentation.reading'),['main.level','presentation.reading']);
});
test('simulation reaches render uniforms, shader and text even when assigned in a different handler',()=>{
  const g=example('orbit-domains/world/main.wl');
  assert.deepEqual(route(g,'k','shader.main.sky'),['main.control','shader.main.sky']);
  assert.deepEqual(route(g,'fifth','shader.main.sky'),['main.drive','main.control','shader.main.sky']);
  assert.ok(g.through('k').steps.some(s=>s.kind==='text'));
  assert.equal(g.through('lamp','slope').found,false);
});
test('spatial network publishes a temperature used by a named 3D imprint and chart history',()=>{
  const g=example('form-order/main.wl');
  assert.deepEqual(route(g,'gap','main.figure'),
    ['main.hot','main.degree','presentation.reading.value','main.figure']);
  assert.ok(g.through('gap','presentation.trace').found);
  assert.equal(g.through('cold','main.figure').found,false);
  assert.equal(g.through('gap','main.order').found,false);
});
test('time samples bind their arguments even though a track has no ordinary function body',()=>{
  const g=graph(build(`timeline move: 1s {track x:f32 {0s=>0.0,1s=>1.0}}
state t:f32=0.0
state value:f32=0.0
on tick(dt){value=move.x(t)}`));
  assert.equal(g.through('t','value').found,true);
});
test('GPU mirrors, compute rates, conditional readback and cloud channels retain their producers',()=>{
  const g=example('continuum/main.wl');
  assert.deepEqual(g.through('query','hit').steps.map(s=>[s.kind,s.rate]),
    [['upload',undefined],['compute','tick'],['readback','tick']]);
  assert.deepEqual(route(g,'requested','hit'),['main.hit']);
  const sky=example('orbits/main.wl');
  assert.deepEqual(route(sky,'axis','cloud.positions'),['main.live','main.points','cloud.positions']);
  assert.ok(sky.through('axis','cloud.positions').steps.some(s=>s.rate==='frame'));
});
