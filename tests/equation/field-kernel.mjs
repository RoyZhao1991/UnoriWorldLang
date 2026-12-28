// node tests/equation/field-kernel.mjs --measure DIR | --audit DIR
// Read only verified HTML/quality inputs. Runs exactly one frame-stage job
// per g.frame call, without drawing or measuring input/readback. These are
// wall times for command preparation through completion, not GPU timestamps.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {build,states,input,sequence,keys,count} from './field.mjs';
import {digest} from '../scatter-beam.mjs';
import {launch} from '../browser.mjs';

const [mode='--audit',dir]=process.argv.slice(2);
assert.ok(dir&&['--audit','--measure'].includes(mode));
const file=resolve(dir,'kernel.json'),ids=['ungrouped','grouped'];
const order=Array.from('ABBABAAB',c=>ids[+(c==='B')]);
const width=1920,plan=[[1,32],[8,24],[32,16]],warmup=8;
const shapes=(i,j)=>(i+(i>>2)+j)%2?plan.toReversed():plan;
const calls=plan.reduce((sum,[size,repeats])=>sum+size*repeats,0);
const pages=new Map(),info={},quality={};
let setup,expected,hashes;
for(const id of ids){
 const model=build(id==='grouped');
 info[id]=model.info;
 assert.deepEqual(model.c.meta.clockFree,[0]);
 if(mode==='--measure'){
  const bytes=readFileSync(join(dir,id+'.html'));
  assert.equal(digest(bytes),model.info.page);
  pages.set('/'+id,bytes);
 }
 const want=states(model.c,width).map(r=>r.state);
 if(!expected)expected=want;
 assert.deepEqual(want,expected);
}
for(const w of [width,3840]){
 const bytes=readFileSync(join(dir,'quality-'+w+'.json')),q=JSON.parse(bytes);
 quality[w]=digest(bytes);
 assert.deepEqual(q.header,{w,sequence,count,info});
 for(const id of ids){
  setup??=q[id].setup;
  assert.ok(!setup.adapter.fallback);
  assert.deepEqual(q[id].setup,setup);
  assert.deepEqual(q[id].frames.map(f=>f.state),expected);
  const words=q[id].frames.map(f=>f.physics.digest);
  hashes??=words;
  assert.deepEqual(words,hashes);
  for(const f of q[id].frames)assert.ok(f.physics.count===count&&f.samples===4);
 }
}
assert.equal(hashes[0],hashes.at(-1));
assert.ok(new Set(hashes).size>=8);

// Executed on the same HTML as field.mjs. The automatic boot view is
// already complete. No wl.frame call, no GPU timestamps or draw observers.
async function bench(ticks,keys,plan,warmup){
 const g=wl.world.compute,q=wl.renderer.device.queue,dt=wl.prog.meta.tick;
 const start=wl.world.metrics();
 if(wl.step(ticks))throw Error('unexpected async simulation');
 g.upload();
 const state=Object.fromEntries(keys.map(k=>[k,wl.state('main.'+k)]));
 const drive=[...await g.read('drive')],magnet=[...await g.read('magnet')];
 async function verify(){
  const data=await g.read('scales');
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',data));
  return Array.from(hash,v=>v.toString(16).padStart(2,'0')).join('');
 }
 for(let k=0;k<warmup;k++)g.frame(dt);
 const before=await verify(),blocks=[];
 await q.onSubmittedWorkDone();
 const {dispatches,downloaded,uploaded}=g.stats;
 for(const [size,repeats] of plan){
  const samples=[];
  for(let k=0;k<repeats;k++){
   const begin=performance.now();
   for(let n=0;n<size;n++)g.frame(dt);
   const submitted=performance.now();
   await q.onSubmittedWorkDone();
   const done=performance.now();
   samples.push([Math.round((submitted-begin)*1000),Math.round((done-begin)*1000)]);
  }
  blocks.push({size,samples});
 }
 const jobs=g.stats.dispatches-dispatches;
 if(uploaded!==g.stats.uploaded||downloaded!==g.stats.downloaded)throw Error('unexpected transfer');
 const after=await verify();
 if(wl.trap||wl.lost||wl.renderer.errors.length||wl.world.metrics().frames!==start.frames||
    g.stats.timingBytes||g.stats.clockBytes)throw Error('invalid device or unrelated work');
 return {before,after,state,drive,magnet,jobs,blocks};
}

