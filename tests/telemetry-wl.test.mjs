import test from 'node:test';
import assert from 'node:assert/strict';
import {createCompute} from '../runtime/compute.js';

// A controlled command queue for lifecycle and ordering tests. Real WebGPU
// execution and exposure to WL are checked in telemetry-wl.browser.test.mjs.
function recordingDevice(t,available=true){
  const constants={
    GPUShaderStage:{COMPUTE:4},GPUMapMode:{READ:1},
    GPUBufferUsage:{STORAGE:1,COPY_SRC:2,COPY_DST:4,MAP_READ:8,UNIFORM:16,QUERY_RESOLVE:32}
  };
  for(const [k,value] of Object.entries(constants)){
    const old=Object.getOwnPropertyDescriptor(globalThis,k);
    Object.defineProperty(globalThis,k,{configurable:true,value});
    t.after(()=>{if(old)Object.defineProperty(globalThis,k,old);else delete globalThis[k]});
  }
  const calls=[],buffers=[],queries=[],pending=[];
  const device={
    features:new Set(available?['timestamp-query']:[]),
    limits:{maxStorageBufferBindingSize:65536},
    queue:{writeBuffer(){},submit([cmd]){calls.push(cmd)}},
    createBuffer({size,usage,label}){
      const storage=new ArrayBuffer(size);
      const b={size,usage,label,closed:false,mapped:false,
        mapAsync(mode){
          assert.equal(mode,GPUMapMode.READ);
          assert.equal(b.mapped,false);
          assert.equal(b.closed,false);
          return new Promise((resolve,reject)=>pending.push({
            b,reject,
            finish(a,b0){new BigUint64Array(storage).set([a,b0]);b.mapped=true;resolve()}
          }));
        },
        getMappedRange(){assert.ok(b.mapped&&!b.closed);return storage},
        unmap(){assert.equal(b.mapped,true);b.mapped=false},
        destroy(){assert.equal(b.closed,false);b.closed=true}
      };
      buffers.push(b);
      return b;
    },
    createQuerySet(config){
      assert.deepEqual(config,{type:'timestamp',count:2});
      const q={closed:false,destroy(){assert.equal(q.closed,false);q.closed=true}};
      queries.push(q);return q;
    },
    createShaderModule(){return {};},createBindGroupLayout(){},createPipelineLayout(){},createBindGroup(){},
    async createComputePipelineAsync(){return {getBindGroupLayout(){}}},
    createCommandEncoder(){
      const cmd=[];
      return {
        beginComputePass(options){
          const w=options?.timestampWrites;
          if(w)assert.deepEqual(w,{querySet:queries[0],beginningOfPassWriteIndex:0,endOfPassWriteIndex:1});
          cmd.push(w?'timed':'plain');
          return {setPipeline(){},setBindGroup(){},dispatchWorkgroups(){cmd.push('dispatch')},end(){cmd.push('end')}};
        },
        resolveQuerySet(q,start,count,buf,off){
          assert.equal(q,queries[0]);assert.equal(buf.usage,34);
          assert.deepEqual([start,count,off],[0,2,0]);cmd.push('resolve');
        },
        copyBufferToBuffer(src,offset,dst,to,bytes){
          assert.equal(src.usage,34);assert.equal(dst.usage,12);
          assert.deepEqual([offset,to,bytes],[0,0,16]);cmd.push('copy');
        },
        finish(){return cmd}
      };
    }
  };
  return {device,calls,buffers,queries,pending};
}

function plan(rates){
  return {buffers:[{name:'x',type:'i32',count:1,width:1}],
    jobs:rates.map((rate,i)=>({rate,name:'job'+i,target:'x',reads:[],code:''}))};
}

