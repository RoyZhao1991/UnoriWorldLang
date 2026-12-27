import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {catalog,search,diagnose,generate} from '../examples/matter/tools/catalog.mjs';
const get=name=>readFileSync(new URL('../examples/matter/src/matter/'+name,import.meta.url),'utf8');
test('discover by structure and substance',()=>{
  for(const [q,ids] of Object.entries({'木材':['LF','EC'],wood:['LF','EC'],'树皮':['CK'],bark:['CK'],'针叶':['CT'],'水膜':['W'],W:['W'],舢板:[]})){
    assert.deepEqual(search(q).map(r=>r.id),ids);
  }
});
test('consistent WL exports and soft limits',()=>{
  assert.equal(get('constants.wl'),generate());
  for(const r of catalog.classes){
    assert.ok(get('surface.wl').includes('pub fn '+r.function+'('));
    assert.equal(r.metal,0);assert.equal(r.clearcoat,0);
    assert.ok(r.rough[0]>=0&&r.rough[0]<r.rough[1]&&r.rough[1]<=1);
    assert.deepEqual(diagnose(r.id,{}),[]);
  }
});
test('liquid and varnish have separate meanings',()=>{
  assert.equal(diagnose('LF',{clearcoat:0.61,rough:0.44}).length,2);
  assert.deepEqual(diagnose('LF',{wet:0.82,coverage:0.23}),[]);
  assert.deepEqual(diagnose('LF',{varnished:true,clearcoat:0.74}),[]);
});
