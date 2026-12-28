// Equal-kernel baseline across three official compute implementations.
// No raster, scene traversal, readback or presentation inside timings.
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join,resolve,sep} from 'node:path';
import {createServer} from 'node:http';
import assert from 'node:assert/strict';
import {build,states,count} from './field.mjs';
import {ROOT} from '../util.mjs';
import {launch} from '../browser.mjs';
import {digest} from '../scatter-beam.mjs';
import {resources} from '../orbit-peer/observe.mjs';
import {createCompute} from '../../runtime/compute.js';

const [mode='--audit',output,mods='../speed-ref/node_modules']=process.argv.slice(2);
const modules=resolve(mods),folder=join(ROOT,'evidence/equation/field');
const path=output??join(folder,'peers.json');
const probe=mode==='--probe';
assert.ok(['--audit','--measure','--probe'].includes(mode));
if(mode==='--measure')assert.ok(!existsSync(path),'use a fresh file');
const {c,info}=build(true),plan=c.meta.compute,[job]=plan.jobs;
assert.deepEqual(c.meta.clockFree,[0]);
const inputs=states(c,1920).map(({state})=>[state.wind,state.pole]);
const witness=JSON.parse(readFileSync(join(folder,'quality-1920.json')));
assert.deepEqual(info,witness.header.info.grouped);
const expected=witness.grouped.frames.map(r=>r.physics.digest);
assert.ok(new Set(expected).size>=8);
const versions={world:'WorldLang',babylon:'8.30.0',three:'0.180.0'};
const ids=probe?(output??'world,babylon,three').split(','):Object.keys(versions);
const orders=[[0,1,2],[2,1,0],[1,2,0],[0,2,1],[2,0,1],[1,0,2]].map(a=>a.map(i=>ids[i]));
const files=Object.fromEntries(ids.filter(id=>id!=='world').map(id=>['peer-'+id+'.mjs',readFileSync(new URL('./peer-'+id+'.mjs',import.meta.url),'utf8')]));
const settings={rounds:8,batch:60,states:inputs.length};
const header={versions,info,inputs,expected,settings,orders,
  script:digest(readFileSync(new URL(import.meta.url))),runtime:digest(createCompute.toString()),
  observers:digest(resources.toString()),adapters:digest(JSON.stringify(files))};

