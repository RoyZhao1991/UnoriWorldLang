// Run the production Cinema setup with controlled driver callbacks. Letting
// one event-loop turn pass exposes unobserved rejections to node --test.
import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {createCinema} from '../runtime/cinema.js';
import {gpuPrograms} from '../runtime/programs.js';

function setup(t,issue,validate,compute){
  for(const key of ['GPUShaderStage','GPUBufferUsage','GPUTextureUsage']){
    if(key in globalThis)continue;
    globalThis[key]={};
    t.after(()=>{delete globalThis[key];});
  }
  const validation=Promise.withResolvers(),lost=Promise.withResolvers(),calls=[];
  const dev={
    lost:lost.promise,limits:{minUniformBufferOffsetAlignment:256},createComputePipelineAsync:compute,
    createBuffer:x=>x,createBindGroupLayout:x=>x,createBindGroup:x=>x,createPipelineLayout:x=>x,
    createShaderModule:()=>({getCompilationInfo:validate??(()=>validation.promise)}),
    createRenderPipelineAsync({fragment}){
      calls.push(fragment.entryPoint);
      return issue?.(fragment.entryPoint)??Promise.resolve({});
    }
  };
  const programs=gpuPrograms(dev),mod=programs.createShaderModule({code:'material'});
  t.after(()=>lost.resolve({reason:'destroyed'}));
  const meta={nStatic:0,layout:{},materials:[{entry:{fs:true}}],cinema:{}};
  if(compute)meta.rayDeform={code:'',ids:[0]};
  const result=createCinema({dev,meta,mod,B:{insts:{size:64}},needed:[0],pipes:[{}],dirty(){}});
  assert.deepEqual(calls,['motion_fs_0']);
  return {calls,result,programs,lost,valid:()=>validation.resolve({messages:[]}),
    invalid:()=>validation.resolve({messages:[{type:'error',lineNum:12,message:'invalid source'}]})};
}

test('Cinema material rejection during validation stays observable at the normal join',async t=>{
  const error=Error('pipeline rejected');
  const run=setup(t,name=>name==='motion_fs_0'?Promise.reject(error):undefined);
  const check=assert.rejects(run.result,e=>e===error);
  await turn();
  run.valid();
  await check;
  assert.deepEqual(run.calls,['motion_fs_0','sources','bounce','transport','temporal','lens']);
  assert.equal(run.programs.report().pending,0);
});

test('Cinema reports source diagnostics ahead of early or late pipeline failures',async t=>{
  for(const early of [true,false]){
    const pending=Promise.withResolvers();
    const run=setup(t,()=>pending.promise);
    if(early){pending.reject(Error('early material failure'));await turn();}
    run.invalid();
    await assert.rejects(run.result,/cinema WGSL: 12 invalid source/);
    if(!early)pending.reject(Error('late material failure'));
    await turn();
    assert.deepEqual(run.calls,['motion_fs_0']);
    assert.equal(run.programs.report().failures,1);
  }
});

test('Cinema observes partial batches after synchronous validation or submission errors',async t=>{
  for(const checking of [true,false]){
    const pending=Promise.withResolvers(),failure=Error('synchronous driver failure');
    const run=setup(t,name=>{
      if(name===(checking?'motion_fs_0':'sources'))return pending.promise;
      if(name==='bounce')throw failure;
    },checking?()=>{throw failure;}:undefined);
    if(!checking)run.valid();
    await assert.rejects(run.result,e=>e===failure);
    pending.reject(Error('rejected after setup stopped'));await turn();
    assert.deepEqual(run.calls,checking?['motion_fs_0']:['motion_fs_0','sources','bounce']);
    assert.equal(run.programs.report().pending,0);
    assert.equal(run.programs.report().failures,checking?1:2);
  }
});

test('Cinema cannot resume on a retired device at any compilation await',async t=>{
  for(const stage of ['validation','render','deformation']){
    const checking=stage==='validation',deform=stage==='deformation';
    const pending=Promise.withResolvers();
    const run=setup(t,name=>!deform&&name==='motion_fs_0'?pending.promise:undefined,
      undefined,deform?()=>pending.promise:undefined);
    if(!checking){run.valid();await turn();}
    assert.equal(run.programs.report().pending,deform?2:1);
    run.lost.resolve({reason:'unknown'});await turn();
    assert.equal(run.programs.closed,true);
    const fresh=setup(t);fresh.valid();await fresh.result;
    if(checking)run.valid();
    else pending.resolve({});
    await assert.rejects(run.result,/Device lost during cinema setup/);
    if(checking)pending.reject(Error('old device rejected'));
    await turn();
    assert.equal(run.calls.length,checking?1:6);
    assert.equal(run.programs.report().pending,0);
    assert.equal(fresh.programs.report().failures,0);
    assert.equal(fresh.programs.closed,false);
  }
});
