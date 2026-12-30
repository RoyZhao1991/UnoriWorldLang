import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {meshPlane,unplane} from '../runtime/mesh.js';
import {runtimeSection} from '../src/web.mjs';

// Encode directly from the retained rows, independent of the tile reader.
// Padding deliberately starts the wire and mask views on unaligned bytes.
function encode(data,stride,mask){
  const count=mask.reduce((n,x)=>n+Number(!x),0);
  const payload=new Uint8Array(count*stride+11).subarray(3,-8);
  const previous=new Uint8Array(stride);
  let target=0;
  for(let row=0;row<mask.length;row++)if(!mask[row]){
    for(let j=0;j<stride;j++){
      const x=data[row*stride+j];
      payload[j*count+target]=x-previous[j];
      previous[j]=x;
    }
    target++;
  }
  return payload;
}
function check(count,maskAt,stride){
  const mask=new Uint8Array(count+5).subarray(1,-4);
  const source=new Uint8Array(count*stride);
  const words=new DataView(source.buffer);
  let x=113;
  for(let i=0;i<count;i++){
    mask[i]=maskAt(i);
    if(mask[i])continue;
    for(let col=0;col<stride;col+=4){
      x=(Math.imul(x,1664525)+1013904223)>>>0;
      const value=[0x80000000,0x7fc00123,0xffffffff,0x00000001][i%17]??x;
      words.setUint32(i*stride+col,value,true);
    }
  }
  const wire=encode(source,stride,mask);
  const copy=wire.slice(),flags=mask.slice();
  assert.deepEqual(new Uint8Array(meshPlane(wire,stride,mask,count)),source);
  assert.deepEqual(new Uint8Array(meshPlane(wire.buffer.slice(3,-8),stride,mask.buffer.slice(1,-4),count)),source);
  assert.deepEqual(wire,copy);
  assert.deepEqual(mask,flags);
}

for(const stride of [4,32]){
  test('sparse mesh wire preserves all bit patterns, stride '+stride,()=>{
    for(const n of [0,1,2,255,1023,1024,1025,2047,2048,2049,5009,65537]){
      for(const pattern of [()=>0,()=>1,i=>i%2,i=>Number(i%13>8),
        i=>Number(i>=1023&&i<2048),i=>Number(i!==n-1)])check(n,pattern,stride);
    }
  });
  test('reject inconsistent sparse mesh lengths, stride '+stride,()=>{
    const one=new Uint8Array(stride),missing=new Uint8Array([1]);
    assert.throws(()=>meshPlane(one,stride,missing,1),/invalid packed mesh/);
    assert.throws(()=>meshPlane(one,stride,new Uint8Array(2),2),/invalid packed mesh/);
    assert.throws(()=>meshPlane(one.subarray(1),stride,new Uint8Array(1),1),/invalid packed mesh/);
    assert.throws(()=>meshPlane(one,stride,new Uint8Array(1),2),/invalid packed mesh/);
    assert.throws(()=>meshPlane(one,2,new Uint8Array(1),1),/invalid packed mesh/);
  });
}

test('the dense player has no sparse decoder and fails closed on a sparse section',async()=>{
  const code=runtimeSection(readFileSync(new URL('../runtime/mesh.js',import.meta.url),'utf8'),'coldplane',false);
  assert.doesNotMatch(code,/coldPlane|setUint32/);
  const plain=await import('data:text/javascript,'+encodeURIComponent(code));
  for(const stride of [2,4,32,40]){
    const raw=Uint8Array.from({length:stride*3075},(_,i)=>i*67+(i>>>4));
    const wire=encode(raw,stride,new Uint8Array(3075));
    assert.deepEqual(unplane(wire,stride),raw);
    for(const unpack of [meshPlane,plain.meshPlane])assert.deepEqual(new Uint8Array(unpack(wire,stride,null)),raw);
    assert.throws(()=>plain.meshPlane(wire,stride,new Uint8Array(3075),3075),/invalid packed mesh/);
  }
});
