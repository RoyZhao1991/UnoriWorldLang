import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {ROOT,build,run} from './util.mjs';

const scene=resolve(ROOT,'examples/mechanism/main.wl');
const c=compile(scene,{inspectParts:true});
const near=(a,b,eps=2e-5)=>assert.ok(Math.abs(a-b)<=eps,a+' vs '+b);
function machine(code=c) {
  const host=instantiate(code);
  host.init();
  const {api}=ports(host);
  const step = (n=1)=>{for(let i=0;i<n;i++)host.tick();return api.read();};
  const pointer=(kind,[x,y],button=0)=>host.pointer(kind,x,y,0,0,button);
  return {host,api,step,pointer};
}

test('spring, gravity and impact conserve direction at one-sided contacts. Revolute ratios use the tooth count',()=>{
  const p=run(`
    use m from "std/mechanics"
    use g from "std/gears"
    state a:vec2=vec2(0.0)
    state b:vec2=vec2(0.0)
    state c:vec2=vec2(0.0)
    state d:f32=0.0
    on start {
      a=m.spring(vec2(1.0,0.0),0.0,2.0,0.0,0.0,-9.8,0.1)
      b=m.stop(vec2(-0.1,-2.0),0.0,10.0,0.4)
      c=m.stop(vec2(10.1,-3.0),0.0,10.0,0.2)
      d=g.driven(0.4,48,24)
    }`);
  const [y,v]=p.state('main.a');
  near(y,.902);near(v,-.98);
  near(p.state('main.b')[0],0);near(p.state('main.b')[1],.8);
  assert.deepEqual(p.state('main.c'),[10,-3]);
  near(p.state('main.d'),Math.PI/24-.8);
  assert.throws(()=>build('use g from "std/gears"\nmesh Invalid {g.gear(6,0.1,0.01,0.1)}'),/18\.\.180/);
  assert.throws(()=>build('use g from "std/gears"\nmesh Invalid {g.gear(40,0.1,2.0,0.1)}'),/bore intersects/);
});

test('narrow phase resolves tooth tips, gaps and open bores, parallel rays, and rays from inside a box',()=>{
  const p=run(`
    use m from "std/mechanics"
    use g from "std/gears"
    state outer:f32=0.0
    state gap:f32=0.0
    state bore:f32=0.0
    state tube:f32=0.0
    state slab:f32=0.0
    state inside:f32=0.0
    on start {
      let dir=vec3(0.0,0.0,-1.0)
      let tip=vec3(1.05,0.0,1.0)
      outer=g.hit(tip,dir,20,0.1,0.65,0.12)
      gap=g.hit(axis_angle(-dir,PI/20.0)*tip,dir,20,0.1,0.65,0.12)
      bore=g.hit(vec3(0.0,0.0,1.0),dir,20,0.1,0.65,0.12)
      tube=m.sleeve(vec3(0.0),vec3(1.0,0.0,0.0),0.3,1.0,0.2)
      slab=m.cuboid(vec3(3.0,0.0,0.0),dir,vec3(1.0))
      inside=m.cuboid(vec3(0.0),dir,vec3(1.0))
    }`);
  near(p.state('main.outer'),.88);
  for(const k of ['gap','bore','slab'])assert.ok(p.state('main.'+k)>1e10);
  near(p.state('main.tube'),.3);near(p.state('main.inside'),1);
});

test('two intersected parts produce one capture. No rear travel, camera shift, late click or dependence on draw order',()=>{
  const {api,step,pointer}=machine();
  api.write({rpm:0});
  const baseline=step();
  const p=baseline.coverPoint;
  pointer(0,p);pointer(1,p);
  const hit=step();
  assert.deepEqual([hit.hover,hit.captured,hit.behind],[1,1,2]);
  pointer(1,hit.followerPoint);
  pointer(0,[p[0]-.29,p[1]-.12]);
  const moving=step(24);
  assert.ok(moving.positions[0]>.7 && moving.velocities[0]>0);
  assert.equal(moving.captured,1);
  assert.deepEqual(moving.positions.slice(1),[0,0]);
  assert.deepEqual(moving.cameraEye,baseline.cameraEye);
  pointer(2,p,-1);
  const released=api.read();
  assert.equal(released.captured,0);
  assert.equal(released.actions,0);
  assert.deepEqual(released.velocities,moving.velocities);
  assert.deepEqual(released.positions,moving.positions);
  assert.deepEqual(step(360).positions,baseline.positions);
  for(const [point,id] of [[baseline.gearPoint,2],[baseline.followerPoint,3]]) {
    pointer(1,point);assert.equal(step().captured,id);
    pointer(2,point);assert.equal(step().picked,id);
  }
  pointer(1,p);pointer(2,p);step(7);
  pointer(1,p);pointer(2,p);
  assert.equal(step().activePart,1);
});

