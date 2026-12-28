// Isolate candidates from the production compiler and all older archives.
// The reference renderer, input order, timing probes and HDR check stay fixed.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {cpSync,existsSync,mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {ROOT} from '../util.mjs';

const [action='audit',list='shadows,bloom,cinema',folder,rounds='3']=process.argv.slice(2);
assert.ok(['quality','check','record','audit','profile'].includes(action));
const names=list.split(',');
assert.ok(names.length&&names.every(n=>['shadows','bloom','cinema'].includes(n)));
assert.equal(new Set(names).size,names.length);
const out=folder?resolve(folder):join(ROOT,'evidence/relief-pass',names.join('-'));
const src=mkdtempSync(join(tmpdir(),'wl-pass-'));
const env={...process.env,GIT_CEILING_DIRECTORIES:src};
if(env.WL_PEER_MODULES)env.WL_PEER_MODULES=resolve(env.WL_PEER_MODULES);
const run=(cmd,...args)=>execFileSync(cmd,args,{cwd:src,stdio:'inherit',env});
try{
  for(const name of ['LICENSE','LICENSE-EXCEPTION','NOTICE','TRADEMARKS.md','src','runtime','lib','verify','package.json','wl.mjs','tests',
    'evidence/mesh-relief','evidence/relief-cold','examples/orbital','examples/equation-orbit']){
    cpSync(join(ROOT,name),join(src,name),{recursive:true,filter:p=>!p.endsWith('.png')});
  }
  for(const n of names){
    const file=join(src,'tests/relief-pass',n+'.patch');
    assert.ok(existsSync(file),file);
    run('git','apply','--check',file);
    run('git','apply',file);
  }
  if(action==='profile'){
    run(process.execPath,'--test','--test-concurrency=1','tests/profile-output.browser.test.mjs');
  }else{
    if(action==='quality'){
      mkdirSync(out,{recursive:true});
      run(process.execPath,'tests/relief-cold/quality.mjs','record','resolved',out);
    }
    run(process.execPath,'tests/relief-schedule/run.mjs',action==='quality'?'check':action,out,rounds,list);
  }
}finally{
  rmSync(src,{recursive:true,force:true});
}
