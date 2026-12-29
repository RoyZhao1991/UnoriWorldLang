// Isolated ABI experiment. Use a per-draw, invocation-indexed GPU table
// instead of interpolators. Keep the original checked math for both uses.
import assert from 'node:assert/strict';
import {analyze,withShader} from '../../../orbit-optimization/lift.mjs';
import {webPage} from '../../../../src/web.mjs';
import {projection} from './projection.mjs';

function edit(src,tag,to){
  const index=src.indexOf(tag);
  assert.ok(index>=0&&index===src.lastIndexOf(tag),'Unexpected backend ABI at '+tag);
  return src.slice(0,index)+to+src.slice(index+tag.length);
}
export function variant(c,probe=false,stage='full'){
  const plan=analyze(c,65),m=c.meta;
  if(!plan||m.cells?.length||m.fields?.length||m.rigs||m.labels||m.textures?.length||
     m.texturePages?.length||m.samplers?.length||m.compute||m.reflection)return;
  const {size,symbol,index,argument,local,slot}=plan;
  assert.ok(stage==='full'||(stage==='transcendental'&&!probe));
  const cut=stage==='full'?{row:'vec4f',make:symbol,source:'',call:'wl_samples['+index+']',stride:16}:projection(c,plan);
  if(stage!=='full')Object.assign(plan,{stage,stride:cut.stride});
  const first='let '+local+': vec4f = ';
  const body=edit(c.wgsl,first+symbol+'('+index+', '+argument+');',first+cut.call+';');
  const wgsl=body+cut.source+`
@group(0) @binding(6) var<storage,read_write> wl_output:array<${cut.row},${size}>;
@group(2) @binding(1) var<storage,read> wl_samples:array<${cut.row},${size}>;
@compute @workgroup_size(64)
fn wl_build(@builtin(global_invocation_id) id:vec3u) {
  if(id.x<${size}u){wl_output[id.x]=${cut.make}(i32(id.x),U[${slot}]);}
}
`;
  const diagnostics=probe?`
@fragment fn wl_probe(i:Full)->@location(0) vec4u{
  let index=u32(i.pos.x);
  return bitcast<vec4u>(${symbol}(i32(index),U[${slot}])) ^ bitcast<vec4u>(wl_samples[index]);
}
`:'';
  const compiled=withShader(c,wgsl+diagnostics);
  let html=webPage(compiled);
  function before(tag,statement){html=edit(html,tag,statement+'\n  '+tag);}
  before('const skyJob = !direct && P(',`
  const tableBuffer=buf(${cut.stride*size},G.STORAGE);
  const tableLayout=bgl([{binding:1,visibility:S.FRAGMENT,buffer:{type:'read-only-storage'}}]);
  const tableGroup=dev.createBindGroup({layout:tableLayout,entries:[{binding:1,resource:{buffer:tableBuffer}}]});
  const tablePipe=dev.createComputePipeline({layout:'auto',compute:{module:mod,entryPoint:'wl_build'}});
  const tableJob=dev.createBindGroup({layout:tablePipe.getBindGroupLayout(0),
    entries:[{binding:2,resource:{buffer:B.uniforms}},{binding:6,resource:{buffer:tableBuffer}}]});
  `);
  html=edit(html,'const skyJob = !direct && P({ layout: mainLayout,','const skyJob = !direct && P({ layout: lay(g0,gMain,tableLayout),');
  before('let p=begin(clip?T.slice:layer?layer.opaque:T.main);',`
      const job=e.beginComputePass();
      job.setPipeline(tablePipe);job.setBindGroup(0,tableJob);
      job.dispatchWorkgroups(1);job.end();`);
  before('p.setPipeline(reuse?skyCache[1]:skyPipe);','p.setBindGroup(2,tableGroup);');
  if(probe){
    before('const skyJob = !direct && P(',`
      const probePipeline=dev.createRenderPipeline({layout:lay(g0,gMain,tableLayout),vertex:full,
         fragment:{module:mod,entryPoint:'wl_probe',targets:[{format:'rgba32uint'}]}});
      const probeTexture=dev.createTexture({size:[${size},1],format:'rgba32uint',
        usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC});
      const probeBytes=${256*Math.ceil(size/16)};
      const probeBuffer=dev.createBuffer({size:probeBytes,usage:G.COPY_DST|G.MAP_READ});
      globalThis.probe=async()=>{
        await probeBuffer.mapAsync(GPUMapMode.READ);
        const result=Array.from(new Uint32Array(probeBuffer.getMappedRange(),0,${4*size}));
        probeBuffer.unmap();
        return result;
      };
    `);
    before('let p=begin(clip?T.slice:layer?layer.opaque:T.main);',`
      const probeJob=e.beginRenderPass({colorAttachments:[{view:probeTexture.createView(),
          loadOp:'clear',storeOp:'store',clearValue:[0,0,0,0]}]});
      probeJob.setPipeline(probePipeline);probeJob.setBindGroup(0,data);
      probeJob.setBindGroup(1,T.primary);probeJob.setBindGroup(2,tableGroup);
      probeJob.draw(3);probeJob.end();
      e.copyTextureToBuffer({texture:probeTexture},{buffer:probeBuffer,bytesPerRow:probeBytes},[${size},1]);
    `);
  }
  return {html,plan,wgsl:wgsl+diagnostics};
}
