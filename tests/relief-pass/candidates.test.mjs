// CPU-only scheduler checks. Run the real WL compiler, Wasm world and
// candidate renderer. Record queue commands without simulating any pixels.
import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {cpSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {ROOT,mem,src} from '../util.mjs';
import {compile} from '../../src/compile.mjs';
import {instantiate} from '../../wl.mjs';

const here=join(ROOT,'tests','relief-pass');
const runtime=join(ROOT,'runtime');
const post=readFileSync(join(runtime,'post.wgsl'),'utf8');
const quit=[];
let baseline,patched;
before(async()=>{
  const temp=mkdtempSync(join(tmpdir(),'wl-pass-commands-'));
  quit.push(()=>rmSync(temp,{recursive:true,force:true}));
  // Also allow the test to run in a checkout with either candidate enabled.
  const clean=join(temp,'before');
  const options={cwd:temp,env:{...process.env,GIT_CEILING_DIRECTORIES:temp}};
  cpSync(join(ROOT,'package.json'),join(temp,'package.json'));
  cpSync(runtime,join(clean,'runtime'),{recursive:true});
  const patches=['shadows','bloom'].map(n=>join(here,n+'.patch'));
  for(const patch of patches){
    const args=['apply','--reverse','--directory=before'];
    if(spawnSync('git',[...args,'--check',patch],options).status===0)
      execFileSync('git',[...args,patch],options);
  }
  cpSync(join(clean,'runtime'),join(temp,'runtime'),{recursive:true});
  execFileSync('git',['apply',...patches],options);
  baseline=await import(pathToFileURL(join(clean,'runtime','render.js')));
  patched=await import(pathToFileURL(join(temp,'runtime','render.js')));
  for(const [key,value] of Object.entries({
    navigator:{gpu:{getPreferredCanvasFormat:()=> 'bgra8unorm'}},
    GPUTextureUsage:{TEXTURE_BINDING:1,RENDER_ATTACHMENT:2,COPY_SRC:4,COPY_DST:8},
    GPUShaderStage:{VERTEX:1,FRAGMENT:2,COMPUTE:4},
    GPUBufferUsage:{UNIFORM:1,STORAGE:2,COPY_SRC:4,COPY_DST:8,VERTEX:16,INDEX:32}
  })){
    const old=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{value,configurable:true});
    quit.push(()=>{if(old)Object.defineProperty(globalThis,key,old);else delete globalThis[key];});
  }
});
after(()=>{for(const fn of quit)fn();});

function recorder(){
  const log=[];
  const same=x=>x,noop=()=>{};
  const dev={
    features:new Set(['rg11b10ufloat-renderable']),lost:new Promise(()=>{}),
    limits:{maxBufferSize:2**28,maxUniformBufferBindingSize:65536},
    createBindGroup:same,createBindGroupLayout:same,createPipelineLayout:same,createSampler:same,
    createBuffer:({size})=>({size,getMappedRange:()=>new ArrayBuffer(size),destroy:noop,unmap:noop}),
    createTexture:({size})=>({destroy:noop,createView:desc=>({width:size[0],...desc})}),
    createShaderModule:()=>({getCompilationInfo:async()=>({messages:[]})}),
    createRenderPipelineAsync:async d=>d,
    queue:{writeBuffer:noop,writeTexture:noop,submit:([passes])=>log.push(passes)},
    createCommandEncoder(){
      const passes=[];
      return {
        copyBufferToBuffer:noop,finish:()=>passes,
        beginRenderPass({colorAttachments,depthStencilAttachment:d}){
          const row={draws:[]};
          if(!colorAttachments.length){
            row.layer=d.view.baseArrayLayer;row.load=d.depthLoadOp;
            assert.equal(d.depthClearValue,1);assert.equal(d.depthStoreOp,'store');
          }
          passes.push(row);
          return {
            setPipeline(p){row.stage=p.fragment?.entryPoint;},
            setBindGroup(k,b){
              if(k===0&&row.stage==='grade_fs')row.bloomWidth=b.entries.find(e=>e.binding===4).resource.width;
            },
            setVertexBuffer:noop,setIndexBuffer:noop,setScissorRect:()=>{row.clipped=true;},
            draw:(...args)=>row.draws.push(args),drawIndexed:(...args)=>row.draws.push(args),end:noop
          };
        }
      };
    }
  };
  return {dev,log};
}

