// All edits are applied only to a throwaway copy. The normal WL compiler
// and archived GPU data are never written by the trial.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {cpSync,mkdirSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {check} from './check.mjs';

const [mode='--audit',folder,...extra]=process.argv.slice(2);
assert.ok(['--audit','--run'].includes(mode)&&!extra.length&&(mode!=='--run'||folder),
  'use --audit [folder] or --run new-folder');
const root=fileURLToPath(new URL('../../',import.meta.url));
const archive=join(root,'evidence/projected-disk'),baseline=join(root,'evidence/solar-chart');
const target=folder?resolve(folder):archive;
function checked(dir,file,expected){
  const b=readFileSync(join(dir,file));
  assert.equal(createHash('sha256').update(b).digest('hex'),expected,file);
  return b;
}
const patch=checked(archive,'trial.patch','4381b0c3037004357b27ddd089d9a2b11c920975b09ae78dc18ec0a822adb8ac');
checked(baseline,'quality.json','c336236f245962de429141dc812c704f5145fb505021711aa9c2f82eee903d9e');
checked(baseline,'holdout.json','943714296821839b53aba9501e012345a00db514efdcfbecfca930e4527c10ba');
if(target===archive){
  checked(archive,'quality.json','9cc308ae5732bf4268a8b157c7c107915355376fabed466e21918bb713c51e16');
  checked(archive,'holdout.json','d634d10e1fd4eaa014a7cc62909a94a257082340c66896803692ea55da1c20a5');
}
if(mode==='--run')mkdirSync(target);
const tmp=mkdtempSync(join(tmpdir(),'wl-projected-disk-'));
try{
  for(const name of ['src','lib','runtime','tests','verify','acceptance/07','wl.mjs','package.json',
    'LICENSE','LICENSE-EXCEPTION','NOTICE','TRADEMARKS.md','evidence/architecture'])
    cpSync(join(root,name),join(tmp,name),{recursive:true});
  execFileSync('git',['apply','--no-index','-'],{cwd:tmp,input:patch});
  for(const suite of ['quality','holdout']){
    // Recompile the four programs and check source, page and Wasm digests,
    // controls, non-fallback adapter and full-frame equivalence in each run.
    execFileSync(process.execPath,['tests/solar-disk.mjs',mode,join(target,suite+'.json'),suite,'explicit','current'],
      {cwd:tmp,stdio:['ignore','ignore','inherit']});
  }
  const ref=await import(pathToFileURL(join(tmp,'tests/solar-disk-reference.mjs')));
  console.log(JSON.stringify(check(ref,baseline,target,target===archive)));
}finally{
  rmSync(tmp,{recursive:true,force:true});
}
