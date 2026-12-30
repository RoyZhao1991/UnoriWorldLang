import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {openDevice} from '../runtime/device.js';
import {webPage} from '../src/web.mjs';
import {build} from './util.mjs';

const required={maxTextureDimension2D:8193,maxSampledTexturesPerShaderStage:17,
  maxStorageBuffersPerShaderStage:9,maxBindingsPerBindGroup:1001};
const optional=['timestamp-query','rg11b10ufloat-renderable'];
const unavailable='WebGPU is not available in this browser';
const recovery={phase:'recovery',lost:{reason:'unknown',message:'previous loss'}};
const json=x=>JSON.parse(JSON.stringify(x));
const checkJson=x=>assert.deepEqual(json(x),x);

// Like the browser, expose limit attributes on the prototype. Deliberately
// give adapter and device independent grants, denial reasons and lifetimes.
function platform(opts={}){
  const log={adapter:[],device:[],destroyed:0,reads:0};
  const features=opts.features??optional;
  const bind=(data,granted)=>({features:new Set(granted),limits:Object.create(data)});
  const loss=Promise.withResolvers();
  if(opts.lost)loss.resolve(opts.lost);
  const dev={...bind(opts.deviceLimits??required,opts.granted??features),
    lost:loss.promise,destroy(){log.destroyed++;}};
  const adapter={
    ...bind(opts.limits??required,features),info:opts.info??{isFallbackAdapter:false},
    async requestDevice(config){
      log.device.push(config);
      if(opts.denyDevice)throw opts.denyDevice;
      return opts.noDevice?null:dev;
    }
  };
  const navigator={get gpu(){
    log.reads++;
    if(opts.denyAccess)throw opts.denyAccess;
    if(opts.noAPI)return;
    return {async requestAdapter(config){
      log.adapter.push(config);
      if(opts.denyAdapter)throw opts.denyAdapter;
      return opts.noAdapter?null:adapter;
    }};
  }};
  return {dev,adapter,log,loss,context:{navigator,isSecureContext:opts.secure??true}};
}

function environment(t){
  const keys=['navigator','isSecureContext'],original=Object.getOwnPropertyDescriptors(globalThis);
  t.after(()=>{
    for(const key of keys){
      if(original[key])Object.defineProperty(globalThis,key,original[key]);
      else delete globalThis[key];
    }
  });
  return opts=>{
    const env=platform(opts);
    for(const key of keys)Object.defineProperty(globalThis,key,{configurable:true,value:env.context[key]});
    return env;
  };
}

test('device requests once, negotiates available optional features and snapshots JSON capabilities',async t=>{
  const use=environment(t);
  for(const features of [[],[optional[0]],[optional[1]],optional]){
    const {log,dev,adapter,loss}=use({features});
    const result=await openDevice(required),caps=result.capabilities;
    assert.deepEqual(log.adapter,[{powerPreference:'high-performance'}]);
    assert.deepEqual(log.device,[{requiredFeatures:features,requiredLimits:required}]);
    assert.equal(result.dev,dev);assert.equal(result.adapter,adapter);
    assert.equal(caps.backend,'webgpu');assert.equal(caps.phase,'startup');
    assert.equal(caps.adapter.fallback,false);assert.ok(caps.secure&&caps.exposed);
    assert.deepEqual(caps.device.features,features);assert.deepEqual(caps.optional.features,optional);
    assert.equal(caps.device.limits.maxBufferSize,null);
    assert.equal(caps.device.limits.maxBindingsPerBindGroup,1001);
    checkJson(caps);
    // Loss after a successful negotiation is still observable by the renderer.
    loss.resolve(recovery.lost);
    assert.equal(await dev.lost,recovery.lost);assert.equal(log.destroyed,0);
  }
  const {log}=use({features:['shader-f16',...optional],info:{isFallbackAdapter:true}});
  const limits={...required},options={...recovery,requiredFeatures:['shader-f16','shader-f16','timestamp-query']};
  const task=openDevice(limits,options);
  limits.maxTextureDimension2D=1;options.requiredFeatures.length=0;
  const {capabilities}=await task;
  assert.deepEqual(log.device,[{requiredFeatures:['shader-f16',...optional],requiredLimits:required}]);
  assert.equal(capabilities.adapter.fallback,true);assert.equal(capabilities.phase,'recovery');
  assert.deepEqual(capabilities.lost,recovery.lost);
  assert.deepEqual(capabilities.required,{features:['shader-f16','timestamp-query'],limits:required});
  checkJson(capabilities);
});

