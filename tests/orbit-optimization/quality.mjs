import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {ROOT} from '../util.mjs';
import {session as host} from '../orbit-peer/host.mjs';
import {bind,session} from '../industry-orbit/build.mjs';
import {checkSetup} from '../industry-orbit/verify.mjs';
import {build,ids,hash,trace} from './build.mjs';
export const folder=join(ROOT,'evidence/orbit-optimization');
export const serve=id=>id==='babylon'?host:session;

// Reuse the frame and draw observer from the independent GPU diagnostic.
// Timing from a quality run is never used in any performance comparison.
export async function gate(f,dir,record=false){
  const {w,world,header}=f,file=join(dir,'quality-'+w+'.json');
  if(record){
    assert.ok(!existsSync(file));mkdirSync(dir,{recursive:true});
    const runs={};
    for(const id of ids){
      await serve(id)(w,f.check,async open=>open(id,async(p,start)=>{
        const setup=await bind(id,p,w,start);checkSetup(id,setup);
        const bytes=await p.ev('orbitBytes()');
        const {frames,work,states}=await p.ev('('+trace+')(...'+JSON.stringify([header.controls,true,w])+')',180000);
        assert.deepEqual(states,frames.map(r=>r.state));
        for(const r of work)assert.deepEqual(r.passes,world.passes);
        const mismatch=frames.filter((v,i)=>hash(v)!==hash(world.frames[i])).length;
        console.log({w,id,mismatch,frames:frames.length});
        runs[id]={...setup,bytes,frames,checked:work.length,passes:work[0].passes};
      }),process.env.WL_PEER_MODULES);
    }
    writeFileSync(file,JSON.stringify({header,utc:new Date().toISOString(),runs})+'\n',{flag:'wx'});
  }
  const data=JSON.parse(readFileSync(file));
  assert.deepEqual(data.header,header);
  for(const id of ids){
    const run=data.runs[id];
    checkSetup(id,run);assert.ok(run.bytes.complete&&run.bytes.liveBytes>0);
    assert.deepEqual(run.device,world.device);
    assert.deepEqual(run.frames,world.frames,id+' quality mismatch');
    assert.deepEqual(run.passes,world.passes);
    assert.equal(run.checked,world.frames.length);
  }
  return data;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const [mode='--audit',dir=folder,...widths]=process.argv.slice(2);
  assert.ok(['--verify','--audit'].includes(mode));
  for(const w of widths.length?widths.map(Number):[1920,3840]){
    const f=await build(w,'constants');
    const q=await gate(f,dir,mode==='--verify');
    console.log({w,quality:hash(q)});
  }
}
