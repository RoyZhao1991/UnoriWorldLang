import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {harness} from './compute-harness.mjs';

const scene=`
use s from "std/stock"
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,rayMediumDepth:1,
  reflectionLayers:2,rayScatterSteps:8,rayTriangles:32,curve:"linear"}
material FogGlass medium two_sided {
  surface(f){return Medium{normal:f.normal,ior:1.5,boundary:true,
    scattering:vec3(0.25,0.4,0.6),absorption:vec3(0.25,0.6,1.4)}}
}
material Filter blend two_sided {
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),opacity:0.375}}
}
world {
  place s.Block with FogGlass at Transform{}
  place s.Panel with Filter at transform(vec3(0.0,0.0,2.0),NO_ROTATION,vec3(1.0))
}`;

// A complete depth-five tree has leaves at indices 6,7,...,37,38,40.
// The first candidate's bounds overlap the beam but its triangle misses.
// Other than the chosen second candidate, all leaves are far off-axis.
function tree(last,kind,material){
  const rows=new Float32Array(64*16);
  let next=1,rank=0;
  function branch(depth){
    const index=next++,at=16*index;
    if(depth){
      const a=branch(depth-1),b=branch(depth-1);
      for(let k=0;k<3;k++){
        rows[at+k]=Math.min(a[k],b[k]);
        rows[at+4+k]=Math.max(a[k+3],b[k+3]);
      }
      rows[at+3]=next;
      return [...rows.slice(at,at+3),...rows.slice(at+4,at+7)];
    }
    const triangle=index===6||index===last&&kind==='miss'
      ?[-.25,1,1, 1,-.25,1, 1,1,1]
      :index===last?[-1,-1,1, 1,-1,1, 0,1,1]:[3,-1,1, 5,-1,1, 4,1,1];
    const [x,y,z,X,Y,Z,u,v,w]=triangle;
    const tag=index===last&&material!==undefined?[material,0,1,2]:[0,0,0,1];
    rows.set([x,y,z,rank++, X,Y,Z,0, u,v,w,0, ...tag],at);
    return [Math.min(x,X,u),Math.min(y,Y,v),1,Math.max(x,X,u),Math.max(y,Y,v),1];
  }
  branch(5);
  rows[0]=next;
  assert.equal(next,64);
  assert.ok(rows[last*16+15]>0);
  return Array.from(rows);
}

// Use the production sRGB transfer and dither at a common pixel centre
// after a real rgba16float store and reload, with neutral linear grading.
const post=readFileSync(new URL('../runtime/post.wgsl',import.meta.url),'utf8');
const convert=`
${post.match(/fn ign\([^}]+\}/)[0]}
@group(0) @binding(0) var src:texture_2d<f32>;
@group(0) @binding(1) var dst:texture_storage_2d<rgba8unorm,write>;
@compute @workgroup_size(1) fn convert(@builtin(global_invocation_id) id:vec3u){
  let xy=vec2i(id.xy);
  let c=textureLoad(src,xy,0).rgb;
  ${post.match(/let s = select\(1\.055[^;]+;/)[0]}
  textureStore(dst,xy,vec4f(s+(ign(vec2f(.5))-.5)/255.,1.));
}`;

