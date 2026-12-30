import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {compile} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {regular,exceptions,run,compare,bracket} from './sweep-cases.mjs';

test('both Wasm paths agree with exact plane events and adjacent f32 enclosures',()=>{
  const implementations=[run(false),run(true)];
  const stats={total:0,hits:0,instant:0,initial:new Set(),between:0};
  for(const {name,input,expected} of regular()){
    const outputs=implementations.map(fn=>fn(input));
    const tag=name+' '+JSON.stringify(input);
    assert.deepEqual(outputs[0],outputs[1],tag);
    compare(outputs[0],expected,tag);
    stats.total++;
    stats.hits+=expected.flags[1];
    stats.instant+=expected.flags[3];
    stats.initial.add(expected.flags[2]);
    const [a,b,c,d]=outputs[0].times;
    if(a!==b||c!==d)stats.between++;
  }
  assert.equal(stats.initial.size,8);
  assert.ok(stats.hits>1000&&stats.instant>10&&stats.between>500);
  console.log(JSON.stringify({...stats,initial:[...stats.initial].sort()}));
});
test('invalid and unresolved inputs cannot claim a miss or a contact',()=>{
  for(const fn of [run(false),run(true)]){
    for(const {name,input,expected} of exceptions())compare(fn(input),expected,name);
  }
});

function example(name){
  const path=fileURLToPath(new URL('../examples/sweep/'+name+'.wl',import.meta.url));
  const c=compile(path,{verify:validate,portable:true});
  assert.deepEqual(c.diags.json(),[]);
  assert.equal(c.proof.ok,true);
  const world=instantiate(c);
  world.init();
  return {world,api:ports(world).api};
}
test('moving gate uses the same geometry for two author responses',()=>{
  const {world,api}=example('main');
  const advance=n=>{for(let k=0;k<n;k++)world.tick();return api.read();};
  const stopped=advance(150);
  assert.equal(stopped.status,0);
  assert.equal(stopped.crossing,true);
  assert.deepEqual(stopped.axes,[1,0,0]);
  bracket(stopped.beginAt,[2n,5n],'gate entry');
  bracket(stopped.endAt,[321n,640n],'gate exit');
  assert.equal(stopped.fraction,stopped.beginAt[0]);
  world.key('Space',1);
  world.key('Space',0);
  const passed=advance(150);
  assert.deepEqual(passed.beginAt,stopped.beginAt);
  assert.deepEqual(passed.endAt,stopped.endAt);
  assert.ok(passed.fraction>passed.endAt[1]);
  world.view(0,1920,1080);
  assert.ok(world.drain().hud.some(x=>x.text?.includes('穿过')));
  api.write({gateLift:2});
  assert.equal(advance(1).crossing,false);
  api.write({gateLift:0,travel:2**-100});
  const pending=advance(1);
  assert.equal(pending.status,13);
  assert.equal(pending.fraction,0);
});
test('annotation cards anticipate the conflict and follow author control',()=>{
  const {world,api}=example('labels');
  const overlap=(w,h)=>{
    world.view(0,w,h);
    const [a,b]=world.drain().hud.filter(q=>q.rect).slice(1).map(q=>q.rect);
    return [0,1].every(i=>a[i]<b[i]+b[i+2]&&b[i]<a[i]+a[i+2]);
  };
  world.pointer(1,0,0,0,0,0);
  world.tick();
  const result=api.read();
  assert.equal(result.status,0);
  assert.equal(result.conflict,true);
  bracket(result.entry,[31n,80n],'label entry');
  bracket(result.departure,[49n,80n],'label departure');
  assert.equal(result.lift,-72);
  for(const offset of [0,-52,-4,30,52,53]){
    api.write({offset});
    for(let i=0;i<=128;i++){
      world.pointer(0,i/64-1,0,0,0,0);
      world.tick();
      assert.equal(api.read().conflict,Math.abs(offset)<=52);
      for(const [w,h] of [[1920,1080],[640,720]])assert.equal(overlap(w,h),false);
    }
  }
  api.write({offset:0,reroute:false});
  world.pointer(0,0,0,0,0,0);
  world.tick();
  assert.equal(api.read().conflict,true);
  assert.equal(overlap(1920,1080),true);
  world.pointer(2,0,0,0,0,0);
  for(let i=0;i<90;i++)world.tick();
  assert.equal(overlap(1920,1080),false);
});
