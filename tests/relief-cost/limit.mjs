import {session} from '../mesh-relief/host.mjs';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {ROOT} from '../util.mjs';
async function witness(){
  const adapter=await navigator.gpu.requestAdapter();
  const device=await adapter.requestDevice();
  const format='rgba16float';
  const shader=device.createShaderModule({code:`
    @vertex fn vs(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{
      let p=vec2u((i<<1u)&2u,i&2u);
      return vec4f(vec2f(p)*2.-1.,0.,1.);
    }
    @fragment fn fs(@builtin(position) q:vec4f)->@location(0) vec4f{
      let c=min(63000.+q.x,62000.);
      return vec4f(c,quantizeToF16(c),unpack2x16float(pack2x16float(vec2f(c))).x,62000.);
    }
  `});
  const pipeline=device.createRenderPipeline({layout:'auto',vertex:{module:shader,entryPoint:'vs'},
    fragment:{module:shader,entryPoint:'fs',targets:[{format}]}});
  const t=device.createTexture({format,size:[2,1],usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC});
  const b=device.createBuffer({size:256,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
  const e=device.createCommandEncoder();
  const r=e.beginRenderPass({colorAttachments:[{view:t.createView(),loadOp:'clear',storeOp:'store',
    clearValue:[62000,62000,62000,62000]}]});
  r.setScissorRect(0,0,1,1);
  r.setPipeline(pipeline);r.draw(3);r.end();
  e.copyTextureToBuffer({texture:t},{buffer:b,bytesPerRow:256},[2,1]);
  device.queue.submit([e.finish()]);await b.mapAsync(GPUMapMode.READ);
  const [direct,quantize,pack,constant,clear]=new Float16Array(b.getMappedRange());
  b.unmap();t.destroy();b.destroy();
  return {arch:adapter.info.architecture,direct,quantize,pack,constant,clear,cpu:Float16Array.of(62000)[0]};
}
await session(320,{test:'<!doctype html><html></html>'},async open=>{
  const row=await open('test',p=>p.ev('('+witness+')()'));
  console.log(row);
  assert.ok([61984,62016].includes(row.direct));
  if(process.argv[2]==='record')writeFileSync(join(ROOT,'evidence/relief-cost/limit.json'),JSON.stringify(row)+'\n',{flag:'wx'});
});
