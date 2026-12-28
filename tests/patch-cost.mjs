// Before this change reflected patches failed compilation. Compare the
// author-written indexed equivalent with the exact same fold coordinates.
// This comparison measures the cost of formula geometry, not an engine race.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {source,reference,build} from './patch-rays.mjs';
import {webPage} from '../src/web.mjs';
import {ROOT} from './util.mjs';
import {digest} from './scatter-beam.mjs';
import {pairedTiming} from './paired-timing.mjs';

const [action,dir=join(ROOT,'evidence/patchrays')]=process.argv.slice(2);
const mesh=reference(source).replace('1.8-1.2*f32(j)','1.8-3.6*(f32(j)/3.0)').replaceAll('x-1.2','1.8-3.6*w');
const sources={patch:source,mesh},keys=['KeyV','KeyC','KeyV','KeyC'];
const pages={},info={},compileMs={};
for(const key of ['mesh','patch']){
  const t=performance.now(),c=build(sources[key]);
  compileMs[key]=performance.now()-t;
  assert.ok(c.proof.ok&&!c.meta.universe.adaptive);
  const page=pages[key]=webPage(c);
  info[key]={source:digest(sources[key]),wasm:digest(c.wasm),page:digest(page),
    bytes:c.wasm.length,pageBytes:Buffer.byteLength(page)};
}
const {measure,check}=pairedTiming({
  names:['mesh','patch'],pages,info,compileMs,keys,faces:14,
  resources(id,s,base){
    if(id==='patch'){
      assert.equal(s.gpu,base.gpu+1284);
      assert.equal(s.patches.rayReadbacks,1);assert.equal(s.patches.generated,2);
      assert.equal(s.host,9686);
    }else{
      assert.equal(s.patches,null);assert.equal(s.gpu,base.gpu);
    }
  },
  compare:(d,k,w)=>assert.ok(d.ulps<=1&&d.changed<w)
});
for(const w of [1920,3840]){
  if(action==='run')mkdirSync(dir,{recursive:true});
  const path=join(dir,'fold-'+w+'.json');
  const data=action==='run'?await measure(w):JSON.parse(readFileSync(path));
  const result=check(data,w);
  if(action==='run')writeFileSync(path,JSON.stringify(data)+'\n',{flag:'wx'});
  console.log(JSON.stringify(result));
}
