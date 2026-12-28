// Offline consistency of the six differential scenes and three
// independently captured glass runs, including the corrected reference.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {digest,read} from './architecture-build.mjs';
const pairs=read('pairs'),glass=read('glass');
assert.equal(pairs.file,'tests/ray-plan.browser.test.mjs');
assert.equal(pairs.digest,digest(readFileSync(new URL('../'+pairs.file,import.meta.url))));
assert.deepEqual(pairs.rows.map(r=>[r.name,r.frames.length]),[
  ['deep',6],['glass',5],['footprint',6],['frost',5],['cloud',6],['scattering',6]]);
for(const row of pairs.rows){
  assert.deepEqual([row.width,row.height,row.adapter],[320,180,glass.device.adapter]);
  assert.equal(row.adapter.fallback,false);
  assert.notEqual(row.general.html,row.fast.html);
  for(const key of ['hdr','rgba']){
    assert.equal(row.frames[0][key],row.frames.at(-1)[key]);
    assert.ok(new Set(row.frames.map(f=>f[key])).size>=4);
    for(const f of row.frames){
      assert.match(f[key],/^[a-f0-9]{64}$/);
      assert.match(f.state,/^[a-f0-9]{1,8}$/);
      assert.ok(f.faces>0);
    }
  }
}
const pair=pairs.rows[1];
assert.equal(pair.fast.source,pair.general.source);
assert.deepEqual(pair.fast,glass.info.current);
assert.equal(pair.trial.shader,glass.info.split.shader);
for(const row of pairs.rows.slice(1,3)){
  assert.equal(row.fast.source,row.general.source);
  assert.equal(row.fast.source,row.trial.source);
  assert.equal(row.fast.shader,row.general.shader);
  assert.notEqual(row.fast.shader,row.trial.shader);
  assert.equal(new Set([row.fast.html,row.general.html,row.trial.html]).size,3);
}
for(const [i,f] of glass.frames.entries()){
  const {faces,key,state}=f;
  const {hdr,rgba}=f.samples.current;
  assert.deepEqual(pair.frames[i],{faces,key,state,hdr,rgba});
}
for(const h of [1080,2160])for(const r of [1,2]){
  const previous=read('timing/order-'+h+'-'+r);
  for(const [variant,info] of [['single',pair.trial],['area',pair.fast]]){
    const final=read('timing/'+variant+'-'+h+'-'+r);
    assert.equal(final.info.current.reflected,info.shader);
    assert.equal(previous.info.current.reflected,pair.general.shader);
    assert.equal(final.info.previous.reflected,glass.info.previous.shader);
    assert.deepEqual(previous.info.previous,final.info.previous);
    for(const [j,v] of previous.runs.entries()){
      assert.equal(v.key,final.runs[j].key);
      assert.deepEqual(v.shots,final.runs[j].shots);
      assert.deepEqual(v.checks,final.runs[j].checks);
      const {triangles,bytes,browser,adapter}=v.groups[0],g=final.runs[j].groups[0];
      assert.deepEqual([triangles,bytes,browser,adapter],[g.triangles,g.bytes,g.browser,g.adapter]);
    }
  }
}
console.log(JSON.stringify({pairs:6,states:34,glassFullResolutionPairs:64}));
