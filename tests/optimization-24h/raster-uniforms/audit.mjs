// CPU recorder, real Wasm and renderer. No browser or GPU timings.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {compile} from '../../../src/compile.mjs';
import {instantiate} from '../../../wl.mjs';
import {createRenderer} from '../../../runtime/render.js';
import {meshPlane} from '../../../runtime/mesh.js';
import {ROOT,mem,src,overlay} from '../../util.mjs';
import {pseudo} from '../first-visible/lab/pseudo.mjs';

const post=readFileSync(join(ROOT,'runtime/post.wgsl'),'utf8');
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const panel=`use s from "std/stock"
state steps=0
on tick(dt){steps+=1}
@view uniform counter:i32=steps
@view uniform stage:i32=counter/8
@view uniform visual:f32=f32(stage)*0.1
fn shade()->vec3{return vec3(visual)}
material Screen {
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:shade()}}
}
world{place s.Panel with Screen at translate(vec3(0.0))}
on view(a){
  print("{counter}")
  camera {eye:vec3(0.0,1.0,5.0),look:vec3(0.0)}
}`;
export const prepare=(program,options={})=>compile(mem,{...src(program),portable:true,noLod:true,...options});

async function trace(c,{legacy,force,steps,inject,input}){
  const meta={...c.meta};
  if(legacy)delete meta.rasterUniforms;
  const mod=new WebAssembly.Module(c.wasm),sections={};
  for(const name of ['vertices','parents','indices','dfg','light','wgsl'])
    sections[name]=WebAssembly.Module.customSections(mod,'world.'+name)[0];
  if(meta.deltaPlanes){
    const cold=WebAssembly.Module.customSections(mod,'world.cold')[0];
    for(const [name,n] of [['vertices',32],['parents',4],['indices',meta.indexFormat==='uint16'?2:4]])
      sections[name]=meshPlane(sections[name],n,name==='indices'?null:cold,meta.vertices);
  }
  sections.wgsl=new TextDecoder().decode(sections.wgsl);
  const w=instantiate(c);w.init();
  const sim=pseudo(),dev=sim.device;
  const saved=new Map();
  try {
    for(const [k,value] of Object.entries({...sim.globals,navigator:{gpu:sim.gpu}})){
      saved.set(k,Object.getOwnPropertyDescriptor(globalThis,k));
      Object.defineProperty(globalThis,k,{configurable:true,value});
    }
    const {addr,words}=meta.layout.uniforms;
    const gpu=new Int32Array(words);
    let uniforms;
    const bind=dev.createBindGroup,write=dev.queue.writeBuffer;
    dev.createBindGroup=d=>{
      if(d.entries.length>=6&&d.entries.slice(0,6).every((e,i)=>e.binding===i&&e.resource.buffer)){
        const b=d.entries[2].resource.buffer;
        assert.equal(b.size,words*4);
        if(uniforms)assert.equal(uniforms,b);
        uniforms=b;
      }
      return bind(d);
    };
    const updates=[],pending=[];
    dev.queue.writeBuffer=(buffer,offset,source,start,n)=>{
      if((!uniforms||buffer===uniforms)&&buffer.size===words*4)
        pending.push({buffer,offset,data:source.slice(start,start+n)});
      write(buffer,offset,source,start,n);
    };
    const canvas={width:1920,height:1080,getContext:()=>sim.context};
    const r=await createRenderer(canvas,{meta,mem:w.X.memory,sections},{post},null,null,{dev,adapter:{info:{}}});
    const state=[],submitted=[];
    for(let i=0;i<steps;i++){
      input?.(i,w);
      if(i)w.tick();
      w.view(0,canvas.width,canvas.height);
      const cpu=w.i32.subarray(addr/4,addr/4+words);
      inject?.(i,cpu);
      const commands=w.drain();
      const frame=meta.layout.frame;
      state.push([w.hash(),[...cpu],commands,[...w.i32.subarray(frame.addr/4,frame.addr/4+frame.words)]]);
      if(force)r.redraw();
      const prior=sim.frames.length;
      r.frame(0);
      if(sim.frames.length!==prior)submitted.push(i);
      assert.ok(uniforms);
      for(const {buffer,offset,data} of pending.splice(0))if(buffer===uniforms){
        gpu.set(data,offset/4);
        updates.push([offset,data.byteLength]);
      }
      // The test program has a known set of GPU readers. Check this set
      // independently of which path ran, even when a frame was skipped.
      for(const s of c.meta.rasterUniforms)assert.deepEqual(gpu.slice(4*s,4*s+4),cpu.slice(4*s,4*s+4));
    }
    assert.deepEqual(updates[0],[0,words*4]);
    return {state:digest(state),bindings:digest(sim.calls),ops:digest(sim.frames.map(f=>f.ops)),
      submitted,updates,stats:{submissions:submitted.length,writes:updates.length,bytes:updates.reduce((n,u)=>n+u[1],0)}};
  } finally {
    for(const [key,old] of saved)if(old)Object.defineProperty(globalThis,key,old);else delete globalThis[key];
  }
}

