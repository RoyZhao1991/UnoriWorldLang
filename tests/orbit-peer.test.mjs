import test,{before,after} from 'node:test';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {validate,folder} from './orbit-peer/quality.mjs';
import {analyze} from './orbit-peer/timings.mjs';
import {makePages} from './orbit-peer/build.mjs';
import {baseline} from './relief-cost/archive.mjs';

// Keep the original page digests tied to the renderer that was measured.
// Both runs read the frozen data in place. No new measurement is inferred.
let saved,quality,timings;
before(async()=>{
  saved=baseline();
  const load=name=>import(pathToFileURL(join(saved.src,'tests/orbit-peer',name+'.mjs')));
  ({quality}=await load('quality'));
  ({timings}=await load('timings'));
});
after(()=>saved?.clean());

for(const w of [1920,3840])test('Orbital '+w+' gates engine timings on original HDR, display and input states',async()=>{
  const gate=quality(w,folder),full=quality(w,join(folder,'initial'),{emptyDepth:false});
  // The current WorldLang runtime can change. Keep the program, commands,
  // external renderer, shader and all the archived frame checks invariant.
  for(const [state,options] of [[gate,{}],[full,{emptyDepth:false}]]){
    const {world:page,...program}=makePages(w,true,options).info;
    const {world:archived,...frozen}=state.data.info;
    assert.deepEqual(program,frozen);
    assert.match(page,/^[a-f0-9]{64}$/);
    assert.throws(()=>validate(state.data,w,{...frozen,world:archived.slice(1)}));
  }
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
