import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {ROOT,run} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';

function setup(name){
  const p=instantiate(compile(join(ROOT,'examples',name,'main.wl')));
  p.init();
  const {api}=ports(p);
  return (changes,width=1280)=>{
    api.write(changes);
    p.tick();p.view(0,width,720);
    return {state:api.read(),hud:p.drain().hud,instances:p.i32[p.meta.layout.n_dyn.addr>>2]};
  };
}
test('01-A4 title keyword leaves once, follows the component, hides its leader behind the cover and returns',()=>{
  const at=setup('callout');
  function mark(input,width=1280){
    const {state,hud}=at(input,width);
    const words=hud.filter(c=>c.text==='主动轮');
    assert.equal(words.length,1);
    const [x,y,size]=words[0].at;
    assert.ok(x>=0&&x+3*size<=width&&y>=0&&y+size<600);
    return {x,y,size,state,lines:hud.filter(c=>c.line).map(c=>c.line)};
  }
  const title=mark({chapter:0,progress:0});
  assert.equal(title.lines.length,0);
  const samples=Array.from({length:21},(_,i)=>mark({progress:i/20}));
  const landed=samples.at(-1);
  assert.equal(landed.state.covered,false);
  assert.equal(landed.lines.length,1);
  assert.ok(samples.filter(p=>p.x>title.x&&p.x<landed.x).length>=4);
  assert.ok(landed.x>title.x+220);
  assert.ok(Math.abs(landed.x-landed.lines[0][0]-87)<.5);
  const moved=mark({chapter:1,progress:.1,zoom:1.15});
  assert.notDeepEqual(moved.lines,landed.lines);
  const hidden=mark({progress:.5});
  assert.equal(hidden.state.covered,true);
  assert.equal(hidden.lines.length,0);
  assert.equal(hidden.x,title.x);
  for(const width of [720,1024,1280,1640])mark({progress:.98},width);
  const finish=mark({chapter:2,progress:1});
  assert.equal(finish.state.separation,0);
  assert.equal(finish.x,title.x);
  assert.equal(finish.lines.length,0);
});

test('point, segment, triangle, volume and surface emitters obey their supports and seed determinism',()=>{
  const p=run(`use fx from "std/effects"
    state maxError:f32=0.0
    state average:f32=0.0
    on start{
      let origin=vec3(0.0)
      let a=vec3(1.0,0.0,0.0)
      let b=vec3(0.0,1.0,0.0)
      for i in 0..400{
        let dot_=fx.source(0,b,a,origin,i)
        let line_=fx.source(1,origin,a,b,i)
        let tri=fx.source(2,origin,a,b,i)
        let interior=fx.source(3,origin,a,b,i)
        let surface_=fx.source(4,origin,a,b,i)
        maxError=max(maxError,distance(dot_,b)+length(line_.yz)+max(0.0,line_.x-1.0))
        maxError=max(maxError,abs(tri.z)+max(0.0,tri.x+tri.y-1.0))
        maxError=max(maxError,max(0.0,length(interior)-1.0)+abs(length(surface_)-1.0))
        maxError=max(maxError,distance(surface_,fx.source(4,origin,a,b,i)))
        average+=length(interior)/400.0
      }
    }`);
  assert.ok(p.state('main.maxError')<.00001);
  assert.ok(Math.abs(p.state('main.average')-.75)<.04);
});

test('all effect paths respect empty input, cap workloads and reuse the same instance counts',()=>{
  const sample=setup('effects');
  for(let chapter=0;chapter<10;chapter++){
    const low=sample({chapter,progress:.4,budget:0});
    assert.equal(low.instances,0);
    const active=sample({budget:512});
    assert.ok(active.instances>=10&&active.instances<=1024);
    const capped=sample({budget:1024});
    assert.equal(capped.state.particles,512);
    assert.equal(active.instances,capped.instances);
    assert.equal(sample({progress:.4,budget:512}).instances,active.instances);
  }
});

test('04.01 inward and outward forces, swirl, wind and drag are independently controllable',()=>{
  const p=run(`use m from "std/morph"
    use motion from "std/motion"
    state inward:vec3=vec3(0.0)
    state outward:vec3=vec3(0.0)
    state swirl:vec3=vec3(0.0)
    state end:vec3=vec3(0.0)
    on start{
      let origin=vec3(0.0)
      let a=vec3(1.0,0.0,0.0)
      let z=vec3(0.0,0.0,1.0)
      inward=m.field(a,origin,origin,2.0,1.0,origin)
      outward=m.field(a,origin,origin,-2.0,1.0,origin)
      swirl=m.field(a,origin,z,0.0,1.0,z)
      end=m.flight(motion.Point{pos:origin,velocity:a},vec3(0.0,-1.0,0.0),2.0,1.0).velocity
    }`);
  assert.deepEqual(p.state('main.inward'),[-1,0,0]);
  assert.deepEqual(p.state('main.outward'),[1,0,0]);
  assert.deepEqual(p.state('main.swirl'),[0,.5,1]);
  assert.ok(Math.abs(p.state('main.end')[0]-Math.exp(-2))<1e-5);
  assert.ok(p.state('main.end')[1]<0);
});
