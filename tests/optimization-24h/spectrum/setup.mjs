// Work only in new archive trees. The archived benchmark expectations and
// measurement exports are applied to both trees, the runtime edit to one.
import {setup as snapshot,exec} from '../peers/snapshot.mjs';
import {execFileSync} from 'node:child_process';
import {copyFileSync,readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';

export const base='1d790f27cf7c3d3b9ba70712fc76aa953e030c7a';
export const folder=fileURLToPath(new URL('./',import.meta.url));
// Store empty patch context lines without trailing spaces in the repository.
export const patch=readFileSync(join(folder,'clusters.patch'),'utf8').replace(/^\n/gm,' \n');
export function setup(dir){
  for(const key of ['ref','test']){
    const cwd=snapshot(join(dir,key),base);
    const api=readFileSync(join(cwd,'tests/relief-cost/api.patch'),'utf8').replace(/^\n/gm,' \n');
    execFileSync('git',['apply','-'],{cwd,input:api});
    if(key==='ref'){
      writeFileSync(join(dir,'clusters.patch'),patch,{flag:'wx'});
      copyFileSync(join(folder,'cluster-check.mjs.in'),join(cwd,'tests/relief-pass/cluster-check.mjs'));
      continue;
    }
    const files=exec(cwd,'git','apply','--numstat',join(dir,'clusters.patch')).toString().trim().split('\n');
    assert.deepEqual(files.map(line=>line.split('\t').at(-1)),['runtime/cinema.js']);
    exec(cwd,'git','apply',join(dir,'clusters.patch'));
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  assert.ok(process.argv[2],'Supply a new directory outside the repository');
  setup(resolve(process.argv[2]));
}
