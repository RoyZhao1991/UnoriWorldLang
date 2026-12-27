import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {ROOT,rng} from './util.mjs';
import {instantiate} from '../wl.mjs';
import {compile} from '../src/compile.mjs';
import {ports} from '../runtime/ports.js';
import {validate} from '../verify/index.mjs';

const versions=['attempt1','stdlib'];
const programs=versions.map(name=>compile(join(ROOT,'trials/telemetry/'+name+'.wl'),{verify:validate,portable:true}));
const zero=[0,0,0],defaults={sample:zero,accept:true,clear:false,target:zero};
const empty={count:0,mean:zero,nearest:zero,age:-1,distance2:-1};
const corners=Array.from({length:8},(_,i)=>[1,2,4].map(k=>i&k?2:-2));

// Oldest-first FIFO, chronological tie replacement and double arithmetic.
// No ring indices, loop order or history storage from the program is used.
function reference(queue,{sample,accept,clear,target}){
  if(clear)queue.length=0;
  else if(accept){
    queue.push(sample.map(Math.fround));
    if(queue.length>32)queue.shift();
  }
  if(!queue.length)return empty;
  const mean=zero.map((_,k)=>queue.reduce((s,p)=>s+p[k],0)/queue.length);
  const distances=queue.map(p=>p.reduce((s,x,i)=>s+(x-Math.fround(target[i]))**2,0));
  const distance2=Math.min(...distances),index=distances.lastIndexOf(distance2);
  return {count:queue.length,mean,nearest:queue[index],age:queue.length-1-index,distance2};
}
const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-6*Math.max(1,Math.abs(y)),x+' vs '+y);
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const cross=([x,y,z],[u,v,w])=>[y*w-z*v,z*u-x*w,x*v-y*u];
const unit=v=>v.map(x=>x/Math.hypot(...v));
const sub=(a,b)=>a.map((x,i)=>x-b[i]);

// Check the six frustum half-spaces against all eight corners expanded
// by the largest bead radius. The convex hull covers every allowed point.
function coverage(camera,radius){
  const eye=camera.slice(0,3),forward=unit(sub(camera.slice(3,6),eye));
  const right=unit(cross(forward,camera.slice(6,9))),up=cross(right,forward);
  const slope=Math.tan(camera[9]/2);
  for(const point of corners){
    const delta=sub(point,eye),z=dot(delta,forward);
    assert.ok(z-radius>camera[10]&&z+radius<camera[11]);
    for(const [axis,k] of [[up,slope],[right,slope*16/9]])
      assert.ok(Math.abs(dot(axis,delta))+radius*Math.hypot(1,k)<z*k,'clipped corner '+point);
  }
}
function simulation(compiled){
  assert.ok(compiled.proof.ok);
  const p=instantiate(compiled);p.init();
  const io=ports(p),api=io.api,layout=compiled.meta.layout;
  const queue=[];
  const index=k=>layout[k].addr>>2;
  assert.deepEqual(io.inputs(),defaults);
  assert.deepEqual(api.read(),empty);
  const schema={sample:'vec3',accept:'bool',clear:'bool',target:'vec3',
    count:'i32',mean:'vec3',nearest:'vec3',age:'i32',distance2:'f32'};
  for(const [name,type] of Object.entries(schema)){
    assert.deepEqual(api.schema[name],{mode:Object.hasOwn(defaults,name)?'input':'output',type});
  }
  let accepted=0,frames=0,ticks=0;
  function frame(expected,alpha){
    p.view(alpha,1280,720);p.drain();frames++;
    assert.equal(p.i32[index('n_dyn')],queue.length);
    assert.equal(p.i32[index('stats')],queue.length);
    assert.ok(!queue.length||p.i32[index('stats')+1]>0);
    const visible=p.i32.subarray(index('visible'),index('visible')+queue.length);
    assert.deepEqual([...visible].sort((a,b)=>a-b),queue.map((_,i)=>i));
    const remaining=queue.slice();
    let selected=0,maxRadius=0;
    for(let i=0;i<queue.length;i++){
      // Runtime Inst order is position, batch, quaternion, scale, pad, tint.
      const k=index('insts')+16*i;
      const xyz=p.f32.subarray(k,k+3);
      const j=remaining.findIndex(pos=>pos.every((x,axis)=>x===xyz[axis]));
      assert.ok(j>=0,'extraneous or misplaced draw '+xyz);
      remaining.splice(j,1);
      const scale=p.f32.subarray(k+8,k+11);
      assert.ok(scale.every(x=>x>0&&Number.isFinite(x)));
      maxRadius=Math.max(maxRadius,...scale);
      const [r,g,b,a]=p.f32.subarray(k+12,k+16);
      assert.ok(a>0);
      if(r>b){
        selected++;
        assert.deepEqual([...xyz],expected.nearest);
      }else assert.ok(b>r&&g>r,'expected distinct cool tint on non-selected draw');
    }
    assert.equal(remaining.length,0);
    assert.equal(selected,queue.length?1:0);
    coverage([...p.f32.subarray(index('cam'),index('cam')+12)],maxRadius);
    assert.deepEqual(api.read(),expected,'view changed simulation outputs');
  }
  function tick(values={}){
    const input={...defaults,...values};
    api.write(input);p.tick();ticks++;
    if(input.accept&&!input.clear)accepted++;
    const expected=reference(queue,input),actual=api.read();
    assert.equal(actual.count,expected.count);
    assert.equal(actual.age,expected.age);
    assert.deepEqual(actual.nearest,expected.nearest);
    if(!queue.length)assert.deepEqual(actual,empty);
    else{
      close(actual.distance2,expected.distance2);
      expected.mean.forEach((v,i)=>close(actual.mean[i],v));
    }
    frame(actual,0);
    return actual;
  }
  return {tick,frame,key:(code,down)=>p.key(code,Number(down)),summary:()=>({ticks,accepted,frames})};
}

