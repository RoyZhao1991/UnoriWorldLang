import test from 'node:test';
import assert from 'node:assert/strict';
import {createSpatial} from '../runtime/spatial.js';
import {build,rng} from './util.mjs';
import {validate} from '../verify/index.mjs';
import {instantiate} from '../wl.mjs';

const {World,Index,Tiles,sample,match,morph}=createSpatial();
const near=(x,y,eps=1e-4)=>assert.ok(Math.abs(x-y)<eps,x+' vs '+y);
function checkScript(code,n=0){
  const compiled=build(code,{verify:validate});
  assert.equal(compiled.proof.ok,true);
  const p=instantiate(compiled);p.init();
  for(let i=0;i<n;i++)p.tick();
  return name=>p.state('main.'+name);
}
const view={eye:[0,0,0],look:[0,0,-1],range:40,aspect:1,fov:Math.PI/2,height:600};
const cube={
  positions:[-1,-1,-1, 1,-1,-1, 1,1,-1, -1,1,-1, -1,-1,1, 1,-1,1, 1,1,1, -1,1,1],
  indices:[0,2,1,0,3,2,4,5,6,4,6,7,0,1,5,0,5,4,1,2,6,1,6,5,2,3,7,2,7,6,3,0,4,3,4,7]
};

test('03.01–03.03 rebase across a cell at 240,000 km, nested rotation and micrometre-to-city zoom',()=>{
  const s=checkScript(`use p from "std/planet" with {BLOCK:8.0}
    state distanceMoved:f32=0.0
    state projected:Transform=Transform{}
    state localPoint:vec3=vec3(0.0)
    state metres:f32=0.0
    on start{
      let o=p.Address{x:30000000,local:vec3(3.99,0.0,0.0)}
      distanceMoved=p.offset(p.move(o,vec3(0.02,0.0,0.0)),o).x
      let city=p.Frame{anchor:o}
      let room=p.nested(city,vec3(1.0,0.0,0.0),yaw(90deg),0.5)
      let part=p.nested(room,vec3(0.0,0.0,2.0),NO_ROTATION,0.1)
      projected=p.resolve(city,part)
      localPoint=p.local(room,part.anchor)
      metres=p.units(0.000001,1000000.0,0.5)
    }`);
  near(s('distanceMoved'),.02,1e-6);
  near(s('projected')[0],2);near(s('projected')[7],.05);
  near(s('localPoint')[2],2);near(s('metres'),1);
  const world=new World(16);
  const high=2**40+.125;
  world.shift([high,0,0]);
  assert.deepEqual([...world.pack([high,0,1])],[.125,0,1]);
  const change=world.shift([high+16,0,0]);
  assert.equal(.125+change[0],world.local([high,0,0])[0]);
  assert.equal(world.global(world.local([high,1,2]))[0],high);
});

test('03.04–03.06 + 03.08 preload from velocity, fade LOD on reversal, evict resources and downshift under pressure',async()=>{
  const levels=[{pixels:0,model:'proxy',material:'flat',particles:1,lights:1,cpu:4,gpu:8},
    {pixels:80,model:'mesh',material:'pbr',particles:8,lights:3,cpu:12,gpu:32}];
  const dropped=[],loaded=[];
  const stream=new Tiles({cpu:16,gpu:40,particles:9,lights:4,lead:1,fade:1,
    load:(id,l)=>{loaded.push(id);return l.model},
    drop:(t,id)=>dropped.push([id,t])});
  stream.add({id:1,center:[0,0,-15],radius:1,levels});
  stream.add({id:2,center:[50,0,-15],radius:1,levels});
  const state=stream.update(view,{velocity:[50,0,0]});
  assert.equal(state.pending,2);
  await stream.settle();
  assert.deepEqual(loaded,[1,2]);
  assert.equal(stream.update(view).draw[0].asset,'proxy');
  assert.deepEqual(dropped,[[2,'proxy']]);
  const zoom={...view,height:1600};
  const before=stream.update(zoom,{dt:.25});
  assert.equal(before.draw[0].weight,1);assert.equal(before.pending,1);
  await stream.settle();
  const blended=stream.update(zoom,{dt:.5});
  assert.deepEqual(blended.draw.map(t=>t.weight),[.5,.5]);
  assert.deepEqual(blended.used,{gpu:40,cpu:16,lights:4,particles:9});
  const reversed=stream.update(view,{dt:.25});
  assert.deepEqual(reversed.draw.map(t=>t.weight),[.75,.25]);
  assert.equal(stream.update(zoom,{dt:1}).draw[0].level.material,'pbr');
  stream.add({id:3,center:[1,0,-15],radius:1,levels});
  stream.add({id:4,center:[2,0,-15],radius:1,levels});
  stream.update(zoom);
  await stream.settle();
  const capped=stream.update(zoom);
  assert.deepEqual(capped.draw.map(t=>t.asset),['mesh','proxy']);
  assert.deepEqual(capped.skipped,[4]);
  stream.clear();
  assert.deepEqual(stream.used,{cpu:0,gpu:0,lights:0,particles:0});
  const s=checkScript(`use p from "std/planet"
    state b:p.Budget=p.Budget{model:100.0,material:80.0,particles:70.0,lights:110.0}
    on start{b=p.detail(80.0,b,2.0)}`);
  assert.deepEqual(s('b'),[0,.5,1,0]);
});