const header={width,setup,quality,info,sequence,keys,count,order,plan,warmup,calls,
 probe:digest(bench.toString()),input:digest(input.toString()),
 scope:'Manual Chrome WebGPU. Each [submit,complete] is in rounded microseconds from before g.frame to JS return and queue completion. Input, warmup, SHA-256 and readbacks outside. No raster, display or pacing.'};
async function measure(){
 assert.ok(!existsSync(file),'use a fresh destination');
 // Local cross-origin isolation gives finer browser timer resolution.
 const server=createServer((req,res)=>{
  const page=pages.get(req.url.split('?')[0]);
  if(!page){res.writeHead(404).end();return;}
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
   'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp'});
  res.end(page);
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const base='http://127.0.0.1:'+server.address().port;
 const record={header,utc:new Date().toISOString(),rows:[]};
 try{
  for(const offset of [0,4]){
   const browser=await launch({width,height:width*9/16,developer:false});
   try{
    for(let i=offset;i<offset+4;i++){
     const id=order[i],tab=await browser.page(base+'/'+id+'?manual=1&quality=native&size=1920x1080');
     try{
      await tab.ready(60000);
      const device=await tab.ev('({adapter:wl.world.metrics().adapter,agent:navigator.userAgent,storage:wl.world.compute.stats.bytes})');
      assert.deepEqual(device,setup);
      assert.ok(await tab.ev('crossOriginIsolated && wl.renderScale===1'));
      const tests=[];
      for(const [j,e] of sequence.entries()){
       await input(tab,e,width);
       const args=[e.ticks??1,keys,shapes(i,j),warmup];
       const r=await tab.ev('('+bench+')(...'+JSON.stringify(args)+')',60000);
       check(r,i,j);tests.push(r);
      }
      assert.deepEqual(tab.errors(),[]);
      record.rows.push({id,device,tests});
      console.log(i+1,id,tests.length*calls);
     }finally{await tab.close();}
    }
   }finally{await browser.close();}
  }
 }finally{server.close();}
 return record;
}
function check(r,i,j){
 assert.deepEqual(r.state,expected[j]);
 assert.deepEqual(r.drive,r.state.wind);
 assert.deepEqual(r.magnet,r.state.pole);
 assert.equal(r.jobs,calls);
 assert.equal(r.before,hashes[j]);
 assert.equal(r.after,hashes[j]);
 assert.deepEqual(r.blocks.map(b=>[b.size,b.samples.length]),shapes(i,j));
 for(const b of r.blocks)for(const [s,t] of b.samples)assert.ok(s>=0&&t>0&&s<=t);
}
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
function summary(a){
 const v=a.toSorted((x,y)=>x-y),p=f=>v[Math.ceil(f*v.length)-1];
 return {n:v.length,mean:mean(v),p50:p(.5),p95:p(.95),p99:p(.99),max:v.at(-1)};
}
function audit(data){
 assert.deepEqual(data.header,header);
 assert.deepEqual(data.rows.map(r=>r.id),order);
 for(const [i,r] of data.rows.entries()){
  assert.deepEqual(r.device,setup);assert.equal(r.tests.length,sequence.length);
  r.tests.forEach((t,j)=>check(t,i,j));
 }
 for(const [size] of plan){
  const stats=ids.map(id=>{
   const rows=data.rows.filter(r=>r.id===id);
   const samples=(list,j)=>list.flatMap(r=>r.tests.flatMap((t,k)=>
    j===undefined||k===j?t.blocks.find(b=>b.size===size).samples:[]));
   const costs=(list,j)=>samples(list,j).map(a=>a[1]/size);
   const wallUs=summary(costs(rows)),submitUs=summary(samples(rows).map(a=>a[0]/size));
   return {id,wallUs,submitUs,jobsPerSecond:1e6/wallUs.mean,
    roundsUs:[mean(costs(rows.slice(0,2))),mean(costs(rows.slice(2)))],
    statesUs:sequence.map((_,i)=>mean(costs(rows,i)))};
  });
  console.log(JSON.stringify({size,stats,ratio:stats[0].wallUs.mean/stats[1].wallUs.mean}));
 }
}
const data=mode==='--measure'?await measure():JSON.parse(readFileSync(file));
audit(data);
if(mode==='--measure')writeFileSync(file,JSON.stringify(data)+'\n',{flag:'wx'});
