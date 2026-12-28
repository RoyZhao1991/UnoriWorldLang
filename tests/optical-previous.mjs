// Rebuild the six pre-guidance inputs in a disposable copy before applying
// any archived experiment. A source distribution needs no Git history.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {restoreGuidedInputs} from './guided-history.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
export function restoreOpticalInputs(tmp){
  assert.notEqual(realpathSync(tmp),realpathSync(root));
  restoreGuidedInputs(tmp);
  const input=readFileSync(join(root,'evidence/fold-flux/previous.patch'));
  execFileSync('git',['apply','--no-index','-'],{cwd:tmp,input});
  // Check whole files, including unchanged lines outside the diff hunks.
  const h=createHash('sha256');
  for(const file of ['src/link.mjs','src/ray-differential.mjs','src/ray-focus.mjs',
    'src/ray-plan.mjs','src/ray-shading.mjs','tests/focus.mjs']){
    h.update(readFileSync(join(tmp,file)));
  }
  assert.equal(h.digest('hex'),'7032e9db03acfe5a56019968da9bb279f5e0c5623fca05cf6b47b72dcb882476',
    'Optical replay inputs differ from 5fe2be4');
}