for(const [id,compiled] of programs.entries()){
  const label='AI E '+versions[id]+' ';
  test(label+'handles reset priority, newest ties, duplicates, retargeting and the whole camera cube',t=>{
    const sim=simulation(compiled);
    const {tick,frame,key}=sim;
    assert.equal(tick().age,0);
    assert.deepEqual(tick({sample:corners[0],clear:true}),empty);
    assert.deepEqual(tick({accept:false,target:corners[7]}),empty);
    for(const point of corners)assert.equal(tick({sample:point}).age,0);
    const oldest=tick({accept:false,target:corners[0]});
    assert.equal(oldest.age,7);frame(oldest,.75);
    assert.equal(tick({accept:false,target:corners[5]}).age,2);
    assert.equal(tick({sample:corners[0],target:corners[0]}).age,0);
    assert.equal(tick({sample:zero,target:corners[0]}).age,1);
    assert.deepEqual(tick({clear:true,accept:false}),empty);
    assert.deepEqual(tick({clear:true,accept:true,sample:[.1,.2,.3]}),empty);
    assert.equal(tick({sample:[.75,.5,1]}).count,1);
    assert.equal(tick({sample:[-.75,-.5,-1]}).age,0);
    key('ArrowRight',true);
    for(let i=0;i<380;i++)tick({accept:false,target:i%2?[1.1,.2,.3]:[-1.9,-1,-.7]});
    key('ArrowRight',false);
    t.diagnostic(JSON.stringify(sim.summary()));
  });

  test(label+'limits the FIFO to 32 accepted samples across wraps and rejections',t=>{
    const sim=simulation(compiled);
    const {tick}=sim;
    for(let i=0;i<32;i++)tick({sample:[i/16,0,0]});
    for(let i=0;i<48;i++)assert.equal(tick({accept:false,sample:corners[7]}).age,31);
    const firstWrap=tick({sample:[2,0,0]});
    assert.equal(firstWrap.age,31);
    assert.deepEqual(firstWrap.nearest,[1/16,0,0]);
    for(let i=0;i<128;i++)tick({sample:[i/64,-2,1],target:[i%2?0:2,-2,1]});
    assert.deepEqual(tick({clear:true,sample:[-2,-2,-2]}),empty);
    assert.equal(tick({sample:[.1,-.7,1.9],target:[-.3,-.8,1.4]}).age,0);
    t.diagnostic(JSON.stringify(sim.summary()));
  });

  test(label+'agrees with an independent FIFO over seeded mixtures of all inputs and draw records',t=>{
    const sim=simulation(compiled);
    const random=rng(0x81acfe);
    // Dyadic values make the distance ties exact in both f32 and the reference.
    const point=()=>zero.map(()=>Math.floor(random()*513-256)/128);
    for(let i=0;i<1024;i++){
      sim.tick({sample:random()<.12?zero:point(),accept:random()<.72,clear:random()<.022,
        target:random()<.1?zero:point()});
    }
    t.diagnostic(JSON.stringify(sim.summary()));
  });
}

test('AI E library version preserves the original tick outputs, instance records, camera and HUD',()=>{
  const scenes=programs.map(c=>{
    const p=instantiate(c);p.init();
    const api=ports(p).api,L=c.meta.layout;
    return (input,turn)=>{
      api.write(input);p.key('ArrowLeft',turn);p.tick();p.view(.3,1280,720);
      const outputs=api.read();
      const insts=L.insts.addr>>2,cam=L.cam.addr>>2;
      return {outputs,hud:p.drain().hud,
        insts:p.f32.slice(insts,insts+16*outputs.count),cam:p.f32.slice(cam,cam+12)};
    };
  });
  const random=rng(0xabcdef);
  const point=()=>zero.map(()=>4*random()-2);
  for(let i=0;i<200;i++){
    const input={sample:point(),target:point(),clear:i%79===0,accept:i%7!==0};
    const [a,b]=scenes.map(fn=>fn(input,Number(i%3===0)));
    assert.deepEqual(b,a,'different result at tick '+i);
  }
});
