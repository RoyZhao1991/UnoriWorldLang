import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {quality} from './test/tests/industry-orbit/verify.mjs';
for(const w of [1920,3840]){
  const {data,summary}=await quality('orbit-test',w,false);
  const old=JSON.parse(readFileSync('ref/evidence/industry-orbit/quality-'+w+'.json'));
  for(const k of ['keys','width'])assert.deepEqual(data[k],old[k]);
  for(const k of ['source','wasm','three'])assert.equal(data.info[k],old.info[k]);
  for(const key of ['world','three'])for(const k of ['frames','passes','samples'])assert.deepEqual(data[key][k],old[key][k]);
  console.log(JSON.stringify({w,summary,live:[old.world.bytes.liveBytes,data.world.bytes.liveBytes],matchedOld:old.world.frames.length,work:data.world.passes.length}));
}
