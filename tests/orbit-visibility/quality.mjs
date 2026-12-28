import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {bind,session} from '../industry-orbit/build.mjs';
import {checkSetup} from '../industry-orbit/verify.mjs';
import {capture} from '../orbit-peer/build.mjs';
import {gate} from '../orbit-optimization/quality.mjs';
import {build,folder,hash} from './build.mjs';

const [mode='--audit',kind='commands',dir=kind==='commands'?join(folder,kind):folder,...widths]=process.argv.slice(2);
assert.ok(['--probe','--pilot','--verify','--audit'].includes(mode));
for(const w of widths.length?widths.map(Number):[1920,3840]){
  const f=await build(w,kind),file=join(dir,'pilot-'+w+'.json');
  if(mode==='--probe'){
    assert.ok(!existsSync(file));mkdirSync(dir,{recursive:true});
    await session(w,f.check,async open=>open('world',async(p,start)=>{
      const setup=await bind('world',p,w,start);
      const frame=await capture(p,w,f.header.controls[0]);
      writeFileSync(file,JSON.stringify({utc:new Date().toISOString(),header:f.header,setup,frame})+'\n',{flag:'wx'});
    }));
  }
  const {header,setup,frame}=JSON.parse(readFileSync(file));
  assert.deepEqual(header,f.header);checkSetup('world',setup);
  assert.deepEqual(setup.device,f.world.device);
  const original=f.world.frames[0];
  assert.deepEqual(frame.state,original.state);
  const hdr=original.hdr===frame.hdr,rgba=original.rgba===frame.rgba;
  console.log(JSON.stringify({w,plan:header.plan,hdr,rgba}));
  if(!(hdr&&rgba)){process.exitCode=1;continue;}
  if(mode==='--audit'||mode==='--verify'){
    try{
      const q=await gate(f,dir,mode==='--verify');
      console.log(JSON.stringify({w,quality:hash(q)}));
    }catch(e){
      if(!e.message.includes('world quality mismatch'))throw e;
      const q=JSON.parse(readFileSync(join(dir,'quality-'+w+'.json')));
      const {frames}=q.runs.world,reference=f.world.frames;
      for(const id of ['three','babylon'])assert.deepEqual(q.runs[id].frames,reference);
      const mismatch=k=>frames.map((x,i)=>JSON.stringify(x[k])===JSON.stringify(reference[i][k])?null:i+1).filter(Boolean);
      console.log(JSON.stringify({w,quality:hash(q),mismatches:['hdr','rgba','state'].map(k=>[k,mismatch(k)])}));
      process.exitCode=1;
    }
  }
}
