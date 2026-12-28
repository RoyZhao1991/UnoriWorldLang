// Standalone diagnostic. Evaluate the same full mesh under three interpolation
// rules and record physical MSAA positions, depth, parameter coordinates, color
// and fragment view distance. Never install this shader in an engine page.
import {readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {samples} from './samples.mjs';
import {hash,session,folder} from './build.mjs';
import {compile} from '../../src/compile.mjs';
import {field} from './field.mjs';
import {draw as archivedDraw} from '../../evidence/mesh-relief/initial/interpolation.mjs';
import {grid} from './shared.mjs';

async function draw(w,h,x,y,control,explicit,source,lighting,native,grid){
  const feature='rg11b10ufloat-renderable';
  const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'});
  if(!adapter||adapter.info.isFallbackAdapter)throw Error('Hardware required');
  const d=await adapter.requestDevice({requiredFeatures:[feature]});
  const {vendor,architecture}=d.adapterInfo;
  const errors=[];
  d.addEventListener('uncapturederror',e=>errors.push(e.error.message));
  const X=GPUTextureUsage,G=GPUBufferUsage;
  const texture=(format,size=[w,h])=>d.createTexture({size,format,sampleCount:4,
    usage:X.RENDER_ATTACHMENT|X.TEXTURE_BINDING}).createView();
  const formats=['rg11b10ufloat','rg16float','rgba16float'];
  const planes=formats.map(f=>texture(f));
  const depth=texture('depth32float'),positions=texture('rgba16float',[1,1]);
  const attachment=view=>({view,clearValue:[0,0,0,0],loadOp:'clear',storeOp:'store'});
  const shader=async code=>{
    const mod=d.createShaderModule({code});
    const diag=(await mod.getCompilationInfo()).messages.filter(m=>m.type==='error');
    if(diag.length)throw Error(diag.map(x=>x.message).join('; '));
    return mod;
  };
  const calibration=await shader(`
    struct Out { @builtin(position) pos:vec4f, @location(0) @interpolate(linear,sample) uv:vec2f }
    @vertex fn vs(@builtin(vertex_index) i:u32)->Out{
      let uv=vec2f(f32((i<<1u)&2u),f32(i&2u));
      return Out(vec4f(uv*vec2f(2.,-2.)+vec2f(-1.,1.),0.,1.),uv);
    }
    @fragment fn fs(i:Out)->@location(0) vec4f{return vec4f(i.uv,0.,1.);}`);
  const position=d.createRenderPipeline({layout:'auto',vertex:{module:calibration,entryPoint:'vs'},
    fragment:{module:calibration,entryPoint:'fs',targets:[{format:'rgba16float'}]},multisample:{count:4}});
  const read=d.createComputePipeline({layout:'auto',compute:{entryPoint:'read',module:await shader(`
    @group(0) @binding(0) var color:texture_multisampled_2d<f32>;
    @group(0) @binding(1) var distancePair:texture_multisampled_2d<f32>;
    @group(0) @binding(2) var param:texture_multisampled_2d<f32>;
    @group(0) @binding(3) var depth:texture_depth_multisampled_2d;
    @group(0) @binding(4) var offsets:texture_multisampled_2d<f32>;
    @group(0) @binding(5) var<storage,read_write> out:array<vec4f>;
    @compute @workgroup_size(4)
    fn read(@builtin(local_invocation_index) k:u32){
      let p=vec2i(${x},${y}); let slot=i32(k);
      out[k*3u]=vec4f(textureLoad(color,p,slot).rgb,textureLoad(depth,p,slot));
      out[k*3u+1u]=vec4f(textureLoad(distancePair,p,slot).rg,textureLoad(offsets,vec2i(0),slot).rg);
      out[k*3u+2u]=textureLoad(param,p,slot);
    }`)}});
  function buffer(values,usage){
    const b=d.createBuffer({size:values.byteLength,usage:usage|G.COPY_DST});
    d.queue.writeBuffer(b,0,values);
    return b;
  }
  const size=4*3*16;
  const output=d.createBuffer({size,usage:G.STORAGE|G.COPY_SRC});
  const result=d.createBuffer({size,usage:G.MAP_READ|G.COPY_DST});
  const bind=d.createBindGroup({layout:read.getBindGroupLayout(0),
    entries:[...planes,depth,positions,{buffer:output}].map((resource,binding)=>({resource,binding}))});
  const {points,indices,count}=grid();
  const vs=buffer(points,G.VERTEX),is=buffer(indices,G.INDEX);
  const uniforms=buffer(new Float32Array([...control,2*h/w,0,0,0, 0,2,0,0, 0,0,0,.1, 0,0,-1,7, 0,0,7,1]),G.UNIFORM);
  const channels=buffer(Float32Array.from({length:count},(_,i)=>i),G.VERTEX);
  const traces={};
  for(const rule of ['center','ordinary-center','attribute-center','attribute-centroid']){
    const language=rule.startsWith('language-');
    const interpolation=rule==='delta'?'center':rule.split('-').at(-1);
    const shape=language?'let q='+native.fn+'(p.xy,id,u[0]); let a=Bar(q.position_,q.n_);':'let a=profile(p.xy,id,u[0]);';
    const xyz=rule==='delta'?'p+(a.point-p)':'a.point';
    const at='@interpolate(perspective,'+interpolation+')';
    const fieldMath=rule==='center'?explicit:source;
    const mod=await shader((language?native.wgsl+'\n':'')+fieldMath+'\n'+lighting+`
      @group(0) @binding(31) var<uniform> u:array<vec4f,6>;
      struct Out{
        @builtin(position) pos:vec4f,
        @location(0) ${at} point:vec3f,
        @location(1) ${at} uv:vec3f,
        @location(2) ${at} frame:vec4f,
      }
      struct Output{ @location(0) rgb:vec4f, @location(1) dist:vec4f, @location(2) params:vec4f }
      @vertex fn vertex(@location(0) p:vec3f,@builtin(instance_index) i:u32,@location(1) instance:f32)->Out{
        let id=${rule.startsWith('attribute')?'instance':'f32(i)'};
        ${shape}
        let world=${xyz};
        return Out(projectStrip(world,u[1],u[2],u[3],u[4]),world,p,vec4f(a.normal,id));
      }
      @fragment fn fragment(f:Out)->Output{
        let rgb=lighting(f.point,f.frame,f.uv,u[0],u[5]);
        let z=clamp(1./max(.000016,f.pos.w),0.,62000.);
        return Output(rgb,vec4f(floor(z),fract(z),0.,0.),vec4f(f.uv.xy,f.frame.w,f.point.z));
      }`);
    const pipe=d.createRenderPipeline({layout:'auto',
      vertex:{module:mod,entryPoint:'vertex',buffers:[{arrayStride:12,attributes:[{shaderLocation:0,offset:0,format:'float32x3'}]},{arrayStride:4,stepMode:'instance',attributes:[{shaderLocation:1,offset:0,format:'float32'}]}]},
      fragment:{module:mod,entryPoint:'fragment',targets:formats.map(format=>({format}))},
      depthStencil:{format:'depth32float',depthCompare:'greater',depthWriteEnabled:true},
      multisample:{count:4}});
    const inputs=d.createBindGroup({layout:pipe.getBindGroupLayout(0),entries:[{binding:31,resource:{buffer:uniforms}}]});
    const e=d.createCommandEncoder();
    const cal=e.beginRenderPass({colorAttachments:[attachment(positions)]});
    cal.setPipeline(position);cal.draw(3);cal.end();
    const pass=e.beginRenderPass({colorAttachments:planes.map(attachment),
      depthStencilAttachment:{view:depth,depthLoadOp:'clear',depthClearValue:0,depthStoreOp:'store'}});
    pass.setPipeline(pipe);pass.setBindGroup(0,inputs);
    pass.setVertexBuffer(0,vs);pass.setVertexBuffer(1,channels);pass.setIndexBuffer(is,'uint16');
    pass.drawIndexed(indices.length,count);pass.end();
    const cp=e.beginComputePass();
    cp.setPipeline(read);cp.setBindGroup(0,bind);cp.dispatchWorkgroups(1);cp.end();
    e.copyBufferToBuffer(output,0,result,0,size);
    d.queue.submit([e.finish()]);await result.mapAsync(GPUMapMode.READ);
    const floats=new Float32Array(result.getMappedRange());
    traces[rule]=Array.from({length:4},(_,k)=>Array.from(floats.slice(k*12,k*12+12)));
    result.unmap();
  }
  await d.queue.onSubmittedWorkDone();
  d.destroy();
  return {vendor,architecture,errors,traces};
}

const [mode,dir=folder,arithmetic='explicit']=process.argv.slice(2);
assert.ok(['record','audit'].includes(mode));
for(const w of [1920,3840]){
  const probe=arithmetic==='explicit'?archivedDraw:draw;
  const {data}=await samples(w,'audit',dir,arithmetic);
  const {x,y}=data.header;
  const input=data.runs.world.frames[0].state.uniform;
  const shaders=[field('explicit'),field('source'),readFileSync(new URL('./lighting.wgsl',import.meta.url),'utf8')];
  // Use the intact shader module and identify the procedure from compiler
  // symbols. The comparison does not extract or rewrite generated shader text.
  const c=compile('tests/mesh-relief/main.wl',{portable:true});
  const fn=c.prog.fns.findIndex(s=>s.name==='relief');
  assert.ok(fn>=0);
  const native={wgsl:c.wgsl,fn:'f_'+fn+'_relief'};
  const header={language:hash(native),samples:hash(data),formula:hash(shaders),probe:hash(probe.toString()),grid:hash(grid.toString())};
  const stem=arithmetic==='explicit'?'interpolation-':'interpolation-source-';
  const path=join(dir,stem+w+'.json');
  if(mode==='record'){
    mkdirSync(dir,{recursive:true});assert.ok(!existsSync(path));
    await session(w,{probe:'<!DOCTYPE html><title>Coverage</title>'},async open=>open('probe',async p=>{
      const args=JSON.stringify([w,w*9/16,x,y,input,...shaders,native]);
      const result=await p.ev('('+probe+')(...'+args+','+grid+')',90000);
      assert.deepEqual(result.errors,[]);
      writeFileSync(path,JSON.stringify({header,utc:new Date().toISOString(),result})+'\n',{flag:'wx'});
    }));
  }
  const file=JSON.parse(readFileSync(path));assert.deepEqual(file.header,header);
  const {traces}=file.result;
  assert.equal(file.result.architecture,data.runs.world.setup.device.architecture);
  assert.equal(file.result.vendor,data.runs.world.setup.device.vendor);
  assert.deepEqual(file.result.errors,[]);
  const nativeWorld=data.runs.world.frames[0].native;
  const nativePeer=data.runs.three.frames[0].native;
  const diffs=[];
  for(let j=0;j<4;j++){
    const slot=16+j;
    const channels=raw=>[...raw.slice(0,3),...raw.slice(4,7)];
    const a=channels(nativeWorld[slot]),b=channels(nativePeer[slot]);
    for(const rows of Object.values(traces)){
      assert.equal(rows.length,4);assert.equal(rows[j].length,12);
      assert.ok(rows[j].every(Number.isFinite));
      assert.deepEqual(rows[j].slice(6,8),traces.center[j].slice(6,8));
    }
    if(hash(a)===hash(b))continue;
    const source=arithmetic==='explicit'?'language-center':'ordinary-center';
    const peer=arithmetic==='explicit'?'center':'attribute-center';
    const centroid=arithmetic==='explicit'?'language-centroid':'attribute-centroid';
    diffs.push({slot:j,offset:traces.center[j].slice(6,8),
      worldMatch:hash(a)===hash(traces[source][j].slice(0,6)),
      peerMatch:hash(b)===hash(traces[peer][j].slice(0,6)),
      sourceMatch:hash(a)===hash(traces['ordinary-center'][j].slice(0,6)),
      centerV:traces[arithmetic==='explicit'?source:peer][j][9],centroidV:traces[centroid][j][9]});
  }
  console.log(JSON.stringify({w,arithmetic,diffs}));
}
