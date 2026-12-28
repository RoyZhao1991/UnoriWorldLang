import {mkdtempSync,cpSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {ROOT} from '../util.mjs';
import {validate} from '../../verify/index.mjs';
import assert from 'node:assert/strict';
import {digest} from '../scatter-beam.mjs';

// Both versions are compiled from the same two .wl files. Only the
// compiler's search schedule and std/solve differ.
export async function edition(previous=false){
  const root=previous?mkdtempSync(join(tmpdir(),'wl-equation-')):ROOT;
  try{
    if(previous){
      for(const path of ['src','runtime','verify','lib','wl.mjs','package.json','NOTICE',
        'LICENSE','LICENSE-EXCEPTION','TRADEMARKS.md','tests/equation/search.wl','tests/equation/law.wl'])
        cpSync(join(ROOT,path),join(root,path),{recursive:true});
      execFileSync('git',['apply','--no-index',join(ROOT,'evidence/equation/previous.patch')],{cwd:root});
    }
    const {compile}=await import(join(root,'src/compile.mjs'));
    const {webPage}=await import(join(root,'src/web.mjs'));
    const start=performance.now();
    const c=compile(join(root,'tests/equation/search.wl'),{portable:true,verify:validate});
    assert.deepEqual(c.diags.json(),[]);assert.ok(c.proof.ok);
    const page=webPage(c),compileMs=performance.now()-start;
    return {c,page,compileMs,hash:digest(page)};
  }finally{if(previous)rmSync(root,{recursive:true,force:true});}
}
