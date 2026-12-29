// Reconstruct compiler output and verify source, input, journal and image
// hashes locally. Browser launch is possible only with explicit --capture.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {copyFileSync,readFileSync,writeFileSync,mkdirSync,mkdtempSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {root,setup as snapshot} from '../../peers/snapshot.mjs';
import {base} from '../../spectrum/setup.mjs';

const [action='--audit',destination]=process.argv.slice(2);
assert.ok(['--audit','--capture'].includes(action));
const live=action==='--capture';
const here=fileURLToPath(new URL('./',import.meta.url));
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const bytes=readFileSync(join(root,'evidence/optimization-24h/spectrum-gap/material-inputs.json.gz'));
assert.equal(digest(bytes),'12165e5c1fc4bf928eb69cb886c10a7df6b61033b25a84078ee463acf96c51d0');
const stored=JSON.parse(gunzipSync(bytes));
assert.equal(stored.base,base);
const sets=[
 ['raw','world,three,babylon','separate'],
 ['same','world','same'],
 ['redundant','three,babylon','separate'],
 ['concrete','three,babylon','separate'],
 ['swapped','world','same']
];
if(live){
 assert.ok(destination&&!existsSync(destination),'--capture needs a new output directory');
 assert.ok(Date.now()>=Number(process.env.START_MS)&&Date.now()<Number(process.env.END_MS));
}
const dir=live?resolve(destination):mkdtempSync(join(tmpdir(),'wl-material-'));
const cwd=join(dir,'probe');
function run(script,...args){
 return execFileSync(process.execPath,[script+'.mjs',...args],{cwd,maxBuffer:4*1024*1024,
   env:{...process.env,WL_COMPARISON_EVIDENCE:join(root,'evidence')+'/'}}).toString();
}
try{
 const ref=snapshot(join(dir,'ref'),base);
 const api=readFileSync(join(ref,'tests/relief-cost/api.patch'),'utf8').replace(/^\n/gm,' \n');
 execFileSync('git',['apply','-'],{cwd:ref,input:api});
 mkdirSync(cwd);
 for(const file of ['proof.mjs','physical.mjs','emit.mjs','contract.mjs','inspect.mjs','diagnostic.mjs'])
   copyFileSync(join(here,file),join(cwd,file));
 const light=join(ref,'tests/mesh-relief/lighting.wgsl');
 for(const name of ['redundant','concrete'])copyFileSync(light,join(cwd,name+'.wgsl'));
 execFileSync('git',['apply','-'],{cwd,input:readFileSync(join(here,'control.patch'),'utf8').replace(/^\n/gm,' \n')});
 for(const script of ['emit','contract','inspect'])run(script);
 const read=name=>JSON.parse(readFileSync(join(cwd,name+'.json')));
 const graphs=read('graph');
 assert.deepEqual(graphs.map(g=>g.equal),[false,true,false]);
 assert.deepEqual(graphs[1].counts,[168,168]);
 assert.equal(graphs[1].hashes[0],graphs[1].hashes[1]);
 const oracle=read('all-samples');
 assert.deepEqual(oracle.map(r=>[r.stat.covered,r.stat.sky,r.stat.misclassified]),[[21,15,0],[36,0,0]]);
 for(const {stat} of oracle){
   assert.equal(stat.differences.length,3);
   for(const x of stat.differences){
     assert.equal(x.c,2);assert.equal(Math.abs(x.world-x.peers),.03125);
   }
 }
 let n=0;
 for(const [label,keys,kind]of sets){
   for(const w of ['1920','3840']){
     for(const key of keys.split(',')){
       const filename=[label,key,w].join('-')+'.json';
       if(!live)writeFileSync(join(cwd,filename),JSON.stringify(stored.data[filename]),{flag:'wx'});
       n++;
     }
     run('diagnostic',live?'record':'audit',label,keys,w,kind);
   }
 }
 assert.equal(n,18);assert.equal(Object.keys(stored.data).length,n);
 const proof=JSON.parse(run('proof'));
 if(!live)assert.deepEqual(proof,stored.summary);
 console.log(JSON.stringify({visits:n,graph:graphs[1].hashes[0],...proof},null,2));
}finally{
 if(!live)rmSync(dir,{recursive:true,force:true});
}
