// Offline reproduction of the release bytes and the saved interaction trace.
// Live layout and graphics require the separate browser test.
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {compile} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';
import {webPage} from '../src/web.mjs';
import {digest} from './scatter-beam.mjs';
import {ROOT} from './util.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';

const c=compile(join(ROOT,'examples/light-lab/main.wl'),{portable:true,release:true,verify:validate});
assert.ok(c.proof.ok);assert.deepEqual(c.diags.json(),[]);
const page=webPage(c),record=JSON.parse(readFileSync(join(ROOT,'evidence/light-lab.json')));
assert.equal(digest(page),record.html);
assert.deepEqual(JSON.parse(JSON.stringify(c.report.opticalModels)),[record.model]);
assert.deepEqual(c.report.onChange,[record.dependencies]);
assert.deepEqual(record.views.map(v=>[v.width,v.height]),[[1280,720],[390,844],[1024,768],[1920,1080]]);
const phases=['beam','distance','power'];
for(const {width,height,steps} of record.views){
  const p=instantiate(c);p.init();const {api}=ports(p);
  assert.deepEqual(steps.map(x=>x.angle),[42,0,0,60,60,30]);
  assert.equal(steps[0].angleWidth,steps[1].angleWidth);
  assert.ok(steps[0].angleWidth>0);
  for(const [i,s] of steps.entries()){
    const chapter=Math.floor(i/2);
    api.write({chapter,aspect:width/height,angle:s.angle});p.tick();
    assert.equal(s.chapter,phases[chapter]);assert.equal(s.control,String(s.angle));
    assert.deepEqual(JSON.parse(JSON.stringify(api.read())),s.outputs);
    assert.equal(s.issue,null);assert.equal(s.rangeOverflow,0);
    assert.deepEqual(s.diagnostics,[]);assert.deepEqual(s.clip,[]);
    assert.ok(s.bonds.length&&s.bonds.every(([,n])=>n===1));
    const has=t=>s.bonds.some(([txt])=>txt.includes(t));
    if(!chapter){
      assert.ok(has(s.angle+'°')&&has('20 mm'));
      assert.ok(s.introLines.at(-1).length>=5);
    }
    if(chapter===1)assert.ok(has('20 mm，')&&s.text.includes(String(s.outputs.landing)));
    if(chapter===2){
      const v=String(s.outputs.passed);
      assert.ok(has(v+' 份')&&s.bar.height>0);
      assert.deepEqual([s.bar.source,s.bar.unitText,s.bar.value,s.bar.chartText],[v,v,v,v]);
      assert.deepEqual([s.bar.unitOpacity,s.bar.chartOpacity],['0','1']);
    }
  }
}
if(process.argv[2])writeFileSync(process.argv[2],page,{flag:'wx'});
console.log(JSON.stringify({html:record.html,views:record.views.length,states:record.views.flatMap(v=>v.steps).length,
  bytes:Buffer.byteLength(page),inputs:record.dependencies.inputs}));
