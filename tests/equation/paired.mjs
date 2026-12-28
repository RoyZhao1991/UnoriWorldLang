// Historical witnesses bind the complete page and compute routine, including
// allocation code. Restore that allocator only in a temporary source tree.
// No source, metadata or evidence in the working tree is changed.
import {cpSync,mkdtempSync,readFileSync,rmSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {ROOT} from '../util.mjs';

function version(root){
  return createHash('sha256').update(readFileSync(join(root,'runtime/compute.js'))).digest('hex');
}
const paired='b2791e7e3b92a953b082a4eb00d665444aeed392868f2002f18b9b9b3e5ea990';
export const archived=version(ROOT)===paired;
export function replay(cmd,args){
  if(archived)return execFileSync(cmd,args,{cwd:ROOT,stdio:'inherit'});
  const root=mkdtempSync(join(tmpdir(),'wl-paired-'));
  try{
    for(const file of ['src','tests','runtime','verify','lib','wl.mjs','package.json',
      'NOTICE','LICENSE','LICENSE-EXCEPTION','TRADEMARKS.md'])
      cpSync(join(ROOT,file),join(root,file),{recursive:true});
    for(const dir of ['evidence','examples','acceptance','docs'])
      symlinkSync(join(ROOT,dir),join(root,dir),'dir');
    execFileSync('git',['apply','--no-index',join(ROOT,'evidence/equation/paired-layout.patch')],{cwd:root});
    assert.equal(version(root),paired,'unrecognized historical allocator');
    execFileSync(cmd,args,{cwd:root,stdio:'inherit'});
  }finally{rmSync(root,{recursive:true,force:true});}
}
if(resolve(process.argv[1]??'')===fileURLToPath(import.meta.url)){
  assert.ok(process.argv.length>2,'supply a verification script');
  replay(process.execPath,process.argv.slice(2));
}
