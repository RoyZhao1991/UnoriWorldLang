// Use the orbital input trace, strict image gate, fence and timing schedule.
// Never load observers or read back attachments from a timing page.
import {mkdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {digest} from '../scatter-beam.mjs';
import {ROOT} from '../util.mjs';
import {receive} from './difference.mjs';
import {session} from '../orbit-peer/host.mjs';
import {validate} from '../orbit-peer/quality.mjs';
import {timed,schedule,analyze} from '../orbit-peer/timings.mjs';
import {makePages,ready,keys,controls,capture} from './build.mjs';

const [mode='audit',dir=join(ROOT,'evidence/kinetic'),...sizes]=process.argv.slice(2);
const passes={inspect:['world','babylon'],primed:['world','babylon'],'repeat-world':['world','world'],'repeat-babylon':['babylon','babylon']};
const diagnostic=Object.hasOwn(passes,mode);
assert.ok(diagnostic||['verify','check','audit','measure'].includes(mode));
const modules=process.env.WL_PEER_MODULES;
if(diagnostic||mode==='verify')mkdirSync(dir,{recursive:true});
for(const w of sizes.length?sizes.map(Number):[1920,3840]){
  assert.ok([320,1920,3840].includes(w));
  const q=join(dir,'quality-'+w+'.json');
  const {pages,info,compileMs}=makePages(w,true);
  if(diagnostic){
    const [left,right]=passes[mode];
    const file=join(dir,(mode==='inspect'?'difference':mode)+'-'+w+'.json');
    assert.ok(!existsSync(file));
    const data={width:w,utc:new Date().toISOString(),info,version:'8.30.0',keys,compileMs,frames:[],mode,engines:[left,right],prime:mode==='primed'?['KeyR','KeyR']:[]};
    await session(w,pages,async open=>open(left,async(world,t0)=>{
      data.world=await ready(left,world,w,t0);
      await open(right,async(babylon,t1)=>{
        data.babylon=await ready(right,babylon,w,t1);
        assert.deepEqual(data.world.device,data.babylon.device);
        await world.ev("globalThis.comparison=new BroadcastChannel('kinetic-linear');true");
        await babylon.ev('('+receive+')();true');
        // Diagnostic only. A reverse tick and a forward tick return all
        // six control values to their exact initial state, including time.
        if(data.prime.length)for(const p of [world,babylon]){
          const state=await p.ev(`(async()=>{for(const key of ${JSON.stringify(data.prime)})app.draw(key);
            await app.device.queue.onSubmittedWorkDone();return app.state();})()`);
          assert.deepEqual(state,[0,0,Math.fround(.48),1,1,1]);
        }
        const tick=controls();
        for(const [i,key] of keys.entries()){
          const a=await capture(world,w,key),b=await capture(babylon,w,key);
          assert.deepEqual(a.state,tick(key));
          assert.deepEqual(a.state,b.state);
          await babylon.ev('nextComparison('+i+','+w+')');
          await world.ev('comparison.postMessage({index:'+i+',pixels:orbitPixels});true',60000);
          const diff=await babylon.ev('difference',60000);
          for(const k of ['hdr','rgba'])assert.equal(diff[k].pixels===0,a[k]===b[k]);
          data.frames.push({world:a,babylon:b,diff});
          console.log(w,i+1,diff.hdr.pixels,diff.hdr.peak,diff.rgba.pixels,diff.rgba.peak);
        }
        for(const [id,p] of [['world',world],['babylon',babylon]]){
          data[id].bytes=await p.ev('orbitBytes()');
          data[id].samples=await p.ev('orbitSamples');
          assert.equal(data[id].samples,4);
          assert.deepEqual(await p.ev('globalThis.errs??globalThis.wl?.renderer.errors??[]'),[]);
          await p.ev('comparison.close();true');
        }
      });
    }),modules);
    writeFileSync(file,JSON.stringify(data)+'\n',{flag:'wx'});
    continue;
  }
  if(mode==='verify'){
    assert.ok(!existsSync(q));
    const data={width:w,utc:new Date().toISOString(),info,version:'8.30.0',keys,compileMs};
    await session(w,pages,async open=>{
      for(const id of ['world','babylon'])await open(id,async(p,start)=>{
        const setup=await ready(id,p,w,start);
        const bytes=await p.ev('orbitBytes()');
        const samples=await p.ev('orbitSamples');
        const frames=[],draws=[];
        for(const key of keys){
          await p.ev('indexedCalls.length=0');
          frames.push(await capture(p,w,key));
          draws.push(await p.ev('indexedCalls.slice()'));
        }
        const errors=await p.ev('globalThis.errs??globalThis.wl?.renderer.errors??[]');
        data[id]={...setup,bytes,samples,frames,errors,draws};
      });
    },modules);
    writeFileSync(q,JSON.stringify(data)+'\n',{flag:'wx'});
  }
  const data=JSON.parse(readFileSync(q));
  for(const id of ['world','babylon']){
    const {draws,bytes}=data[id];
    assert.ok(bytes.formats.rg16float>=4);
    assert.equal(draws.length,keys.length);
    for(const calls of draws){
      const geometry=calls.filter(([count])=>count!==3);
      assert.ok(geometry.length>=2);
      for(const draw of geometry)assert.deepEqual(draw,[6144,50]);
    }
    console.log(id,{draws:draws[0],bytes:bytes.liveBytes});
  }
  const mismatch=Object.fromEntries(['hdr','rgba','state'].map(k=>[k,data.world.frames.flatMap((f,i)=>
    JSON.stringify(f[k])===JSON.stringify(data.babylon.frames[i][k])?[]:[i+1])]));
  console.log({w,mismatch});
  const summary=validate(data,w,info);
  console.log(summary);
  if(mode==='verify'||mode==='check')continue;
  const clean=makePages(w,false);
  const file=join(dir,'times-'+w+'.json');
  const header={w,info:clean.info,probe:digest(timed.toString()),quality:summary.framesDigest,keys};
  if(mode==='measure'){
    assert.ok(!existsSync(file));
    const result={header,utc:new Date().toISOString(),compileMs:clean.compileMs,runs:[]};
    try{
      for(const offset of [0,4])await session(w,clean.pages,async open=>{
        for(let i=offset;i<offset+4;i++){
          const id=schedule[i];
          await open(id,async(p,start)=>{
            const setup=await ready(id,p,w,start);
            const samples=await p.ev('('+timed+')('+JSON.stringify(keys)+','+((i+(i>>2))%2)+')',120000);
            result.runs.push({id,...setup,samples});
          });
        }
      },modules);
    }finally{writeFileSync(file,JSON.stringify(result)+'\n',{flag:'wx'});}
  }
  console.log(JSON.stringify(analyze(JSON.parse(readFileSync(file)),{data,summary},header)));
}