test('03.04 + 03.08 asynchronous cancellation holds memory until late data is released, failed requests retry',async()=>{
  let finish,aborted,received;
  const stream=new Tiles({cpu:8,load:(_id,_l,s)=>new Promise(resolve=>{finish=resolve;aborted=s}),drop:v=>received=v});
  stream.add({id:0,center:[0,0,-5],radius:2,levels:[{cpu:8}]});
  stream.update(view);await Promise.resolve();
  stream.update({...view,look:[0,0,1]});
  assert.equal(aborted.aborted,true);
  assert.equal(stream.used.cpu,8);
  finish(99);await stream.settle();
  assert.equal(received,99);assert.equal(stream.used.cpu,0);
  stream.load=()=>{throw Error('broken')};
  stream.update(view);await stream.settle();
  assert.equal(stream.used.cpu,0);
  stream.load=()=>17;
  assert.equal(stream.update(view).errors[0].error.message,'broken');
  await stream.settle();assert.equal(stream.update(view).draw[0].asset,17);
  stream.remove(0);
  assert.equal(stream.used.cpu,0);
});

test('03.07 multiscale indexed bounds agree with brute force after movement and deletion',()=>{
  const idx=new Index(1),random=rng(19);
  const point=()=>[random()*60-30,random()*60-30,random()*60-30];
  for(let i=0;i<12000;i++)idx.set(i,point(),2**(random()*6-4));
  for(let i=0;i<5000;i+=5)idx.set(i,point(),.3);
  for(let i=2;i<6000;i+=7)idx.delete(i);
  const entries=Array.from(idx.items.values());
  const ids=x=>x.map(e=>e.id).sort((a,b)=>a-b);
  for(let j=0;j<8;j++){
    const p=point(),r=.5+j;
    const direct=entries.filter(e=>Math.hypot(...e.center.map((x,k)=>x-p[k]))<=r+e.radius);
    assert.deepEqual(ids(idx.query(p,r)),ids(direct));
  }
  const scene=new Index(2);
  scene.set('left',[-7,0,-5],1);scene.set('edge',[6,0,-5],1);
  scene.set('back',[0,0,5],1);scene.set('far',[0,0,-43],1);
  assert.deepEqual(scene.visible(view).map(e=>e.id),['edge']);
  assert.throws(()=>scene.visible({...view,up:[0,0,-1]}),/direction/);
});

