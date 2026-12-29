// Compare only matching per-step rendering and state. An explicit collection
// makes these records unsuitable for latency or startup claims.
import assert from 'node:assert/strict';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {read} from './pack.mjs';
const folder=resolve(process.env.WL_GLYPH_LOGS??fileURLToPath(new URL('../../../evidence/optimization-24h/glyph/face/storage/',import.meta.url)));
const reference=read(join(folder,'../final/varied.json.gz')),fresh=read(join(folder,'varied.json.gz'));
const source={...reference.meta,files:{...reference.meta.files,next:fresh.meta.files.next}};
assert.notEqual(source.files.next,reference.meta.files.next);
assert.deepEqual(source,fresh.meta);
assert.equal(fresh.runs.length,6);
for(const r of fresh.runs){
  const ref=reference.runs.find(s=>s.width===r.width&&s.mode==='base');
  assert.deepEqual(r.rows,ref.rows);
  assert.equal(r.rows.length,39);
  assert.equal(r.rows.filter(a=>a.result).length,18);
}
const mb=n=>+(n/1048576).toFixed(2);
const rows=[];
for(const [version,name,test] of [['M','captured',reference],['single','storage',fresh]]){
  const run=read(join(folder,name+'.json.gz'));
  assert.equal(run.images,false);
  assert.equal(run.rounds,2);
  assert.equal(run.runs.length,12);
  assert.deepEqual(run.meta,test.meta);
  for(const r of run.runs){
    const ref=test.runs.find(s=>s.width===r.width&&s.mode==='base');
    const clean=ref.rows.map(({points,profile,grid,result,...rest})=>rest);
    assert.deepEqual(r.rows,clean);
    assert.deepEqual(r.issues,[]);
    assert.equal(r.info.adapter.fallback,false);
    assert.equal(r.info.width,r.width);
    assert.equal(r.info.height,r.width*9/16);
    const {samples,transfers,idle,collected}=r.storage;
    const sent=transfers.events.filter(e=>e.side==='send'),got=transfers.events.filter(e=>e.side==='receive');
    const reused=sent.filter(e=>e.scratch>0).length;
    assert.equal(sent.length,got.length);
    assert.ok(samples.length>3&&samples.every(row=>row[1]>0));
    assert.ok(idle.backingStorageSize>0&&collected.backingStorageSize>0);
    if(r.mode!=='next')assert.equal(sent.length,0);
    if(version==='M')assert.equal(reused,0);
    for(const s of sent){
      assert.ok(s.face&&s.mask>0);
      assert.ok(s.scratch===0||s.scratch===16*768**2);
      assert.equal(s.bytes,s.scratch+s.mask);
    }
    for(const g of got){
      assert.equal(g.field,16*768**2);assert.equal(g.grid,4*768**2);
      assert.ok(g.alpha>0);
      assert.equal(g.bytes,g.grid+g.alpha+g.field+12288*16*2);
    }
    const peak=Math.max(...samples.map(row=>row[1]),r.heap.backingStorageSize);
    rows.push({version,width:r.width,mode:r.mode,round:r.round,tasks:sent.length,
      reused,allocated:mb((sent.length-reused)*16*768**2),
      hit:r.times.at(-1).prepared,peak:mb(peak),end:mb(r.heap.backingStorageSize),
      idle:mb(idle.backingStorageSize),gc:mb(collected.backingStorageSize)});
  }
}
console.table(rows);
const bins={};
for(const r of rows){
  const k=[r.version,r.width,r.mode].join(':');
  const a=bins[k]??={};
  for(const key of ['tasks','reused','allocated','hit','peak','end','idle','gc'])
    a[key]=(a[key]??0)+r[key]/2;
}
console.table(bins);
