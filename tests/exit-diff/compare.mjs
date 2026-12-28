import assert from 'node:assert/strict';
import {deflateRawSync,inflateRawSync} from 'node:zlib';
import {digest} from '../scatter-beam.mjs';

// Per changed location: linear index, before/after HDR codes and RGBA bytes.
// Only differing locations enter the evidence. The order is strictly raster.
const stride=28;
export function compare(a,b,w,h){
  assert.equal(a.length,12*w*h);assert.equal(b.length,a.length);
  const n=w*h,x=new Uint32Array(a.buffer,a.byteOffset,3*n),y=new Uint32Array(b.buffer,b.byteOffset,3*n);
  const changed=i=>x[i*2]!==y[i*2]||x[i*2+1]!==y[i*2+1]||x[2*n+i]!==y[2*n+i];
  let count=0;
  for(let i=0;i<n;i++)if(changed(i))count++;
  const buffer=Buffer.allocUnsafe(count*stride);
  for(let i=0,j=0;i<n;i++){
    if(!changed(i))continue;
    buffer.writeUInt32LE(i,j);
    buffer.writeUInt32LE(x[2*i],j+4);buffer.writeUInt32LE(x[2*i+1],j+8);
    buffer.writeUInt32LE(y[2*i],j+12);buffer.writeUInt32LE(y[2*i+1],j+16);
    buffer.writeUInt32LE(x[2*n+i],j+20);buffer.writeUInt32LE(y[2*n+i],j+24);
    j+=stride;
  }
  const compressed=deflateRawSync(buffer);
  console.log({changed:count,compressed:compressed.length});
  return {count,hash:digest(buffer),raw:compressed.toString('base64')};
}
export function decode({count,hash,raw},n){
  assert.ok(Number.isSafeInteger(count)&&count>=0&&count<=n);
  const words=inflateRawSync(Buffer.from(raw,'base64'),{maxOutputLength:Math.max(1,count*stride)});
  assert.equal(words.length,count*stride);assert.equal(digest(words),hash);
  return words;
}
