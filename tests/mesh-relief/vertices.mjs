// Read back all transformed vertices before triangle assembly. This is a
// diagnostic point stream only, never used instead of the native image gates.
import {join} from 'node:path';
import {mkdirSync,writeFileSync,readFileSync,existsSync} from 'node:fs';
import assert from 'node:assert/strict';
import {compile} from '../../src/compile.mjs';
import {quality} from './verify.mjs';
import {hash,session,folder} from './build.mjs';
import {grid} from './shared.mjs';
import {field} from './field.mjs';

async function run(states,native,explicit,source,grid){
  const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'});
  if(!adapter||adapter.info.isFallbackAdapter)throw Error('Hardware required');
  const d=await adapter.requestDevice();
  const {vendor,architecture}=d.adapterInfo,errors=[];
  d.addEventListener('uncapturederror',e=>errors.push(e.error.message));
  const {points,count}=grid(),width=points.length/3,height=count;
  const X=GPUTextureUsage,G=GPUBufferUsage;
  const resources=[];
  const allocate=(size,usage)=>{
    const b=d.createBuffer({size,usage});resources.push(b);return b;
  };
  const vertex=allocate(points.byteLength,G.VERTEX|G.COPY_DST);
  d.queue.writeBuffer(vertex,0,points);
  const u=allocate(32,G.UNIFORM|G.COPY_DST);
  const stride=Math.ceil(width/16)*256,plane=height*stride;
  const textures=[0,1].map(()=>d.createTexture({size:[width,height],format:'rgba32float',usage:X.RENDER_ATTACHMENT|X.COPY_SRC}));
  const colorAttachments=textures.map(t=>({view:t.createView(),loadOp:'clear',storeOp:'store'}));
  const mapped=allocate(6*plane,G.MAP_READ|G.COPY_DST);
  const pipelines=[];
  for(const [name,code] of [['language',native.wgsl],['explicit',explicit],['source',source]]){
    const evaluate=name==='language'?'let a='+native.fn+'(p.xy,f32(i),control[0]); let point=a.position_; let normal=a.n_;':
      'let a=profile(p.xy,f32(i),control[0]); let point=a.point; let normal=a.normal;';
    const module=d.createShaderModule({code:code+`
      @group(0) @binding(31) var<uniform> control:array<vec4f,2>;
      struct Point {
        @builtin(position) clip:vec4f,
        @location(0) @interpolate(flat) p:vec3f,
        @location(1) @interpolate(flat) n:vec3f
      }
      @vertex fn vertex(@location(0) p:vec3f,@builtin(vertex_index) k:u32,@builtin(instance_index) i:u32)->Point{
        ${evaluate}
        let xy=(vec2f(f32(k),f32(i))+.5)/control[1].xy;
        return Point(vec4f(xy*vec2f(2.,-2.)+vec2f(-1.,1.),0.,1.),point,normal);
      }
      struct Pair { @location(0) point:vec4f,@location(1) normal:vec4f }
      @fragment fn fragment(i:Point)->Pair{return Pair(vec4f(i.p,1.),vec4f(i.n,1.));}`});
    const diag=(await module.getCompilationInfo()).messages.filter(m=>m.type==='error');
    if(diag.length)throw Error(diag.map(x=>x.message).join('; '));
    const pipe=d.createRenderPipeline({layout:'auto',primitive:{topology:'point-list'},
      vertex:{module,entryPoint:'vertex',buffers:[{arrayStride:12,attributes:[{format:'float32x3',offset:0,shaderLocation:0}]}]},
      fragment:{module,entryPoint:'fragment',targets:textures.map(t=>({format:t.format}))}});
    const group=d.createBindGroup({layout:pipe.getBindGroupLayout(0),entries:[{binding:31,resource:{buffer:u}}]});
    pipelines.push({name,pipe,group});
  }
  const output=[];
  for(const state of states){
    d.queue.writeBuffer(u,0,new Float32Array([...state,width,height,0,0]));
    const e=d.createCommandEncoder();
    for(const [k,{pipe,group}] of pipelines.entries()){
      const pass=e.beginRenderPass({colorAttachments});
      pass.setPipeline(pipe);pass.setBindGroup(0,group);pass.setVertexBuffer(0,vertex);
      pass.draw(width,height);pass.end();
      for(const [j,texture] of textures.entries())
        e.copyTextureToBuffer({texture},{buffer:mapped,offset:plane*(2*k+j),bytesPerRow:stride},[width,height]);
    }
    d.queue.submit([e.finish()]);await mapped.mapAsync(GPUMapMode.READ);
    const f=new Float32Array(mapped.getMappedRange()),row={};
    for(let k=1;k<3;k++){
      const summary=[];
      for(let component=0;component<2;component++){
        const axes=[0,0,0];
        let max=0,total=0,at;
        for(let i=0;i<count;i++)for(let j=0;j<width;j++){
          const a=component*plane/4+i*stride/4+4*j,b=a+2*k*plane/4;
          if(f[a+3]!==1||f[b+3]!==1)throw Error('missing point');
          let different=false;
          for(let c=0;c<3;c++){
            const error=Math.abs(f[a+c]-f[b+c]);
            if(!Number.isFinite(error))throw Error('nonfinite');
            if(error>0){different=true;axes[c]++;}
            if(error>max){
              max=error;at={i,j,c,uv:[points[3*j],points[3*j+1]],language:f[a+c],peer:f[b+c]};
            }
          }
          if(different)total++;
        }
        summary.push({total,axes,max,at});
      }
      row[pipelines[k].name]=summary;
    }
    mapped.unmap();output.push(row);
  }
  await d.queue.onSubmittedWorkDone();d.destroy();
  return {output,width,height,vendor,architecture,errors};
}

