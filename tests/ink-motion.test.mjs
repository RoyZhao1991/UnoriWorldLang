import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// The offline page puts both runtime functions into the same module scope.
// Keep the real matcher and its local state, without starting a browser.
const body=['ink-match.js','ink-motion.js'].map(name=>
  readFileSync(new URL('../runtime/'+name,import.meta.url),'utf8').replace(/^export /gm,'')
).join('\n');
const {inkMotion}=await import('data:text/javascript;base64,'+
  Buffer.from(body+'\nexport {inkMotion};').toString('base64'));

function fixture(n,seconds=2){
  // Guard the two neighboring slots in the same memory as the point stream.
  const memory=new Float32Array(4*n+2).fill(-7),points=memory.subarray(1,-1),updates=[];
  const motion=inkMotion(points,seconds,t=>updates.push(t));
  function read(expected,progress){
    assert.deepEqual(points,Float32Array.from(expected));
    assert.equal(motion.info().progress,progress);
    assert.equal(updates.at(-1),progress);
    assert.equal(memory[0],-7);assert.equal(memory.at(-1),-7);
  }
  return {motion,points,updates,read};
}
const ink=(...coords)=>({status:1,points:Float32Array.from(coords)});

test('first sample snaps, continuous channels use smoothstep, and ordinals switch immediately',()=>{
  const {motion,points,read,updates}=fixture(2);
  const a=ink(.125,.25,.5,0, .75,.875,1,1),b=ink(.25,.25,.25,0, .625,.75,1,1);
  motion.retarget(a,6,'甲乙',2);
  read(a.points,1);
  assert.equal(motion.info().transitions,0);
  motion.retarget(b,8,'乙甲',2);
  read([.125,.25,.5,1, .75,.875,1,0],0);
  assert.equal(motion.info().transitions,1);
  // Writes by the sampler after handoff must not change either endpoint.
  a.points.fill(0);b.points.fill(0);
  motion.advance(8.5);
  read([.203125,.328125,.578125,1, .671875,.77734375,.8828125,0],.25);
  const bytes=points.slice(),writes=updates.length;
  for(let i=0;i<5;i++)motion.advance(8.5);
  assert.deepEqual(points,bytes);
  assert.equal(updates.length,writes);
  motion.advance(10);
  read([.625,.75,1,1, .25,.25,.25,0],1);
  const end=updates.length;
  motion.advance(10);motion.advance(9999);
  assert.equal(updates.length,end);
});

test('retarget between draws evaluates the unfinished segment and continues from its visible points',()=>{
  const {motion,read}=fixture(2);
  motion.retarget(ink(0,.25,1,0, 1,.75,.25,1),0,'甲👩🏽‍💻',1);
  motion.retarget(ink(0,.25,.75,0, 1,.75,.5,1),1,'👩🏽‍💻甲',1);
  // At t=2, both points coincide. Only the prior target ordinals tell
  // the glyphs apart. Spaces and the decomposed accent each count once.
  const c=ink(.9375,.75,.25,3, .125,.125,1,0);
  motion.retarget(c,2,'甲 e\u0301👩🏽‍💻',1);
  read([.5,.5,.75,0, .5,.5,.5,3],0);
  assert.equal(motion.info().transitions,2);
  motion.advance(2);
  read([.5,.5,.75,0, .5,.5,.5,3],0);
  motion.advance(3);
  read([.3125,.3125,.875,0, .71875,.625,.375,3],.5);
  motion.advance(4);
  read([.125,.125,1,0, .9375,.75,.25,3],1);
});

test('successive replacements at one instant leave the geometry fixed until time moves',()=>{
  const {motion,read}=fixture(1);
  motion.retarget(ink(0,0,.5,0),0,'1',1);
  motion.retarget(ink(1,1,1,0),1,'2',1);
  motion.advance(2);
  read([.5,.5,.75,0],.5);
  for(const digit of ['3','4','5']){
    motion.retarget(ink(Number(digit)/8,0,.25,0),2,digit,1);
    motion.advance(2);
    read([.5,.5,.75,0],0);
  }
  motion.advance(4);
  read([.625,0,.25,0],1);
});

test('failed samples cancel pending motion and reappearance rebuilds without stale ink',()=>{
  const {motion,read}=fixture(1);
  for(const status of [-1,-2,-3,-4]){
    motion.retarget(ink(.125,.25,.5,0),10,'旧',1);
    motion.retarget(ink(.75,.5,1,0),11,'新',1);
    motion.advance(11.5);
    motion.retarget({status,points:new Float32Array(4)},12,'',1);
    read([0,0,0,0],0);
    motion.advance(99);
    read([0,0,0,0],0);
    motion.retarget(ink(.125,.25,.5,0),10,'旧',1);
    read([.125,.25,.5,0],1);
  }
});

test('reset forgets the target and the previous clock, including on a repeated timestamp',()=>{
  const {motion,points,read}=fixture(2);
  const a=ink(0,0,1,0, 1,1,.5,1),b=ink(.125,0,1,0, .75,1,.5,1);
  motion.retarget(a,20,'甲乙',1);
  motion.retarget(b,21,'乙甲',1);
  motion.advance(22);
  motion.reset();
  points.fill(0); // The view clears its slots when leaving the chapter.
  motion.advance(22);motion.advance(23);
  read(new Float32Array(8),0);
  motion.retarget(b,0,'乙甲',1);
  read(b.points,1);
  motion.retarget(a,1,'甲乙',1);
  motion.advance(3);
  read([1,1,.5,1, 0,0,1,0],1);
  motion.reset();
  motion.retarget(a,3,'甲乙',1);
  read(a.points,1);
});

test('ordinal-only changes do not animate, while coverage-only changes reach the exact endpoint',()=>{
  const {motion,read}=fixture(1,.25);
  motion.retarget(ink(.25,.5,1,0),2,'光',1);
  motion.retarget(ink(.25,.5,1,1),3,' 光',1);
  read([.25,.5,1,1],1);
  assert.equal(motion.info().transitions,0);
  const target=ink(.25,.5,2**-60,1);
  motion.retarget(target,4,' 光',1);
  assert.equal(motion.info().transitions,1);
  motion.advance(4.125);
  read([.25,.5,.5,1],.5);
  motion.advance(4.25);
  read(target.points,1);
  motion.retarget(target,5,' 光',1);
  read(target.points,1);
  assert.equal(motion.info().transitions,1);
});
