import {mkdtempSync,cpSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {ROOT} from '../util.mjs';
import {validate} from '../../verify/index.mjs';
import assert from 'node:assert/strict';
import {digest} from '../scatter-beam.mjs';

// Only isolated copies receive the experimental solver. A source archive
// and the forward patch suffice, without a Git checkout or revision lookup.
async function isolated(patch,run){
  const root=mkdtempSync(join(tmpdir(),'wl-equation-'));
  try{
    for(const path of ['src','runtime','verify','lib','wl.mjs','package.json','NOTICE',
      'LICENSE','LICENSE-EXCEPTION','TRADEMARKS.md','tests/equation/search.wl','tests/equation/law.wl'])
      cpSync(join(ROOT,path),join(root,path),{recursive:true});
    const file=join(ROOT,'evidence/equation',patch+'.patch');
    if(patch==='previous')execFileSync('git',['apply','--no-index',file],{cwd:root});
    else execFileSync('patch',['-p1','-f','-F0','-i',file],{cwd:root});
    return await run(root);
  }finally{rmSync(root,{recursive:true,force:true});}
}
export const withRefinement=run=>isolated('refine',run);

export async function edition(previous=false,grouped=false,refine=false){
  assert.ok(!(previous&&refine),'choose one search edition');
  async function build(root){
    const {compile,separateRecords}=await import(join(root,'src/compile.mjs'));
    const {webPage}=await import(join(root,'src/web.mjs'));
    const start=performance.now();
    const c=compile(join(root,'tests/equation/search.wl'),{portable:true,verify:validate,[separateRecords]:!grouped});
    assert.deepEqual(c.diags.json(),[]);assert.ok(c.proof.ok);
    if(refine&&grouped)assert.equal(c.meta.compute.jobs[0].records,4);
    const page=webPage(c),compileMs=performance.now()-start;
    return {c,page,compileMs,hash:digest(page)};
  }
  if(previous)return isolated('previous',build);
  if(refine)return withRefinement(build);
  return build(ROOT);
}