test('04.01 area and solid sampling handle concavity, disconnected components and a cavity',()=>{
  const pts=sample(cube,100003);
  for(let i=0;i<pts.length;i+=3)assert.equal(Math.max(Math.abs(pts[i]),Math.abs(pts[i+1]),Math.abs(pts[i+2])),1);
  const filled=sample(cube,8192,'volume');
  for(let k=0;k<3;k++){
    let meanSquare=0;
    for(let i=k;i<filled.length;i+=3)meanSquare+=filled[i]*filled[i];
    near(meanSquare/8192,1/3,.006);
  }
  const solid={positions:[...cube.positions,...cube.positions.map(v=>.5*v),...cube.positions.map((v,i)=>i%3===0?4+v:v)],
    indices:[...cube.indices,...cube.indices.map(i=>i+8),...cube.indices.map(i=>i+16)]};
  const v=sample(solid,12000,'volume');
  let right=0;
  for(let i=0;i<v.length;i+=3){
    const x=v[i],y=v[i+1],z=v[i+2];
    if(x>1)right++;
    assert.ok(Math.abs(y)<=1&&Math.abs(z)<=1&&Math.min(Math.abs(x),Math.abs(x-4))<=1);
    assert.ok(Math.max(Math.abs(x),Math.abs(y),Math.abs(z))>=.5);
  }
  near(right/12000,8/15,.006);
  assert.throws(()=>sample({...cube,indices:cube.indices.slice(3)},1,'volume'),/watertight/);
  assert.throws(()=>sample({...cube,indices:[1,2,8]},2),/index/);
});

test('04.02–04.06 continuous indexed model, wire, contour, cloud transitions, local mask and assembly',()=>{
  const edge=sample(cube,400,'wire'),outline=sample(cube,480,'outline',{view:[0,0,1]});
  for(let j=0;j<outline.length;j+=3){
    assert.equal(outline[j+2],1);
    assert.equal(Math.max(Math.abs(outline[j]),Math.abs(outline[j+1])),1);
  }
  assert.ok(edge.some((v,i)=>i%3===2&&v<0));
  const tetra={positions:[0,0,0,1,0,0,0,1,0,0,0,1],indices:[0,1,2,1,2,3,0,2,3,0,3,1]};
  const a=sample(cube,70001),b=sample(tetra,99007);
  const pairs=match(a,b);
  assert.ok(pairs.multiplicityA.every(n=>n>=1&&n<=2));
  assert.ok(pairs.multiplicityB.every(n=>n===1));
  assert.deepEqual(match(a,b),pairs);
  const motion=morph(a,b,{pairs});
  const first=motion.evaluate(0).positions.slice();
  near(motion.evaluate(0).weights.reduce((u,v)=>u+v,0),70001);
  const mid=motion.evaluate(.5).positions.slice();
  assert.deepEqual(motion.evaluate(1).positions,b);
  assert.deepEqual(motion.evaluate(.5).positions,mid);
  assert.deepEqual(motion.evaluate(0).positions,first);
  near(mid[2],(first[2]+b[2])*.5);
  const partial=morph([1,2,3,4,5,6],[2,3,4,5,6,7],{mask:[0,1],delay:[0,.5],
    rgbaA:[1,0,0,1,1,0,0,1],rgbaB:[0,1,0,1,0,1,0,1],bend:[0,0,0,0,1,0]});
  assert.deepEqual([...partial.evaluate(.5).positions],[1,2,3,4,5,6]);
  assert.deepEqual([...partial.evaluate(.75).colors],[1,0,0,1,.5,.5,0,1]);
  assert.deepEqual([...partial.evaluate(.75).positions],[1,2,3,4.5,6.5,6.5]);
  const s=checkScript(`use m from "std/change"
    state parts:m.Layers=m.Layers{model:1.0,points:0.0,wire:0.0}
    state point:vec3=vec3(0.0)
    on start{
      let t=m.local(0.625,0.25,1.0)
      parts=m.layers(t,0.3)
      point=m.piece(vec3(1.0,0.0,0.0),vec3(0.0),vec3(0.0,2.0,0.0),yaw(90deg),t)
    }`);
  s('parts').forEach((v,i)=>near(v,[.5,.35,.15][i]));
  near(s('point')[0],Math.SQRT1_2);near(s('point')[1],1);
});

