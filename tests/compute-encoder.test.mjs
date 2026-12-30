// Run the actual compiler, Wasm, host frame, world and renderer. The device
// records WebGPU queue order only. It does not emulate any shader or pixels.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {instantiate} from '../wl.mjs';
import {createRenderer} from '../runtime/render.js';
import {mountWorld,worldBudget} from '../runtime/world.js';
import {createLineage} from '../runtime/lineage.js';
import {createSpatial} from '../runtime/spatial.js';
import {createCompute} from '../runtime/compute.js';
import {fileURLToPath} from 'node:url';

const entry=fileURLToPath(new URL('optimization-24h/active-ranges/wave.wl',import.meta.url));
const post=readFileSync(new URL('../runtime/post.wgsl',import.meta.url),'utf8');
const mount=Function('worldBudget','createLineage','createSpatial','createCompute','return '+mountWorld)
  (worldBudget,createLineage,createSpatial,createCompute);

async function setup(t,code,extra={}){
  const page=webPage(code);
  const host=page.slice(page.indexOf('function frame(alpha,'),page.indexOf('const lastHud='));
  for(const [key,value] of Object.entries({
    navigator:{gpu:{getPreferredCanvasFormat:()=> 'bgra8unorm'}},
    GPUTextureUsage:{TEXTURE_BINDING:1,RENDER_ATTACHMENT:2,COPY_SRC:4,COPY_DST:8},
    GPUShaderStage:{VERTEX:1,FRAGMENT:2,COMPUTE:4},
    GPUMapMode:{READ:1},GPUBufferUsage:{QUERY_RESOLVE:64,MAP_READ:128,UNIFORM:1,STORAGE:2,COPY_SRC:4,COPY_DST:8,VERTEX:16,INDEX:32}
  })){
    const old=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{value,configurable:true});
    t.after(()=>{if(old)Object.defineProperty(globalThis,key,old);else delete globalThis[key];});
  }
  const log=[],flags={},noop=()=>{},same=x=>x;
  const dev={destroy:noop,
    features:new Set(['rg11b10ufloat-renderable']),lost:new Promise(()=>{}),
    limits:{maxBufferSize:2**28,maxUniformBufferBindingSize:65536,maxStorageBufferBindingSize:2**27,minStorageBufferOffsetAlignment:256},
    createBindGroup:same,createBindGroupLayout:same,createPipelineLayout:same,createSampler:same,
    createQuerySet:same,createBuffer:({size})=>({size,mapAsync:async()=>{},getMappedRange:()=>new ArrayBuffer(size),destroy:noop,unmap:noop}),
    createTexture:({size})=>({destroy:noop,createView:desc=>({width:size[0],...desc})}),
    createShaderModule:()=>({getCompilationInfo:async()=>({messages:[]})}),
    createRenderPipelineAsync:async d=>d,
    createComputePipelineAsync:async d=>({...d,getBindGroupLayout:noop}),
    queue:{writeBuffer:noop,writeTexture:noop,submit(commands){
      log.push(commands);
      if(flags.reject)throw Error('submit rejected');
    }},
    createCommandEncoder(){
      const passes=[];
      return {resolveQuerySet:noop,copyBufferToBuffer:()=>passes.push('copy'),finish:()=>passes,
        beginComputePass(){
          let label;
          return {setPipeline:p=>{label=p.label;},setBindGroup:noop,dispatchWorkgroups:()=>passes.push(label),end:noop};
        },
        beginRenderPass:()=>({setPipeline:p=>passes.push(p.fragment?.entryPoint),setBindGroup:noop,
          setVertexBuffer:noop,setIndexBuffer:noop,setScissorRect:noop,draw:noop,drawIndexed:noop,end:noop})};
    }
  };
  const canvas={width:320,height:180,getContext:()=>({configure:noop,getCurrentTexture(){
    if(flags.unconfigured)throw Error('canvas unavailable');
    return {createView:same};
  }})};
  const w=instantiate(code);w.init();
  const mod=new WebAssembly.Module(code.wasm),sections={};
  for(const key of ['vertices','parents','indices','dfg','light','wgsl'])
    sections[key]=WebAssembly.Module.customSections(mod,'world.'+key)[0];
  sections.wgsl=new TextDecoder().decode(sections.wgsl);
  const prog={...w,mem:w.X.memory,meta:{...code.meta,...extra},sections,X:{view(...args){
    if(flags.trap)throw Error('view failed');
    w.X.view(...args);
  }}};
  const R=await createRenderer(canvas,prog,{post},null,null,{dev,adapter:{info:{}}});
  const world=await mount(prog,R,canvas,{},false);
  t.after(()=>{world.destroy();R.destroy();});
  const draw=Function('R','world','prog','canvas','drain','guard',
    'let stopped=false,rebuilding=false,manual=true,clock=0,recoveryAttempts=0;'+host+';return frame')
    (R,world,prog,canvas,()=>flags.hud?.(),fn=>{try{fn();return true;}catch{return false;}});
  log.length=0;
  return {flags,log,g:world.api.compute,frame:()=>draw(0),step(){w.tick();world.tick();}};
}
for(const fault of ['reject','unconfigured']){
  test('retry publishes visibility only after a successful draw, fault='+fault,async t=>{
    const code=compile(entry,{portable:true,cacheVisibility:true});
    assert.ok(code.meta.dryGrade);
    const {flags,log,frame}=await setup(t,code);
    flags[fault]=true;
    assert.throws(frame,fault==='reject'?/submit rejected/:/canvas unavailable/);
    flags[fault]=false;
    frame();
    const refreshed=()=>log.at(-1)[0].filter(p=>['half_fs','blur_fs','visibility_fs','cached_grade_fs'].includes(p));
    assert.deepEqual(refreshed(),['half_fs','blur_fs','visibility_fs','cached_grade_fs']);
    frame();
    assert.deepEqual(refreshed(),['cached_grade_fs']);
  });
}
for(const frameShare of [false,true]){
  const prefix='frameShare='+frameShare+' / ';
  const code=compile(entry,{portable:true,frameShare});
  const solve=frameShare?['recover']:['recover','response'];

  test(prefix+'compute precedes render in one command buffer, then reuse or explicit frame',async t=>{
    const {g,log,frame,step}=await setup(t,code);
    assert.equal(frame(),true);
    assert.equal(log.length,1);
    assert.equal(log[0].length,1);
    assert.deepEqual(log[0][0].slice(0,solve.length),solve);
    assert.equal(log[0][0].at(-1),'grade_fs');
    frame();assert.equal(log.length,2);assert.equal(log[1].length,1);
    assert.ok(!log[1][0].some(name=>solve.includes(name)));
    assert.equal(log[1][0].at(-1),'grade_fs');
    step();g.frame(.01);assert.deepEqual(log[2],[solve]);
    step();frame();assert.deepEqual(log[3][0].slice(0,solve.length),solve);
  });

  test(prefix+'aborted host view or canvas still commits compute once, retry reuses it',async t=>{
    const {flags,log,frame,step}=await setup(t,code);
    flags.trap=true;assert.equal(frame(),false);assert.deepEqual(log,[[solve]]);
    flags.trap=false;step();flags.unconfigured=true;
    assert.throws(frame,/canvas unavailable/);assert.deepEqual(log,[[solve],[solve]]);
    flags.unconfigured=false;frame();assert.equal(log.length,3);assert.equal(log[2].length,1);
    assert.ok(!log[2][0].includes(solve[0]));
  });

  test(prefix+'rejected combined submit never resubmits the same command, re-encodes jobs next frame',async t=>{
    const {flags,log,frame}=await setup(t,code);
    flags.reject=true;assert.throws(frame,/submit rejected/);assert.equal(log.length,1);
    flags.reject=false;frame();assert.equal(log.length,2);
    assert.deepEqual(log[1][0].slice(0,solve.length),solve);assert.notEqual(log[0][0],log[1][0]);
  });

  test(prefix+'external read in host stage flushes compute before copy and render, escaped inputs stay immediate',async t=>{
    const {flags,log,g,frame,step}=await setup(t,code);
    let read;flags.hud=()=>{read=g.read('readout',0,1);};
    frame();await read;
    assert.deepEqual(log.slice(0,2),[[solve],[['copy']]]);assert.equal(log[2].length,1);
    flags.hud=null;g.buffer('input_');step();frame();
    assert.deepEqual(log[3],[solve]);assert.equal(log[4].length,1);
  });

  test(prefix+'adaptive budget keeps two immediate submissions',async t=>{
    const {frame,log}=await setup(t,code,{universe:{adaptive:true}});
    frame();assert.equal(log.length,2);assert.deepEqual(log[0],[solve]);assert.equal(log[1].length,1);
  });

  test(prefix+'frameEncoder=false separates the submissions without changing the solve plan',async t=>{
    const separate=compile(entry,{portable:true,frameShare,frameEncoder:false});
    assert.equal(separate.meta.separateFrame,true);
    assert.ok(!code.meta.separateFrame);
    assert.equal(!!code.meta.frameRanges[0].joined,frameShare);
    assert.deepEqual(separate.meta.frameRanges,code.meta.frameRanges);
    const {log,frame,step}=await setup(t,separate);
    for(let i=0;i<2;i++){
      if(i)step();
      assert.equal(frame(),true);
      assert.equal(log.length,2*i+2);
      assert.deepEqual(log[2*i],[solve]);
      assert.equal(log[2*i+1].length,1);
      assert.equal(log[2*i+1][0].at(-1),'grade_fs');
      assert.ok(!log[2*i+1][0].includes(solve[0]));
    }
  });
}
