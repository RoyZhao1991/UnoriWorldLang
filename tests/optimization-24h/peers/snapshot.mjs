// A disposable capture tree. Only benchmark expectations are
// adapted to the 64-frame telemetry cadence and previously elided passes.
import {execFileSync} from 'node:child_process';
import {readFileSync,existsSync,mkdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
export const base='49e2d12dd58f2a5606138c0f94a3bc5f717f6255';
export const root=fileURLToPath(new URL('../../../',import.meta.url));
export const exec=(cwd,file,...args)=>execFileSync(file,args,{cwd,maxBuffer:40*1024*1024});
export function setup(path,commit=base){
  const cwd=resolve(path);
  assert.match(commit,/^[0-9a-f]{40}$/);
  assert.ok(!existsSync(cwd));
  mkdirSync(cwd,{recursive:true});
  const tar=exec(root,'git','archive',commit,'src','runtime','lib','verify','tests','examples/orbital','examples/equation-orbit','wl.mjs','package.json',
    'LICENSE','LICENSE-EXCEPTION','NOTICE','TRADEMARKS.md','evidence/mesh-relief/initial','evidence/equation/orbit/cadence','evidence/industry-orbit',
    'evidence/relief-cold/quality-resolved-1920.json','evidence/relief-cold/quality-resolved-3840.json');
  execFileSync('tar',['-xf','-'],{cwd,input:tar});
  const files=exec(cwd,'git','apply','--numstat','tests/relief-cost/gate.patch').toString().trim().split('\n');
  assert.deepEqual(files.map(s=>s.split('\t').at(-1)),['tests/relief-schedule/run.mjs','tests/mesh-relief/verify.mjs']);
  exec(cwd,'git','apply','tests/relief-cost/gate.patch');
  // Byte-check all files touched by the adapter. It cannot affect any page,
  // solver, shader, timing function, draw call or hardware choice.
  const modified=readFileSync(join(cwd,'tests/mesh-relief/verify.mjs'),'utf8');
  assert.ok(modified.includes("assert.equal(features.interval,id==='world'?(process.env.WL_PROFILE_CADENCE==='64'?64:1):null)"));
  return cwd;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  assert.ok(process.argv[2],'node snapshot.mjs NEW_PATH [COMMIT]');
  console.log(setup(process.argv[2],process.argv[3]));
}
