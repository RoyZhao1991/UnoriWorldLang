// Compile exactly the same authored pixel variance with and without the
// proof that neighbouring normal samples cannot influence any surface.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile} from './archive-optics.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT} from './util.mjs';
import {digest} from './scatter-beam.mjs';
import {measureMasks,plan,summarize} from './mask-cost.mjs';

function build(round){
  const file=join(ROOT,'acceptance/07/mirror-deep.wl');
  const info={source:digest(readFileSync(file)),versions:{}},pages={},compiles={};
  for(const inferVariance of round===1?[false,true]:[true,false]){
    const key=inferVariance?'grouped':'separate',start=performance.now();
    const c=compile(file,{portable:true,verify:validate,inferVariance,terminalDeep:false});
    compiles[key]=performance.now()-start;
    assert.ok(c.proof.ok&&c.meta.rayMedia&&c.meta.rayDeep);
    assert.equal(!!c.meta.rayGradients,!inferVariance);
    pages[key]=webPage(c);
    info.versions[key]={page:digest(pages[key]),shader:digest(c.meta.rayShader),raster:digest(c.wgsl),wasm:c.wasm.length};
  }
  assert.equal(info.versions.grouped.raster,info.versions.separate.raster);
  assert.notEqual(info.versions.grouped.shader,info.versions.separate.shader);
  return {pages,info,compiles,compileMs:compiles.separate+compiles.grouped};
}

export function audit(){
  const {info}=build(1),results={};
  for(const h of [1080,2160]){
    const reports=[1,2].map(r=>{
      const a=JSON.parse(readFileSync(join(ROOT,`evidence/deep/variance-${h}-${r}.json`)));
      assert.deepEqual(a.config,plan(h,r));
      assert.deepEqual(a.info,info);
      assert.ok(a.compiles.grouped>0&&a.compiles.separate>0);
      assert.equal(a.compileMs,a.compiles.grouped+a.compiles.separate);
      return a;
    });
    const aggregate=rs=>{
      const {separate,grouped}=summarize(rs,8);
      return {reference:separate,optimized:grouped,ratio:grouped.fps/separate.fps};
    };
    results[h]={all:aggregate(reports),rounds:reports.map(a=>aggregate([a]).ratio)};
  }
  return results;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(!process.argv[2])console.log(JSON.stringify(audit(),null,2));
  else{
    const config=plan(+process.argv[2],+process.argv[3]),variants=build(config.round);
    const data=await measureMasks(config,variants,['','Space','KeyF','Digit2']);
    data.compiles=variants.compiles;
    console.log(JSON.stringify(data,null,2));
    summarize([data],8);
  }
}