test('fixed travel, gear coupling, assembly transforms and masses survive 2000 mixed input steps',()=>{
  const {host,api,step}=machine();
  const snapshot=step();
  near(snapshot.speeds[1],-18*34/22);
  assert.ok(c.parts.some(x=>x.part==='assembly.Housing' && x.instances>10));
  api.write({rpm:0});
  const baseline=step();
  const count=()=>{
    host.view();
    host.drain();
    return host.i32[c.meta.layout.n_dyn.addr>>2];
  };
  const parts=count();
  assert.ok(parts>50);
  for (let i=0;i<2000;i++) {
    if(i%41===0)api.write({explode:Math.sin(i)**2,isolate:Math.floor(i/41)%4,finish:i%3,travel:(i%9)/8});
    const r=step();
    const [front,a,b]=r.positions;
    assert.ok(front>=.36-1e-6&&front<=3.10001&&a>=0&&b>=0&&a<=2.20001&&b<=2.20001);
    assert.ok(r.clearance>=-1e-6);
    assert.ok(r.velocities.every(Number.isFinite));
  }
  api.write({explode:0,isolate:0,travel:0,finish:0});
  const restored=step(400);
  for (const k of ['positions','velocities','angles','massKg','cameraEye'])assert.deepEqual(restored[k],baseline[k]);
  assert.equal(count(),parts);
  assert.equal(c.meta.nStatic,18);
});

test('material density changes the drive response while shared components keep their paths',()=>{
  const metals=[0,1,2].map(finish=>{
    const {step,api}=machine();
    api.write({isolate:2,finish,rpm:0});
    return step(25);
  });
  const [steel,copper,aluminum]=metals;
  assert.ok(copper.massKg>steel.massKg&&steel.massKg>aluminum.massKg);
  assert.ok(copper.positions[1]<steel.positions[1]&&steel.positions[1]<aluminum.positions[1]);
  for(const m of metals){
    assert.equal(m.positions[0],steel.positions[0]);
    assert.equal(m.positions[2],0);
    // Focus follows exactly 19% of the selected wheel offset at zoom 1.
    assert.deepEqual(m.cameraEye.slice(0,2),steel.cameraEye.slice(0,2));
    near(m.cameraEye[2]-steel.cameraEye[2],.19*(m.positions[1]-steel.positions[1]));
  }
});

test('identical input logs reproduce component states across both optimizer settings',()=>{
  function trace(code) {
    const {api,step,pointer,host}=machine(code), samples=[];
    for(let i=0;i<240;i++) {
      if (i===17)pointer(1,api.read().coverPoint);
      if (i===18)pointer(0,[-.67,-.18]);
      if (i===52)pointer(2,[-.67,-.18]);
      if (i===83)api.write({isolate:2,travel:.9,finish:2,zoom:1.18});
      if (i===180)api.write({isolate:0,travel:0,zoom:1});
      if (i%5===0)host.view();
      samples.push(step());
    }
    return samples;
  }
  assert.deepEqual(trace(c),trace(compile(scene,{opt:false})));
});

test('the camera spring settles independently after the parts stop, then remains bit-stable',()=>{
  const {api,step}=machine();
  api.write({explode:.995,rpm:0});
  let early=false,stable=null;
  for(let i=0;i<400;i++){
    const r=step();
    if(!r.cameraSettled && r.velocities.every(v=>v===0)) early=true;
    if(r.cameraSettled && r.velocities.every(v=>v===0)) {stable=r;break;}
  }
  assert.ok(early && stable);
  assert.deepEqual(step(120).cameraEye,stable.cameraEye);
});
