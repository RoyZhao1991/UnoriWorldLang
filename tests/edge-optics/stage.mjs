// Evaluate a solver revision in an isolated compiler. No author-facing
// switch, change to the release compiler or modification of earlier data.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {cpSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {tmpdir} from 'node:os';
import {ROOT} from '../util.mjs';
import {focus} from '../focus.mjs';
import {webPage} from '../../src/web.mjs';
import {build} from '../fold-flux/build.mjs';
import {digest} from '../scatter-beam.mjs';

export const archive=join(ROOT,'evidence/edge-optics');
export async function stage(visit){
  const temp=mkdtempSync(join(tmpdir(),'wl-edge-'));
  try{
    for(const path of ['src','runtime','verify','lib','wl.mjs','tests','package.json','LICENSE',
      'LICENSE-EXCEPTION','NOTICE','TRADEMARKS.md','acceptance/07','evidence/architecture'])
      cpSync(join(ROOT,path),join(temp,path),{recursive:true});
    const patch=readFileSync(join(archive,'solver.patch'));
    execFileSync('git',['apply','--no-index','-'],{cwd:temp,input:patch});
    const trial=await import(pathToFileURL(join(temp,'tests/fold-flux/build.mjs')));
    function edition(id,release=false){
      if(id==='ribbon'){
        const entry=join(ROOT,'examples/ribbon/main.wl'),source=readFileSync(entry,'utf8');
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
  }finally{rmSync(temp,{recursive:true,force:true});}
}
