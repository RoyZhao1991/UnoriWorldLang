// Only uninstrumented bytes returned by the official WorldLang adapter
// enter auditBand. The other adapters must hash to exactly the same bytes.
// No precomputed table is sent to the browser, even for this preflight.
import assert from 'node:assert/strict';
import {gzipSync,gunzipSync} from 'node:zlib';
import {prepare} from '../equation/inverse-band.mjs';
import {collect} from '../branches/fold-lines.mjs';
import {auditBand} from '../equation/band-reference.mjs';
import {digest} from '../scatter-beam.mjs';
import {reference} from './fixture.mjs';

function indices(q,summary){
  const ids=new Set();
  for(const {x,y} of collect(q.t).pixels)ids.add((y-q.first)*q.W+x);
  for(let k=0;k<q.count;k+=summary.energy.stride)ids.add(k);
  assert.equal(ids.size,summary.energy.requested);
  if(summary.worstResidual)ids.add(summary.worstResidual.k);
  return [...ids].sort((a,b)=>a-b);
}

function validate(summary,expected){
  assert.equal(summary.ok,true);
  for(const key of ['t','queries','expected','verified','paths','verifiedPaths','within1',
    'counts','band','failures','failed','reasons'])assert.deepEqual(summary[key],expected[key]);
  for(const key of ['stride','requested','checked','aboveOnePercent','ambiguous'])
    assert.equal(summary.energy[key],expected.energy[key]);
  assert.ok(summary.energy.maxBound<=.01&&summary.maxResidual<=1e-6);
}

function certify({q,header,map},words,ids,stride){
  const pos=ids&&new Map(ids.map((k,i)=>[k,i]));
  const summary=auditBand(q.t,k=>{
    const r=map.read(words,pos?pos.get(k):k,header.capacity);
    return r.overflow?null:r.roots;
  },{indices:ids,stride});
  if(!summary.ok)throw Error('Browser physics failed '+JSON.stringify(summary.failed));
  return summary;
}

export function physics(row,bytes){
  const {t,output}=row,setup=prepare(t),{q,header}=setup;
  const expected=reference(t).summary,width=(1+header.capacity)*4;
  assert.equal(digest(bytes),output);
  assert.equal(bytes.byteLength,q.count*width*4);
  const words=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);
  const summary=certify(setup,words,undefined,expected.energy.stride);
  validate(summary,expected);
  const ids=indices(q,summary),subset=new Float32Array(ids.length*width);
  for(const [i,k] of ids.entries())subset.set(words.subarray(k*width,(k+1)*width),i*width);
  return {t,output,summary,saved:ids.length,subset:digest(subset),raw:gzipSync(subset).toString('base64')};
}

export function auditPhysics(row,data){
  assert.equal(row.t,data.t);assert.equal(row.output,data.output);
  const {t,summary}=data,setup=prepare(t);
  validate(summary,reference(t).summary);
  const ids=indices(setup.q,summary),size=ids.length*(setup.header.capacity+1)*16;
  assert.equal(data.saved,ids.length);
  const saved=gunzipSync(Buffer.from(data.raw,'base64'),{maxOutputLength:size});
  assert.equal(saved.byteLength,size);assert.equal(digest(saved),data.subset);
  const words=new Float32Array(saved.buffer,saved.byteOffset,size/4);
  const sampled=certify(setup,words,ids,summary.energy.stride);
  assert.equal(sampled.verified,ids.length);
  assert.equal(sampled.verifiedPaths,sampled.expected);
  for(const [n,count] of Object.entries(summary.counts))if(n!=='1')assert.equal(sampled.counts[n],count);
  for(const key of ['energy','maxResidual','worstResidual','band'])assert.deepEqual(sampled[key],summary[key]);
}
