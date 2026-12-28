import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {ROOT} from '../util.mjs';
import {candidate} from './candidate.mjs';

const [action='check',variant='base',folder]=process.argv.slice(2);
assert.ok(['probe','stages','quality','check','transition'].includes(action));
const root=folder?resolve(folder):join(ROOT,'evidence/relief-cost');
const out=variant==='base'?join(ROOT,'evidence/relief-pass/shadows-bloom-cinema'):join(root,variant);
const {run,clean,patches}=candidate(action==='transition'?'transition':variant,false);
const node=(...args)=>run(process.execPath,...args);
try{
  if(action==='quality'){
    assert.notEqual(variant,'base');
    mkdirSync(out,{recursive:true});
    node('tests/relief-cold/quality.mjs','record','resolved',out);
  }
  if(action==='transition')node('tests/relief-pass/cinema-check.mjs','--combined');
  else if(['probe','stages'].includes(action))node('tests/relief-cost/profile.mjs',action,variant,root,out);
  else node('tests/relief-schedule/run.mjs','check',out,3,patches.join(','));
}finally{clean();}