async function sequence(c,renderer){
  assert.ok(!c.meta.deltaPlanes);
  const mod=new WebAssembly.Module(c.wasm),sections={};
  for(const name of ['vertices','parents','indices','dfg','light','wgsl'])
    sections[name]=WebAssembly.Module.customSections(mod,'world.'+name)[0];
  sections.wgsl=new TextDecoder().decode(sections.wgsl);
  const w=instantiate(c);w.init();
  const {dev,log}=recorder();
  const canvas={width:320,height:180,getContext:()=>({
    configure(){},getCurrentTexture:()=>({createView:()=>({})})
  })};
  const runtime=await renderer.createRenderer(canvas,{meta:c.meta,mem:w.X.memory,sections},{post},null,null,
    {dev,adapter:{info:{}}});
  return (alpha,bloom,width=320)=>{
    canvas.width=width;
    w.tick();w.view(alpha,width,canvas.height);
    // Entire real frame, except direct injection of the live grade control.
    w.f32[(c.meta.layout.frame.addr>>2)+49]=bloom;
    runtime.redraw();runtime.frame(alpha);
    const data=log.pop();
    assert.ok(data);
    return data;
  };
}
const shadows=rows=>rows.filter(r=>r.layer!==undefined);
const pyramid=r=>r.stage==='down_fs'||r.stage==='up_fs';
const rest=rows=>rows.filter(r=>r.layer===undefined&&!pyramid(r)).map(({bloomWidth,...v})=>v);

test('empty moving cascades reuse depth 1 only after clear; bloom on/off retains both AO stages',async()=>{
  const c=compile(join(ROOT,'tests/mesh-relief/main.wl'));
  const base=await sequence(c,baseline);
  const next=await sequence(c,patched);
  for(const [i,bloom] of [0,0,2**-30,.125,0,-0,.25].entries()){
    const width=i>=5?400:320,a=base(i/10,bloom,width),b=next(i/10,bloom,width);
    assert.equal(shadows(a).length,3);
    assert.deepEqual(shadows(b),i?[]:shadows(a));
    assert.ok(shadows(a).every(r=>r.load==='clear'&&!r.draws.length));
    assert.equal(a.filter(pyramid).length,7);
    assert.equal(b.filter(pyramid).length,bloom?7:0);
    assert.equal(b.at(-1).bloomWidth,bloom?width/2:1);
    assert.deepEqual(rest(b),rest(a));
    for(const name of ['half_fs','blur_fs'])assert.equal(b.filter(r=>r.stage===name).length,1);
  }
});

test('screen reflection keeps mips at zero bloom; caster motion, scissored updates and removal are preserved',async()=>{
  const c=compile(mem,src(`
    use stock from "std/stock"
    material Mirror {surface(f){return Surface{normal:f.normal,albedo:vec3(0.5),scene_reflection:0.8}}}
    world {place stock.Block with Mirror at translate(vec3(0.0))}
    on view(t){
      camera{eye:vec3(0.0,2.0,5.0),look:vec3(0.0)}
      sun{dir:vec3(0.0,1.0,0.0),color:vec3(if t>=0.2&&t<0.7{1.0}else{0.0})}
      draw stock.Block with Mirror at translate(vec3(t,1.0,0.0))
    }`));
  assert.ok(c.meta.materials.some(m=>m.reflect));
  const base=await sequence(c,baseline);
  const next=await sequence(c,patched);
  const steps=[0,.3,.5,.6,.8,.9,.3];
  let clipped=0,drawn=0;
  for(const t of steps){
    const a=base(t,0),b=next(t,0);
    assert.deepEqual(b,a);
    assert.equal(b.filter(pyramid).length,7);
    assert.equal(b.at(-1).bloomWidth,160);
    for(const r of shadows(b)){
      if(r.clipped)clipped++;
      if(r.draws.length)drawn++;
    }
    if(t===.8)assert.ok(shadows(b).some(r=>r.load==='clear'&&!r.draws.length));
  }
  assert.ok(clipped>0&&drawn>0);
});

test('each cascade is cleared once after the last caster leaves, independently of the main view',async()=>{
  const c=compile(mem,src(`
    use stock from "std/stock"
    on view(t){
      camera{eye:vec3(0.0,2.0,5.0),look:vec3(0.0)}
      sun{dir:vec3(0.0,1.0,0.0),color:vec3(1.0)}
      draw stock.Block with stock.Brushed at translate(vec3(t*180.0,0.0,0.0))
    }`));
  const base=await sequence(c,baseline),next=await sequence(c,patched);
  const empty=new Set();
  const sizes=[];
  for(const t of [0,.08,.1,.2,.3,.5,.6,.2,.1,0]){
    const a=shadows(base(t,0)),b=shadows(next(t,0));
    assert.equal(a.length,3);
    assert.deepEqual(b,a.filter(r=>r.draws.length||!empty.has(r.layer)));
    for(const r of a){
      assert.equal(r.load,'clear');
      if(r.draws.length)empty.delete(r.layer);
      else empty.add(r.layer);
    }
    sizes.push(empty.size);
  }
  assert.deepEqual(new Set(sizes),new Set([0,1,2,3]));
});
