// Standalone reproduction check. Use a new shallow delivery directory with
// no .git metadata, no symlinks into this tree, and only test dependencies.
import {execFileSync} from 'node:child_process';
import {mkdtempSync,cpSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {ROOT} from '../util.mjs';
import assert from 'node:assert/strict';

const temp=mkdtempSync(join(tmpdir(),'wl-relief-package-'));
const env={...process.env,GIT_CEILING_DIRECTORIES:temp,
  WL_PEER_MODULES:resolve(process.env.WL_PEER_MODULES??'../speed-ref/node_modules')};
const run=(...args)=>execFileSync(process.execPath,args,{cwd:temp,stdio:'inherit',env});
try{
  for(const name of ['LICENSE','LICENSE-EXCEPTION','NOTICE','TRADEMARKS.md','package.json','wl.mjs',
    'src','runtime','lib','verify','tests','examples/orbital','examples/equation-orbit',
    'evidence/mesh-relief','evidence/relief-cold','evidence/relief-pass','evidence/relief-schedule',
    'evidence/relief-cost','evidence/sprint-orbit-base','evidence/orbit-edit/first']){
    cpSync(join(ROOT,name),join(temp,name),{recursive:true,filter:p=>!p.endsWith('.log')});
  }
  assert.ok(!existsSync(join(temp,'.git')));
  run('tests/relief-cost/current.mjs');
  run('tests/relief-cost/browser.mjs','audit');
  run('tests/relief-cost/history.mjs');
  run('tests/relief-cost/run.mjs','stages','base');
  run('tests/relief-cost/run.mjs','stages','certified');
  run('tests/relief-cost/joint.mjs','audit');
  run('tests/relief-cost/joint.mjs','audit','repeat');
  run('--test','tests/relief-pass/candidates.test.mjs');
}finally{rmSync(temp,{recursive:true,force:true});}