async function world(plan){
  const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'});
  const device=await adapter.requestDevice();
  // The benchmark supplies external buffers on all three backends. Disable
  // the automatic CPU state mirror and explicitly write all six words.
  for(const b of plan.buffers)delete b.source;
  const g=await createCompute(device,plan,null,false,[0]);
  return {device,version:'WorldLang',run(flow,hand){
    g.write('drive',flow);g.write('magnet',hand);g.frame(0);
  },read:()=>g.read('scales')};
}
function page(id){
  const start=id==='world'?`${createCompute}
    ${world}
    const start=()=>world(${JSON.stringify(plan)});`:
   `import {${id}} from '/peer-${id}.mjs';
    const start=()=>${id}(document.querySelector('canvas'),${JSON.stringify(job.code)},${count},${job.groups});`;
  return `<!doctype html><canvas width="320" height="180"></canvas>
  <script type="module">${start}
    window.startPeer=start;
  </script>`;
}
async function setup(inputs,check){
  const start=performance.now(),app=await window.startPeer(),{device}=app;
  const {vendor,architecture,isFallbackAdapter}=device.adapterInfo;
  const errors=[];
  device.addEventListener('uncapturederror',e=>errors.push(e.error.message));
  const values=inputs.map(row=>row.map(a=>new Float32Array(a)));
  const run=i=>app.run(...values[i%values.length]);
  const wait=()=>device.queue.onSubmittedWorkDone();
  const read=async()=>{
    const a=await app.read();
    if(!(a instanceof Float32Array)||a.length!==12288*8)throw Error('Unexpected readback');
    return new Uint8Array(await crypto.subtle.digest('SHA-256',a)).toHex();
  };
  run(0);await wait();
  window.peer={run,read,wait,errors};
  const first=performance.now()-start;
  const trace={};
  if(check){
    const dispatches=[];
    const p=GPUComputePassEncoder.prototype,dispatch=p.dispatchWorkgroups;
    p.dispatchWorkgroups=function(x,y=1,z=1){dispatches.push([x,y,z]);return dispatch.call(this,x,y,z);};
    const q=GPUQueue.prototype,write=q.writeBuffer;
    let bytes=0;
    q.writeBuffer=function(buffer,offset,a,start=0,n){
      bytes+=n===undefined?a.byteLength-start*(a.BYTES_PER_ELEMENT||1):n*(a.BYTES_PER_ELEMENT||1);
      return write.apply(this,arguments);
    };
    try{
      trace.outputs=[];
      for(let i=0;i<values.length;i++){
        run(i);await wait();trace.outputs.push(await read());
      }
    }finally{p.dispatchWorkgroups=dispatch;q.writeBuffer=write;}
    Object.assign(trace,{bytes,dispatches,allocations:orbitBytes()});
  }
  return {trace,errors,first,version:app.version,device:{vendor,architecture,isFallbackAdapter,agent:navigator.userAgent}};
}
async function timed(settings,reverse){
  const {run,read,wait,errors}=window.peer;
  const {states,rounds,batch}=settings;
  for(let i=0;i<states;i++)run(i);
  await wait();
  const before=await read(),blocks=[];
  for(const block of reverse?[batch,1]:[1,batch]){
    const samples=[];
    const n=block===1?states*rounds:rounds*3;
    for(let j=0;j<n;j++){
      const t=performance.now();
      for(let k=0;k<block;k++)run(j*block+k);
      const submit=performance.now();await wait();
      samples.push([Math.round((submit-t)*1000),Math.round((performance.now()-t)*1000)]);
    }
    blocks.push({block,samples,after:await read()});
  }
  return {blocks,before,errors};
}
async function collect(){
  for(const [id,name] of [['babylon','@babylonjs/core'],['three','three']])
    if(ids.includes(id))assert.equal(JSON.parse(readFileSync(join(modules,name,'package.json'))).version,versions[id]);
  const pages=Object.fromEntries(ids.map(id=>[id,page(id)]));
  const srv=createServer((req,res)=>{
    const key=new URL(req.url,'http://localhost').pathname.slice(1);
    res.setHeader('Cross-Origin-Opener-Policy','same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy','require-corp');
    if(Object.hasOwn(pages,key)){res.setHeader('Content-Type','text/html;charset=utf-8');return res.end(pages[key]);}
    res.setHeader('Content-Type','application/javascript');
    if(Object.hasOwn(files,key))return res.end(files[key]);
    const file=resolve(modules,key);
    if(file.startsWith(modules+sep)&&key.endsWith('.js')&&/^(three|@babylonjs\/core)\//.test(key)){
      try{return res.end(readFileSync(file));}catch{}
    }
    res.writeHead(204);res.end();
  });
  const rows=[],checks=[];
  try{
    await new Promise(ok=>srv.listen(0,'127.0.0.1',ok));
    for(const [i,order] of [ids,...(probe?[]:orders)].entries()){
      const browser=await launch({width:320,height:180,developer:false});
      try{
        for(const id of order){
          const p=await browser.page('about:blank');
          try{
            if(!i)await p.cdp('Page.addScriptToEvaluateOnNewDocument',{source:'('+resources+')()'});
            const t=performance.now();
            await p.cdp('Page.navigate',{url:'http://127.0.0.1:'+srv.address().port+'/'+id});
            assert.ok(await p.until('!!window.startPeer',30000));
            const v=await p.ev('('+setup+')('+JSON.stringify(inputs)+','+(!i)+')',90000);
            v.navigation=performance.now()-t;
            assert.deepEqual(v.errors,[]);assert.ok(!v.device.isFallbackAdapter);
            if(!i){
              console.log(id,v.version,v.trace.bytes,v.trace.dispatches[0],v.trace.outputs[0],v.trace.outputs.filter((x,i)=>x===expected[i]).length);
              assert.deepEqual(v.trace.outputs,expected);
              assert.deepEqual(v.trace.dispatches,inputs.map(()=>[job.groups,1,1]));
              check({id,...v},checks[0]?.device??v.device);checks.push({id,...v});
            }else{
              const r=await p.ev('('+timed+')('+JSON.stringify(settings)+','+!!(i%2)+')',120000);
              assert.deepEqual(r.errors,[]);rows.push({id,...v,...r});console.log(i,id);
            }
            assert.deepEqual(p.errors(),[]);
          }catch(e){console.error(id,p.errors().slice(0,3));throw e;}
          finally{await p.close();}
        }
      }finally{await browser.close();}
    }
  }finally{srv.close();}
  return {header,utc:new Date().toISOString(),checks,rows};
}
function stats(values){
  const a=values.toSorted((x,y)=>x-y),q=p=>a[Math.ceil(p*a.length)-1];
  return {n:a.length,median:(a[(a.length-1)>>1]+a[a.length>>1])/2,p95:q(.95),p99:q(.99)};
}
function consistent(v,device){
  assert.deepEqual(v.device,device);assert.equal(device.isFallbackAdapter,false);
  assert.equal(v.version,v.id==='three'?'180':versions[v.id]);
  assert.ok(v.navigation>=v.first&&v.first>0);assert.deepEqual(v.errors,[]);
}
function check(v,device){
  consistent(v,device);
  assert.deepEqual(v.trace.outputs,expected);
  assert.equal(v.trace.bytes,inputs.length*24);
  assert.deepEqual(v.trace.dispatches,inputs.map(()=>[job.groups,1,1]));
  assert.ok(v.trace.allocations.peakBytes>=2*count*32);
}
function audit(data){
  assert.deepEqual(data.header,header);
  const {checks,rows}=data,device=checks[0].device;
  assert.equal(device.agent,witness.grouped.setup.agent);
  for(const key of ['vendor','architecture'])assert.equal(device[key],witness.grouped.setup.adapter[key]);
  assert.deepEqual(checks.map(v=>v.id),ids);
  for(const v of checks)check(v,device);
  assert.deepEqual(rows.map(v=>v.id),orders.flat());
  for(const [i,r] of rows.entries()){
    consistent(r,device);
    assert.deepEqual(r.trace,{});
    assert.equal(r.before,expected.at(-1));
    assert.deepEqual(r.blocks.map(b=>b.block),Math.floor(i/3)%2?[1,settings.batch]:[settings.batch,1]);
    for(const b of r.blocks){
      assert.equal(b.after,expected.at(-1));
      assert.equal(b.samples.length,b.block===1?settings.states*settings.rounds:settings.rounds*3);
      for(const [submit,total] of b.samples)assert.ok(Number.isSafeInteger(submit)&&Number.isSafeInteger(total)&&submit>=0&&total>=submit&&total>0);
    }
  }
  const result={};
  for(const {id,trace} of checks){
    const list=rows.filter(v=>v.id===id);
    const samples=(n,visits=list)=>visits.flatMap(r=>r.blocks.find(b=>b.block===n).samples);
    const rate=visits=>{
      const s=samples(settings.batch,visits);
      return count*settings.batch*s.length/s.reduce((sum,[,total])=>sum+total,0);
    };
    result[id]={millionsPerSecond:rate(list),visits:list.map(v=>rate([v])),
      latencyUs:stats(samples(1).map(a=>a[1])),submitUs:stats(samples(1).map(a=>a[0])),
      startupMs:stats(list.map(v=>v.first)),navigationMs:stats(list.map(v=>v.navigation)),
      peakBytes:trace.allocations.peakBytes,liveBytes:trace.allocations.liveBytes};
  }
  console.log(JSON.stringify(result));
}
if(mode==='--audit')audit(JSON.parse(readFileSync(path)));
else{
  const data=await collect();
  if(!probe){
    audit(data);
    writeFileSync(path,JSON.stringify(data)+'\n',{flag:'wx'});
  }
}
