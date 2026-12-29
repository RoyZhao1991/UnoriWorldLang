// Diagnostic only. Both compilers are unpacked outside the working tree.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {cpSync,mkdirSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {replay} from './replay.mjs';
import {boundaries} from './boundaries.mjs';

const root=process.argv[2]?resolve(process.argv[2]):fileURLToPath(new URL('../../../../',import.meta.url));
const scratch=mkdtempSync(resolve(tmpdir(),'worldlang-correction-'));
const dir=resolve(scratch,'candidate');
const ref='a69a09c';
const options={cwd:root,maxBuffer:30*1024**2};
const file=name=>fileURLToPath(new URL(name,import.meta.url));
const sha=path=>createHash('sha256').update(readFileSync(path)).digest('hex');
const importAt=(root,name)=>import(pathToFileURL(resolve(root,name)));
try{
  const original=resolve(scratch,'reference');
  const data=execFileSync('git',['archive',ref,'src','lib','runtime','verify','wl.mjs','LICENSE','NOTICE',
    'examples/charge-relay','tests/retain-circuit','tests/spatial-author'],options);
  mkdirSync(original);
  execFileSync('tar',['-xf','-','-C',original],{input:data});
  cpSync(original,dir,{recursive:true});
  execFileSync('git',['apply',file('one-correction.patch')],{cwd:dir});
  const source=[original,dir].map(d=>sha(resolve(d,'src/network.mjs')));
  assert.deepEqual(source,['eee7efa0bd18f054ab7952cacd2fef06a97f830bac43b22bb89aeb74e1f8e395',
    'd60e7904a809604fea192b4692bcc834c25216019f994d00c0be07e53a73729b']);
  const {compile:old}=await importAt(original,'src/compile.mjs');
  const {compile:next}=await importAt(dir,'src/compile.mjs');
  const {instantiate}=await importAt(original,'wl.mjs');
  const {ports}=await importAt(original,'runtime/ports.js');
  const ctx={old,next,instantiate,ports,root:original};
  console.log(JSON.stringify({ref,source,...replay(ctx),...boundaries(ctx)}));
}finally{
  rmSync(scratch,{recursive:true,force:true});
}
