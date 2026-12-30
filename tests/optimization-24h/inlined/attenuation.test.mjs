import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import {compile,defaultRead} from '../../../src/compile.mjs';
import {validate} from '../../../verify/index.mjs';
import {world} from '../loop-math/witness.mjs';

const entry=fileURLToPath(new URL('attenuation.wl',import.meta.url));
const original=readFileSync(entry,'utf8');
function pair(text){
  const readFile=p=>p===entry?text:defaultRead(p);
  const [a,b]=[false,true].map(loopMath=>compile(entry,{readFile,loopMath,verify:validate,portable:true}));
  assert.ok(a.proof.ok&&b.proof.ok);
  assert.equal(a.wgsl,b.wgsl);
  assert.deepEqual(a.meta.layout,b.meta.layout);
  return [a,b];
}
test('one-use scalar helper with continuously changing optical depth and two early exits',()=>{
  const [a,b]=pair(original);
  const [site]=b.report.ir.loopMath;
  assert.deepEqual([site.trips,site.guards,site.inlined],[257,2,true]);
  const all=[world(a,false),world(b,false),world(a,true),world(b,true)];
  const eq=()=>{
    const bytes=Buffer.from(all[0].X.memory.buffer,0,a.ir.memBytes);
    for(const w of all)assert.ok(bytes.equals(Buffer.from(w.X.memory.buffer,0,b.ir.memBytes)));
  };
  for(let i=0;i<100;i++){
    const travel=Math.fround(i%7===0?0:0.11+0.017*i),density=Math.fround(.05+i%23*.016),clear=i%5===0;
    for(const w of all){
      w.f32[a.meta.state['attenuation.travel'].addr/4]=travel;
      w.f32[a.meta.state['attenuation.density'].addr/4]=density;
      w.i32[a.meta.state['attenuation.bypass'].addr/4]=+clear;
      w.tick();
    }
    eq();
    const values=all[0].state('attenuation.bins'),scale=clear?1:Math.exp(-travel*density);
    for(const [j,x] of values.entries())assert.ok(Math.abs(x-(.2+(j*3+i+1)%257/322)*scale)<4e-7);
    const [x,y]=all.slice(2).map(w=>w.read());
    assert.equal(x.total-y.total,clear||!travel?0:site.terms*256);
    assert.equal(x.floor-y.floor,clear||!travel?0:256);
    for(const w of all)w.view(.5,i%2?1920:3840,i%2?1080:2160);
    eq();
    assert.deepEqual(all[2].read(),all[3].read());
    all.forEach(w=>w.drain());
  }
});
test('reject varying inputs, side effects, and iteration-relative control flow',()=>{
  for(const text of [
    original.replace('path,loss,clear)','path,loss,i%5==0)'),
    original.replace('path,loss,clear)','path+f32(i),loss,clear)'),
    original.replace('let gain=','epoch+=1\n  let gain='),
    original.replace('let gain=','let gain=f32(epoch)*'),
    original.replace('let raw=','if i>26{break}\n    let raw='),
  ]){
    assert.notEqual(text,original);
    const [a,b]=pair(text);
    assert.equal(b.report.ir.loopMath,undefined);
    assert.ok(Buffer.from(a.wasm).equals(Buffer.from(b.wasm)));
  }
});
test('an overwritten temporary and a changing loop-carried result keep their exact values',()=>{
  const [a,b]=pair(original.replace('let gain=','var gain=')
    .replace('return value*gain','let v=gain*value\n  gain=value*value\n  return v-gain'));
  assert.equal(b.report.ir.loopMath[0].inlined,true);
  const ws=[a,b].map(c=>world(c,false));
  for(let i=0;i<32;i++){
    for(const w of ws){
      w.f32[a.meta.state['attenuation.travel'].addr/4]=i/13;
      w.i32[a.meta.state['attenuation.bypass'].addr/4]=+(i%3===1);
      w.tick();
    }
    assert.deepEqual(ws[0].state('attenuation.bins'),ws[1].state('attenuation.bins'));
    assert.deepEqual(ws[0].state('attenuation.power'),ws[1].state('attenuation.power'));
  }
});
test('the independent validator rejects changed guards, staged arithmetic and effects',()=>{
  let base,optimized;
  compile(entry,{portable:true,verify(a,b){
    const proof=validate(a,b);
    assert.ok(proof.ok);
    base=a;optimized=b;
    return proof;
  }});
  assert.equal(optimized.stats.loopMath[0].guards,2);
  for(const mutate of [
    q=>q.c={o:'c',t:'i32',v:1},
    q=>q.el.at(-1).el.at(-1).e={o:'c',t:'f32',v:0},
    q=>q.el.at(-1).el.push({o:'trap',site:1}),
    q=>q.el.at(-1).el[0].e={o:'ld',t:'f32',a:{o:'c',t:'i32',v:0},off:0},
  ]){
    const changed=structuredClone(optimized);
    const list=changed.exports.tick.body;
    const guard=list[list.findIndex(s=>s.o==='for')-1];
    assert.equal(guard.o,'if');
    mutate(guard);
    assert.equal(validate(base,changed).ok,false);
  }
});
test('a write after the call changes the optical depth seen on the next iteration',()=>{
  const source=original.replace('let loss=density','var loss=density')
    .replace('bins[i]=value','loss+=0.002\n    bins[i]=value');
  const [a,b]=pair(source);
  // Verify the optimization declines before validation as well. A validator
  // rejection and fallback would otherwise hide an incorrect lifting decision.
  const direct=compile(entry,{portable:true,readFile:p=>p===entry?source:defaultRead(p)});
  for(const c of [b,direct]){
    assert.equal(c.report.ir.loopMath,undefined);
    assert.ok(Buffer.from(a.wasm).equals(Buffer.from(c.wasm)));
  }
  const w=world(direct,false);
  w.tick();
  const bins=w.state('attenuation.bins');
  let loss=Math.fround(.31);
  for(let i=0;i<bins.length;i++){
    const expected=(.2+(i*3+1)%257/322)*Math.exp(-Math.fround(.8)*loss);
    assert.ok(Math.abs(bins[i]-expected)<4e-7);
    loss=Math.fround(loss+Math.fround(.002));
  }
});
