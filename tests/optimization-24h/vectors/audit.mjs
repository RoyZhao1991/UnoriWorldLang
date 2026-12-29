// Public accounting. The private replay (separate command) additionally
// requires the original sealed author edits, token encoder and compiler.
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
const data=name=>JSON.parse(gunzipSync(readFileSync(new URL('../../../evidence/optimization-24h/revision/'+name+'.json.gz',import.meta.url))));
const ledger=data('ledger'),result=data('vectors');
assert.equal(result.version,ledger.version);
assert.equal(result.seal,ledger.seal);
assert.equal(result.encoding,'o200k_base');
const relevant=ledger.entries.filter(e=>e.arm!=='T');
assert.equal(relevant.length,20);
assert.deepEqual(result.rows.map(r=>r.key),relevant.map(e=>e.key));
for(const [i,row] of result.rows.entries()){
  const {final}=relevant[i].source;
  assert.equal(row.deleted,final.deleted);
  assert.equal(row.hunks,final.hunks);
  for(const key of ['added','full','changed'])assert.ok(Number.isSafeInteger(row[key])&&row[key]>=0);
  assert.ok(row.changed<=final.insertedLines);
  assert.deepEqual(row.trial.map(t=>t.opt),[true,false]);
  for(const t of row.trial){
    assert.deepEqual(Object.keys(t.original).sort(),['diagnostics','html','wasm','wgsl']);
    for(const value of Object.values(t.original))assert.match(value,/^[a-f0-9]{64}$/);
    assert.deepEqual(t.revised,t.original);
  }
}
function summary(items){
  assert.equal(items.length,10);
  const sum=key=>items.reduce((s,row)=>s+row[key],0);
  const hunks=items.map(r=>r.hunks).sort((a,b)=>a-b);
  return {full:sum('full'),added:sum('added'),deleted:sum('deleted'),hunks:sum('hunks'),
    median:(hunks[4]+hunks[5])/2};
}
const group=arm=>ledger.entries.filter(e=>e.arm===arm).map(e=>e.source.final);
const peer=summary(group('T'));
console.log('Three.js',peer);
for(const arm of ['W0','W1']){
  const before=summary(group(arm)),items=result.rows.filter(r=>r.key.endsWith('-'+arm));
  const after=summary(items);
  const relative=reference=>Object.fromEntries(['full','added'].map(k=>[k,+(100*(after[k]/reference[k]-1)).toFixed(2)]));
  console.log(arm,{before,after,lines:items.reduce((s,r)=>s+r.changed,0),changePercent:relative(before),vsThreePercent:relative(peer)});
}
console.log('verified',result.rows.length*2,'release fingerprint pairs');
