import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {bind,session} from '../industry-orbit/build.mjs';
import {capture} from '../orbit-peer/build.mjs';
import {build} from './build.mjs';
import {ROOT} from '../util.mjs';
const [mode='--audit',dir=join(ROOT,'evidence/orbit-optimization'),...widths]=process.argv.slice(2);
assert.ok(['--probe','--audit'].includes(mode));
for(const w of widths.length?widths.map(Number):[1920,3840]){
  const f=await build(w),file=join(dir,'pilot-'+w+'.json');
  if(mode==='--probe'){
    assert.ok(!existsSync(file));mkdirSync(dir,{recursive:true});
    await session(w,f.check,async open=>open('world',async(p,start)=>{
      const {device,features}=await bind('world',p,w,start);
      const frame=await capture(p,w,f.header.controls[0]);
      writeFileSync(file,JSON.stringify({utc:new Date().toISOString(),header:f.header,device,features,frame})+'\n',{flag:'wx'});
    }));
  }
  const {header,device,frame}=JSON.parse(readFileSync(file));
  assert.deepEqual(header,f.header);assert.deepEqual(device,f.world.device);
  const original=f.world.frames[0];
  assert.deepEqual(frame.state,original.state);
  const hdr=original.hdr===frame.hdr,rgba=original.rgba===frame.rgba;
  console.log(JSON.stringify({w,hdr,rgba,frame,baseline:original}));
  if(!(hdr&&rgba))process.exitCode=1;
}
