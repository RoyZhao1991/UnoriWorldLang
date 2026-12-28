// The continuation solver has better seam coverage but a near-singular
// regression. Rebuild only in a disposable compiler, never an author flag.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {cpSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {copyGuidedTree} from '../guided-history.mjs';
import {ROOT} from '../util.mjs';

const archive=join(ROOT,'evidence/continuation');
const [mode='--audit',dir=archive,...only]=process.argv.slice(2);
assert.ok(['--audit','--run','--build','--reference'].includes(mode));
if(mode==='--run'||mode==='--build')assert.notEqual(resolve(dir),archive);
const jobs=['quality','witness','transport','offaxis','sweep','release','cost','native','profile'];
const tmp=mkdtempSync(join(tmpdir(),'wl-continuation-'));
try{
  copyGuidedTree(tmp);
  for(const p of ['examples/ribbon','evidence/edge-optics/solver.patch','evidence/continuation/previous.patch'])
    cpSync(join(ROOT,p),join(tmp,p),{recursive:true});
  const input=readFileSync(join(archive,'previous.patch'));
  execFileSync('git',['apply','--no-index','-R','-'],{cwd:tmp,input});
  for(const [file,hash] of Object.entries({
    'src/ray-focus.mjs':'54488b029fbdb35f7d199cdc5a8fddde283ad8d1111a9dd43609255c1f7677c7',
    'src/solar-search.mjs':'a1a353e980ef81d3fec62d7ced9c3f29a0b51a50ed8b04a3a654b63a56b94a1f',
    'runtime/cinema.js':'8d0506921eb73f2be1c13268c34ef59076f58da5b93c7b5a8c20e80bee2c2645',
    'src/web.mjs':'1f80f4db353e360a03afc6d5ac5e37f7782a8617f5d097f79fb86f18892eb8fc'
  }))assert.equal(createHash('sha256').update(readFileSync(join(tmp,file))).digest('hex'),hash,file);
  const run=(...args)=>execFileSync(process.execPath,args,{cwd:tmp,stdio:'inherit',
    env:{...process.env,WL_TEST_CONTINUATION:'1'}});
  if(mode==='--audit')run('--test','tests/fold-flux-plan.test.mjs');
  for(const id of only.length?only:mode==='--build'?['release']:mode==='--reference'?['quality']:jobs){
    assert.ok(jobs.includes(id));
    const group=['quality','witness','cost','profile'].includes(id)?'continuation':'fold-flux';
    run('tests/'+group+'/'+id+'.mjs',mode,resolve(dir));
  }
}finally{rmSync(tmp,{recursive:true,force:true});}
