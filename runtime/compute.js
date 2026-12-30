import {gpuPrograms} from './programs.js';
import {WordSpan} from './vector.js';
// Each stage sees its inputs as they were on entry, including its own destination.
// Commands are submitted in program order. Only readback, snapshots and
// explicitly enabled telemetry transfer data back to the host.
export async function createCompute(device,plan,cpu,observe=false,clockFree/*framemath:start*/,frameReuse/*framemath:end*//*jobranges:start*/,frameRanges,memory/*jobranges:end*//*framemath:start*/,bridge/*framemath:end*/) {
  // A few external comparison hosts serialize this function in isolation.
  const programs=typeof gpuPrograms==='function'?gpuPrograms(device):device;
  const U=GPUBufferUsage, q=device.queue, buffers=new Map(),jobs=new Map();
  const stats={bytes:0,uploaded:0,downloaded:0,dispatches:0,sortPasses:0,
    tickGpuMs:-1,frameGpuMs:-1,timingBytes:0};
  const counters={start:0,tick:0,frame:0,manual:0};
  const buffer=(label,size,usage=U.STORAGE|U.COPY_SRC|U.COPY_DST)=>device.createBuffer({label,size,usage});
  const get=name=>{const b=buffers.get(name);if(!b)throw Error('Unknown storage '+name);return b;};
  const schema=JSON.stringify(plan);
  // A dispatch may see its own old destination only when the checked
  // read set contains it. Compute dispatches, draws, copies and external
  // writes are ordered on one queue. Allocate a second buffer only for
  // this alias, considering every rate, including manual jobs.
  const feedback=new Set((plan.jobs??[]).filter(j=>j.reads.includes(j.target)).map(j=>j.target));
  for(const b of plan.buffers){
    const bytes=(b.capacity??b.count)*b.width*4;
    if(bytes>device.limits.maxStorageBufferBindingSize)throw RangeError('Device limit for '+b.name);
    const pair=[buffer(b.name,bytes)];
    if(feedback.has(b.name))pair.push(buffer(b.name+' back',bytes));
    if(b.immutable){
      q.writeBuffer(pair[0],0,cpu,b.addr/4,b.count*b.width);
      stats.uploaded+=bytes;
    }
    buffers.set(b.name,{...b,pair,slot:0,Type:b.type==='i32'?Int32Array:Float32Array});
    stats.bytes+=bytes*pair.length;
  }
  // Keep binding numbers stable. An unused clock is absent from the
  // entry point's resource interface. Older plans retain the binding.
  const untimed=new Set(clockFree);
  /*framemath:start*/
  // A retained value lives in the ordinary destination. Track writes to
  // both it and its direct inputs, including non-frame and host writes.
  // Invalidate consumers when the producer actually writes, in queue order.
  const reuse=new Set(frameReuse);
  function changed(b,escaped=false/*jobranges:start*/,lo=0,hi=b.count/*jobranges:end*/){
    if(!b.dependents)return;
    for(const j of b.dependents){
      /*jobranges:start*/
      // A zero upper bound on a stale job requires a full evaluation.
      // Accumulate edits across uploads, never shrink a pending full job.
      if(!escaped&&j.retain&&j.local?.has(b)){
        if(lo>=j.dst.count)continue;
        if(j.current){j.lo=lo;j.hi=hi;}
        else if(j.hi){j.lo=Math.min(j.lo,lo);j.hi=Math.max(j.hi,hi);}
      }else j.hi=0;
      /*jobranges:end*/
      j.current=false;
      // A host retaining a raw GPUBuffer can write at any later time.
      if(escaped)j.retain=false;
    }
  }
  /*framemath:end*/
  const mirrors=[...buffers.values()].filter(b=>b.source&&!b.immutable).map(b=>({b,span:new WordSpan()}));
  const needsClock=(plan.jobs??[]).some((j,id)=>!j.rank&&!untimed.has(id));
  const stamp=needsClock?buffer('WorldLang step',16,U.UNIFORM|U.COPY_DST):null;
  stats.clockBytes=stamp?.size??0;
  const tile=new ArrayBuffer(stats.clockBytes),ints=new Int32Array(tile),floats=new Float32Array(tile);
  /*jobranges:start*/let consumed=-1;/*jobranges:end*/
  for(const [id,j] of (plan.jobs??[]).entries()){
    let code=j.code;
    const types=['uniform','storage',...j.reads.map(()=>'read-only-storage')];
    /*jobranges:start*/
    if(id===consumed)continue;
    const joined=reuse.has(id)&&reuse.has(id+1)&&untimed.has(id)&&untimed.has(id+1)&&
      frameRanges?.[id]?.joined;
    if(joined){code=joined;types.push('storage');consumed=id+1;}
    /*jobranges:end*/
    const module=programs.createShaderModule({label:j.name,code});
    const usesClock=!j.rank&&!untimed.has(id);
    const first=j.rank||usesClock?0:1;
    const layout=device.createBindGroupLayout({entries:types.map((type,binding)=>({binding,visibility:GPUShaderStage.COMPUTE,buffer:{type,hasDynamicOffset:!!j.rank&&binding===0}})).slice(first)});
    const building=programs.createComputePipelineAsync({label:j.name,layout:device.createPipelineLayout({bindGroupLayouts:[layout]}),compute:{module,entryPoint:'run'}});
    /*jobranges:start*/if(!id&&memory&&frameRanges&&memory.buffer===cpu?.buffer)
      WordSpan.attachMemory(memory,mirrors.map(({b,span})=>[span,b.count*b.width]));
    /*jobranges:end*/const pipe=await building;
    if(programs.closed)throw Error('Device lost during compute setup');
    const job={...j,pipe,usesClock,first,bindings:new Map(),dst:get(j.target),flip:Number(feedback.has(j.target)),inputs:j.reads.map(get)};
    /*framemath:start*/
    if(reuse.has(id)&&j.rate==='frame'&&!usesClock&&!j.rank&&!j.inverse&&!job.flip){
      job.retain=true;
      for(const b of [job.dst,...job.inputs])(b.dependents??=[]).push(job);
      /*jobranges:start*/
      const range=frameRanges?.[id];
      if(range&&!j.records){
        job.local=new Set(range.inputs.map(i=>job.inputs[i]));
        job.relative=range.relative&&256%device.limits.minStorageBufferOffsetAlignment===0;
        if(joined){
          const other=job.other=get(plan.jobs[id+1].target);
          job.inputs.push(other);
          (other.dependents??=[]).push(job);
        }
      }
      /*jobranges:end*/
    }
    /*framemath:end*/
    if(j.rank){
      const stride=device.limits.minUniformBufferOffsetAlignment;
      const params=buffer('merge spans',stride*j.rank.stages.length,U.UNIFORM|U.COPY_DST);
      const words=new Uint32Array(params.size/4);
      job.offsets=j.rank.stages.map((stage,i)=>{
        words.set(stage,i*stride/4);return [i*stride];
      });
      q.writeBuffer(params,0,words);job.params=params;stats.bytes+=params.size;
    }
    jobs.set(j.name,job);
  }
  // The queue executes each resolve and copy before the next pass can
  // overwrite the shared timestamp pair. Give each rate its own read slots
  // so several simulation ticks cannot starve the frame sample.
  function makeTimers(){
    const timers={};
    for(const rate of ['tick','frame']){
      if(!plan.jobs?.some(j=>j.rate===rate))continue;
      const slots=Array.from({length:2},()=>({
        busy:false,read:buffer(rate+' timing',16,U.COPY_DST|U.MAP_READ)
      }));
      timers[rate]={key:rate+'GpuMs',slots,issued:0,accepted:0};
      stats.timingBytes+=slots.length*16;
    }
    if(!timers.tick&&!timers.frame)return;
    const querySet=device.createQuerySet({type:'timestamp',count:2});
    const resolve=buffer('compute timing',16,U.QUERY_RESOLVE|U.COPY_SRC);
    const descriptor={timestampWrites:{querySet,beginningOfPassWriteIndex:0,endOfPassWriteIndex:1}};
    stats.timingBytes+=16;
    function copy(enc,slot){
      enc.resolveQuerySet(querySet,0,2,resolve,0);
      enc.copyBufferToBuffer(resolve,0,slot.read,0,16);
    }
    async function sample(timer,slot){
      const sequence=++timer.issued;
      slot.busy=true;
      try{
        await slot.read.mapAsync(GPUMapMode.READ);
      }catch{
        // Device loss or destruction can cancel a pending mapping.
        slot.busy=false;
        return;
      }
      if(closed)return;
      try{
        if(sequence<=timer.accepted)return;
        const pair=new BigUint64Array(slot.read.getMappedRange());
        const ms=programs.duration?programs.duration(pair):Number(pair[1]-pair[0])/1e6;
        if(ms===null||ms<0)return;
        timer.accepted=sequence;
        stats[timer.key]=ms;
      }finally{
        slot.read.unmap();
        slot.busy=false;
      }
    }
    function reset(){
      // A mapping started before a rewind must not publish afterwards.
      for(const timer of Object.values(timers)){
        timer.accepted=timer.issued;
        stats[timer.key]=-1;
      }
    }
    function destroy(){
      reset();
      for(const timer of Object.values(timers))for(const slot of timer.slots)slot.read.destroy();
      resolve.destroy();
      querySet.destroy();
    }
    return {timers,descriptor,copy,sample,reset,destroy};
  }
  const timing=observe&&device.features.has('timestamp-query')?makeTimers():null;
  // Each logical step visits jobs in source order, including retained results.
  const stagesByRate={start:[],tick:[],frame:[]};
  for(const job of jobs.values())if(job.rate!=='manual')stagesByRate[job.rate].push(job);
  const clockRates=new Set([...jobs.values()].filter(j=>j.usesClock).map(j=>j.rate));
  /*framemath:start*/
  // Only a synchronous host frame owns the token. Preserve queue order
  // for external storage operations and flush even if drawing aborts.
  let prefix,taken=false;
  const replay=bridge?[]:null;
  function invalidate(){
    for(const j of stagesByRate.frame){j.current=false;/*jobranges:start*/j.hi=0;/*jobranges:end*/}
  }
  function commit(draw){
    let enc=prefix;
    prefix=null;
    if(!enc){if(draw)q.submit([draw.finish()]);return;}
    try{
      if(taken&&!draw){
        // A rendering exception may have left a pass open. Discard the
        // partial drawing and replay only the original compute commands.
        enc=device.createCommandEncoder();
        const pass=enc.beginComputePass();
        for(let i=0;i<replay.length;i+=3){
          pass.setPipeline(replay[i]);
          pass.setBindGroup(0,replay[i+1]);
          pass.dispatchWorkgroups(replay[i+2]);
        }
        pass.end();
      }
      if(draw&&draw!==enc)throw Error('Frame encoder mismatch');
      q.submit([enc.finish()]);
    }catch(error){invalidate();throw error;}
    finally{taken=false;replay.length=0;}
  }
  if(bridge){
    bridge.commit=commit;
    bridge.take=()=>{if(prefix){taken=true;return prefix;}};
  }
  /*framemath:end*/function submit(rate,dt=0,name,rows/*framemath:start*/,token/*framemath:end*/){/*framemath:start*/
    if(prefix)commit();/*framemath:end*/
    if(!Number.isFinite(dt)||dt<0)throw RangeError('Invalid step duration');
    if(rate==='manual'&&jobs.get(name)?.rate!=='manual')throw Error('Expected a manual kernel: '+name);
    const stages=rate==='manual'?[jobs.get(name)]:stagesByRate[rate];
    if(!stages.length)return rows?.length?transfer(rows):undefined;
    const step=counters[rate]++;
    /*framemath:start*/
    if(rate==='frame'&&frameReuse&&stages.every(j=>j.current))return;
    const pair=bridge&&token===bridge&&rate==='frame'&&!observe&&!rows?.length&&stages.every(j=>j.retain);
    if(pair)replay.length=0;
    /*framemath:end*/
    if(name?stages[0].usesClock:clockRates.has(rate)){
      ints[0]=step;floats[1]=dt;
      q.writeBuffer(stamp,0,tile);
    }
    const timer=timing?.timers[rate],slot=timer?.slots.find(s=>!s.busy);
    const enc=device.createCommandEncoder(),pass=enc.beginComputePass(slot?timing.descriptor:undefined);
    for(const j of stages){
      /*framemath:start*/if(j.current)continue;/*framemath:end*/
      const to=j.dst,inputs=j.inputs;
      let key=inputs.reduce((a,b)=>a*2+b.slot,to.slot);
      /*jobranges:start*/
      let base=0,end=to.count;
      if(j.hi){
        end=Math.min(end,Math.ceil(j.hi/64)*64);
        // A sliced final partial group would see the full original guard.
        // Dispatch it from zero instead. The shader and layout never change.
        if(j.relative&&end%64===0)base=Math.floor(j.lo/64)*64;
        if(base){
          key=base*256+key;
          if(!j.bindings.has(key)&&j.bindings.size>=16)j.bindings.delete(j.bindings.keys().next().value);
        }
      }
      /*jobranges:end*/
      if(!j.bindings.has(key)){
        const list=[j.params??stamp,to.pair[to.slot^j.flip],...inputs.map(b=>b.pair[b.slot])];
        j.bindings.set(key,device.createBindGroup({layout:j.pipe.getBindGroupLayout(0),
          entries:list.map((buffer,binding)=>({binding,resource:
            /*jobranges:start*/base&&binding>0&&(binding===1||j.other===inputs[binding-2]||j.local.has(inputs[binding-2]))?
              {buffer,offset:base*4*(binding===1?to:inputs[binding-2]).width}:
            /*jobranges:end*/j.rank&&binding===0?{buffer,size:8}:{buffer}})).slice(j.first)}));
      }
      pass.setPipeline(j.pipe);
      const binding=j.bindings.get(key);
      if(j.rank){
        for(const offset of j.offsets){
          pass.setBindGroup(0,binding,offset);
          pass.dispatchWorkgroups(j.rank.groups);
        }
        stats.sortPasses+=j.offsets.length;
        stats.dispatches+=j.offsets.length;
      }else{
        const groups=/*sharedrecords:start*/j.groups??/*sharedrecords:end*/Math.ceil((/*jobranges:start*/j.local?end-base:/*jobranges:end*/to.count)/64);
        pass.setBindGroup(0,binding);pass.dispatchWorkgroups(groups);stats.dispatches++;
        /*framemath:start*/if(pair)replay.push(j.pipe,binding,groups);/*framemath:end*/
      }
      to.slot^=j.flip;/*cellmotion:start*/to.revision=(to.revision??0)+1;/*cellmotion:end*/
      /*framemath:start*/
      changed(to,false/*jobranges:start*/,base,end/*jobranges:end*/);
      /*jobranges:start*/if(j.other){
        /*cellmotion:start*/j.other.revision=(j.other.revision??0)+1;/*cellmotion:end*/
        changed(j.other,false,base,end);
      }/*jobranges:end*/
      if(j.retain)j.current=true;
      /*framemath:end*/
    }
    pass.end();
    if(slot)timing.copy(enc,slot);
    if(rows?.length)return transfer(rows,enc,timer,slot);/*framemath:start*/
    if(pair){
      prefix=enc;return;
    }/*framemath:end*/
    flush(enc,timer,slot);
  }
  function flush(enc,timer,slot){
    q.submit([enc.finish()]);
    // Never wait for an observation, even when all staging slots are busy.
    if(slot)void timing.sample(timer,slot);
  }
  function span(b,offset,n){
    if(!Number.isInteger(offset)||!Number.isInteger(n)||offset<0||n<0||offset+n>b.count)throw RangeError('Invalid storage range for '+b.name);
  }
  function write(name,values,offset=0,restoring=false){/*framemath:start*/if(prefix)commit();/*framemath:end*/
    const b=get(name);
    if(b.immutable||b.source&&!restoring)throw Error('Change the CPU source of '+name);
    if(!Array.isArray(values)&&!(values instanceof b.Type))throw TypeError('Expected '+b.Type.name+' or number array');
    const a=values instanceof b.Type?values:b.Type.from(values);
    span(b,offset,a.length/b.width);
    if(a.byteLength)q.writeBuffer(b.pair[b.slot],offset*b.width*4,a);
    /*framemath:start*/if(a.byteLength)changed(b,false/*jobranges:start*/,offset,offset+a.length/b.width/*jobranges:end*/);/*framemath:end*/
    stats.uploaded+=a.byteLength;/*cellmotion:start*/
    if(a.byteLength)b.revision=(b.revision??0)+1;/*cellmotion:end*/
  }
  async function read(name,offset=0,count){/*framemath:start*/if(prefix)commit();/*framemath:end*/
    const b=get(name);count??=b.count-offset;span(b,offset,count);
    if(!count)return new b.Type();
    const size=count*b.width*4,temp=buffer('read '+name,size,U.COPY_DST|U.MAP_READ);
    try {
      const enc=device.createCommandEncoder();
      enc.copyBufferToBuffer(b.pair[b.slot],offset*b.width*4,temp,0,size);q.submit([enc.finish()]);
      await temp.mapAsync(GPUMapMode.READ);stats.downloaded+=size;
      return new b.Type(temp.getMappedRange().slice(0));
    }finally{temp.destroy();}
  }
  // Opt-in deterministic transfers. All enabled slices share one map and
  // commit as a group. Read every guard and index before changing CPU state.
  const transfers=plan.readbacks??[];
  const byRate=rate=>transfers.filter(r=>r.rate===rate);
  const initial=byRate('start'),repeating=byRate('tick');
  const total=rows=>rows.reduce((n,r)=>n+r.words,0);
  const maxWords=Math.max(total(initial),total(repeating));
  const staging=maxWords?buffer('readback',maxWords*4,U.COPY_DST|U.MAP_READ):null;
  if(staging)stats.bytes+=staging.size;
  let closed=false;
  function transfer(rows,enc,timer,slot){
    let words=0;
    const active=[];
    try{
      for(const r of rows){
        if(r.flag!==undefined&&!cpu[r.flag>>2])continue;
        const b=get(r.source),start=r.index===undefined?r.start:cpu[r.index>>2];
        span(b,start,r.count);
        active.push({r,b,start,at:words});words+=r.words;
      }
    }catch(error){
      // A bad index aborts the transfer, not the already advanced GPU step.
      if(enc)flush(enc,timer,slot);
      throw error;
    }
    if(words){
      enc??=device.createCommandEncoder();
      for(const {r,b,start,at} of active)
        enc.copyBufferToBuffer(b.pair[b.slot],start*b.width*4,staging,at*4,r.words*4);
    }
    if(enc)flush(enc,timer,slot);
    if(!words)return;
    return staging.mapAsync(GPUMapMode.READ,0,words*4).then(()=>{
      try{
        // A start transfer can be in flight before mountWorld has a
        // compute handle to destroy. The device library already owns it.
        if(closed||programs.closed)return;
        const data=new Int32Array(staging.getMappedRange(0,words*4));
        for(const {r,at} of active)cpu.set(data.subarray(at,at+r.words),r.addr>>2);
        stats.downloaded+=words*4;
      }finally{staging.unmap();}
    });
  }
  const sorts=new Map();
  // Bitonic argsort. The key and payload buffers remain intact. Equal keys use
  // the original position to break ties, padding always follows real items.
  function sort(source,target,axis=0,descending=false){/*framemath:start*/if(prefix)commit();/*framemath:end*/
    const b=get(source),out=get(target);
    if(out.source||source===target||out.count!==b.count||out.type!=='i32'||!Number.isInteger(axis)||axis<0||axis>=b.width)throw Error('Invalid argsort buffers or component');
    const n=2**Math.ceil(Math.log2(b.count)),id=[b.type,b.width,b.count,axis,!!descending].join('/');
    if(!sorts.has(id)){
      const stages=[[0,0]];
      for(let k=2;k<=n;k*=2)for(let h=k/2;h>=1;h/=2)stages.push([k,h]);
      const code=`
struct Params {size:u32, halfSpan:u32}
@group(0) @binding(0) var<storage,read> keys:array<${b.type==='i32'?'i32':'f32'}>;
@group(0) @binding(1) var<storage,read_write> ids:array<u32>;
@group(0) @binding(2) var<uniform> params:Params;
fn before(a:u32,b:u32)->bool{
 if(a>=${b.count}u||b>=${b.count}u){return a<b;}
 let x=keys[a*${b.width}u+${axis}u];let y=keys[b*${b.width}u+${axis}u];
 if(x==y){return a<b;}return x${descending?'>':'<'}y;
}
@compute @workgroup_size(128) fn run(@builtin(global_invocation_id) gid:vec3u){
 let i=gid.x;
 if(i>=${n}u){return;}
 if(params.size==0u){ids[i]=i;return;}
 let j=i^params.halfSpan;if(i>=j){return;}
 let a=ids[i];let b=ids[j];
 if(before(b,a)==((i&params.size)==0u)){ids[i]=b;ids[j]=a;}
}`;
      const pipe=programs.createComputePipeline({layout:'auto',compute:{module:programs.createShaderModule({code}),entryPoint:'run'}});
      const stride=device.limits.minUniformBufferOffsetAlignment;
      const params=buffer('sort parameters',stride*stages.length,U.UNIFORM|U.COPY_DST);
      const words=new Uint32Array(params.size/4);
      stages.forEach((stage,i)=>words.set(stage,i*stride/4));q.writeBuffer(params,0,words);
      const ids=buffer('sort indices',n*4);stats.bytes+=params.size+ids.size;
      sorts.set(id,{pipe,ids,params,stages,stride});
    }
    const {pipe,ids,params,stages,stride}=sorts.get(id),enc=device.createCommandEncoder(),pass=enc.beginComputePass();
    pass.setPipeline(pipe);
    for(let i=0;i<stages.length;i++){
      const group=device.createBindGroup({layout:pipe.getBindGroupLayout(0),entries:[
        {binding:0,resource:{buffer:b.pair[b.slot]}},{binding:1,resource:{buffer:ids}},
        {binding:2,resource:{buffer:params,offset:i*stride,size:8}}]});
      pass.setBindGroup(0,group);pass.dispatchWorkgroups(Math.ceil(n/128));
    }
    pass.end();enc.copyBufferToBuffer(ids,0,out.pair[out.slot],0,b.count*4);q.submit([enc.finish()]);/*cellmotion:start*/
    out.revision=(out.revision??0)+1;/*cellmotion:end*/
    /*framemath:start*/changed(out);/*framemath:end*/
    stats.sortPasses+=stages.length;
  }
  async function snapshot(){
    const steps={...counters},data=await Promise.all([...buffers.values()].map(b=>b.immutable?null:read(b.name)));
    return {schema,steps,data};
  }
  function validate(state){
    if(state?.schema!==schema||state.data?.length!==buffers.size||!Object.keys(counters).every(k=>Number.isSafeInteger(state.steps?.[k])&&state.steps[k]>=0))throw Error('Incompatible compute snapshot');
    let i=0;
    for(const b of buffers.values()){
      const a=state.data[i++];
      if(b.immutable?a!==null:(!(a instanceof b.Type)||a.length!==b.count*b.width))throw Error('Damaged snapshot for '+b.name);
    }
  }
  function restore(state){
    validate(state);
    timing?.reset();
    let i=0;
    for(const b of buffers.values()){const a=state.data[i++];if(!b.immutable)write(b.name,a,0,true);}
    // Compare future CPU edits against the restored mirror, never against
    // edits made after the checkpoint (which can otherwise be lost).
    for(const {b,span} of mirrors){
      const a=state.data[plan.buffers.findIndex(row=>row.name===b.name)];
      span.update(new Int32Array(a.buffer,a.byteOffset,a.length),0,a.length);
    }
    for(const key of Object.keys(counters))counters[key]=state.steps[key];
  }
  function destroy(){/*framemath:start*/if(prefix)commit();/*framemath:end*/
    if(closed)return;
    closed=true;timing?.destroy();staging?.destroy();stamp?.destroy();
    for(const job of jobs.values())job.params?.destroy();
    for(const b of buffers.values())for(const part of b.pair)part.destroy();
    for(const v of sorts.values()){v.params.destroy();v.ids.destroy();}
  }
  function upload(){/*framemath:start*/if(prefix)commit();/*framemath:end*/
    for(const {b,span} of mirrors){
      if(span.update(cpu,b.addr/4,b.count*b.width)){
        q.writeBuffer(b.pair[b.slot],span.first*4,span.data,span.first,span.length);
        /*framemath:start*/changed(b,false/*jobranges:start*/,Math.floor(span.first/b.width),Math.ceil((span.first+span.length)/b.width)/*jobranges:end*/);/*framemath:end*/
        stats.uploaded+=span.length*4;/*cellmotion:start*/
        b.revision=(b.revision??0)+1;/*cellmotion:end*/
      }
    }
  }
  upload();
  const pending=submit('start',0,null,initial);
  if(pending)await pending;
  if(programs.closed)throw Error('Device lost during compute setup');
  function frame(dt/*framemath:start*/,token/*framemath:end*/){
    /*framemath:start*/try{/*framemath:end*/
      return submit('frame',dt/*framemath:start*/,null,null,token/*framemath:end*/);
    /*framemath:start*/}catch(error){
      // Recording is speculative until queue.submit succeeds.
      invalidate();
      throw error;
    }/*framemath:end*/
  }
  return {upload,read,write,sort,snapshot,validate,restore,destroy,stats,
    buffer(name/*framemath:start*/,readOnly=false/*framemath:end*/){
      const b=get(name);
      /*framemath:start*/if(!readOnly){if(prefix)commit();changed(b,true);}/*framemath:end*/
      return b.pair[b.slot];
    },/*cellmotion:start*/
    revision(name){return get(name).revision??0;},/*cellmotion:end*/
    run:(name,dt)=>submit('manual',dt,name),tick:dt=>submit('tick',dt,null,repeating),frame};
}
