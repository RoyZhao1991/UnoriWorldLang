// Pin both author program and browser driver to one clean revision. Only
// the experimental rendering schedule differs. Verify the submission
// count at both sizes without ever installing an observer on timing pages.
import {setup,exec} from '../snapshot.mjs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
export const revision='6805a5ea3387a96a8fe5b16e4ec9fab367aec436';
export const patch=fileURLToPath(new URL('./split.patch',import.meta.url));
export const digest=s=>createHash('sha256').update(s).digest('hex');
export const widths=[1920,3840],names=['base','split'];
export function prepare(root){
  for(const variant of names){
    const cwd=setup(join(root,variant),revision);
    if(variant==='split')exec(cwd,'git','apply',patch);
  }
}
export async function probe(root,record){
  for(const name of names){
    const src=join(root,name);
    const {build,session,bind,sequence}=await import(pathToFileURL(join(src,'tests/industry-orbit/build.mjs')));
    for(const w of widths){
      const {pages,info}=build(w,false);
      const expected=name==='split'?2:1;
      const file=join(root,'dispatch-'+name+'-'+w+'.json');
      if(record)await session(w,pages,async open=>{
        await open('world',async(p,start)=>{
          const setup=await bind('world',p,w,start);
          const result=await p.ev(`(async()=>{
            const q=app.device.queue,submit=q.submit,counts=[];
            let total=0;
            q.submit=function(list){total++;return submit.call(this,list)};
            try{
              for(const key of ${JSON.stringify(sequence)}){
                total=0;
                app.draw(key);
                counts.push(total);
                if(counts.length%8===0)await q.onSubmittedWorkDone();
              }
              await q.onSubmittedWorkDone();
              return {counts,state:app.state(),errors:wl.renderer.errors??[]};
            }finally{q.submit=submit}
          })()`,90000);
          const data={setup,info,result,errors:p.errors(),utc:new Date().toISOString()};
          writeFileSync(file,JSON.stringify(data)+'\n',{flag:'wx'});
        });
      });
      const data=JSON.parse(readFileSync(file));
      assert.deepEqual(data.info,info);
      assert.deepEqual(data.result.counts,sequence.map(()=>expected));
      assert.deepEqual(data.result.errors,[]);
      assert.deepEqual(data.errors,[]);
      const base=JSON.parse(readFileSync(join(root,'dispatch-base-'+w+'.json')));
      assert.deepEqual(data.setup.device,base.setup.device);
      assert.equal(data.setup.features.interval,64);
      assert.deepEqual(data.result.state,base.result.state);
      if(name!=='base'){
        assert.notEqual(data.info.world,base.info.world);
        assert.deepEqual({...info,world:null},{...base.info,world:null});
      }
      console.log(name,w,'submissions per frame',expected);
    }
  }
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  const [action,path]=process.argv.slice(2);
  assert.ok(path&&['prepare','check','probe'].includes(action));
  if(action==='prepare')prepare(resolve(path));
  else await probe(resolve(path),action==='probe');
}
