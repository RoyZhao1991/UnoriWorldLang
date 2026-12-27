import test from 'node:test';
import assert from 'node:assert/strict';
import {run} from './util.mjs';

test('solid faces isolate a pile, keep the basin volume and release on clear',()=>{
  const probe=(piles,clear)=>run(`
    use basin from "std/basin" with {NX:17,NZ:17,DX:0.125,PILES:${piles}}
    program "Pile" {tick_rate:60hz}
    on start{
      basin.pile(vec2(0.0),0.06)
      ${clear?'basin.clearPiles()':''}
      basin.push(vec2(-0.5,0.0),0.24,0.9,vec2(0.0),0.0)
    }
    on tick(dt){basin.advance(dt)}`,10);
  const values=p=>p.state('main.basin.cells').filter((_,i)=>i%4===0);
  const a=probe(0,false), b=probe(1,false), c=probe(3,true);
  assert.equal(a.meta.state['main.basin.walls'].words,1);
  assert.equal(c.meta.state['main.basin.walls'].words,17*17);
  assert.deepEqual(values(a),values(c));
  assert.ok(Math.abs(values(a)[144])>1e-5);
  assert.equal(values(b)[144],0);
  assert.ok(Math.abs(values(b).reduce((sum,x)=>sum+x,0))<1e-5);
});

test('changing current keeps the integrated wave phase continuous',()=>{
  const p=run(`
    use basin from "std/basin"
    program "Drift" {tick_rate:60hz}
    state before:f32=0.0
    state after:f32=0.0
    on start{
      let point=vec2(0.2,0.6)
      before=basin.waterline(point,3.0,basin.Liquid{frequency:0.6,current:vec2(0.25,0.5)})
      after=basin.waterline(point,3.0,basin.Liquid{frequency:0.6,current:vec2(-0.2,0.0),transport:vec3(0.75,1.5,3.0)})
    }`,0);
  assert.notEqual(p.state('main.before'),0);
  assert.equal(p.state('main.before'),p.state('main.after'));
});

test('a loaded hull settles at the displaced mass and feeds momentum into its own basin',()=>{
  const p=run(`
    use basin from "std/basin" with {NX:65,NZ:49,DX:0.14,DEPTH:0.83,DAMPING:1.84}
    use hull from "std/flotation"
    use motion from "std/motion"
    program "Archimedes" {tick_rate:60hz}
    state boat:motion.Body=motion.REST
    state liters:f32=0.0
    state elapsed:i32=0
    state wake:f32=0.0
    on start{boat=hull.home(hull.Hull{},vec2(0.0))}
    on tick(dt){
      let impulse=if elapsed==360{vec3(-130.0,0.0,0.0)}else{vec3(0.0)}
      let t=f32(elapsed)*dt
      let step=basin.floatHull(hull.Hull{},boat,vec2(0.0),140.0,impulse,t,dt,basin.Liquid{})
      boat=step.next
      liters=step.reading.liters
      wake=step.reading.wake
      basin.simulate(t,dt,basin.Liquid{})
      elapsed+=1
    }`,360);
  assert.ok(Math.abs(p.state('main.liters')-290)<2);
  for(let i=0;i<12;i++)p.tick();
  assert.ok(p.state('main.wake')>0.05);
  assert.ok(p.state('main.basin.cells').some((v,i)=>i%4===0&&Math.abs(v)>0.001));
});
