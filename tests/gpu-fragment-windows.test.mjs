import test from 'node:test';
import assert from 'node:assert/strict';
import {fragmentWindows,rasterPlan} from '../runtime/render.js';
import {gpuPrograms} from '../runtime/programs.js';
import {releaseShader} from '../src/release.mjs';
import {webPage} from '../src/web.mjs';
import {build} from './util.mjs';

// No GPU or shader compilation here. Check the exact strings and descriptors
// submitted by the engine, including requests not in the material forecast.
const webkit='AppleWebKit/605.1.15 Safari/605.1.15';
const indices=Array.from({length:24},(_,i)=>i);
function world(order=indices){
  const materials=order.map(i=>({display:true,entry:{vs:'vs',fs:'shade'+i}}));
  return {materials,batches:materials.map((_,mat)=>({mat})),output:'direct'};
}
const prefix=`// 🟩 @fragment fn decoy(){}} ;
@id(1) override level:f32=0.5;
@group(0) @binding(2) var<storage,read> data:array<f32>;
fn helper(i:u32)->f32{return data[i]*level;}
@vertex fn vs()->@builtin(position) vec4f{return vec4f(0.,0.,0.,1.);}
@compute @workgroup_size(1) fn update(){}`;
const shaders=indices.map(i=>`@fragment fn shade${i}()->@location(0) vec4f {
  // } ; @fragment fn fake(){
  if (level>0.) {return vec4f(helper(${i}u));}
  return vec4f(0.);
}`);
const code=[prefix,...shaders].join('\n');
const draw=(module,i,f=module)=>Object.freeze({layout:'auto',
  vertex:Object.freeze({module,entryPoint:'vs'}),
  fragment:Object.freeze({module:f,entryPoint:'shade'+i,constants:{level:0.8},targets:[{format:'rgba8unorm'}]})});

function fixture({userAgent=webkit,limit=2,meta=world(),source=code,descriptor={},trace}={}){
  const lost=Promise.withResolvers(),created=[],issued=[],widths=[],hooks={};
  function issue(d){issued.push(d);return d;}
  const device={lost:lost.promise,
    createShaderModule(data){
      if(hooks.module)throw hooks.module;
      const handle={...data,getCompilationInfo:async()=>({messages:[]})};
      created.push(handle);return handle;
    },
    createRenderPipeline:issue,createComputePipeline:issue,
    createRenderPipelineAsync:async d=>{issue(d);if(hooks.reject)throw hooks.reject;return d;},
    createComputePipelineAsync:async d=>issue(d)
  };
  const lib=gpuPrograms(device,{userAgent,limit,trace,scoped:true});
  const module=lib.createShaderModule({code:source,label:'main',...descriptor},w=>{
    widths.push(w);
    return fragmentWindows(source,meta,w);
  });
  const submit=i=>lib.createRenderPipeline(draw(module,i));
  return {lib,module,submit,created,issued,widths,hooks,device,lost};
}

function panels(indices){
  return 'use stock from "std/stock"\n'+indices.map(i=>
    `material Paint${i} {surface(f){return Surface{normal:f.normal,albedo:vec3(0.${i+11})}}}`).join('\n')+
    '\nworld {\n'+indices.map(i=>`place stock.Panel with Paint${i} at translate(vec3(${i}.0,0.0,0.0))`).join('\n')+'\n}';
}

