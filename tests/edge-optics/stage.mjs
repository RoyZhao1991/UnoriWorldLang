// Evaluate a solver revision in an isolated compiler. No author-facing
// switch, change to the release compiler or modification of earlier data.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {cpSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {tmpdir} from 'node:os';
import {ROOT} from '../util.mjs';
import {copyGuidedTree} from '../guided-history.mjs';
import {digest} from '../scatter-beam.mjs';

export const archive=join(ROOT,'evidence/edge-optics');
export async function stage(visit){
  const dir=mkdtempSync(join(tmpdir(),'wl-edge-'));
  const original=join(dir,'original'),temp=join(dir,'trial');
  try{
    copyGuidedTree(original);
    cpSync(original,temp,{recursive:true});
    const ribbon='examples/ribbon/main.wl';
    cpSync(join(ROOT,ribbon),join(original,ribbon));
    const patch=readFileSync(join(archive,'solver.patch'));
    execFileSync('git',['apply','--no-index','-'],{cwd:temp,input:patch});
    const {focus}=await import(pathToFileURL(join(original,'tests/focus.mjs')));
    const {webPage}=await import(pathToFileURL(join(original,'src/web.mjs')));
    const {build}=await import(pathToFileURL(join(original,'tests/fold-flux/build.mjs')));
    const trial=await import(pathToFileURL(join(temp,'tests/fold-flux/build.mjs')));
    function edition(id,release=false){
      if(id==='ribbon'){
        const entry=join(original,ribbon),source=readFileSync(entry,'utf8');
        const start=performance.now(),c=focus(source,{entry,release}),compileMs=performance.now()-start;
        assert.deepEqual(c.diags.json(),[]);
        assert.ok(c.proof.ok&&c.report.rayPlan.features.solarSearch==='guided'&&!c.meta.universe.adaptive);
        const page=webPage(c);
        return {page,source,compileMs,info:{source:digest(source),page:digest(page),wasm:digest(c.wasm),
          size:Buffer.byteLength(page),bytes:c.wasm.length}};
      }
      assert.ok(['original','trial','general'].includes(id));
      return (id==='original'?build:trial.build)('triptych',9,id==='general'?'general':'guided',release);
    }
    return await visit(edition,digest(patch),temp);
  }finally{rmSync(dir,{recursive:true,force:true});}
}
