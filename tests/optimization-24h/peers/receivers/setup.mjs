// Isolated, identical archive roots. Only the candidate gets the proposed
// runtime/compiler change. Both use the frozen harness as a library.
import {setup as snapshot,exec,base} from '../snapshot.mjs';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';
export const patch=fileURLToPath(new URL('./receiver.patch',import.meta.url));
export function setup(dir){
  for(const v of ['ref','test']){
    const cwd=snapshot(join(dir,v),base);
    const api=readFileSync(join(cwd,'tests/relief-cost/api.patch'),'utf8').replace(/^\n/gm,' \n');
    execFileSync('git',['apply','-'],{cwd,input:api});
    if(v==='test')exec(cwd,'git','apply',patch);
  }
}
if(import.meta.url===pathToFileURL(process.argv[1]).href){
  assert.ok(process.argv[2]);
  setup(resolve(process.argv[2]));
}
