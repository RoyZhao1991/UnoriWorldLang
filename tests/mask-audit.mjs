// Rebuild the portable mask page and the full four-rank reference.
// The measurements only compare WorldLang shader strategies.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {auditJournal} from './budget-wl-soak-audit.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT} from './util.mjs';
import {digest as sha} from './scatter-beam.mjs';
import {verifyCases} from './mask-cases.mjs';
import {maskBuild,plan,summarize} from './mask-cost.mjs';
const read=name=>readFileSync(join(ROOT,name));
const load=name=>JSON.parse(read('evidence/masks/'+name+'.json'));
const results={},builds=[maskBuild(),maskBuild(true)];
assert.equal(builds[0].info.separate,builds[1].info.separate);
assert.notEqual(builds[0].info.grouped,builds[1].info.grouped);
for(const h of [1080,2160]){
  const item=results[h]={};
  let images;
  for(const [i,prefix] of ['','single-'].entries()){
    const series=[1,2].map(round=>{
      const data=load(prefix+h+'-'+round);
      assert.deepEqual(data.config,plan(h,round));
      assert.deepEqual(data.info,builds[i].info);
      images??=data.runs[0].shots;
      assert.deepEqual(data.runs[0].shots,images);
      return data;
    });
    const pair=summarize(series);
    for(const r of Object.values(pair))assert.deepEqual([r.latency.n,r.batch.n],[192,24]);
    item[i?'single':'ranked']=pair;
  }
}
const [page]=load('pages'),files=load('exports');
assert.ok(page.release&&page.hidden&&page.offline&&page.local);
assert.equal(sha(read('evidence/masks/preview.png')),page.previewSHA256);
assert.equal(page.htmlSHA256,files['WorldLang_镜中裁切.html'].sha256);
const source='acceptance/07/mirror-masks.wl';
const c=compile(join(ROOT,source),{release:true,portable:true,verify:validate});
assert.ok(c.proof.ok);
for(const [ext,bytes] of [['wl',read(source)],['html',Buffer.from(webPage(c))]]){
  assert.deepEqual(files['WorldLang_镜中裁切.'+ext],{source,bytes:bytes.length,sha256:sha(bytes)});
}
assert.deepEqual(page.interactions.map(e=>e.action),['Space','KeyM','KeyB','KeyV']);
for(const e of page.interactions){
  assert.ok(e.changed>100&&!e.residual);
  assert.equal(e.restored,page.before);
  assert.notEqual(e.after,page.before);
}

const {earlierContact,data}=load('checks');
assert.deepEqual(data.map(d=>d.records.length),[14,12,15,5]);
const checks=data.flatMap(d=>d.records);
const channels=checks.reduce((n,r)=>n+(r.n??r.count??48),0);
assert.equal(channels,639738);
const hdrMax=Math.max(...checks.map(r=>r.hdrMax??r.error??r.max));
assert.ok(hdrMax<.000489);
assert.ok(checks.filter(r=>r.n).every(r=>r.codes<=1));
assert.ok(earlierContact.glass&&earlierContact.hdrMax>.0629);
assert.ok(data[0].records.find(v=>v.direct&&v.patterned).spread<.00554);
for(const rough of [true,false]){
  const r=data[1].records.filter(x=>x.roughPath===rough);
  assert.deepEqual(r.map(x=>x.entry),[3.125,3.125,3.125,3.25,3.25,3.25]);
  assert.deepEqual(r.slice(0,3).map(x=>x.hash),r.slice(3).map(x=>x.hash));
}
for(const light of ['sun','local','spot']){
  const records=data[2].records.filter(r=>r.light===light);
  assert.deepEqual(records.map(r=>r.visibility),[.5,.25,.25,1,0]);
  for(const r of records){
    assert.equal(r.shadow,r.clear*r.visibility);
    assert.equal(r.max,0);
  }
}
const distinct=verifyCases(load('cases'),{
  separate:builds[0].info.separate,ranked:builds[0].info.grouped,single:builds[1].info.grouped
});
assert.deepEqual(distinct,{rgba:142,hdr:142});
const logs=['volume/soak','frost/soak-tail','overlap/soak-tail','origin/soak-tail','scatter/soak-tail','beam/soak-tail','storage/soak-tail','masks/soak-tail'];
const s=auditJournal(logs.map(n=>gunzipSync(read('evidence/'+n+'.ndjson.gz')).toString()).join(''));
assert.ok(s.partial&&!s.full&&s.requested===6552100&&s.restoreAndReplay==='pending');
assert.equal(s.program,sha(webPage(compile(join(ROOT,'acceptance/10/10.05.wl'),{portable:true}))));
assert.deepEqual([s.frames,s.periods,s.checkpoints.length],[5896890,90,181]);
assert.equal(s.resources.wasmBytes.delta,0);
assert.equal(s.resources.gpuKnownBytes.delta,0);

const soak=Object.fromEntries(Object.entries(s).filter(([k,v])=>typeof v!=='object'||k==='resources'));
assert.deepEqual([s.medianMs,s.p95Ms,s.p99Ms,s.p999Ms,s.maxMs,s.overBudget],[1.5,3.3,11.6,30,293.8,33529]);
console.log(JSON.stringify({channels,hdrMax,distinct,results,soak},null,2));