test('04.07 quintic velocity, acceleration and linear optical continuity, reverse signs',()=>{
  const s=checkScript(`use m from "std/change"
    const A:m.Jet=m.Jet{pos:vec3(0.0),velocity:vec3(1.0),accel:vec3(2.0)}
    const B:m.Jet=m.Jet{pos:vec3(9.0),velocity:vec3(-1.0),accel:vec3(1.0)}
    state x:m.Jet=A
    state y:m.Jet=B
    state j:m.Jet=A
    state rev:m.Jet=A
    state coating:m.Finish=m.Finish{rgba:vec4(0.0)}
    on start{
      x=m.track(A,B,0.999,2.0)
      y=m.track(A,B,1.001,2.0)
      j=m.track(A,B,1.0,2.0)
      rev=m.reverse(m.track(m.reverse(B),m.reverse(A),1.0,2.0))
      coating=m.finish(coating,m.Finish{rgba:vec4(1.0),glow:vec3(2.0)},0.5)
    }`);
  near((s('y')[0]-s('x')[0])/.002,s('j')[3],.001);
  near((s('y')[3]-s('x')[3])/.002,s('j')[6],.002);
  assert.deepEqual(s('rev'),s('j'));
  near(s('coating')[0],.5);near(s('coating')[6],1);
});

test('06.01–06.04 arc length on a curved rail, prediction, damping and imposed screen coverage',()=>{
  const p=checkScript(`use r from "std/rigcam"
    use m from "std/motion"
    state pose:Camera=Camera{eye:vec3(0.0),look:vec3(0.0)}
    state position:m.Point=m.Point{pos:vec3(0.0)}
    state anchor:m.Point=m.Point{pos:vec3(1.0),velocity:vec3(2.0)}
    state first:f32=0.0
    state last:f32=0.0
    state arcLength:f32=0.0
    on start{
      let a=vec3(-4.0,1.0,0.0)
      let b=vec3(1.0,2.0,3.0)
      let c=vec3(3.0,4.0,0.0)
      let d=vec3(4.0,2.0,1.0)
      arcLength=r.distanceAlong(a,b,c,d)
      first=distance(b,r.path(a,b,c,d,0.1))
      last=distance(c,r.path(a,b,c,d,0.9))
      pose=r.frame(vec3(0.0),NO_ROTATION,90deg,2.0,vec2(0.25,0.7),2.0,0.5)
      anchor=r.predict(anchor,vec3(4.0),0.5)
    }
    on tick(dt){
      position=r.follow(position,m.Point{pos:anchor.pos},vec3(1.0),8.0,dt)
    }`,180);
  near(p('first'),p('arcLength')*.1,.015);
  near(p('last'),p('arcLength')*.1,.015);
  near(p('anchor')[0],2.5);near(p('anchor')[3],4);
  near(p('position')[0],3.5);
  const [x,y,z]=p('pose');
  near(.5-x/(4*z),.25);near(.5+y/(2*z),.7);near(2/(2*z),.5);
});

test('06.05 swept sphere blocks tunneling and retracts boom, nearest occluder across index levels',()=>{
  const s=checkScript(`use r from "std/rigcam"
    state swept:vec3=vec3(0.0)
    state short:vec3=vec3(0.0)
    state bypass:vec3=vec3(0.0)
    on start{
      let bounds=r.Ball{center:vec3(0.0),radius:1.0}
      let origin=vec3(0.0,0.0,15.0)
      let other=vec3(0.0,0.0,-30.0)
      swept=r.sweep(origin,other,bounds,0.5)
      short=r.avoid(vec3(3.0,0.0,4.0),other,origin,bounds,0.5)
      bypass=r.sweep(vec3(2.0,0.0,15.0),vec3(2.0,0.0,-30.0),bounds,0.5)
    }`);
  near(s('swept')[2],1.5,.001);near(s('short')[2],1.5,.001);near(s('bypass')[2],-30);
  const idx=new Index(2);
  idx.set(1,[0,0,-10],2);
  idx.set(2,[0,0,-5],1);
  idx.set(3,[2,0,-1],.1);
  const hit=idx.cast([0,0,0],[0,0,-50],.5);
  assert.equal(hit.item.id,2);near(hit.distance,3.5);
  near(idx.cast([0,0,0],[0,0,-50],.5,e=>e.id!==2).distance,7.5);
  const eye=[0,4,-8],target=[0,0,0];
  const solution=idx.avoid(eye,[0,0,-8],target,{radius:.1});
  assert.equal(solution.resolved,true);
  assert.equal(idx.cast(target,solution.eye,.1),null);
  assert.equal(idx.cast(eye,solution.eye,.1),null);
  assert.ok(Math.hypot(...solution.eye)>7);
  idx.set(7,target,2);
  assert.equal(idx.avoid(eye,[0,0,-8],target).resolved,false);
});

