// Frozen compilation, page/content hashes, all records, and deliberate
// negative controls. The default and --audit paths never open a browser.
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {readFileSync,copyFileSync,mkdtempSync,mkdirSync,existsSync,rmSync} from 'node:fs';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
import {sha,unpack} from './storage.mjs';

const [mode='--audit',path,requested='pilot']=process.argv.slice(2);
const capture=mode==='--capture';
assert.ok(capture||mode==='--audit');
assert.ok(['pilot','full'].includes(requested));
const here=fileURLToPath(new URL('./',import.meta.url));
const root=resolve(here,'../../../..');
const base='4fd4459b586396f448fcf64d5dc46704d5749d26';
const archive=readFileSync(join(root,'evidence/optimization-24h/spectrum-gap/graph.json.gz'));
assert.equal(sha(archive),'4b1158d6964f01ba9623312817530fa6e96c1059795031c0d44dbb27e19ecc38');
if(capture){
 assert.ok(path&&!existsSync(path),'use a new directory for a live capture');
 assert.ok(Date.now()>=Number(process.env.START_MS)&&Date.now()<Number(process.env.END_MS)-12000);
 assert.ok(process.env.WL_PEER_MODULES);
}
const dir=mkdtempSync(join(tmpdir(),'wl-graph-'));
const ref=join(dir,'ref');
const run=(script,...args)=>execFileSync(process.execPath,[script+'.mjs',...args],{cwd:dir,encoding:'utf8',
  maxBuffer:8*1024*1024,env:{...process.env,WL_PEER_MODULES:resolve(process.env.WL_PEER_MODULES??'../speed-ref/node_modules')}});
try{
 const inputs=['src','runtime','verify','lib','tests','examples/orbital','examples/equation-orbit','wl.mjs','package.json',
   'LICENSE','LICENSE-EXCEPTION','NOTICE','TRADEMARKS.md','evidence/mesh-relief/initial',
   'evidence/optimization-24h/trials/manifest.json','evidence/optimization-24h/trials/drafts.json.gz',
   ...['three','world'].map(k=>'evidence/optimization-24h/trials/webgpu/04-'+k+'-first.json.gz')];
 const tar=execFileSync('git',['archive',base,...inputs],{cwd:root,maxBuffer:48e6});
 mkdirSync(ref);
 execFileSync('tar',['-xf','-'],{cwd:ref,input:tar});
 for(const file of ['presentation','cases','pilot','gate','replay'])
   copyFileSync(join(here,file+'.mjs'),join(dir,file+'.mjs'));
 const baseline=JSON.parse(run('replay'));
 assert.deepEqual(baseline.textNumericMismatch,[]);
 assert.deepEqual([baseline.steps,baseline.live,baseline.samples,baseline.windowSlide],[949,552,92,76]);
 const series=capture?[requested]:unpack(archive,dir);
 if(!capture)assert.deepEqual(series,['pilot','full']);
 for(const tag of series){
   const folder=capture?resolve(path):join(dir,tag);
   const transcript=run('pilot',capture?'--capture':'--audit',folder,tag);
   if(capture)console.log(transcript);
   const rows=JSON.parse(run('gate',folder,tag));
   assert.equal(rows.length,6);
   console.log(tag,rows.map(({name,frames,distinct,keys,samples,textChanges,liveMiB,checks})=>
    ({name,frames,distinct,keys,samples,textChanges,liveMiB,checks})));
   if(!capture&&tag==='pilot')console.log(run('gate',folder,tag,'--negative').trim());
 }
}finally{rmSync(dir,{recursive:true,force:true});}
