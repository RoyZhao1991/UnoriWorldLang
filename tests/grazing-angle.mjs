// Independent double reference for the exact WGSL interface both views use.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFileSync,writeFileSync} from 'node:fs';
import {dielectric,mediumOptics} from '../src/medium-optics.mjs';
import {interfaceWGSL} from './archive-optics.mjs';
import {toolchain,digest} from './architecture-build.mjs';
import {openPages} from './scatter-beam.mjs';
import {ROOT} from './util.mjs';
const target=join(ROOT,'evidence/grazing/angles.json');
const values=[0,1e-8,1e-6,1e-5,.0001,.000175,.0002,.0005,.001,.002,.01,.1,.5,.999,1].map(Math.fround);
const indices=[1,Math.fround(1-2**-24),.98,.75].map(Math.fround);
const pairs=indices.flatMap(eta=>values.map(c=>[c,eta]));
for(let i=1;i<=256;i++){
  const c=Math.fround(10**(-7+7*(i-1)/255));
  for(const eta of [1,1-2**(-24+i%20),1-i/512,0.25])pairs.push([c,Math.fround(eta)]);
}
const shaders={previous:interfaceWGSL,current:dielectric};
for(const view of ['ray','raster'])assert.ok(mediumOptics(view).glint.startsWith(dielectric));
function source(kernel){return kernel+`
@group(0) @binding(0) var<storage, read> inputs:array<vec2f>;
@group(0) @binding(1) var<storage, read_write> outputs:array<f32>;
@compute @workgroup_size(1) fn run(@builtin(global_invocation_id) gid:vec3u){
  let p=inputs[gid.x];outputs[gid.x]=dielectric(p.x,p.y);
}`;
}
async function probe(shader,pairs){
 const d=wl.renderer.device,q=d.queue;
 const usage=GPUBufferUsage;
 const size=pairs.length*4;
 const src=d.createBuffer({size:2*size,usage:usage.STORAGE|usage.COPY_DST});
 const out=d.createBuffer({size,usage:usage.STORAGE|usage.COPY_SRC});
 const buf=d.createBuffer({size,usage:usage.MAP_READ|usage.COPY_DST});
 q.writeBuffer(src,0,new Float32Array(pairs.flat()));
 const module=d.createShaderModule({code:shader});
 const pipeline=await d.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'run'}});
 const params=d.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[src,out].map((buffer,binding)=>({binding,resource:{buffer}}))});
 const encoder=d.createCommandEncoder(),pass=encoder.beginComputePass();
 pass.setPipeline(pipeline);pass.setBindGroup(0,params);pass.dispatchWorkgroups(pairs.length);pass.end();
 encoder.copyBufferToBuffer(out,0,buf,0,size);q.submit([encoder.finish()]);
 await buf.mapAsync(GPUMapMode.READ);
 const output=Array.from(new Float32Array(buf.getMappedRange()));
 buf.unmap();buf.destroy();out.destroy();src.destroy();
 return {output,adapter:wl.world.metrics().adapter,browser:navigator.userAgent};
}
const identifiers=Object.fromEntries(Object.entries(shaders).map(([key,code])=>[key,digest(source(code))]));
export async function record(){
  const engine=await toolchain(ROOT,{historical:false});
  const {page,c}=engine.build('acceptance/07/mirror-deep.wl');
  assert.ok(c.wgsl.includes(dielectric)&&c.meta.rayShader.includes(dielectric));
  const data={identifiers,inputs:digest(JSON.stringify(pairs))};
  await openPages(320,{test:page},async open=>open('test',async p=>{
    for(const [key,text] of Object.entries(shaders)){
      const r=await p.ev('('+probe+')('+JSON.stringify(source(text))+','+JSON.stringify(pairs)+')',60000);
      data.device??={adapter:r.adapter,browser:r.browser};
      assert.deepEqual({adapter:r.adapter,browser:r.browser},data.device);
      data[key]=r.output;
    }
  }));
  return data;
}
export function verify(d){
  assert.equal(d.device.adapter.fallback,false);
  assert.deepEqual(d.identifiers,identifiers);
  assert.equal(d.inputs,digest(JSON.stringify(pairs)));
  const result={samples:pairs.length};
  for(const k of Object.keys(shaders)){
    assert.equal(d[k].length,pairs.length);
    let max=0,equal=0,mismatches=0,near=0,outOfRange=0;
    for(const [i,[c,eta]] of pairs.entries()){
      // Snell in double precision, with a sine instead of the shader's
      // transmitted cosine expansion. Equal media have no discontinuity.
      const sin=eta*Math.sqrt((1-c)*(1+c)),t=Math.sqrt((1-sin)*(1+sin));
      const ref=eta===1?0:.5*(((c-eta*t)/(c+eta*t))**2+((eta*c-t)/(eta*c+t))**2);
      const value=d[k][i];
      assert.ok(Number.isFinite(value));
      if(value<0||value>1)outOfRange++;
      const error=Math.abs(value-ref);
      max=Math.max(max,error);
      if(eta===1){equal++;if(value!==0)mismatches++;}
      else near=Math.max(near,error);
    }
    result[k]={max,equal,mismatches,near,outOfRange};
  }
  assert.equal(result.current.outOfRange,0);
  assert.equal(result.current.mismatches,0);
  assert.ok(result.current.max<.000001);
  return result;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const data=process.argv[2]==='record'?await record():JSON.parse(readFileSync(target));
  console.log(JSON.stringify(verify(data)));
  if(process.argv[2]==='record')writeFileSync(target,JSON.stringify(data)+'\n');
}
