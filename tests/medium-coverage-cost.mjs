// Four independent evaluations and the production rank coalescing use
// exactly the same optics, resolution, scene, sample order and inputs.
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
import {replaceShader} from './mirror-archive.mjs';

export function build(){
  const file=join(ROOT,'acceptance/07/mirror-perforated.wl'),start=performance.now();
  const c=compile(file,{portable:true,verify:validate});
  const compileMs=performance.now()-start;
  assert.ok(c.proof.ok&&c.meta.rayMedia);
  const separate=replaceShader(c,s=>{
    assert.equal(s.split('rayEnd=4u;').length,3);
    return s.replaceAll('rayEnd=4u;','rayEnd=rayRank+1u;');
  });
  const pages={separate:webPage(separate),grouped:webPage(c)};
  return {pages,compileMs,info:{source:digest(readFileSync(file)),separate:digest(pages.separate),grouped:digest(pages.grouped)}};
}

export function audit(){
  const {info}=build(),result={};
  for(const height of [1080,2160]){
    const reports=[1,2].map(r=>{
      const a=JSON.parse(readFileSync(join(ROOT,`evidence/perforation/panes-${height}-${r}.json`)));
      assert.deepEqual(a.config,plan(height,r));
      assert.deepEqual(a.info,info);
      return a;
    });
    result[height]={all:summarize(reports),rounds:reports.map(a=>summarize([a]))};
  }
  return result;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(!process.argv[2])console.log(JSON.stringify(audit(),null,2));
  else{
    const data=await measureMasks(plan(+process.argv[2],+process.argv[3]),build(),['','Space','KeyB','KeyC']);
    console.log(JSON.stringify(data,null,2));
    summarize([data]);
  }
}
