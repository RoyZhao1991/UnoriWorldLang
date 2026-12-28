// Production and every existing baseline stay untouched. Rebuild from
// the four archived sources. All historical page and probe hashes must match.
import assert from 'node:assert/strict';
import {baseline} from './archive.mjs';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
export function candidate(variant,library=true){
  assert.ok(['original','base','fused','telemetry','both','certified','transition'].includes(variant));
  const patches=['shadows','bloom','cinema'];
  const {src,run,clean,env}=baseline(['evidence/mesh-relief','evidence/relief-cold']);
  env.WL_PROFILE_CADENCE=['both','telemetry','certified'].includes(variant)?'64':'1';
  const apply=name=>run('git','apply','tests/'+name+'.patch');
  try{
    // Blank context lines in the measured unified diffs have one ASCII
    // space. Restore that marker in the disposable copy before hashing
    // and applying. The checked-in patches have no trailing whitespace.
    for(const name of ['fused','limit','api','transition']){
      const file=join(src,'tests/relief-cost',name+'.patch');
      writeFileSync(file,readFileSync(file,'utf8').replace(/^\n/gm,' \n'));
    }
    if(variant==='transition'){
      apply('relief-cost/transition');
    }else{
      if(variant!=='original')for(const patch of patches)apply('relief-pass/'+patch);
      for(const patch of ['fused','telemetry'])if(variant===patch||variant==='both'||variant==='certified'){
        apply('relief-cost/'+patch);
        patches.push(patch);
      }
      if(variant==='certified')apply('relief-cost/limit');
      if(!['base','original'].includes(variant))apply('relief-cost/gate');
      if(library)apply('relief-cost/api');
    }
    return {src,clean,run,patches};
  }catch(e){clean();throw e;}
}
