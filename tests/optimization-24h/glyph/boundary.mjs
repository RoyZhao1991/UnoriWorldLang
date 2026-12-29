// A caller bypassing the normal 16,384-pixel source guard can present
// long thin grids that still fit within 6 MiB. Retain this counterexample.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {root,hash,save} from './tools.mjs';
const {inkProfile:base}=await import(pathToFileURL(join(root,'base/runtime/ink-profile.js')));
async function moduleAt(dir){
  const {inkEnvelopeKernel}=await import(pathToFileURL(join(dir,'next/src/ink-wasm.mjs')));
  const js=readFileSync(join(dir,'next/runtime/ink-profile.js'),'utf8').replace(/^export /gm,'');
  return Function('inkProgram',js+';return inkProfile;')(Buffer.from(inkEnvelopeKernel()).toString('base64'));
}
const before=await moduleAt(process.env.WL_GLYPH_RAW),after=await moduleAt(root),rows=[];
for(const n of [16384,16385,50000])for(const [w,h] of [[n,1],[1,n]]){
  const mask=new Uint8ClampedArray(4*w*h);mask[3]=255;
  const points=Float32Array.of(0,0,1,0,1,1,1,0,.5,.5,1,0);
  function run(fn){
    const grid=new Float32Array(65*65);
    const profile=fn(mask,w,h,points,grid);
    return new Float32Array([...grid,...profile]);
  }
  const ref=run(base),a=run(before),b=run(after);
  function compare(values){
    const src=new Uint32Array(ref.buffer),dst=new Uint32Array(values.buffer);
    return {different:src.reduce((sum,val,k)=>sum+(dst[k]!==val),0),
      nonfinite:values.reduce((sum,v)=>sum+!Number.isFinite(v),0),hash:hash(values)};
  }
  const result={w,h,reference:compare(ref),original:compare(a),guarded:compare(b)};
  assert.equal(result.reference.nonfinite,0);
  assert.deepEqual(result.reference,result.guarded);
  assert.equal(result.original.different>0,n===50000);
  rows.push(result);
  console.log(w,h,result.original.different,result.original.nonfinite,result.guarded.different);
}
if(process.argv[2])save(process.argv[2],rows);
