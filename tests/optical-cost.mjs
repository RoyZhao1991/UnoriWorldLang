import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {ROOT} from './util.mjs';
import {buildOpticalProgram} from './optical-programs.mjs';
import {pairedTiming} from './paired-timing.mjs';

const [mode='--audit',dir=join(ROOT,'evidence/differentials'),...which]=process.argv.slice(2);
assert.ok(['--audit','--run'].includes(mode));
// Inline is a refactoring comparison. General changes the traversal, probes
// also changes the differential algorithm and the measured image.
const jobs=['nacre-inline-1920','triptych-inline-1920','disk-inline-320','nacre-general-1920',
  'nacre-probes-320','triptych-probes-320','nacre-inline-3840','triptych-general-1920',
  'nacre-probes-1920'];
for(const job of which.length?which:jobs){
  assert.ok(jobs.includes(job));
  const [work,before,width]=job.split('-'),w=Number(width);
  const names=[before,'current'],info={},pages={},compileMs={};
  for(const name of names){
    const build=buildOpticalProgram(work,name);
    pages[name]=build.page;info[name]=build.info;compileMs[name]=build.compileMs;
  }
  if(before!=='inline')assert.deepEqual(info[before].deps,info.current.deps);
  const keys=work==='disk'?['KeyD','KeyF','KeyV','KeyS']:[];
  const {check,measure}=pairedTiming({names,info,pages,compileMs,keys,faces:work==='triptych'?40:16,
    resources(id,s,base){
      assert.equal(s.gpu,base.gpu);assert.equal(s.host,base.host);
      assert.equal(s.patches,null);
    },
    compare(d,k){
      assert.ok(before==='probes'&&d.changed>0,JSON.stringify({job,k,d}));
    }
  });
  const file=join(dir,job+'.json');
  const data=mode==='--run'?await measure(w):JSON.parse(readFileSync(file));
  if(mode==='--run')writeFileSync(file,JSON.stringify(data)+'\n',{flag:'wx'});
  const result=check(data,w);
  if(before==='probes')assert.ok(result.deltas.every(s=>s.hdr));
  assert.equal(new Set(data.shots.map(s=>s.current.hdr)).size,5);
  assert.equal(new Set(data.shots.map(s=>s.current.rgba)).size,5);
  console.log(JSON.stringify({job,...result,ratio:result.current.fps/result[before].fps}));
}
