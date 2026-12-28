import assert from 'node:assert/strict';
import test from 'node:test';
import {tensor} from '../src/equation-transform.mjs';

// Keep the original scatter loop as an independent reference for both passes.
function reference(src,basis){
  const dst=new Float64Array(98);
  for(let j=0;j<7;j++)for(let i=0;i<7;i++){
    const s=2*(j*7+i);
    for(let k=0;k<7;k++){
      const d=2*(k*7+j);
      dst[d]+=src[s]*basis[i][k];
      dst[d+1]+=src[s+1]*basis[i][k];
    }
  }
  return dst;
}

const bytes=a=>new Uint8Array(a.buffer,a.byteOffset,a.byteLength);
function check(input,basis){
  const pass=reference(input,basis),expected=reference(pass,basis);
  const temp=new Float64Array(98).fill(NaN);
  tensor(input,temp,basis);
  assert.deepEqual(bytes(temp),bytes(pass));
  assert.deepEqual(bytes(input),bytes(expected));
}

test('degree-six tensor preserves row order, transposition and both f64 components',()=>{
  let state=123456789;
  const random=()=>((state=(Math.imul(1664525,state)+1013904223)>>>0)/2**31-1);
  for(let t=0;t<256;t++){
    const weights=Array.from({length:7},()=>Array.from({length:7},random));
    const input=Float64Array.from({length:98},()=>random()*2**Math.floor(random()*900));
    check(input,weights);
  }
});

test('tensor preserves signed-zero reductions and cancellation without reassociation',()=>{
  const ones=Array.from({length:7},()=>Array(7).fill(1));
  check(new Float64Array(98).fill(-0),ones);
  const row=[2**54,-1,-(2**54),1,1,-1,Number.MIN_VALUE,-Number.MIN_VALUE,0,-0,0,0,0,0];
  check(Float64Array.from({length:98},(_,j)=>row[j%14]),ones);
});