export async function compare(c,options={}){
  const a=await trace(c,{steps:64,...options,legacy:true});
  const b=await trace(c,{steps:64,...options,legacy:false});
  assert.equal(a.state,b.state);
  assert.equal(a.bindings,b.bindings);
  if(options.force||a.submitted.length===b.submitted.length){
    assert.deepEqual(a.submitted,b.submitted);
    assert.equal(a.ops,b.ops);
  }
  return [a,b];
}

export async function audit(){
  const records=[];
  for(const [name,program,slots,force] of [
    ['static camera',panel,[2],false],
    ['forced redraw',panel,[2],true],
    ['camera from host',panel.replace('1.0,5.0','1.0,5.0+0.01*f32(counter)'),[2],false],
    ['host only',panel.replace('vec3(visual)','vec3(0.1)'),[],false]
  ]){
    const c=prepare(program);
    assert.deepEqual(c.meta.rasterUniforms,slots);
    const [base,live]=await compare(c,{force});
    assert.equal(base.stats.submissions,64);
    assert.equal(base.stats.writes,64);
    assert.equal(live.stats.writes,slots.length?8:1);
    assert.equal(live.stats.submissions,force||name==='camera from host'?64:live.stats.writes);
    records.push({name,slots,base:base.stats,live:live.stats,stateCommandsAndWords:live.state,
      samePipelines:base.bindings===live.bindings,identicalForcedCommands:force?base.ops===live.ops:undefined});
  }
  // A real material study plus a host HUD readout, entirely in memory.
  const file=join(ROOT,'examples/grain/main.wl');
  const c=compile(file,{portable:true,readFile:overlay({[file]:s=>s+`
state steps=0
on tick(dt){steps+=1}
@view uniform counter:i32=steps
on view(a){text(vec2(48.0,120.0),14.0,vec4(#ffffff,1.0),LEFT,"帧 {counter}")}`})});
  assert.deepEqual(c.meta.rasterUniforms,[0,1]);
  const input=(i,w)=>{
    const key=i%8===0&&i?'KeyG':i===12?'Digit3':null;
    if(key){w.key(key,1);w.key(key,0);}
  };
  for(const force of [false,true]){
    const [base,live]=await compare(c,{input,force});
    assert.equal(base.stats.submissions,64);
    assert.equal(live.stats.submissions,force?64:9);
    assert.equal(live.stats.writes,9);
    records.push({name:'Grain + HUD counter',force,vertices:c.meta.vertices,slots:c.meta.rasterUniforms,
      base:base.stats,live:live.stats,stateCommandsAndWords:live.state,
      samePipelines:base.bindings===live.bindings,identicalForcedCommands:force?base.ops===live.ops:undefined});
  }
  return {mode:'CPU mock device, real Wasm and renderer',views:64,records};
}
function scan(){
  const rows=[];
  for(const name of readdirSync(join(ROOT,'examples')).sort()){
    const file=join(ROOT,'examples',name,'main.wl');
    if(!existsSync(file)||!readFileSync(file,'utf8').includes('uniform '))continue;
    const c=compile(file,{noLod:true,portable:true});
    rows.push({name,uniforms:c.prog.uniforms.length,slots:c.meta.rasterUniforms});
  }
  return {scope:'examples/*/main.wl containing "uniform ", portable and noLod, no edits',
    total:rows.length,eligible:rows.filter(row=>row.slots).length,rows};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const results=await audit();
  if(process.argv.includes('--examples'))results.examples=scan();
  console.log(JSON.stringify(results,null,2));
}
