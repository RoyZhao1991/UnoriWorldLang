// Verify the published page and the recorded glyph tests without
// re-rasterizing system fonts on another host.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT,overlay} from './util.mjs';
import {digest as sha} from './scatter-beam.mjs';
import {labelSummary} from './label-cost.mjs';
const read=p=>readFileSync(join(ROOT,p));
const load=k=>JSON.parse(read('evidence/label/'+k+'.json'));
const entry=join(ROOT,'acceptance/07/mirror-label.wl');
const page=load('pages'),checks=load('checks'),paint=load('paint');
const c=compile(entry,{portable:true,release:true,verify:validate});
assert.ok(c.proof.ok&&c.meta.rayImages.labels&&c.meta.labels.length===12);
const first=compile(entry,{portable:true,verify:validate,readFile:overlay({[entry]:read('evidence/label/first.wl').toString()})});
assert.ok(first.proof.ok);
assert.ok(page.offline&&page.hidden&&page.local&&page.release);
assert.deepEqual([page.width,page.height,page.interactions.length],[1280,720,5]);
assert.equal(sha(webPage(c)),page.htmlSHA256);
assert.equal(c.wasm.length,page.wasmFileBytes);
const source=readFileSync(entry);
assert.deepEqual([source.length,sha(source)],[page.sourceBytes,page.sourceSHA256]);
assert.equal(sha(read('evidence/label/preview.png')),page.previewSHA256);
for(const a of page.interactions){
  assert.equal(page.before,a.restored);
  assert.ok(a.changed>10000&&a.residual===0&&a.after!==a.restored);
}
assert.equal(sha(read('tests/ray-label.browser.test.mjs')),checks.digest);
assert.equal(checks.rows.length,13);
const visual=[];
for(const layered of [false,true]){
  const rows=checks.rows.filter(r=>r.layered===layered);
  assert.equal(rows.length,6);
  assert.equal(new Set(rows.map(r=>r.hash)).size,6);
  for(const [i,r] of rows.entries()){
    assert.deepEqual([r.index,r.lod,r.n],[i%3,i<3?0:2.5,19716]);
    assert.match(r.hash,/^[0-9a-f]{64}$/);
    assert.equal(r.hash,checks.rows[i].hash);
    const [a,b,c,d,out]=r.counts;
    assert.ok(a>100&&b>100&&c>20&&d>10&&out===0);
    assert.ok(layered?r.max<.005&&r.mean<.00005&&r.codes<=2:r.max<.02&&r.mean<.005&&r.codes<=4);
  }
  visual.push({layered,n:rows.reduce((s,r)=>s+r.n,0),max:Math.max(...rows.map(r=>r.max)),
    mean:rows.reduce((s,r)=>s+r.mean,0)/rows.length,codes:Math.max(...rows.map(r=>r.codes))});
}
const last=checks.rows.at(-1);
assert.ok(last.release&&new Set(last.hashes).size===5);
assert.equal(last.hashes[0],checks.rows[0].hash);
assert.equal(sha(read('tests/label-paint.browser.test.mjs')),paint.digest);
assert.deepEqual(paint.stats,{reads:0,groups:2});
assert.ok(paint.hashes.length===8&&paint.coverage.length===8);
const [lo,a,b,d,hi,swap,back,start]=paint.hashes;
assert.ok(lo===a&&a===start&&d===hi&&d===back&&new Set([a,b,d,swap]).size===4);
for(const r of paint.coverage)assert.ok(r[0]>500&&r[4]>70&&r[1]+r[2]+r[3]>10&&r.reduce((a,b)=>a+b,0)===3520);
assert.deepEqual(paint.coverage[3],paint.coverage[5]);
const cost={};
for(const h of [1080,2160]){
  const reports=[1,2].map(i=>load(h+'-'+i));
  assert.deepEqual(reports.map(r=>[r.config.height,r.config.round]),[[h,1],[h,2]]);
  cost[h]=labelSummary(reports);
}
console.log(JSON.stringify({visual,cost},null,2));
