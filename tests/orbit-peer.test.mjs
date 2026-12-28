import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {validate,quality,folder} from './orbit-peer/quality.mjs';
import {timings,analyze} from './orbit-peer/timings.mjs';

for(const w of [1920,3840])test('Orbital '+w+' gates engine timings on original HDR, display and input states',async()=>{
  const gate=quality(w),full=quality(w,join(folder,'initial'),{emptyDepth:false});
  assert.deepEqual(full.data.world.frames,gate.data.world.frames);
  assert.ok(full.summary.world>gate.summary.world);
  assert.equal(gate.data.info.babylon,full.data.info.babylon);
  assert.equal(gate.data.info.source,full.data.info.source);
  assert.notEqual(gate.data.info.wasm,full.data.info.wasm);
  for(const k of ['hdr','rgba','state','coverage']){
    const edited=structuredClone(gate.data);
    edited.babylon.frames[9][k]=null;
    assert.throws(()=>validate(edited,w,gate.data.info));
  }
  const result=await timings('audit',w,folder,gate);
  assert.ok(result.world.latency.n===128&&result.babylon.latency.n===128);
  const data=JSON.parse(readFileSync(join(folder,'times-'+w+'.json')));
  for(const fn of [
    d=>d.runs.splice(4),d=>d.runs[1].id='world',
    d=>d.runs[2].device.width>>=1,d=>d.runs[3].samples[0].rows[0][2][2]=0,
    d=>d.runs[7].samples[1].rows[0][1]=0
  ]){
    const edited=structuredClone(data);fn(edited);
    assert.throws(()=>analyze(edited,gate,data.header));
  }
});