const [mode,dir=folder]=process.argv.slice(2);
assert.ok(['record','audit'].includes(mode));
const file=join(dir,'vertices.json');
const {data}=await quality(1920,false,dir,'explicit');
const c=compile('tests/mesh-relief/main.wl',{portable:true});
const n=c.prog.fns.findIndex(f=>f.name==='relief');assert.ok(n>=0);
const native={fn:'f_'+n+'_relief',wgsl:c.wgsl};
const states=data.engines.world.frames.map(({state:s})=>[s[6],s[1],s[2],s[3]]);
const args=[states,native,field('explicit'),field('source')];
const header={archive:hash(data),args:hash(args),probe:hash(run.toString()),mesh:hash(grid.toString())};
if(mode==='record'){
  mkdirSync(dir,{recursive:true});assert.ok(!existsSync(file));
  await session(1920,{probe:'<!doctype html><title>Vertex comparison</title>'},async open=>open('probe',async p=>{
    const result=await p.ev('('+run+')(...'+JSON.stringify(args)+','+grid+')',120000);
    assert.deepEqual(result.errors,[]);
    writeFileSync(file,JSON.stringify({header,utc:new Date().toISOString(),result})+'\n',{flag:'wx'});
  }));
}
const saved=JSON.parse(readFileSync(file));assert.deepEqual(saved.header,header);
const {output,width,height,errors}=saved.result;
assert.deepEqual(errors,[]);
assert.deepEqual([width,height,output.length],[1105,72,112]);
for(const id of ['explicit','source'])for(const [k,attribute] of ['position','normal'].entries()){
  const list=output.map(r=>r[id][k]);
  for(const {total,axes,max,at} of list){
    assert.equal(axes.length,3);
    assert.ok(total>=0&&total<=width*height&&Number.isInteger(total));
    assert.ok(axes.every(t=>t>=0&&t<=total&&Number.isInteger(t)));
    assert.ok(total<=axes[0]+axes[1]+axes[2]);
    if(!total){assert.equal(max,0);assert.equal(at,undefined);continue;}
    assert.equal(max,Math.abs(at.language-at.peer));assert.ok(max>0);
  }
  const worst=list.reduce((a,b)=>a.max>=b.max?a:b);
  console.log({id,attribute,frames:list.filter(a=>a.total).length,total:list.reduce((s,a)=>s+a.total,0),worst});
}