async function probe(scenes,convert){
  let shader;
  const proto=GPUDevice.prototype,create=proto.createShaderModule;
  proto.createShaderModule=function(desc){
    if(desc.code.includes('fn rayCandidates('))shader=desc.code;
    return create.call(this,desc);
  };
  try{await wl.restart();}finally{proto.createShaderModule=create;}
  if(!shader)throw Error('missing linked beam shader');
  // The same invocation computes the production result and the ordered
  // reference. Keep the mask integer-valued through readback (bit 31 + 0).
  const code=shader.replace(/fn rayTransmission\([^{]+\{/,'$& spanCalls++;');
  if(code===shader)throw Error('missing transmission function');
  const dev=wl.renderer.device,G=GPUBufferUsage;
  const module=dev.createShaderModule({code:code+`
var<private> spanCalls:u32;
@group(0) @binding(23) var<storage,read_write> report:array<vec4u>;
@group(0) @binding(24) var hdr:texture_storage_2d<rgba16float,write>;
@compute @workgroup_size(1) fn spanProbe(){
  let d=vec3f(0.,0.,1.);
  let lamp=Light(F[8],vec4f(1.));
  let loss=F[9].rgb;
  rayOccupants.level=1u;
  rayOccupants.values[1u]=RayInterior(loss,1.5,1u,vec4f(.25,.4,.6,0.));
  let blockers=rayCandidates(-.125*d,d,vec2f(0.,.25),.25,lamp.p.xyz);
  let fast=rayBeam(lamp,0u,vec3f(0.),d,0.,blockers,loss);
  let count=spanCalls;
  spanCalls=0u;
  let full=rayBeam(lamp,0u,vec3f(0.),d,0.,vec2u(0u,1u),loss);
  report[0]=vec4u(blockers,count,spanCalls);
  report[1]=bitcast<vec4u>(vec4f(fast,0.));
  report[2]=bitcast<vec4u>(vec4f(full,0.));
  // Preserve the literal-input control. A compiler may precompute exp
  // here but not inside the iterative ordered traversal.
  let fixedLamp=Light(vec4f(2.*d,4.),vec4f(1.));
  let fixedLoss=vec3f(.5,1.,2.);
  rayOccupants.values[1u]=RayInterior(fixedLoss,1.5,1u,vec4f(.25,.4,.6,0.));
  let literal=rayBeam(fixedLamp,0u,vec3f(0.),d,0.,blockers,fixedLoss);
  let ordered=rayBeam(fixedLamp,0u,vec3f(0.),d,0.,vec2u(0u,1u),fixedLoss);
  report[3]=bitcast<vec4u>(vec4f(literal,0.));
  report[4]=bitcast<vec4u>(vec4f(ordered,0.));
  textureStore(hdr,vec2i(0,0),vec4f(fast,1.));
  textureStore(hdr,vec2i(1,0),vec4f(full,1.));
  textureStore(hdr,vec2i(2,0),vec4f(literal,1.));
  textureStore(hdr,vec2i(3,0),vec4f(ordered,1.));
}`});
  const pipe=await dev.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'spanProbe'}});
  const encode=await dev.createComputePipelineAsync({layout:'auto',
    compute:{module:dev.createShaderModule({code:convert}),entryPoint:'convert'}});
  const T=GPUTextureUsage,usage=T.STORAGE_BINDING|T.COPY_SRC;
  const hdr=dev.createTexture({size:[4,1],format:'rgba16float',usage:usage|T.TEXTURE_BINDING});
  const display=dev.createTexture({size:[4,1],format:'rgba8unorm',usage});
  const frame=dev.createBuffer({size:28*16,usage:G.UNIFORM|G.COPY_DST});
  const nodes=dev.createBuffer({size:scenes[0].length*4,usage:G.STORAGE|G.COPY_DST});
  const face=dev.createBuffer({size:28*4,usage:G.STORAGE|G.COPY_DST});
  const result=dev.createBuffer({size:80,usage:G.STORAGE|G.COPY_SRC});
  const read=dev.createBuffer({size:128,usage:G.COPY_DST|G.MAP_READ});
  const records=[];
  try{
    // Keep both the fast path and the reference on runtime f32 inputs.
    dev.queue.writeBuffer(frame,8*16,new Float32Array([0,0,2,4,.5,1,2,0]));
    const corners=new Float32Array(28);
    for(const k of [6,14,22])corners[k]=1; // +Z exit normal
    dev.queue.writeBuffer(face,0,corners);
    const entries=[frame,nodes,face,result].map((buffer,i)=>({binding:[0,15,16,23][i],resource:{buffer}}));
    entries.push({binding:24,resource:hdr.createView()});
    const group=dev.createBindGroup({layout:pipe.getBindGroupLayout(0),entries});
    const grade=dev.createBindGroup({layout:encode.getBindGroupLayout(0),
      entries:[hdr,display].map((tex,binding)=>({binding,resource:tex.createView()}))});
    for(const rows of scenes){
      dev.queue.writeBuffer(nodes,0,new Float32Array(rows));
      const encoder=dev.createCommandEncoder(),pass=encoder.beginComputePass();
      pass.setPipeline(pipe);pass.setBindGroup(0,group);pass.dispatchWorkgroups(1);pass.end();
      const second=encoder.beginComputePass();
      second.setPipeline(encode);second.setBindGroup(0,grade);second.dispatchWorkgroups(4);second.end();
      encoder.copyBufferToBuffer(result,0,read,0,80);
      encoder.copyTextureToBuffer({texture:hdr},{buffer:read,offset:80},[4,1]);
      encoder.copyTextureToBuffer({texture:display},{buffer:read,offset:112},[4,1]);
      dev.queue.submit([encoder.finish()]);
      await read.mapAsync(GPUMapMode.READ);
      const data=read.getMappedRange();
      const rgb=offset=>Array.from(new Float32Array(data,offset,3));
      records.push({mask:Array.from(new Uint32Array(data,0,4)),
        fast:rgb(16),full:rgb(32),literal:rgb(48),ordered:rgb(64),
        hdr:Array.from(new Float16Array(data,80,16)),display:Array.from(new Uint8Array(data,112,16))});
      read.unmap();
    }
    return {records,errors:wl.renderer.errors};
  }finally{for(const b of [frame,nodes,face,result,read,hdr,display])b.destroy();}
}