test('web packaging charges a full shader scan, for both original builds and repacked Wasm',()=>{
  for(const release of [false,true])for(const n of [24,80]){
    const c=build(panels(Array.from({length:n},(_,i)=>i)),{portable:true,release});
    assert.equal(c.diags.errors.length,0,c.diags.render());
    const html=webPage(c);
    assert.equal(html.includes('function fragmentWindows('),n===80);
    assert.equal(html.includes('forecast(limit)'),n===80);
    assert.equal(html,webPage({...c,wgsl:undefined}));
    assert.doesNotMatch(html,/\/\*fragments:(?:start|end)\*\//);
  }
});

test('debug and release custom sections drive the same real material request sequence',()=>{
  const scene=panels(indices);
  for(const release of [false,true]){
    const c=build(scene,{release,portable:true});
    const wasm=new WebAssembly.Module(c.wasm);
    const section=k=>new TextDecoder().decode(WebAssembly.Module.customSections(wasm,'world.'+k)[0]);
    const source=section('wgsl'),meta=JSON.parse(section('meta'));
    const {module,created,lib}=fixture({meta,source,limit:8});
    const plan=rasterPlan(meta);
    const entries=meta.materials.filter(plan.main);
    assert(entries.length>=indices.length);
    const stage=entryPoint=>({module,entryPoint});
    for(const sh of new Set(meta.materials.filter(plan.shadow).map(m=>m.entry.sh)))lib.createRenderPipeline({vertex:stage(sh)});
    for(const m of entries){
      const {vs,fs,identity,mv,mf}=m.entry;
      const list=[[vs,fs]];
      if(plan.mirror(m))list.unshift([mv,mf]);
      if(identity)list.push([identity,fs]);
      for(const [v,f] of list){
        const d=lib.createRenderPipeline({vertex:stage(v),fragment:stage(f)});
        const text=d.vertex.module.code;
        assert(source.startsWith(text));
        assert(text.includes('fn '+v+'(')&&text.includes('fn '+f+'('));
      }
    }
    assert(created.some(m=>m.code.length<source.length));
  }
});

test('exact emitted prefix, including nested braces, line comments, CRLF and release text',()=>{
  for(const source of [code,code.replaceAll('\n','\r\n'),releaseShader(code)]){
    const plan=fragmentWindows(source,world(),8);
    assert.deepEqual(plan.pairs,indices.map(i=>['vs','shade'+i]));
    assert.equal(plan.windows[0],undefined);
    assert.equal(plan.windows[1],source.indexOf('@fragment fn shade16(')- (source.includes('\r\n')?2:1));
    assert.equal(plan.windows[2],undefined);
    const {submit,created}=fixture({source,limit:8});
    for(const i of indices)submit(i);
    assert.deepEqual(created.map(m=>m.code),[source,source.slice(0,plan.windows[1]),source]);
  }
});

test('forecasts follow reachable batches, deduplicated shadows, reflection, identity and layers',()=>{
  const meta=world([0,1,2,3,4]);
  meta.output='hdr';meta.reflection=true;
  meta.batches=[{mat:2},{mat:0},{mat:1},{mat:0},{mat:3}];
  for(const m of meta.materials)Object.assign(m.entry,{sh:'depth',mv:'mirror',mf:'shade5'});
  meta.materials[0].entry.identity='id';
  meta.materials[1].medium='layer';
  meta.materials[2].blend=true;
  const p=fragmentWindows(code,meta,2);
  assert.deepEqual(p.pairs,[['depth'],['mirror','shade5'],['vs','shade0'],['id','shade0'],
    ['vs','shade1'],['mirror','shade5'],['vs','shade2'],['mirror','shade5'],['vs','shade3']]);
  assert.equal(p.windows[2],code.indexOf('\n@fragment fn shade6('));
  assert.equal(p.windows[4],undefined); // incomplete last rotation
  const direct=world();
  direct.materials[2].display=false;
  assert(!fragmentWindows(code,direct,2).pairs.some(([,f])=>f==='shade2'));
});

test('unsupported metadata, invalid bounds and uncertain suffixes cannot authorize a cut',()=>{
  for(const w of [0,-1,1.5,Infinity,NaN,13])assert.equal(fragmentWindows(code,world(),w),undefined);
  for(const extra of [{batches:[]},{patches:true},{cinema:true},{scenes:true}])
    assert.equal(fragmentWindows(code,{...world(),...extra},2),undefined);
  for(const s of ['/*block*/'+code,code+'}',code.slice(0,-1),code+'\nfn later(){}',
    code+'\nconst later=1;',code+'\n@other',code.replaceAll('@fragment fn shade','  @fragment fn shade')])
    assert.equal(fragmentWindows(s,world(),2),undefined);
  // A helper following a requested fragment is not safe to discard.
  const middle=code.replace('\n@fragment fn shade12(', '\nfn later(){}\n@fragment fn shade12(');
  const p=fragmentWindows(middle,world(),2);
  assert.equal(p.windows[1],undefined);
  assert(p.windows[6]>middle.indexOf('fn later'));
  const unknown=world([0,1,2,900]);
  assert.equal(fragmentWindows(code,unknown,2),undefined);
});

test('pending requests count once per physical module and preserve descriptor and validation identity',async()=>{
  const seen=[],checked=[];
  const trace={clock:()=>0,module:(s,start,m,parent)=>seen.push([m,parent]),
    validated:m=>checked.push(m),pipeline:()=>{}};
  const {lib,module,issued,created}=fixture({limit:8,trace});
  await lib.compilationInfo(module);
  assert.deepEqual(checked,[module]);
  assert.equal(module.code,code);
  const args=indices.map(i=>draw(module,i)),pending=args.map(d=>lib.createRenderPipelineAsync(d));
  assert.equal(lib.report().pending,24);
  assert.equal(lib.report().peakUses,8);
  assert.equal(lib.report().rotations,2);
  await Promise.all(pending);
  assert.equal(lib.report().pending,0);
  assert.deepEqual(seen,created.map((m,i)=>[m,i?module:undefined]));
  for(const [i,d] of issued.entries()){
    assert.equal(d.vertex.module,created[Math.floor(i/8)]);
    assert.equal(d.vertex.module,d.fragment.module);
    assert.equal(d.vertex.module.label,'main');
    assert.equal(d.fragment.constants,args[i].fragment.constants);
    assert.equal(d.fragment.targets,args[i].fragment.targets);
    assert.equal(args[i].fragment.module,module);
    assert(d.fragment.module.code.includes(shaders[i]));
  }
});

test('desktop Chromium, no cap, hints and disabled forecasts keep the full source',()=>{
  for(const options of [{userAgent:'AppleWebKit/537.36 Chrome/159.0'}, {limit:Infinity},
    {descriptor:{compilationHints:[{entryPoint:'shade20',layout:'auto'}]}},{meta:{...world(),cinema:true}}]){
    const {submit,created,widths}=fixture(options);
    indices.forEach(submit);
    if(!options.meta)assert.deepEqual(widths,[]);
    for(const m of created){
      assert.equal(m.code,code);
      assert.deepEqual(m.compilationHints,options.descriptor?.compilationHints);
    }
  }
});

test('unexpected stages, mixed modules, implicit entries and compute invalidate a live short window',async()=>{
  for(const mode of ['skip','vertex','shadow','implicitV','implicitF','mixedV','mixedF','compute','asyncCompute']){
    const {lib,module,submit}=fixture();
    submit(0);submit(1);
    const short=submit(2).vertex.module;
    assert(short.code.length<code.length);
    const {vertex,fragment}=draw(module,3);
    const other=lib.createShaderModule({code,label:'other'});
    let physical;
    if(mode.endsWith('ompute')){
      const d={compute:{module,entryPoint:'update'},layout:'auto'};
      const r=mode==='compute'?lib.createComputePipeline(d):await lib.createComputePipelineAsync(d);
      physical=r.compute.module;
    }else{
      const d={layout:'auto',vertex:{...vertex},fragment:{...fragment}};
      if(mode==='skip')d.fragment.entryPoint='shade21';
      if(mode==='vertex')d.vertex.entryPoint='different';
      if(mode==='shadow')delete d.fragment;
      if(mode==='implicitV')delete d.vertex.entryPoint;
      if(mode==='implicitF')delete d.fragment.entryPoint;
      if(mode==='mixedV')d.vertex.module=other;
      if(mode==='mixedF')d.fragment.module=other;
      const r=lib.createRenderPipeline(d);
      physical=mode==='mixedV'?r.fragment.module:r.vertex.module;
      if(mode.startsWith('mixed'))assert.notEqual(r.vertex.module,r.fragment.module);
    }
    assert.notEqual(physical,short,mode);
    assert.equal(physical.code,code,mode);
    for(const i of [4,5,6])assert.equal(submit(i).vertex.module.code,code,mode);
    assert.equal(lib.report().peakUses,2);
  }
});

test('forecast mismatch before rotation and exhausted prediction stay full',()=>{
  const early=fixture();early.submit(1);early.submit(0);early.submit(2);
  assert(early.created.every(m=>m.code===code));
  const late=fixture({meta:world([0,1,2,3])});
  for(const i of [0,1,2,3,4,5])late.submit(i);
  assert(late.created[1].code.length<code.length);
  assert.equal(late.created[2].code,code);
});

test('failed full or shortened module creation must never desynchronize the next window',()=>{
  for(const third of [2,23]){
    const {submit,hooks,lib}=fixture({meta:world([0,1,third,3,4,5,6,7])});
    submit(0);submit(1);
    const failure=Error('native module failure');
    hooks.module=failure;assert.throws(()=>submit(third),e=>e===failure);
    delete hooks.module;
    for(const i of [3,4,5,6,7])assert(submit(i).fragment.module.code.includes(shaders[i]),'missing shade'+i);
    assert.equal(lib.report().failures,1);
    assert.equal(lib.report().pending,0);
  }
});

test('pipeline rejection still consumes a slot, scoped views share the budget, loss resets it',async()=>{
  const {lib,module,submit,hooks,lost,created,device}=fixture();
  const scoped=lib.scoped();
  submit(0);
  hooks.reject=Error('pipeline failure');
  await assert.rejects(scoped.createRenderPipelineAsync(draw(module,1)),e=>e===hooks.reject);
  assert(submit(2).vertex.module.code.length<code.length);
  assert.equal(created.length,2);
  assert.equal(scoped.report().failures,1);
  lost.resolve({reason:'unknown'});await lost.promise;
  assert.throws(()=>submit(3),/closed/);
  assert.throws(()=>scoped.createRenderPipeline(draw(module,3)),/closed/);
  const fresh=gpuPrograms(device,{userAgent:webkit,limit:2});
  assert.notEqual(lib,fresh);
  assert.equal(fresh.report().rotations,0);
});
