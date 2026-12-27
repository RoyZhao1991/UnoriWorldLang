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

function instanceTable(p){
  const {layout,nStatic}=p.meta;
  const n=nStatic+p.i32[layout.n_dyn.addr>>2];
  const start=layout.insts.addr>>2;
  return Array.from({length:n},(_,i)=>p.i32.slice(start+16*i,start+16*(i+1)));
}

test('02-A1 restoring the assembly preserves every instance transform and material',t=>{
  const p=instantiate(compile(join(ROOT,'examples/mechanism/main.wl')));
  p.init();
  const {api}=ports(p);
  function frame(changes){
    api.write(changes);
    for(let i=0;i<400;i++)p.tick();
    p.view();
    return instanceTable(p);
  }
  const home=frame({rpm:0});
  const open=frame({explode:1,zoom:1.6,azimuth:.4});
  const back=frame({explode:0,zoom:1,azimuth:0});
  assert.deepEqual(back,home);
  assert.equal(open.length,home.length);
  const moving=open.filter((r,i)=>r.some((v,j)=>v!==home[i][j]));
  assert.ok(moving.length>0);
  t.diagnostic('02-A1 '+JSON.stringify({instances:home.length,static:p.meta.nStatic,moving:moving.length}));
});

test('02-A3 only the repeated subcomponent changes batch and tint, retaining each parent transform',t=>{
  const p=instantiate(compile(join(ROOT,'examples/district/main.wl')));
  p.init();
  const {api}=ports(p);
  function frame(screenType){
    api.write({moving:false,screenType});
    p.tick();p.view();
    return instanceTable(p);
  }
  const a=frame(0),b=frame(1);
  assert.equal(a.length,b.length);
  let fins=0;
  for(let i=0;i<a.length;i++){
    const changes=Array.from(a[i].keys()).filter(k=>a[i][k]!==b[i][k]);
    if(!changes.length)continue;
    fins++;
    // xyz, batch, rotation, scale and flags, tint
    assert.deepEqual(changes,[3,12,13,14]);
  }
  assert.equal(fins,api.read().storeys);
  assert.deepEqual(a,frame(0));
  t.diagnostic('02-A3 '+JSON.stringify({instances:a.length,changed:fins}));
});

test('03-A3 day and night keep the same camera, record three shadow cascades, lamps and exposure',t=>{
  const p=instantiate(compile(join(ROOT,'examples/district/main.wl')));
  p.init();
  const {api}=ports(p);
  function frame(path,hour,lamps){
    api.write({moving:false,path,hour,lamps});
    p.tick();p.view(0,640,360);
    const {eye,pointCount,exposure}=api.read();
    const first=p.meta.layout.stats.addr>>2;
    const shadowTriangles=[5,9,13].map(j=>p.i32[first+j]);
    assert.ok(shadowTriangles.some(n=>n>0));
    assert.equal(pointCount,lamps?9:0);
    assert.ok(Math.abs(exposure-(hour?1.26:.98))<1e-5);
    t.diagnostic('03-A3 '+JSON.stringify({path,hour,pointCount,exposure:+exposure.toFixed(2),shadowTriangles}));
    return eye;
  }
  for(const path of [0,3])assert.deepEqual(frame(path,0,false),frame(path,1,true));
});

test('04-A1 live title, camera orbit, finish and speed edits remain operable after a full cycle',async()=>{
  const {headless}=await import('../src/contracts.mjs');
  const c=compile(join(ROOT,'examples/launch/main.wl'));
  const {story,step}=headless(c),{api,send}=story;
  const act=(action,options={})=>assert.equal(send(action,options).status,'applied');
  act('pause');step(10);
  assert.equal(api.state().time,0);
  act('set',{changes:{reverseTitle:true}});
  act('speed',{value:2});act('resume');step(90);
  assert.ok(Math.abs(api.state().time-3)<.001);
  act('speed',{value:.5});step(60);
  assert.ok(Math.abs(api.state().time-3.5)<.001);
  act('speed',{value:1});step(1200);
  assert.equal(api.state().chapter,'lens');
  act('set',{changes:{shell:2}});
  act('pause');step(60);
  assert.ok(Math.abs(api.state().time-23.5)<.001);
  act('resume');step(1380);
  assert.equal(api.state().chapter,'field');
  assert.equal(api.state().values.shell,2);
  act('set',{changes:{shell:0,reverseTitle:false}});
  assert.equal(api.state().values.reverseTitle,false);

  const p=instantiate(c);p.init();
  const ports_=ports(p).api;
  ports_.write({chapter:3,progress:.86});
  p.tick();p.view(0,640,360);
  const offset=p.meta.layout.frame.addr>>2;
  const eye=()=>p.f32.slice(offset+16,offset+19);
  const before=eye();
  p.pointer(1,.2,.1,0,0,0);
  p.pointer(0,.6,.25,.4,.15,0);
  p.pointer(2,.6,.25,0,0,0);
  p.tick();p.view(0,640,360);
  assert.notDeepEqual(eye(),before);
  const orbit=eye(),metal=instanceTable(p);
  ports_.write({shell:2});p.tick();p.view(0,640,360);
  assert.deepEqual(eye(),orbit);
  assert.notDeepEqual(instanceTable(p),metal);
});

test('04-A1 chart values set both height and instance counts with stable return',t=>{
  const p=instantiate(compile(join(ROOT,'examples/launch/main.wl')));
  p.init();
  const {api}=ports(p);
  function frame(nearField,budget=1536,chapter=5,progress=.85){
    api.write({nearField,budget,chapter,progress,midField:100,farField:100});
    p.tick();p.view();
    return instanceTable(p);
  }
  const full=frame(100),half=frame(50),small=frame(1);
  assert.equal(full.length,1536);
  assert.equal(half.length,1280);
  assert.equal(small.length,1030);
  const top=table=>Math.max(...table.filter(row=>new Float32Array(row.buffer)[0]<-.5).map(row=>new Float32Array(row.buffer)[1]));
  assert.ok(top(full)>top(half)&&top(half)>top(small));
  assert.deepEqual(frame(100),full);
  const low=frame(1,128);
  assert.ok(low.length>0&&low.length<128&&Number.isFinite(top(low)));
  assert.deepEqual(frame(1,128,5,1),frame(1,128,6,0));
  assert.equal(frame(1,128,6,.5).length,128);
  t.diagnostic('04-A1 '+JSON.stringify({counts:[full.length,half.length,small.length],low:low.length}));
});
