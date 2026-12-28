// Timestamp diagnostic only. Each sample is a complete controlled dynamic
// frame. Resolve all timings in a single final transfer, outside the frames.
import assert from 'node:assert/strict';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {hash,peers} from '../mesh-relief/build.mjs';
import {quality,sequence} from '../mesh-relief/verify.mjs';
import {resolved} from '../relief-cold/distance.mjs';
import {pagesFor,visit} from '../relief-schedule/page.mjs';

function install(){
  const proto=GPUAdapter.prototype,request=proto.requestDevice;
  proto.requestDevice=function(desc={}){
    const features=new Set(desc.requiredFeatures);
    features.add('timestamp-query');
    return request.call(this,{...desc,requiredFeatures:[...features]});
  };
  const q=GPUQueue.prototype,submit=q.submit;
  const cp=GPUCommandEncoder.prototype,begin=cp.beginRenderPass;
  let scope;
  globalThis.scope=v=>{scope=v;};
  q.submit=function(list){
    if(scope)scope.submissions++;
    return submit.call(this,list);
  };
  cp.beginRenderPass=function(desc){
    if(!scope)return begin.call(this,desc);
    if(desc.timestampWrites)throw Error('timestamp collision');
    const i=scope.index;
    scope.index+=2;
    return begin.call(this,{...desc,timestampWrites:{
      querySet:scope.set,beginningOfPassWriteIndex:i,endOfPassWriteIndex:i+1
    }});
  };
}
async function collect(inputs,passes){
  const {device,draw,state}=app;
  const slots=2*inputs.length*passes;
  const U=GPUBufferUsage;
  const set=device.createQuerySet({type:'timestamp',count:slots});
  const tmp=device.createBuffer({size:slots*8,usage:U.QUERY_RESOLVE|U.COPY_SRC});
  const dst=device.createBuffer({size:slots*8,usage:U.COPY_DST|U.MAP_READ});
  const probe={index:0,set,submissions:0};
  const states=[],submissions=[];
  const renderer=globalThis.wl?.renderer,interval=renderer?.gpuSampleInterval;
  if(renderer)renderer.gpuSampleInterval=Infinity;
  try{
    for(const input of inputs){
      probe.submissions=0;
      scope(probe);
      draw(input);
      scope(null);
      if(probe.index!==2*passes*(1+states.length))throw Error('Unexpected pass count');
      submissions.push(probe.submissions);
      await device.queue.onSubmittedWorkDone();
      states.push(state());
    }
    const e=device.createCommandEncoder();
    e.resolveQuerySet(set,0,slots,tmp,0);
    e.copyBufferToBuffer(tmp,0,dst,0,slots*8);
    device.queue.submit([e.finish()]);
    await dst.mapAsync(GPUMapMode.READ);
    const words=new BigUint64Array(dst.getMappedRange());
    const stamps=Array.from(words,t=>Number(t-words[0]));
    dst.unmap();
    return {states,stamps,submissions,errors:globalThis.errs??renderer?.errors??[]};
  }finally{
    scope(null);if(renderer)renderer.gpuSampleInterval=interval;
    tmp.destroy();dst.destroy();set.destroy();
  }
}
const [action,variant,root,dir]=process.argv.slice(2);
const record=action==='probe';
if(record)mkdirSync(root,{recursive:true});
for(const w of [1920,3840]){
  const gate=await quality(w,false,dir,'resolved',resolved);
  assert.ok(gate.summary.eligible);
  const {pages,info}=pagesFor(w);
  assert.deepEqual(info,gate.data.header.info);
  for(const id of peers)pages[id]=pages[id].replace('<head>',`<head><script>(${install})();</script>`);
  const path=join(root,`profile-${variant}-${w}.json`);
  const header={w,variant,quality:hash(gate.data),pages:hash(pages),capture:hash(collect.toString()),sequence};
  if(record){
    assert.ok(!existsSync(path));
    const engines={};
    for(const id of w===1920?peers:peers.toReversed()){
      await visit(w,pages,id,async(p,setup)=>{
        const n=gate.data.engines[id].work.length;
        const samples=await p.ev('('+collect+')('+JSON.stringify(sequence)+','+n+')',120000);
        engines[id]={...setup,...samples};
        console.log('probed',id,w,n);
      });
    }
    writeFileSync(path,JSON.stringify({header,engines,utc:new Date().toISOString()})+'\n',{flag:'wx'});
  }
  const data=JSON.parse(readFileSync(path));
  assert.deepEqual(data.header,header);
  for(const id of peers){
    const ref=gate.data.engines[id],result=data.engines[id];
    assert.deepEqual(result.states,ref.frames.map(f=>f.state));
    assert.deepEqual(result.errors,[]);
    assert.deepEqual(result.device,ref.device);
    assert.ok(result.features.enabled.includes('timestamp-query'));
    assert.deepEqual(result.features.enabled.filter(f=>f!=='timestamp-query').sort(),
      ref.features.enabled.filter(f=>f!=='timestamp-query').sort());
    const n=ref.work.length,t=result.stamps;
    assert.equal(t.length,2*n*sequence.length);
    assert.ok(t.every(Number.isSafeInteger));
    const median=a=>{const b=a.toSorted((x,y)=>x-y);return (b[55]+b[56])/2;};
    const stages=ref.work.map((pass,k)=>{
      const ns=sequence.map((_,i)=>t[2*(n*i+k)+1]-t[2*(n*i+k)]);
      assert.ok(ns.every(x=>x>=0));
      // Tile GPUs overlap vertex work with earlier fragment work. Adjacent
      // end timestamps are useful milestones, not isolated pass durations.
      const delta=sequence.map((_,i)=>t[2*(n*i+k)+1]-t[2*(n*i+k)+(k?-1:0)]);
      return {format:pass.targets[0][0][0],medianUs:median(ns)/1000,endDeltaUs:median(delta)/1000};
    });
    const span=sequence.map((_,i)=>(t[2*n*(i+1)-1]-t[2*n*i])/1000);
    const total=span.reduce((s,v)=>s+v,0)/span.length;
    assert.ok(total>0&&span.every(x=>x>=0));
    assert.equal(result.submissions.length,sequence.length);
    assert.ok(result.submissions.every(x=>x>0));
    const overlap=sequence.filter((_,i)=>stages.slice(1).every((_,k)=>
      t[2*(n*i+k+1)]<t[2*(n*i+k)+1])).length;
    console.log(w,id,'submits',[...new Set(result.submissions)],'mean span us',Math.round(total),
      'median span us',Math.round(median(span)),'all adjacent intervals overlap',overlap,
      'median completion deltas us',stages.map(x=>Math.round(x.endDeltaUs)));
  }
}
