import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {ROOT} from './util.mjs';
import {instantiate} from '../wl.mjs';
import {compile} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';

test('AI trial A first submission handles warmup, negative extrema, wraps, reset and signed drawing',()=>{
  const c=compile(join(ROOT,'trials/window/attempt1.wl'),{verify:validate});
  assert.equal(c.proof.ok,true);
  const p=instantiate(c);
  p.init();
  const key=name=>c.meta.ports.find(k=>k.name===name).key;
  const expected=[],colors=new Map();
  const xs=[-7,-11,-4,-5,-6,-9,-14,3,20,1,0,0,0,0,0,8,-10,1,9,9];
  for(const [i,x] of xs.entries()){
    if(i===16){p.key('KeyR',1);p.key('KeyR',0);expected.length=0;}
    p.f32[c.meta.state[key('sample')].addr>>2]=x;
    p.tick();p.view();
    expected.push(x);if(expected.length>5)expected.shift();
    const mean=Math.fround(expected.reduce((a,b)=>a+b)/expected.length);
    assert.deepEqual(['n','hi','avg'].map(n=>p.state(key(n))),[expected.length,Math.max(...expected),mean]);
    const [shape]=p.drain().hud;
    assert.ok(shape.rect.every(Number.isFinite)&&shape.rect[2]>0);
    colors.set(Math.sign(mean),shape.rect.slice(4,7));
  }
  assert.equal(colors.size,3);assert.notDeepEqual(colors.get(1),colors.get(-1));
});

test('AI trial C first submission samples every cube face, wraps signed indices and computes the mean once',()=>{
  const c=compile(join(ROOT,'trials/surface/attempt1.wl'),{verify:validate});
  assert.ok(c.proof.ok);
  const p=instantiate(c);
  p.init();
  const avg=p.state('attempt1.mean'),pts=[],sums=[0,0,0],faces=new Set();
  function sample(i){
    p.i32[c.meta.state['attempt1.index'].addr>>2]=i;
    p.tick();p.view();p.drain();
    assert.deepEqual(p.state('attempt1.mean'),avg);
    return p.state('attempt1.point');
  }
  for(let i=0;i<256;i++){
    const x=sample(i);pts.push(x);
    assert.ok(Math.abs(Math.max(...x.map(Math.abs))-1)<1e-6);
    x.forEach((v,k)=>{sums[k]=Math.fround(sums[k]+v);if(Math.abs(Math.abs(v)-1)<1e-6)faces.add(k+':'+Math.sign(v));});
  }
  assert.equal(faces.size,6);assert.deepEqual(avg,sums.map(x=>x/256));
  for(const i of [-2147483648,-1001,-257,-1,0,256,313,2147483647])
    assert.deepEqual(sample(i),pts[((i%256)+256)%256]);
});
