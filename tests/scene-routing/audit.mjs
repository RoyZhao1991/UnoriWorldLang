// Independent control pages are compared only within one browser and size.
// Missing, malformed and unverified pairs cannot count as successful.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
const [pages,root,guest,linked,widths='320,1920,3840',browsers='wk,chrome']=process.argv.slice(2);
const json=(dir,name)=>JSON.parse(readFileSync(join(dir,name),'utf8'));
const manifest=json(pages,'manifest.json');
const cases=[];
for(const browser of browsers.split(','))for(const w of widths.split(',').map(Number)){
  const name=w+'-'+browser+'.json';
  const observations={};
  let runner,driver,agent;
  for(const [role,dir] of Object.entries({root,guest,linked})){
    const sample=json(dir,name),{r,identity}=sample,p=r.report;
    assert.equal(sample.w,w);assert.equal(sample.browser,browser);
    assert.equal(identity.page,manifest[role+'.html'].digest);
    runner??=identity.runner;driver??=identity.driver;agent??=r.agent;
    assert.equal(identity.runner,runner);assert.equal(identity.driver,driver);assert.equal(r.agent,agent);
    assert.ok(!r.timeout&&!r.interrupted);
    assert.deepEqual(r.errors,[]);assert.deepEqual(p.errors,[]);
    assert.equal(p.stage,'pass');assert.equal(p.role,role);
    assert.deepEqual(p.size,[w,w*9/16]);
    assert.ok(p.cold.navigationMs>=p.cold.playerMs&&p.cold.playerMs>0);
    observations[role]=p;
  }
  const {root:A,guest:B,linked:C}=observations;
  for(const p of [A,B])assert.deepEqual(p.hardware,C.hardware);
  assert.deepEqual(A.control.map(x=>x.step),[0,2,6,7,9]);
  assert.deepEqual(B.control.map(x=>x.step),[0,2,6,13]);
  assert.ok(A.control.every(x=>x.hud==='温度变化')&&B.control.every(x=>x.hud==='容量增长'));
  for(const samples of [A.control,B.control]){
    for(const key of ['state','hdr','rgba']){
      assert.ok(new Set(samples.map(x=>x[key])).size>=2);
      for(const x of samples)assert.match(x[key],/^[a-f0-9]{64}$/);
    }
  }
  const expected=[...A.control,...B.control,...A.control.slice(0,2).map(x=>({...x,series:'return'})),
    ...A.control.slice(1,3).map(x=>({...x,series:'recovered'}))];
  assert.deepEqual(C.leased,expected);
  assert.equal(C.events[0].lastError.code,'WORLD_BUDGET');
  assert.equal(C.events[0].lastError.to,2);
  assert.deepEqual(C.events.map(x=>x.current),[0,1,0]);
  assert.equal(C.events.at(-1).changes,2);
  assert.equal(C.events.at(-1).rejected,1);
  assert.equal(C.events.at(-1).device.created,3);
  assert.ok(C.events.at(-1).device.hits>=6);
  assert.equal(C.loss.length,1);assert.equal(C.loss[0].device.hits,0);
  for(const event of [...C.events,...C.loss]){
    const d=event.device;
    assert.equal(d.scenes,1);assert.equal(d.retiring,0);assert.equal(d.errorCount,0);
    assert.ok(d.peak<=d.limit);assert.equal(d.availableVRAM,null);
  }
  assert.deepEqual(C.timings.map(x=>x.id),[1,0]);
  for(const x of C.timings)assert.ok(x.stagedMs>0&&x.publishedMs>=x.stagedMs&&
    x.visibleSubmitMs>=x.publishedMs&&x.completedMs>=x.visibleSubmitMs);
  cases.push({browser,w,samples:C.leased.length,format:C.leased[0].format,
    coldNavigationMs:{root:A.cold.navigationMs,guest:B.cold.navigationMs,linked:C.cold.navigationMs},
    timings:C.timings,refusedMs:C.refusedMs,recoveryMs:C.recoveryMs,
    peakBytes:C.pair.peak,resident:C.pair.bytes,recovered:C.leave.bytes,created:C.pair.created,hits:C.pair.hits});
}
console.log(JSON.stringify({cases},null,2));
