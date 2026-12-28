// Changes to search alter light transport. Only call a comparison matched
// when the raw captures agree. General and paired must agree unconditionally.
import {join} from 'node:path';
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {ROOT} from '../util.mjs';
import {replayFoldArchive} from '../guided-history.mjs';
import {pairedTiming} from '../paired-timing.mjs';
import {build} from './build.mjs';

const [mode='--audit',dir=join(ROOT,'evidence/fold-flux'),...which]=process.argv.slice(2);
replayFoldArchive(import.meta.url,mode,dir);
const jobs=['triptych-ring-9','triptych-general-9','sweep-ring-9','fold-ring-9','triptych-ring-16',
  'triptych-median-9','triptych-median-16','sweep-median-9','fold-median-9'];
assert.ok(mode==='--run'||mode==='--audit');
for(const job of which.length?which:jobs){
  assert.ok(jobs.includes(job));
  const [work,before,count]=job.split('-'),w=320;
  // The small-tree experiment is preserved even when it loses. Replay
  // its forced area build separately from the shipping small-tree path.
  const forced=before==='median'&&work!=='triptych';
  const names=[before,'guided'],pages={},info={},compileMs={};
  for(const id of names){
    const p=build(work,+count,forced&&id==='guided'?'area':id);
    pages[id]=p.page;info[id]=p.info;compileMs[id]=p.compileMs;
  }
  assert.equal(info[before].source,info.guided.source);
  const keys=work==='triptych'?[]:work==='fold'?['KeyD','KeyV','KeyD','KeyH']:['KeyQ','KeyF','KeyW','KeyV'];
  const {check,measure}=pairedTiming({names,info,pages,compileMs,keys,faces:work==='triptych'?40:16,
    resources(id,s,base){for(const k of ['host','gpu','patches'])assert.equal(s[k],base[k]);},
    compare(d){assert.ok(before==='ring'&&d.changed>0);}
  });
  const file=join(dir,job+'.json');
  const raw=mode==='--run'?await measure(w):JSON.parse(readFileSync(file));
  if(mode==='--run')writeFileSync(file,JSON.stringify(raw)+'\n',{flag:'wx'});
  const result=check(raw,w);
  const same=result.deltas.every(x=>!x.hdr&&!x.rgba);
  if(before!=='ring')assert.ok(same);
  assert.ok(new Set(raw.shots.map(s=>s.guided.hdr)).size>=3);
  console.log(JSON.stringify({job,forced,same,ratio:result.guided.fps/result[before].fps,...result}));
}
