// Load the exact historical programs and both compiler versions in a
// disposable directory. The candidate contains only the stated Git blobs.
import {execFileSync} from 'node:child_process';
import {cpSync,mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export function replay({folder,candidate,revision,paths,modes,files=[],patch}){
  const root=fileURLToPath(new URL('../../../',import.meta.url));
  const base='a69a09c',mode=process.argv[2]??modes[0];
  if(!modes.includes(mode))throw new Error('choose '+modes.join(', '));
  const scratch=mkdtempSync(resolve(tmpdir(),'wl-spatial-'));
  const hold=resolve(scratch,'hold'),variant=resolve(scratch,candidate);
  const git=args=>execFileSync('git',args,{cwd:root,maxBuffer:40*1024**2});
  try{
    const data=git(['archive',base,'src','lib','verify','runtime','wl.mjs','LICENSE','NOTICE','tests/util.mjs',
      'tests/optimization-24h/spatial','examples/afterheat-active','examples/charge-relay',...files]);
    mkdirSync(hold);
    execFileSync('tar',['-xf','-','-C',hold],{input:data});
    cpSync(hold,variant,{recursive:true});
    for(const name of paths)writeFileSync(resolve(variant,name),git(['show',revision+':'+name]));
    if(patch)execFileSync('git',['apply',fileURLToPath(patch)],{cwd:variant});
    const tests=resolve(hold,'tests/optimization-24h/spatial',folder);
    for(const name of new Set(['sharing',folder])){
      cpSync(fileURLToPath(new URL(name+'/',import.meta.url)),resolve(tests,'..',name),{recursive:true});
    }
    execFileSync(process.execPath,[resolve(tests,mode+'.mjs'),...process.argv.slice(3)],{cwd:scratch,stdio:'inherit',env:{...process.env,WL_TEST_VARIANT:candidate}});
  }finally{
    rmSync(scratch,{recursive:true,force:true});
  }
}