test('06.06–06.08 axial focus, focal length, portrait group coverage and pole crossing during roll',()=>{
  const s=checkScript(`use r from "std/rigcam"
    state lens:r.Lens=r.Lens{focus:2.0,focal:35.0}
    state angle:f32=0.0
    state rotation:quat=NO_ROTATION
    state facing:vec3=vec3(0.0)
    state roll:vec3=vec3(0.0)
    state cam:Camera=Camera{eye:vec3(1.0),look:vec3(0.0)}
    state goal:r.Pin=r.Pin{center:vec3(2.0)}
    on start{
      let targets=r.enclose(r.Ball{center:vec3(-2.0,0.0,0.0),radius:1.0},
        r.Ball{center:vec3(2.0,0.0,0.0),radius:1.0})
      cam=r.group(targets,NO_ROTATION,90deg,0.5,0.75)
      goal=r.combine(goal,r.Pin{center:vec3(6.0),weight:3.0})
      rotation=r.transport(rotation,vec3(0.0,0.0000001,0.0),90deg)
      roll=rotation*vec3(0.0,1.0,0.0)
      rotation=r.transport(rotation,vec3(0.0,-100000.0,1.0),0.0)
      facing=rotation*vec3(0.0,0.0,-1.0)
    }
    on tick(dt){
      lens=r.focus(lens,vec3(0.0),vec3(0.0,0.0,-1.0),vec3(3.0,0.0,-9.0),50.0,6.0,dt)
      angle=r.vfov(lens,24.0)
    }`,240);
  near(s('lens')[0],9);near(s('lens')[1],50);
  near(s('angle'),2*Math.atan(24/100));
  near(s('goal')[0],5);
  near(3/Math.sqrt(s('cam')[2]**2-9)/.5,.75);
  near(Math.abs(s('roll')[0]),1);
  near(s('facing')[1],-1);
  near(Math.hypot(...s('rotation')),1);
});

test('04.04 unequal triangle topology compiles as one wlrig and retains both endpoint surfaces',async()=>{
  const {morphRig}=await import('../src/reform.mjs');
  const tri={positions:[0,0,2,1,0,2,0,1,2],indices:[0,1,2],uv:[0,0,1,0,0,1],notices:['one']};
  const rig=morphRig(tri,cube,{triangles:47});
  assert.deepEqual(rig.notices,['one']);
  const end=rig.positions.slice();
  for(const [i,x,y,z] of rig.targets[0].deltas){
    end[i*3]+=x;end[i*3+1]+=y;end[i*3+2]+=z;
    assert.ok(rig.pad>=Math.hypot(x,y,z));
  }
  const area=p=>{
    let a=0;
    for(let i=0;i<p.length;i+=9){
      const [x,y,z]=p.slice(i,i+3);
      const u=p[i+3]-x,v=p[i+4]-y,w=p[i+5]-z;
      const l=p[i+6]-x,m=p[i+7]-y,n=p[i+8]-z;
      a+=Math.hypot(v*n-w*m,w*l-u*n,u*m-v*l)/2;
    }
    return a;
  };
  near(area(rig.positions),.5);near(area(end),24);
  assert.ok(rig.targets[1].deltas.length>0);
  assert.throws(()=>morphRig(cube,tri,{triangles:5}),/triangle/);
  const code=`use morph from "std/change"
    state axes:[vec3;1]=[vec3(0.0);1]
    state weights:[f32;2]=[0.0;2]
    mesh Shape from "transition.wlrig" pose axes morph weights
    on tick(_dt){let xy=morph.rig(0.5);weights[0]=xy.x;weights[1]=xy.y}`;
  const c=build(code,{verify:validate},{'transition.wlrig':JSON.stringify(rig)});
  assert.equal(c.proof.ok,true);
  assert.equal(c.meta.rigs[0].targets.length,2);
  const p=instantiate(c);p.init();p.tick();
  assert.deepEqual(p.state('main.weights'),[.5,1]);
});
