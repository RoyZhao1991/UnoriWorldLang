// Offline round trips. No GPU or source changes.
import test from 'node:test';
import assert from 'node:assert/strict';
import {compare,decode} from './compare.mjs';
import {pixel} from './stats.mjs';

test('unchanged native planes produce an empty sparse record',()=>{
  const a=Buffer.alloc(12*64*36);
  const record=compare(a,Buffer.from(a),64,36);
  assert.equal(record.count,0);
  assert.equal(decode(record,64*36).length,0);
});
test('the union includes first, last, shared, alpha-only and signed-zero changes',()=>{
  const w=64,h=36,n=w*h;
  const a=Buffer.alloc(12*n),b=Buffer.alloc(12*n);
  a.writeUInt16LE(0x8000,0);
  a.writeUInt16LE(0x3c00,8*w);
  b.writeUInt16LE(0x4000,8*w);
  b[8*n+4*w+1]=113;
  b.writeUInt16LE(1,8*(n-2)+4);
  b[12*n-1]=1;
  const record=compare(a,b,w,h);
  assert.equal(record.count,4);
  const data=decode(record,n);
  const aa=Buffer.from(b),bb=Buffer.from(a);
  const ids=[];
  for(let j=0;j<data.length;j+=28){
    const i=data.readUInt32LE(j);
    ids.push(i);
    data.copy(aa,8*i,j+4,j+12);
    data.copy(bb,8*i,j+12,j+20);
    data.copy(aa,8*n+4*i,j+20,j+24);
    data.copy(bb,8*n+4*i,j+24,j+28);
  }
  assert.deepEqual(ids,[0,w,n-2,n-1]);
  assert.deepEqual(aa,a);assert.deepEqual(bb,b);
  assert.ok(Object.is(pixel(w,h,record,0,0).before[0],-0));
  assert.equal(pixel(w,h,record,w-2,h-1).after[2],2**-24);
  assert.deepEqual(pixel(w,h,record,0,1),
    {before:[1,0,0],after:[2,0,0],codesBefore:[0,0,0],codesAfter:[0,113,0]});
  assert.throws(()=>decode({...record,count:3},n));
  assert.throws(()=>decode({...record,hash:''},n));
  assert.throws(()=>decode({...record,raw:''},n));
  assert.throws(()=>compare(a,b.subarray(1),w,h));
});
