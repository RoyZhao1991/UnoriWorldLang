// In-memory negatives. The recordings and previous baselines remain untouched.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT} from '../util.mjs';
import {fixture} from './build.mjs';
import {audit} from './audit.mjs';
const [dir=join(ROOT,'evidence/orbit-stages'),...widths]=process.argv.slice(2);
for(const w of widths.length?widths.map(Number):[1920,3840]){
  const f=await fixture(w);
  const read=name=>JSON.parse(readFileSync(join(dir,name+'-'+w+'.json')));
  const q=read('quality'),data=read('stages');
  audit(f,q);
  audit(f,data,q);
  const badQuality=[
    r=>r.runs[0].frames='',
    r=>r.runs[1].work.passes[0].targets[0][0][3]=1,
    r=>r.runs[2].work.passes[0].targets[0][1]=null,
    r=>r.runs[0].work.passes[1].draws.pop(),
    r=>r.runs[1].work.passes[0].draws[0][1]++,
    r=>r.runs[2].request.requiredFeatures=r.runs[2].request.requiredFeatures.filter(x=>x!=='timestamp-query')
  ];
  const badTiming=[
    r=>r.quality='',
    r=>r.header.sequence.reverse(),
    r=>r.header.probe='',
    r=>r.runs.pop(),
    r=>r.runs.reverse(),
    r=>r.runs[0].features.enabled=[],
    r=>r.runs[1].states='',
    r=>r.runs[2].rendered--,
    r=>r.runs[0].ns.pop(),
    r=>r.runs[1].ns[65]=r.runs[1].ns[64]-1,
    r=>r.runs[2].ns[67]=r.runs[2].ns[66]-1,
    r=>r.runs[0].ns[64]=0,
    r=>r.runs[1].device.isFallbackAdapter=true,
    r=>r.runs[2].submits.pop()
  ];
  for(const mutate of badQuality){
    const r=structuredClone(q);mutate(r);
    assert.throws(()=>audit(f,r),assert.AssertionError);
  }
  for(const mutate of badTiming){
    const r=structuredClone(data);mutate(r);
    assert.throws(()=>audit(f,r,q),assert.AssertionError);
  }
  console.log({w,qualityRejected:badQuality.length,timingRejected:badTiming.length});
}