test('07.03 beam candidates preserve the top bit and defer wide spans and interfaces',async t=>{
  const run=await harness(t);
  await run(scene,async p=>{
    const ids=await p.ev('Object.fromEntries(wl.prog.meta.materials.map((m,i)=>[m.name,i]))');
    assert.ok(Number.isInteger(ids.FogGlass)&&Number.isInteger(ids.Filter));
    const cases=[[37,'miss'],[37,'opaque'],[38,'opaque'],[40,'opaque'],[7,'FogGlass'],[7,'Filter']];
    const scenes=cases.map(([last,kind])=>tree(last,kind,ids[kind]));
    const {records,errors}=await p.ev('('+probe+')('+JSON.stringify(scenes)+','+JSON.stringify(convert)+')');
    assert.deepEqual(errors,[]);
    assert.equal(records.length,cases.length);
    const diff=(a,b)=>Math.max(...a.map((x,k)=>Math.abs(x-b[k])));
    for(const [i,r] of records.entries()){
      const {mask,fast,full,literal,ordered,hdr,display}=r;
      const [last,kind]=cases[i];
      const runtimeMax=diff(fast,full),literalMax=diff(literal,ordered);
      t.diagnostic(JSON.stringify({last,kind,...r,runtimeMax,literalMax}));
      assert.deepEqual(mask,last===37?[6,0x80000001,0,1]:[0,1,1,1]);
      assert.deepEqual(fast,full);
      assert.ok(literalMax<1e-7);
      for(const data of [hdr,display])for(const start of [4,8,12])
        assert.deepEqual(data.slice(start,start+4),data.slice(0,4));
      // The source is two metres away. A glass exit halfway along the
      // path leaves only one metre of extinction and one Fresnel loss.
      const fall=(1-(2/4)**4)**2/(4+.35);
      const expected=[.5,1,2].map(q=>{
        if(kind==='opaque')return 0;
        if(kind==='FogGlass')return fall*.96*Math.exp(-q);
        return fall*(kind==='Filter' ? .625 : 1)*Math.exp(-2*q);
      });
      for(const [k,value] of fast.entries())assert.ok(Math.abs(value-expected[k])<1e-6);
    }
  });
});
