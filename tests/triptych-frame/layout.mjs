// Allocation may change handles and resident bytes. It cannot change the
// physical result, work, stage ordering, reversible state or device.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT} from '../util.mjs';
import {audit} from './check.mjs';

for(const w of [320,1920,3840]){
  const read=(root,variant)=>JSON.parse(readFileSync(join(ROOT,'evidence',root,variant,'quality-'+w+'.json')));
  const [a,b]=['','paired'].map(dir=>read('triptych-solved',dir));
  const proof=a=>audit(a,a.header);
  assert.equal(proof(a).contract,proof(b).contract);
  assert.deepEqual(a.frames,b.frames);
  assert.equal(a.header.program.source,b.header.program.source);
  assert.equal(a.header.program.wasm,b.header.program.wasm);
  assert.deepEqual(a.setup.adapter,b.setup.adapter);
  assert.equal(a.setup.agent,b.setup.agent);
  for(const key of ['world','babylon','three']){
    const [p,q]=['','paired'].map(dir=>read('triptych-peers',dir));
    for(const k of ['spec','source','builder','versions','ticks','phases','wasm'])
      assert.deepEqual(p.header[k],q.header[k]);
    assert.deepEqual(p.results[key].setup.device,q.results[key].setup.device);
    assert.deepEqual(p.results[key].frames,q.results[key].frames);
  }
  console.log(JSON.stringify({w,frames:a.frames.length,matched:true}));
}
