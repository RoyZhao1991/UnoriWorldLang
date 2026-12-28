// Compact, CPU-only revalidation. Deliberately keep the stock workload
// decision separate from the instrumented common-shader diagnostic.
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readdirSync,readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {ROOT} from '../util.mjs';
import {digest} from '../scatter-beam.mjs';
import {quality} from '../mesh-relief/verify.mjs';
import {samples} from '../mesh-relief/samples.mjs';
import {compose} from './coverage.mjs';
import {shared} from './lighting.mjs';
import {resolved} from './distance.mjs';
const [action='audit',dir=join(ROOT,'evidence/relief-cold')]=process.argv.slice(2);
assert.ok(['audit','record'].includes(action));
function report(source){
  const log=execFileSync(process.execPath,[fileURLToPath(new URL(source+'.mjs',import.meta.url)),'audit',dir],
    {encoding:'utf8'});
  return log.trim().split('\n').filter(x=>x.startsWith('{')).map(s=>JSON.parse(s));
}
const summary={cold:report('cold'),distance:report('witness'),quality:[],samples:[],files:{}};
assert.equal(summary.cold.length,9);
assert.equal(summary.distance.length,6);
for(const w of [1920,3840]){
  const original=await quality(w);
  const masked=await quality(w,false,dir,'opaque',compose);
  const same=await quality(w,false,dir,'shared',shared);
  const final=await quality(w,false,dir,'resolved',resolved);
  const sample=await samples(w,'audit',dir,'opaque',compose);
  const {differences}=sample;
  assert.deepEqual(original.data.header.sequence,masked.data.header.sequence);
  for(const other of [masked,same,final]){
    assert.deepEqual(other.data.engines.world.device,original.data.engines.world.device);
    for(const [i,v] of other.data.engines.world.frames.entries()){
      assert.deepEqual(v.state,original.data.engines.world.frames[i].state);
    }
  }
  summary.samples.push({w,replayed:sample.replay.filter(s=>s.match).length,draws:sample.replay.length,
    divergent:differences.length,differentDepth:differences.filter(d=>d.world[4]!==d.peer[4]).length,
    differentRange:differences.filter(d=>d.world[5]!==d.peer[5]||d.world[6]!==d.peer[6]).length,
    maxRGB:Math.max(0,...differences.map(d=>Math.max(...[0,1,2].map(i=>Math.abs(d.world[i]-d.peer[i])))))});
  const groups={native:original.summary,coverage:masked.summary,shared:same.summary,resolved:final.summary};
  summary.quality.push({w,groups});
  for(const [name,s] of Object.entries(groups)){
    console.log(w,name,'equal',s.eligible,'Babylon',s.babylon.hdr.pixels,s.babylon.rgba.pixels,
      'Three',s.three.hdr.pixels,s.three.rgba.pixels);
  }
}
for(const file of readdirSync(dir).sort()){
  if(file.endsWith('.json')&&file!=='summary.json')summary.files[file]=digest(readFileSync(join(dir,file)));
}
const target=join(dir,'summary.json');
if(action==='record')writeFileSync(target,JSON.stringify(summary,null,2)+'\n',{flag:'wx'});
assert.deepEqual(JSON.parse(readFileSync(target)),summary);
console.log('Offline proof checked. No performance result.');
