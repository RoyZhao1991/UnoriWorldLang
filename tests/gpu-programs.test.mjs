import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {gpuPrograms} from '../runtime/programs.js';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {mem,src,VIEW} from './util.mjs';

// A deterministic model of the observed failure frontier, not a browser test.
function device(){
  const created=[],calls=[],uses=new Map(),onLoss=Promise.withResolvers();
  function issue(d){
    const touched=new Set([d.compute?.module,d.vertex?.module,d.fragment?.module]);
    touched.delete(undefined);
    calls.push(d);
    for(const m of touched){
      const count=(uses.get(m)??0)+1;
      uses.set(m,count);
      if(count===128)throw Error('simulated nesting limit');
    }
    return {d};
  }
  const dev={
    lost:onLoss.promise,createShaderModule(source){
      const m=Object.freeze({id:created.length});
      created.push({source,m});return m;
    },
    createRenderPipeline:issue,createComputePipeline:issue,
    createRenderPipelineAsync:async d=>issue(d),createComputePipelineAsync:async d=>issue(d)
  };
  return {dev,created,calls,uses,lose:onLoss.resolve};
}
function draw(module,f=module){
  return Object.freeze({layout:'auto',vertex:Object.freeze({module,entryPoint:'vs'}),
    fragment:Object.freeze({module:f,entryPoint:'fs',targets:[{format:'rgba8unorm'}]})});
}
const vertex='@vertex fn vs(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{return vec4f(array(0.,1.,2.)[i],0.,0.,1.);}';
const code=vertex+'@fragment fn fs()->@location(0) vec4f{return vec4f(1.);}';
test('model reaches request 128 without a cap, all capped policies reserve before awaiting',async()=>{
  assert.ok(code.length<322);
  const initial=device(),plain=gpuPrograms(initial.dev,{limit:Infinity});
  const raw=draw(plain.createShaderModule({code}));
  for(let i=1;i<128;i++)await plain.createRenderPipelineAsync(raw);
  await assert.rejects(plain.createRenderPipelineAsync(raw),/simulated nesting limit/);
  for(const limit of [1,4,8,16,32,64]){
    const {dev,calls,created,uses}=device(),lib=gpuPrograms(dev,{limit});
    const layout=Object.freeze({}),hint={entryPoint:'vs',layout};
    const desc={code,label:'scene',compilationHints:[hint]};
    const m=lib.createShaderModule(desc),d=draw(m);
    desc.code='changed';hint.entryPoint='other';desc.compilationHints.length=0;
    const pending=Array.from({length:158},()=>lib.createRenderPipelineAsync(d));
    assert.equal(calls.length,158);
    assert.equal(lib.report().pending,158);
    await Promise.all(pending);
    assert.equal(lib.report().pending,0);
    assert.equal(lib.report().peakUses,limit);
    assert.equal(created.length,Math.ceil(158/limit));
    for(const {source,m}of created){
      assert.deepEqual(source,{code,label:'scene',compilationHints:[{entryPoint:'vs',layout}]});
      assert.equal(source.compilationHints[0].layout,layout);
      assert.ok(uses.get(m)<=limit);
    }
    for(const [i,r]of calls.entries()){
      assert.equal(r.vertex.module,r.fragment.module);
      assert.equal(r.vertex.module,created[Math.floor(i/limit)].m);
      assert.equal(r.fragment.targets,d.fragment.targets);
    }
    assert.equal(d.vertex.module,m);
    assert.equal(d.fragment.module,m);
  }
});
test('distinct modules, pipelines and stage kinds share a device budget by logical module identity',async()=>{
  const {dev,calls,created}=device(),lib=gpuPrograms(dev,{limit:2});
  const a=lib.createShaderModule({code}),b=lib.createShaderModule({code});
  const layout=Object.freeze({}),compute={module:a,entryPoint:'grid_vertices',constants:{SIZE:12}};
  lib.createRenderPipeline({layout,vertex:{module:a,entryPoint:'shadow'}});
  await gpuPrograms(dev).createRenderPipelineAsync(draw(a,b));
  lib.createComputePipeline(Object.freeze({layout,compute}));
  await lib.createComputePipelineAsync({layout,compute});
  lib.createRenderPipeline(draw(b,a));
  lib.createRenderPipeline(draw(a,b));
  assert.deepEqual(calls.map(d=>[d.vertex?.module.id,d.fragment?.module.id,d.compute?.module.id]),[
    [0,undefined,undefined],[0,1,undefined],[undefined,undefined,2],
    [undefined,undefined,2],[1,3,undefined],[3,4,undefined]]);
  assert.equal(calls[2].layout,layout);
  assert.equal(calls[2].compute.constants,compute.constants);
  assert.equal(created.length,5);
  assert.equal(lib.report().compute,2);
  assert.equal(lib.report().render,4);
});
test('failed synchronous and pending creations reserve their original slots and preserve errors',async()=>{
  const {dev,created,calls}=device(),wait=Promise.withResolvers();
  const failure=Error('metal pipeline error'),sync=dev.createRenderPipeline,async=dev.createRenderPipelineAsync;
  const lib=gpuPrograms(dev,{limit:2}),args=draw(lib.createShaderModule({code}));
  dev.createRenderPipeline=()=>{throw failure;};
  assert.throws(()=>lib.createRenderPipeline(args),e=>e===failure);
  dev.createRenderPipelineAsync=()=>wait.promise;
  const p=lib.createRenderPipelineAsync(args);
  dev.createRenderPipeline=sync;dev.createRenderPipelineAsync=async;
  const q=lib.createRenderPipelineAsync(args);
  await q;
  assert.equal(calls[0].vertex.module,created[1].m);
  wait.reject(failure);
  await assert.rejects(p,e=>e===failure);
  assert.equal(lib.report().failures,2);
  assert.equal(lib.report().pending,0);
});
test('device loss, intentional close and reconstruction do not cross devices',async()=>{
  const a=device(),b=device(),old=gpuPrograms(a.dev,{limit:1}),fresh=gpuPrograms(b.dev,{limit:1});
  assert.equal(gpuPrograms(a.dev),old);
  const d=draw(old.createShaderModule({code})),e=draw(fresh.createShaderModule({code}));
  old.createRenderPipeline(d);fresh.createRenderPipeline(e);
  a.lose({reason:'unknown',message:'test loss'});await a.dev.lost;
  assert.ok(old.report().closed);assert.ok(!fresh.report().closed);
  assert.throws(()=>old.createRenderPipeline(d),/closed/);
  fresh.createRenderPipeline(e);
  assert.notEqual(b.calls[1].vertex.module,a.calls[0].vertex.module);
  assert.equal(b.created.length,2);
  fresh.close();fresh.close();
  assert.throws(()=>fresh.createShaderModule({code}),/closed/);
});
test('WebKit includes iOS shells, not desktop or Android Chromium tokens',()=>{
  const policy=userAgent=>gpuPrograms(device().dev,{userAgent}).report().limit;
  for(const ua of ['(Macintosh) AppleWebKit/605.1.15 Version/26.5 Safari/605.1.15',
    'AppleWebKit/605.1.15','(iPhone) AppleWebKit/605.1.15 CriOS/159',
    '(iPad) AppleWebKit/605.1.15 Mobile/15E148 MicroMessenger/8'])assert.equal(policy(ua),8);
  for(const ua of ['','Gecko/20100101 Firefox/151','AppleWebKit/537.36 Chrome/159.0 Safari/537.36 Edg/159',
    '(Android) AppleWebKit/537.36 Chrome/133.0 Mobile Safari/537.36 MicroMessenger/8'])assert.equal(policy(ua),null);
  for(const limit of [0,-1,NaN,1.2])assert.throws(()=>gpuPrograms(device().dev,{limit}),RangeError);
});
test('every runtime pipeline enters the library, including directly generated release pages',()=>{
  const dir=new URL('../runtime/',import.meta.url);
  for(const name of readdirSync(dir).filter(n=>n.endsWith('.js')&&n!=='programs.js')){
    const s=readFileSync(new URL(name,dir),'utf8');
    for(const m of s.matchAll(/(\w+)\.create(ShaderModule|(?:Render|Compute)Pipeline(?:Async)?)\(/g))
      assert.equal(m[1],'programs',name+' '+m[0]);
  }
  for(const release of [false,true]){
    const c=compile(mem,{...src('universe {adaptive:false}\ncinema {curve:"linear"}\nsky(_d){return vec3(0.0)}\n'+VIEW),portable:true,release});
    assert.equal(c.diags.errors.length,0,c.diags.render());
    const html=webPage(c);
    assert.equal(html.match(/function gpuPrograms\(/g)?.length,1);
    assert.doesNotMatch(html,/^import |GPUDevice\.prototype/m);
    assert.match(html,/programs\.createRenderPipelineAsync\(/);
  }
});
