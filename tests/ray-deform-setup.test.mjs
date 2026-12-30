import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {gpuPrograms} from '../runtime/programs.js';
import {rayDeformer} from '../runtime/ray-deform.js';

function start(t,fail){
  for(const key of ['GPUBufferUsage','GPUShaderStage']){
    if(key in globalThis)continue;
    globalThis[key]={};
    t.after(()=>{delete globalThis[key];});
  }
  const motion=Promise.withResolvers(),bounds=Promise.withResolvers(),lost=Promise.withResolvers();
  const calls=[],stats={},error=Error('synchronous submission failure');
  const dev={lost:lost.promise,limits:{minUniformBufferOffsetAlignment:256},
    createBuffer:x=>x,createBindGroupLayout:x=>x,createBindGroup:x=>x,
    createPipelineLayout:x=>x,createShaderModule:()=>({}),
    createComputePipelineAsync({compute:{entryPoint}}){
      calls.push(entryPoint);
      if(entryPoint===fail)throw error;
      return entryPoint==='moveFaces'?motion.promise:bounds.promise;
    }};
  t.after(()=>lost.resolve({reason:'destroyed'}));
  const programs=gpuPrograms(dev);
  const result=rayDeformer(dev,{uniforms:{},frame:{}},{ids:[0],code:''},2,{},{},'',stats);
  assert.deepEqual(calls,fail==='moveFaces'?['moveFaces']:['moveFaces','fitParents']);
  return {programs,result,motion,bounds,lost,stats,error};
}

test('ray setup preserves synchronous failures and observes an orphaned first request',async t=>{
  for(const fail of ['moveFaces','fitParents']){
    const run=start(t,fail);
    await assert.rejects(run.result,e=>e===run.error);
    if(fail==='fitParents'){
      assert.equal(run.programs.report().pending,1);
      run.motion.reject(Error('late first failure'));await turn();
    }
    assert.equal(run.programs.report().pending,0);
    assert.equal(run.programs.report().failures,fail==='moveFaces'?1:2);
  }
});

test('the two requests overlap and retain real errors across device retirement',async t=>{
  for(const reject of [false,true]){
    const old=start(t);
    assert.equal(old.programs.report().pending,2);
    old.lost.resolve({reason:'unknown'});await turn();
    assert.equal(old.programs.closed,true);
    const next=start(t);
    next.bounds.resolve({});next.motion.resolve({});
    assert.equal((await next.result).bytes,2*48+2*4+2*256);
    const failure=Error('compute pipeline rejected');
    if(reject)old.bounds.reject(failure);
    else old.bounds.resolve({});
    old.motion.resolve({});
    await assert.rejects(old.result,reject?e=>e===failure:/Device lost during cinema setup.*ray deformation/);
    assert.deepEqual(old.stats,{});
    assert.equal(old.programs.report().pending,0);
    assert.equal(old.programs.report().failures,Number(reject));
    assert.equal(next.programs.report().failures,0);
    assert.equal(next.programs.closed,false);
    assert.equal(next.stats.rayRefits,0);
  }
});
