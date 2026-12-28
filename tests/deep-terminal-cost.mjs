// Both pages are rebuilt by the compiler. The specialization must
// reproduce the shader-only candidate and its original page digest.
import {compile} from './archive-optics.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {measureMasks,plan,summarize} from './mask-cost.mjs';
import {digest} from './scatter-beam.mjs';
import {ROOT} from './util.mjs';
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
export function build(){
 const file=join(ROOT,'acceptance/07/mirror-deep.wl'),t=performance.now();
 const c=compile(file,{verify:validate,portable:true,terminalDeep:false});
 const compileMs=performance.now()-t;
 assert.ok(c.proof.ok&&c.meta.rayDeep&&c.meta.rayGradients);
 const term=compile(file,{verify:validate,portable:true});
 assert.ok(term.proof.ok&&term.meta.rayDeep);
 assert.equal(c.wgsl,term.wgsl);
 const pages={separate:webPage(c),grouped:webPage(term)};
 const info={source:digest(readFileSync(file)),reference:digest(pages.separate),candidate:digest(pages.grouped)};
 return {info,pages,compileMs};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv[2]){
   const data=await measureMasks(plan(+process.argv[2],+process.argv[3]),build(),['','Space','KeyF','Digit2']);
   console.log(JSON.stringify(data,null,2));summarize([data],8);
 }else{
   const {info}=build(),all={};
   for(const height of [1080,2160]){
     const reports=[1,2].map(round=>{
       const r=JSON.parse(readFileSync(join(ROOT,`evidence/deep/terminal-${height}-${round}.json`)));
       assert.deepEqual(r.info,info);
       assert.deepEqual(r.config,plan(height,round));
       return r;
     });
     const summary=rs=>{
       const {separate:reference,grouped:candidate}=summarize(rs,8);
       return {reference,candidate,ratio:candidate.fps/reference.fps};
     };
     all[height]={all:summary(reports),rounds:reports.map(r=>summary([r]).ratio)};
   }
   console.log(JSON.stringify(all,null,2));
 }
}
