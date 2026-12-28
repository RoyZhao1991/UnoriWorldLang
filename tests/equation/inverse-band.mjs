// The device receives the entire unclassified band for every pose.
// Count and radiance evidence are consulted only after reading its output.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {gzipSync,gunzipSync} from 'node:zlib';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {ROOT} from '../util.mjs';
import {digest} from '../scatter-beam.mjs';
import {bandTargets,auditBand} from './band-reference.mjs';
import {ticks,collect} from '../branches/fold-lines.mjs';
import {equationModel} from '../../src/equation-model.mjs';
import {patchMap,packTargets} from '../../src/equation-patches.mjs';
import {dispatchMap} from '../../src/equation-gpu.mjs';

const config={nx:330,ny:73,bins:256},capacity=6;
const example=join(ROOT,'tests/equation/search.wl');
export const directory=join(ROOT,'evidence/equation/inverse');
export function prepare(t){
  const q=bandTargets(t);
  const model=equationModel(example,'law.refract',q.parameters);
  const start=performance.now(),map=patchMap(model,q.domain,config);
  const buildMs=performance.now()-start;
  const plan=map.plan(q.count,capacity),targets=packTargets(q.targets);
  const header={t,count:q.count,capacity,config,domain:q.domain,parameters:JSON.parse(JSON.stringify(q.parameters)),
    plan:digest(JSON.stringify(plan)),atlas:digest(map.atlas),targets:digest(targets),map:map.stats,
    source:digest(readFileSync(join(ROOT,'tests/equation/law.wl')))};
  return {q,header,map,targets,plan,buildMs};
}
// Store every multi-root result and a regular sample elsewhere. Include
// any failed row. The full frame digest is checked on hardware replay.
function sampleIndices(q,failed){
  const ids=new Set(failed.map(f=>f.k));
  for(const {x,y} of collect(q.t).pixels)ids.add((y-q.first)*q.W+x);
  for(let i=0;i<q.count;i+=257)ids.add(i);
  return [...ids].sort((a,b)=>a-b);
}
const stride=4*(capacity+1);
function auditRows(data,setup){
  const {q,header,map}=setup;
  assert.deepEqual(data.header,header);
  const {device,raw,summary}=data;
  assert.ok(!device.isFallbackAdapter&&device.errors.length===0);
  assert.equal(device.stats.dispatches,1);
  assert.equal(device.size,q.count*stride*4);
  assert.equal(device.stats.downloaded,device.size);
  assert.equal(device.stats.uploaded,map.atlas.byteLength+setup.targets.byteLength);
  assert.match(data.digest,/^[0-9a-f]{64}$/);
  assert.ok(data.buildMs>0);
  const indices=sampleIndices(q,summary.failed);
  const saved=gunzipSync(Buffer.from(raw,'base64'),{maxOutputLength:indices.length*stride*4});
  assert.equal(saved.length,indices.length*stride*4);
  const words=new Float32Array(saved.buffer,saved.byteOffset,saved.length/4);
  const position=new Map(indices.map((k,i)=>[k,i]));
  const sampled=auditBand(q.t,k=>{
    const r=map.read(words,position.get(k),capacity);
    return r.overflow?null:r.roots;
  },{indices});
  assert.equal(sampled.verified,indices.length);
  assert.equal(sampled.within1,indices.length);
  assert.deepEqual(sampled.energy,summary.energy);
  assert.deepEqual(sampled.band,summary.band);
  assert.equal(summary.queries,q.count);
  assert.equal(summary.verified,q.count);
  assert.equal(summary.verifiedPaths,summary.expected);
  assert.equal(summary.paths,summary.expected);
  assert.equal(summary.failures,0);
  assert.ok(summary.ok&&sampled.ok);
  return sampled;
}
export async function verify(t,mode,folder=directory){
  const setup=prepare(t),{q,header,map,targets,plan,buildMs}=setup;
  const path=join(folder,'tick-'+t+'.json');
  if(mode==='--measure')assert.ok(!existsSync(path));
  let data;
  if(mode!=='--measure')data=JSON.parse(readFileSync(path));
  if(mode!=='--audit'){
    const {info:device,words}=await dispatchMap(plan,map.atlas,targets);
    if(data)assert.equal(digest(words),data.digest);
    const read=k=>map.read(words,k,capacity);
    const summary=auditBand(t,k=>{const r=read(k);return r.overflow?null:r.roots;});
    const indices=sampleIndices(q,summary.failed),subset=new Float32Array(indices.length*stride);
    for(const [i,k] of indices.entries())subset.set(words.subarray(k*stride,(k+1)*stride),i*stride);
    const raw=gzipSync(subset).toString('base64');
    if(!summary.ok)console.error(JSON.stringify({summary,examples:summary.failed.map(f=>read(f.k))}));
    if(data)assert.deepEqual(summary,data.summary);
    else data={header,utc:new Date().toISOString(),buildMs,device,digest:digest(words),summary,raw};
  }
  const sampled=auditRows(data,setup);
  if(mode==='--measure')writeFileSync(path,JSON.stringify(data)+'\n',{flag:'wx'});
  const {summary:s}=data;
  const row={t,queries:s.queries,paths:s.paths,multi:s.counts[3],saved:sampled.queries,
    maxRelativeBound:s.energy.maxBound,residual:s.maxResidual,setup:data.buildMs};
  console.log(JSON.stringify(row));
  return row;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [mode='--audit',folder=directory,...args]=process.argv.slice(2);
  assert.ok(['--measure','--replay','--audit'].includes(mode));
  if(mode==='--measure')mkdirSync(folder,{recursive:true});
  const rows=[];
  for(const t of args.length?args.map(Number):ticks)rows.push(await verify(t,mode,folder));
  if(!args.length)assert.equal(rows.reduce((s,r)=>s+r.multi,0),11516);
}
