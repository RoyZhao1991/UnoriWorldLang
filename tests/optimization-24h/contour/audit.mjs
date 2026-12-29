import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {read} from '../glyph/pack.mjs';
import {profile,kernels,names} from './kernels.mjs';

const record=new URL('../../../evidence/optimization-24h/contour/',import.meta.url);
const folder=process.argv[2]?pathToFileURL(resolve(process.argv[2])+'/'):new URL('plateau/',record);
const captures=read(new URL('masks.json.gz',folder));
const prior=read(new URL('gated/repeat.json.gz',record));
const hash=x=>createHash('sha256').update(x).digest('hex');
const digest=x=>assert.match(x,/^[0-9a-f]{64}$/);
assert.equal(captures.meta.profile,hash(profile));
assert.deepEqual(captures.meta.kernels,kernels.map(hash));
assert.equal(captures.meta.source,prior.meta.files.next);
assert.equal(captures.rounds,8);
assert.deepEqual(captures.pages.map(t=>t.info.width),[1920,3840]);
const median=a=>{
  const sorted=a.toSorted((x,y)=>x-y);
  return (sorted[a.length>>1]+sorted[(a.length-1)>>1])/2;
};
const row=x=>assert.ok(x.length===4&&x.every(m=>Number.isFinite(m)&&m>0));
for(const {info,masks,result}of captures.pages){
  assert.equal(info.height,info.width*9/16);
  assert.equal(info.adapter.fallback,false);
  assert.equal(result.cases.length,12);
  assert.deepEqual(result.warmed,[24,24,24,24]);
  assert.equal(new Set(result.sum).size,1);
  assert.equal(new Set(masks.map(m=>m.text+'/'+m.chapter)).size,12);
  assert.equal(new Set(masks.map(m=>m.text)).size,6);
  assert.equal(result.runs.length,12*captures.rounds);
  for(const [i,m]of masks.entries()){
    const entry=result.cases[i];
    assert.deepEqual([m.n,m.side],[12288,768]);
    assert.equal(entry.floats,m.n*4+m.side**2);
    for(const h of [entry.rgba,entry.points,entry.field,entry.profile])digest(h);
    row(entry.cold);
    const group=result.runs.filter(x=>x.i===i);
    assert.deepEqual(group.map(x=>x.round),Array.from({length:8},(_,i)=>i));
    for(const x of group)row(x.ms);
  }
  const totals=names.map((_,k)=>result.runs.reduce((n,r)=>n+r.ms[k],0));
  const wins=result.runs.filter(r=>r.ms[3]<r.ms[0]).length;
  console.log(info.width,{wins,totals:totals.map(x=>+x.toFixed(3)),
    reduction:100*(1-totals[3]/totals[0]),floats:result.cases.reduce((v,r)=>v+r.floats,0)});
}
const synthetic=JSON.parse(readFileSync(new URL('synthetic.json',folder)));
assert.deepEqual(synthetic.names,names);
assert.equal(synthetic.rows.length,11);
for(const {name,ms}of synthetic.rows){
  assert.equal(ms.length,16);
  for(const x of ms)row(x);
  const med=names.map((_,i)=>median(ms.map(x=>x[i])));
  console.log(name,med.map(x=>x.toFixed(3)).join(' '),'ratio',+(med[0]/med[3]).toFixed(3));
}
