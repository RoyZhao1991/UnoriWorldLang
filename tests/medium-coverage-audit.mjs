// Offline replay of publication checks, rank measurements and the
// original failing case. Re-run the browser tests for fresh pixel data.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {compile} from './archive-optics.mjs';
import {webPage} from '../src/web.mjs';
import {png} from '../src/image.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT,overlay} from './util.mjs';
import {digest} from './scatter-beam.mjs';
import {audit} from './medium-coverage-cost.mjs';

const read=p=>readFileSync(join(ROOT,p)),json=p=>JSON.parse(read('evidence/'+p+'.json'));
const data=p=>json('perforation/'+p),sha=p=>digest(read(p));
const release=(file,source)=>{
  const path=join(ROOT,file);
  const c=compile(path,{portable:true,release:true,verify:validate,readFile:overlay({[path]:source})});
  assert.ok(c.proof.ok);
  return {page:digest(webPage(c)),wasm:c.wasm.length};
};
const pages={};
for(const [dir,file,keys] of [
  ['art','examples/lattice/main.wl',['KeyC','KeyG','KeyL','KeyP','KeyF','KeyH']],
  ['refs','acceptance/07/mirror-perforated.wl',['ArrowRight','ArrowLeft','Space','KeyA','KeyB','KeyF','KeyS','KeyC']]
]){
  const p=data(dir+'/pages'),source=read(file),preview=read('evidence/perforation/'+dir+'/preview.png');
  const built=release(file,source.toString()),image=png(preview);
  assert.ok(p.local&&p.offline&&p.hidden&&p.release);
  assert.deepEqual([p.width,p.height,image.width,image.height],[1280,720,1280,720]);
  assert.deepEqual([digest(source),source.length,built.page,digest(preview),digest(image.rgba)],
    [p.sourceSHA256,p.sourceBytes,p.htmlSHA256,p.previewSHA256,p.before]);
  assert.deepEqual(p.interactions.map(i=>i.action),keys);
  assert.equal(new Set(p.interactions.map(i=>i.after)).size,keys.length);
  for(const i of p.interactions){
    assert.notEqual(i.after,p.before);
    assert.ok(i.changed>100&&i.residual===0&&i.restored===p.before);
  }
  if(dir==='art'){
    assert.ok(p.dynamic&&p.motion.changed>100&&p.motion.hash!==p.before);
    const author=data('art/author');
    assert.equal(author.source,file);
    for(const entry of author.stages){
      const b=['final','release'].includes(entry.id)?source:read('evidence/perforation/art/'+entry.id+'.wl');
      assert.deepEqual([digest(b),b.length],[entry.sha256,entry.bytes]);
    }
    assert.deepEqual([author.publish.htmlSHA256,author.publish.wasmBytes,author.publish.proof],[built.page,built.wasm,true]);
  }else{
    const ref=data('refs/source');
    assert.deepEqual([ref.file,ref.sha256,ref.htmlSHA256,ref.releaseWasm,p.wasmFileBytes],
      [file,p.sourceSHA256,built.page,built.wasm,built.wasm]);
  }
  pages[dir]=built;
}

const path='examples/orbits/main.wl',source=read(path).toString().replace('rayCloud:true','rayCloud:true,rayHitCache:true');
const cache=json('hit-cache/release'),base=cache.steps[0];
pages.tides=release(path,source);
assert.ok(cache.release&&cache.local&&cache.offline);
assert.deepEqual([cache.htmlSHA256,cache.sourceSHA256,base.png,base.hash],
  [pages.tides.page,digest(source),sha('evidence/hit-cache/preview.png'),digest(png(read('evidence/hit-cache/preview.png')).rgba)]);
assert.deepEqual(cache.steps.map(s=>s.action),['Space',...['KeyD','KeyC','KeyP','KeyB','KeyH'].flatMap(k=>[k,k]),'Space']);
for(const [i,r] of cache.steps.entries()){
  assert.equal(r.rayHitCacheBytes,cache.width*cache.height*32);
  assert.ok(r.rayHitCacheEpoch>0&&!r.downloaded&&!r.adapter.fallback);
  assert.equal(r.hash===base.hash,i%2===0);
  assert.ok(i%2?r.changed>100:r.changed===0);
}
function records(file,n,script){
  const a=data(file);
  assert.equal(a.digest,sha(script??a.file));
  assert.equal(a.rows.length,n);
  return a.rows;
}
const [art,interaction,replay]=records('art/checks',3);
for(const zone of [art.wing,art.wall]){
  assert.equal(zone.bins.length,5);
  assert.ok(zone.bins.every(n=>n>0)&&zone.max<.001);
}
assert.ok(!art.unlitWall.changed&&art.glint.changed>0&&interaction.black.mean===0);
assert.equal(new Set(replay.hashes).size,6);
assert.equal(replay.hashes[0],art.initial);

const masks=records('refs/checks',42,'tests/medium-coverage.browser.test.mjs');
assert.deepEqual(['sheet','smooth','split','solid'].map(k=>masks.filter(r=>r.kind===k).length),[21,1,10,10]);
const old=records('contact-before',6),contact=records('contact',18),ranks=records('ranks',48);
for(const sampled of [false,true]){
  const before=old.filter(r=>r.sampled===sampled);
  assert.deepEqual(before.map(r=>r.mode),['disabled','separated','contact']);
  assert.ok(before[0].hash===before[1].hash&&before[2].hash!==before[0].hash);
  assert.ok(before[2].hdrMax>.02&&before[2].codes===7);
  for(const coverage of ['half','full','first']){
    const rows=contact.filter(r=>r.sampled===sampled&&r.coverage===coverage);
    assert.deepEqual(rows.map(r=>r.mode),['disabled','separated','contact']);
    assert.ok(rows.every(r=>r.hash===rows[0].hash&&r.change<.001));
    if(coverage==='half')assert.equal(rows[2].hash,before[0].hash);
  }
}
for(const kind of ['sun','local','spot'])for(const closed of [true,false]){
  assert.equal(ranks.filter(r=>r.light===kind&&r.closed===closed).length,6);
}
for(const lanes of [0,3])assert.equal(ranks.filter(r=>r.lanes===lanes).length,6);
function stats(rows){
  let n=0,sum=0;
  for(const r of rows){
    assert.equal(r.n,r.light?192:172800);
    assert.ok(r.hdrMax<.002&&r.hdrMean<.0005&&r.codes<=1&&r.displayMean<.002&&r.max<.012);
    assert.match(r.hash,/^[a-f0-9]{64}$/);
    n+=r.n;
    sum+=r.hdrMean*r.n;
  }
  return {rows:rows.length,n,max:Math.max(...rows.map(r=>r.hdrMax)),mean:sum/n,codes:Math.max(...rows.map(r=>r.codes))};
}
const optical={masks:stats(masks),contact:stats(contact),ranks:stats(ranks),total:stats([...masks,...contact,...ranks])};
const timing=Object.fromEntries(Object.entries(audit()).map(([key,val])=>[key,val.all.grouped.fps/val.all.separate.fps]));
console.log(JSON.stringify({pages,optical,timing},null,2));
