import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
const source=readFileSync(join(process.env.WL_GLYPH_DIR,'next/runtime/ink-warm.js'),'utf8').replace(/^export /gm,'');
const inkLookahead=Function(source+';return inkLookahead;')();
const n=31,world=new Float32Array(4*n*n),display=world.slice(),raw=new Float32Array(n*n),points=new Float32Array(40);
let tasks=0,reused=0,finish,worker;
const host={
  requestIdleCallback(){throw Error('unexpected scheduling');},
  cancelIdleCallback(){},Blob,URL:{createObjectURL:()=>'blob:local',revokeObjectURL(){}},
  Worker:class{
    constructor(){worker=this;}
    postMessage(job,list){
      for(const live of [world,display,raw,points])assert.ok(!list.includes(live.buffer));
      const request=structuredClone(job,{transfer:list});
      const {key,side,scratch}=request;
      if(scratch){reused++;assert.equal(scratch.length,side*side*4);}
      const field=scratch??new Float32Array(4*side*side);
      field.fill(++tasks);
      finish=()=>{
        const data=structuredClone({key,out:{status:1},field},{transfer:[field.buffer]});
        assert.equal(field.byteLength,0);
        worker.onmessage({data});
      };
    }
    terminate(){}
  }
};
const ctrl=new AbortController(),f=inkLookahead(ctrl.signal,host);
const submit=(key,side=n,from='A')=>{
  const mask=new Uint8Array(16);
  f.run({key,width:2,height:2,mask,side,before:points.slice(),reverse:{points:points.slice(),key:from}},
    ()=>{},()=>{},()=>{},()=>{},()=>{});
  assert.equal(mask.byteLength,0);
};
for(const v of [world,raw,display,points])f.release(v);
submit('B');finish();
assert.equal(reused,0);
const first=f.take('B','A');
world.set(first.field);display.set(world);
f.release(first.field);
f.release(world);
submit('C',n,'B');
assert.equal(reused,1);
assert.equal(first.field.byteLength,0);
assert.ok(Array.from(world).every(x=>x===1));
assert.deepEqual(world,display);
f.take('D','B');finish();
assert.equal(f.take('C'),undefined);
submit('E',n,'D');finish();
assert.equal(reused,2);
f.take('F','D');
assert.equal(f.take('E'),undefined);
submit('G',n*2);finish();
assert.equal(reused,2);
const last=f.take('G');
assert.equal(last.field.length,(2*n)**2*4);
f.release(last.field);f.release(last.field);f.release(raw);
submit('X',n*2);
assert.equal(reused,3);
ctrl.abort();finish();
assert.equal(f.take('X'),undefined);
assert.deepEqual(world,display);
assert.equal(points.length,40);assert.equal(raw.length,n*n);
assert.ok(Array.from(raw).every(x=>x===0));
console.log({tasks,reused});
