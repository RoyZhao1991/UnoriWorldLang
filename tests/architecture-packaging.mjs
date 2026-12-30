// Fixed test inputs. An update adds a manifest, it never rewrites a prior one.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';

const root=fileURLToPath(new URL('../',import.meta.url));
export const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
// The archive-only checks do not import any code from the live compiler.
export const read=name=>JSON.parse(readFileSync(join(root,'evidence/architecture',name+'.json')));
export const currentEnvelope='ed83cb1';
export const envelopes={
  be8342a:{
    revision:'be8342a0ae8b7d310db808619d3099f8bf3a062a',
    path:'evidence/architecture/packaging.json',
    sha:'9126091e00af2ea7ec01c9c888f1a544d838cd2039ea8ce9d23b0d88cb2d3b61'
  },
  ed83cb1:{
    revision:'ed83cb1ea79ad4c34f3f4b101da102d992e6895a',
    path:'tests/fixtures/architecture-packaging-ed83cb1.json',
    sha:'c5816207301524c3511ee42ef16ef8a37eb9a3304d0bdcf70d50c450bfaaf5eb'
  }
};

export function checkEnvelope(bytes,expected,targets){
  assert.equal(digest(bytes),expected,'immutable packaging file changed');
  const pack=JSON.parse(bytes);
  assert.deepEqual(Object.keys(pack).sort(),['pages','priorHash','records']);
  assert.equal(pack.priorHash,digest(JSON.stringify(targets)));
  assert.deepEqual(Object.keys(pack.pages).sort(),Object.keys(targets).sort());
  const joined=structuredClone(targets);
  for(const [file,pair] of Object.entries(pack.pages)){
    assert.deepEqual(Object.keys(pair).sort(),['debug','release'],file);
    for(const [kind,item] of Object.entries(pair)){
      assert.deepEqual(Object.keys(item).sort(),['bytes','page'],file+' '+kind);
      assert.match(item.page,/^[a-f0-9]{64}$/);
      assert.ok(Number.isSafeInteger(item.bytes)&&item.bytes>0);
      Object.assign(joined[file][kind],item);
    }
  }
  assert.equal(digest(JSON.stringify(joined)),pack.records,'packaging records do not match');
  return pack;
}
export function loadEnvelope(key,targets){
  assert.ok(Object.hasOwn(envelopes,key),'unknown frozen packaging revision');
  const {path,sha}=envelopes[key];
  return checkEnvelope(readFileSync(join(root,path)),sha,targets);
}

// Import the reference interface and compiler from one snapshot so their
// module-local Symbol agrees. Do not stage the current editor or its assets.
export async function replayEnvelope(key,targets,run){
  const pack=loadEnvelope(key,targets);
  const paths=['src','lib','runtime','verify','NOTICE','LICENSE','package.json',
    'tests/architecture-build.mjs','tests/archive-optics.mjs','tests/fixtures/dielectric-2026.wgsl',
    'examples/shared','examples/imported/mesh2.wlrig',...new Set(Object.keys(targets).map(dirname))];
  const dir=mkdtempSync(join(tmpdir(),'wl-packaging-'));
  try{
    const input=execFileSync('git',['archive','--format=tar',envelopes[key].revision,'--',...paths],
      {cwd:root,maxBuffer:96<<20});
    execFileSync('tar',['xf','-'],{cwd:dir,input});
    const {toolchain}=await import(pathToFileURL(join(dir,'tests/architecture-build.mjs')));
    const {build}=await toolchain(dir,{historical:true});
    return await run(build,pack);
  }finally{rmSync(dir,{recursive:true,force:true});}
}
