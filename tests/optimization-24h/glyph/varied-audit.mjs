import assert from 'node:assert/strict';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {read} from './pack.mjs';
const folder=resolve(process.env.WL_GLYPH_LOGS??fileURLToPath(new URL('../../../evidence/optimization-24h/glyph/face/final/',import.meta.url)));
const still=read(join(folder,'scene.json.gz')),proof=read(join(folder,'varied.json.gz')),clock=read(join(folder,'rapid.json.gz'));
assert.equal(proof.images,true);
assert.equal(clock.images,false);
assert.deepEqual(proof.meta,clock.meta);
assert.equal(proof.meta.source,still.source);
assert.equal(proof.meta.wasm,still.wasm);
assert.deepEqual(proof.meta.fonts,still.fonts);
const {actions,words}=clock.meta;
assert.deepEqual(words,['形','序','−12.50 °C','玻璃','HEAT 03','形态与秩序']);
const key=r=>r.chapter+'.'+r.ordinal;
const comparable=rows=>rows.map(({points,profile,grid,result,...rest})=>rest);
let bytes=0,images=0,transitions=0;
for(const test of [proof,clock]){
  assert.equal(test.runs.length,test.rounds*6);
  for(const r of test.runs){
    const ref=proof.runs.find(s=>s.width===r.width&&s.mode==='base');
    const source=still.runs.find(s=>s.width===r.width&&s.mode===r.mode);
    assert.equal(proof.meta.files[r.mode==='base'?'base':'next'],source.html);
    assert.equal(r.info.width,r.width);
    assert.equal(r.info.height,r.width*9/16);
    assert.equal(r.info.adapter.fallback,false);
    assert.equal(r.rows.length,actions.length);
    assert.deepEqual(r.issues,[]);
    assert.equal(new Set(r.rows.map(key)).size,12);
    assert.deepEqual(comparable(r.rows),comparable(ref.rows));
    if(test.images)assert.deepEqual(r.rows,ref.rows);
    if(test.images&&r.mode!=='base')transitions+=r.rows.length;
    for(const [i,d] of r.rows.entries()){
      assert.equal(d.action,actions[i]);
      assert.equal(d.ticks,d.action==='settle'?30:1);
      assert.equal(d.text,words[d.ordinal]);
      assert.equal(d.font,d.chapter==='first'?'500':'550');
      // The same 12,288 instances are visible throughout. Only the last
      // extra view skips out-of-bounds batches at these exact control steps
      // in the unmodified baseline. Compare every view above, then require
      // the original per-action work separately in both capture modes.
      const omitted=[3,4,9,16,17,24,26,28,29,32].includes(i);
      assert.equal(d.draw.dynamic,12288);
      assert.deepEqual(d.draw.views.map(v=>v.instances),[12288,0,12288,omitted?0:12288]);
      assert.equal(d.draw.triangles,omitted?294912:442368);
      assert.ok(r.times[i].submit>0&&r.times[i].done>=r.times[i].submit);
      if(d.action==='settle')assert.equal(d.progress,1);
      if(test.images){
        for(const name of ['points','profile','grid'])assert.match(d[name],/^[0-9a-f]{64}$/);
        if(d.result){
          assert.equal(d.result.width,r.width);
          assert.equal(d.result.height,r.width*9/16);
          assert.equal(d.result.samples,4);
          assert.ok(d.result.coverage>0);
          for(const name of ['hdr','rgba'])assert.match(d.result[name],/^[0-9a-f]{64}$/);
          if(r.mode!=='base'){images++;bytes+=2*4*d.result.width*d.result.height;}
        }
      }
    }
    if(test.images){
      assert.equal(new Set(r.rows.filter(a=>a.result).map(key)).size,12);
      assert.equal(r.rows[0].grid,r.rows.at(-1).grid);
      assert.equal(r.rows.at(-2).action,'restore');
    }
    const order=test.runs.filter(a=>a.width===r.width&&a.round===r.round).map(a=>a.mode);
    assert.equal(order.indexOf('base')<order.indexOf('next'),r.round%2===Number(r.width===3840));
  }
}
const metric=values=>{
  const a=values.slice().sort((x,y)=>x-y),n=a.length;
  const q=p=>+a[Math.ceil(p*n)-1].toFixed(2);
  return [n,+((a[n>>1]+a[(n-1)>>1])/2).toFixed(2),q(.95),q(.99)];
};
const summary=[];
for(const width of [1920,3840])for(const mode of ['base','next','blocked']){
  const cohort=clock.runs.filter(r=>r.width===width&&r.mode===mode);
  assert.equal(cohort.length,4);
  const cold=[],warm=[],all=[];
  for(const r of cohort){
    const used=new Set();
    for(const [i,row] of r.rows.entries()){
      if(!['stay','settle','save'].includes(row.action)){
        (used.has(key(row))?warm:cold).push(r.times[i].submit);
        all.push(r.times[i]);
      }
      used.add(key(row));
    }
  }
  assert.equal(cold.length,44);
  summary.push({width,mode,first:metric(cold).join('/'),repeat:metric(warm).join('/'),
    submit:metric(all.map(t=>t.submit)).join('/'),done:metric(all.map(t=>t.done)).join('/'),
    coldStart:metric(cohort.map(r=>r.info.navigationMs))[1],
    backingMiB:metric(cohort.map(r=>r.heap.backingStorageSize/1048576))[1]});
}
console.log({images,bytes,transitions});
console.table(summary);