test('10.01 unobserved and unsupported compute has no timer allocation or query traffic',async t=>{
  for(const [observe,feature] of [[false,true],[true,false]]){
    const {device,calls,queries,pending}=recordingDevice(t,feature);
    const g=await createCompute(device,plan(['start','tick','frame','manual']),null,observe);
    assert.equal(g.tick(.01),undefined);
    assert.equal(g.frame(.01),undefined);
    g.run('job3',.01);
    assert.equal(queries.length,0);assert.equal(pending.length,0);
    assert.equal(g.stats.timingBytes,0);
    assert.deepEqual([g.stats.tickGpuMs,g.stats.frameGpuMs],[-1,-1]);
    assert.deepEqual(calls,Array(4).fill(['plain','dispatch','end']));
    g.destroy();
  }
});

test('10.01 bounded mappings cover entire passes, isolate rates and keep the newest completed sample',async t=>{
  const {device,calls,pending,queries}=recordingDevice(t);
  const g=await createCompute(device,plan(['start','tick','tick','frame','manual']),null,true);
  assert.equal(queries.length,1);
  assert.equal(g.stats.timingBytes,80);
  g.run('job4',.01);
  for(let i=0;i<3;i++)assert.equal(g.tick(.01),undefined);
  assert.equal(g.frame(.01),undefined);
  assert.equal(pending.length,3);
  assert.equal(new Set(pending.map(r=>r.b)).size,3);
  assert.deepEqual(calls.map(c=>c[0]),['plain','plain','timed','timed','plain','timed']);
  assert.deepEqual(calls[2],['timed','dispatch','dispatch','end','resolve','copy']);
  assert.deepEqual(calls[4],['plain','dispatch','dispatch','end']);
  assert.deepEqual([g.stats.tickGpuMs,g.stats.frameGpuMs],[-1,-1]);
  const start=1n<<59n;
  pending[1].finish(start,start+1250001n);
  pending[2].finish(start,start);
  await Promise.resolve();
  assert.deepEqual([g.stats.tickGpuMs,g.stats.frameGpuMs],[1.250001,0]);
  pending[0].finish(0n,9000000n);
  await Promise.resolve();
  assert.equal(g.stats.tickGpuMs,1.250001);
  assert.equal(g.stats.downloaded,0);
  assert.equal(g.stats.bytes,4);
  assert.ok(pending.every(r=>!r.b.mapped));
  g.destroy();
});

test('10.01 rewind fences stale callbacks, cancelled reads free slots, and recreated devices start empty',async t=>{
  const config=plan(['tick']);
  const {device,buffers,queries,pending}=recordingDevice(t);
  const g=await createCompute(device,config,null,true);
  assert.equal(g.stats.timingBytes,48);
  g.tick(.01);pending[0].finish(10n,1000010n);
  await Promise.resolve();
  assert.equal(g.stats.tickGpuMs,1);
  g.tick(.01);
  g.restore({schema:JSON.stringify(config),steps:{start:0,tick:0,frame:0,manual:0},data:[new Int32Array(1)]});
  pending[1].finish(0n,888n);
  await Promise.resolve();
  assert.equal(g.stats.tickGpuMs,-1);
  g.tick(.01);pending[2].reject(Error('cancelled'));
  await Promise.resolve();
  g.tick(.01);pending[3].finish(100n,2n);
  await Promise.resolve();
  assert.equal(g.stats.tickGpuMs,-1);
  g.tick(.01);pending[4].finish(1n,2000001n);
  await Promise.resolve();
  assert.equal(g.stats.tickGpuMs,2);
  assert.equal(pending[2].b,pending[4].b);
  g.tick(.01);g.tick(.01);
  g.destroy();g.destroy();
  pending[5].reject(Error('destroyed'));pending[6].finish(0n,1n);
  await Promise.resolve();
  assert.equal(g.stats.tickGpuMs,-1);
  assert.ok(buffers.every(b=>b.closed)&&queries.every(q=>q.closed));
  const second=recordingDevice(t);
  const h=await createCompute(second.device,config,null,true);
  assert.equal(h.stats.tickGpuMs,-1);
  h.tick(.01);second.pending[0].finish(0n,250000n);
  await Promise.resolve();
  assert.equal(h.stats.tickGpuMs,.25);assert.equal(g.stats.tickGpuMs,-1);
  h.destroy();
});
