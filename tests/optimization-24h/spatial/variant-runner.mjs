// Load the exact historical programs and both compiler versions in a
// disposable directory. Patch only isolated archive copies, including timing hooks and rejected candidates.
import {execFileSync} from 'node:child_process';
import {cpSync,mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export function replay({folder,candidate,revision,paths,modes,files=[],patch,base='a69a09c',nodeArgs=[],siblings=[]}){
  const root=fileURLToPath(new URL('../../../',import.meta.url));
  const mode=process.argv[2]??modes[0];
  if(!modes.includes(mode))throw new Error('choose '+modes.join(', '));
  const scratch=mkdtempSync(resolve(tmpdir(),'wl-spatial-'));
  const hold=resolve(scratch,'hold');
  const git=args=>execFileSync('git',args,{cwd:root,maxBuffer:40*1024**2});
  try{
    const data=git(['archive',base,'src','lib','verify','runtime','wl.mjs','LICENSE','NOTICE','tests/util.mjs',
      'tests/optimization-24h/spatial','examples/afterheat-active','examples/charge-relay',...files]);
    mkdirSync(hold);
    execFileSync('tar',['-xf','-','-C',hold],{input:data});
    for(const plan of [{candidate,revision,paths,patch},...siblings]){
      const variant=resolve(scratch,plan.candidate);
      cpSync(hold,variant,{recursive:true});
      for(const entry of plan.paths??[]){
        const [name,rev]=Array.isArray(entry)?entry:[entry,plan.revision];
        writeFileSync(resolve(variant,name),git(['show',rev+':'+name]));
      }
      for(const url of [plan.patch].flat().filter(Boolean))
        execFileSync('git',['apply',fileURLToPath(url)],{cwd:variant});
    }
    const tests=resolve(hold,'tests/optimization-24h/spatial',folder);
    for(const name of new Set(['sharing',folder])){
      cpSync(fileURLToPath(new URL(name+'/',import.meta.url)),resolve(tests,'..',name),{recursive:true});
    }
    if(folder!=='environment')execFileSync('git',['apply',
      fileURLToPath(new URL('inline/measure.patch',import.meta.url))],{cwd:hold});
    execFileSync(process.execPath,[...nodeArgs,resolve(tests,mode+'.mjs'),...process.argv.slice(3)],{cwd:scratch,stdio:'inherit',env:{...process.env,WL_TEST_VARIANT:candidate,WL_TEST_BASE:base}});
  }finally{
    rmSync(scratch,{recursive:true,force:true});
  }
}
