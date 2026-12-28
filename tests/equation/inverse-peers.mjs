// Three rotating poses, including dynamic full table and target uploads.
// The timed window starts after forward chart construction. Sequence checks
// are independent GPU runs. Offline audit recomputes inputs and verifies
// retained physical samples plus all engines' archived full-buffer hashes.
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {prepare,verify,directory} from './inverse-band.mjs';
import {solverPeers} from './solver-peers.mjs';

const [mode='--audit',folder=directory,...rest]=process.argv.slice(2);
assert.ok(['--probe','--measure','--audit'].includes(mode)&&rest.length===0);
const path=join(folder,'peers.json'),ticks=[0,30,111],rounds=12,batch=4;
if(mode==='--measure')assert.ok(!existsSync(path),'Use a fresh output folder');
const read=file=>JSON.parse(readFileSync(file,'utf8'));
const frames=[],plans=[],expected=[],buildMs=[];
let device;
for(const t of ticks){
  const input=join(folder,'tick-'+t+'.json');
  assert.ok(existsSync(input),'Missing verified frame '+input);
  await verify(t,'--audit',folder);
  const record=read(input),{summary:s}=record;
  const {map,targets,plan,header}=prepare(t);
  assert.deepEqual(record.header,header);
  assert.equal(header.count,385920);
  assert.equal(s.ok,true);
  assert.equal(s.verified,header.count);
  assert.equal(s.energy.requested,s.energy.checked);
  assert.equal(s.energy.checked,s.within1);
  assert.ok(s.energy.maxBound<=.01&&s.maxResidual<=1e-6);
  const {vendor,architecture,isFallbackAdapter,agent}=record.device;
  const actual={vendor,architecture,isFallbackAdapter,agent};
  device??=actual;
  assert.deepEqual(device,actual);
  frames.push({atlas:map.atlas,targets});
  plans.push(plan);
  expected.push(record.digest);
  buildMs.push(record.buildMs);
}
assert.equal(new Set(expected).size,ticks.length);
const count=frames[0].targets.length/4;
const length=Math.max(...frames.map(f=>f.atlas.length));
const plan=plans[0];
for(const [i,f] of frames.entries()){
  // The packed offsets are absolute and the kernel never indexes padding.
  // Preserve every original word and bind an equally sized buffer each run.
  const b=plans[i].buffers.find(b=>b.name==='atlas');
  assert.equal(b.count*4,f.atlas.length);
  b.count=length/4;
  if(f.atlas.length<length){
    const padded=new Float32Array(length);
    padded.set(f.atlas);f.atlas=padded;
  }
  assert.deepEqual(plans[i],plan);
}
const bytes=frames[0].atlas.byteLength+frames[0].targets.byteLength;
const metrics=await solverPeers({mode,path,plan,frames,expected,count,rounds,batch});
const checks=mode==='--probe'?metrics:read(path).checks;
for(const check of checks){
  assert.deepEqual(check.device,device);
  for(const frame of check.trace.frames)assert.equal(frame.bytes,bytes);
}
if(mode!=='--probe')for(const v of Object.values(metrics)){
  assert.equal(v.uploadPerFrame,bytes);assert.equal(v.residentBytes,0);
}
console.log(JSON.stringify({ticks,count,uploadPerFrame:bytes,buildMsExcluded:buildMs,metrics}));
