// The failed-solve retry is deliberately staged in an isolated compiler.
// It cannot change an author program or silently replace a timing baseline.
import {execFileSync} from 'node:child_process';
import {cpSync,symlinkSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {ROOT} from './util.mjs';
import {digest} from './scatter-beam.mjs';
import {restoreOpticalInputs} from './optical-previous.mjs';

export const evidence=join(ROOT,'evidence/differentials');
export async function trial(run){
  const patch=readFileSync(join(evidence,'retry.patch'));
  const tmp=mkdtempSync(join(tmpdir(),'wl-solar-retry-'));
  try{
    for(const name of ['src','runtime','lib','verify','tests','package.json','wl.mjs','LICENSE','LICENSE-EXCEPTION','NOTICE'])
      cpSync(join(ROOT,name),join(tmp,name),{recursive:true});
    restoreOpticalInputs(tmp);
    execFileSync('git',['apply','-'],{cwd:tmp,input:patch});
    for(const name of ['examples','acceptance','evidence'])symlinkSync(join(ROOT,name),join(tmp,name),'dir');
    const {buildOpticalProgram}=await import(pathToFileURL(join(tmp,'tests/optical-programs.mjs')));
    return await run(buildOpticalProgram,digest(patch),tmp);
  }finally{rmSync(tmp,{recursive:true,force:true});}
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const [mode,folder]=process.argv.slice(2);
  if(!['--run','--build','--audit'].includes(mode)||!folder)
    throw Error('provide --build, --run or --audit and a release directory');
  await trial((build,patch,root)=>{
    execFileSync(process.execPath,[join(root,'tests/optical-release.mjs'),mode,resolve(folder)],
      {cwd:root,stdio:'inherit'});
  });
}
