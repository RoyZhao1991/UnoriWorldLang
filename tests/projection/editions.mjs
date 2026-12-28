import {cpSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import {build} from '../fold-flux/build.mjs';
import {digest} from '../scatter-beam.mjs';
import {ROOT} from '../util.mjs';

export async function editions(release=false,patches=[]){
  const trace=build('triptych',9,'guided',release);
  const tmp=mkdtempSync(join(tmpdir(),'wl-map-'));
  try{
    for(const path of ['src','runtime','verify','lib','wl.mjs','tests','package.json','LICENSE',
      'LICENSE-EXCEPTION','NOTICE','TRADEMARKS.md','acceptance/07','evidence/architecture'])
      cpSync(join(ROOT,path),join(tmp,path),{recursive:true});
    const input=readFileSync(join(ROOT,'evidence/projection/solver.patch'));
    execFileSync('git',['apply','--no-index','-'],{cwd:tmp,input});
    const extra=process.env.WL_FIELD==='1'?readFileSync(join(ROOT,'evidence/projection/field.patch')):null;
    if(extra)execFileSync('git',['apply','--no-index','-'],{cwd:tmp,input:extra});
    const revisions=patches.map(file=>{
      const trial=readFileSync(file);
      execFileSync('git',['apply','--no-index','-'],{cwd:tmp,input:trial});
      return digest(trial);
    });
    const {focus}=await import(join(tmp,'tests/focus.mjs'));
    const {webPage}=await import(join(tmp,'src/web.mjs'));
    const entry=join(tmp,'acceptance/07/functions/triptych/main.wl');
    const c=focus(trace.source,{entry,release,lowering:{analytic:true,scalar:true,groups:true,project:true}});
    assert.deepEqual(c.diags.json(),[]);
    assert.ok(c.proof.ok&&!c.meta.universe.adaptive);
    assert.equal(c.report.rayPlan.budgets.raySunPaths,9);
    assert.equal(c.meta.rayProjection.length,3);
    const projected=webPage(c);
    return {pages:{trace:trace.page,projected},info:{trace:trace.info,source:digest(trace.source),
      projected:{page:digest(projected),size:Buffer.byteLength(projected),wasm:digest(c.wasm),bytes:c.wasm.length},patch:digest(input),...(revisions.length?{revisions}:{}),...(extra?{field:digest(extra)}:{})}};
  }finally{rmSync(tmp,{recursive:true,force:true});}
}