test('failure retains native reasons, stage, required values and the original diagnostic',async t=>{
  const use=environment(t);
  async function fail(opts,code,stage,message,limits=required,options={}){
    const {log}=use(opts);
    let details;
    await assert.rejects(openDevice(limits,options),e=>{
      assert.equal(e.message,message);assert.equal(e.code,code);assert.equal(e.details.stage,stage);
      assert.equal(e.details.phase,options.phase??'startup');
      if(options.lost)assert.deepEqual(e.details.lost,options.lost);
      const cause=opts.denyAccess??opts.denyAdapter??opts.denyDevice;
      if(cause)assert.equal(e.cause,cause);
      checkJson(e.details);details=e.details;return true;
    });
    if(['context','access','api'].includes(stage))assert.deepEqual(log.adapter,[]);
    if(stage==='context')assert.equal(log.reads,0);
    assert.equal(log.destroyed,stage==='device'?1:0);
    assert.equal(log.device.length,['device','requestDevice'].includes(stage)?1:0);
    return details;
  }
  await fail({secure:false},'E_GPU_INSECURE','context',unavailable);
  await fail({noAPI:true},'E_GPU_UNAVAILABLE','api',unavailable);
  await fail({denyAccess:new Error('blocked by user')},'E_GPU_UNAVAILABLE','access','blocked by user');
  const none=await fail({noAdapter:true},'E_GPU_ADAPTER','requestAdapter',unavailable);
  assert.equal(none.reason,'unavailable');
  const denied=await fail({denyAdapter:new Error('adapter denied')},'E_GPU_ADAPTER','requestAdapter','adapter denied');
  assert.equal(denied.reason,'rejected');
  await fail({denyDevice:new DOMException('backend failed','OperationError')},'E_GPU_DEVICE','requestDevice','backend failed');
  await fail({noDevice:true},'E_GPU_DEVICE','requestDevice',unavailable);
  const immediate=await fail({lost:{reason:'destroyed',message:'immediate'}},'E_GPU_LOST','requestDevice','immediate');
  assert.equal(immediate.reason,'destroyed');
  const lost=await fail({lost:{reason:'unknown',message:''}},'E_GPU_LOST','requestDevice','GPU device lost',required,recovery);
  assert.equal(lost.message,'');
  await fail({noAdapter:true},'E_GPU_ADAPTER','requestAdapter',unavailable,required,recovery);
  for(const [key,value] of Object.entries(required)){
    const low={...required,[key]:value-1};
    for(const stage of ['adapter','device']){
      const opts=stage==='adapter'?{limits:low}:{deviceLimits:low};
      const mismatch=await fail(opts,'E_GPU_LIMIT',stage,'Material requires '+key+' = '+value+', '+stage+' supports '+(value-1));
      assert.equal(mismatch.name,key);assert.equal(mismatch.comparison,'>=');
      assert.equal(mismatch.requested,value);assert.equal(mismatch.available,value-1);
    }
  }
  await fail({limits:{}},'E_GPU_LIMIT','adapter','Material requires maxTextureDimension2D = 8193, adapter supports unknown');
  for(const key of ['minStorageBufferOffsetAlignment','minUniformBufferOffsetAlignment']){
    const aligned={[key]:256};
    const high=await fail({limits:{[key]:512}},'E_GPU_LIMIT','adapter','Material requires '+key+' = 256, adapter supports 512',aligned);
    assert.equal(high.comparison,'<=');
    use({limits:{[key]:128},deviceLimits:aligned});
    const r=await openDevice(aligned);assert.equal(r.capabilities.device.limits[key],256);
  }
  const feature={requiredFeatures:['shader-f16']};
  const msg='Missing required GPU features: shader-f16';
  await fail({},'E_GPU_FEATURE','adapter',msg,required,feature);
  const missing=await fail({features:['shader-f16'],granted:[]},'E_GPU_FEATURE','device',msg,required,feature);
  assert.deepEqual(missing.missing,feature.requiredFeatures);
});

test('dev and release use one self-contained device prewarm and no GPU entry on vector pages',async()=>{
  for(const release of [false,true]){
    const opts={release,portable:true};
    const text=webPage(build('',opts));
    assert.doesNotMatch(text,/requestAdapter|function openDevice|prewarm\s*=\s*openDevice/);
    const program=build('sky(d){return d}',opts);
    program.meta.requiredLimits={...required};
    const html=webPage(program);
    const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].filter(m=>m[1].includes('function openDevice'));
    assert.equal(scripts.length,1);
    assert.ok(scripts[0].index<html.indexOf('id="program"'));
    const run=ctx=>runInNewContext(scripts[0][1]+'\n;prewarm',ctx);
    await assert.rejects(run({navigator:{},isSecureContext:true}),e=>e.code==='E_GPU_UNAVAILABLE');
    await assert.rejects(run({navigator:{},isSecureContext:false}),e=>e.code==='E_GPU_INSECURE');
    const {context,log,dev}=platform({});
    const result=await run(context);
    assert.equal(result.dev,dev);
    assert.equal(log.adapter.length,1);
    assert.deepEqual(json(log.device),[{requiredFeatures:optional,requiredLimits:required}]);
    assert.deepEqual(json(result.capabilities.required.limits),required);
  }
});
