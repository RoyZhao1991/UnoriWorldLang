import test from 'node:test';
import assert from 'node:assert/strict';
import {harness} from './compute-harness.mjs';

const source=`
use s from "std/stock"
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,rayMediumDepth:1,
  reflectionLayers:2,rayScatterSteps:8,rayTriangles:16}
material FogGlass medium two_sided {
  surface(f){return Medium{normal:f.normal,boundary:true,scattering:vec3(0.25,0.4,0.6)}}
}
world {place s.Block with FogGlass at Transform{}}
on view(_a){
  camera{eye:vec3(0.0,0.0,4.0),look:vec3(0.0)}
  light{at:vec3(0.0,0.0,1.95),axis:vec3(0.0,0.0,1.0),cone:25deg,radius:3.0,color:vec3(1.0)}
}`;

// Run the renderer's linked WGSL on data chosen at the precision of a
// single ray. A private call counter distinguishes the ordered traversal
// from a fast path even when their returned colours coincide.
async function probe(edgeX,shortZ){
  const proto=GPUDevice.prototype,create=proto.createShaderModule;
  let shader;
  proto.createShaderModule=function(desc){
    if(desc.code.includes('fn rayScatter('))shader=desc.code;
    return create.call(this,desc);
  };
  try{await wl.restart();}finally{proto.createShaderModule=create;}
  if(!shader)throw Error('missing linked scattering shader');
  const instrumented=shader.replace(/fn rayTransmission\([^{]+\{/,'$& edgeCalls++;');
  if(shader===instrumented)throw Error('missing shadow entry point');
  const dev=wl.renderer.device,G=GPUBufferUsage;
  const module=dev.createShaderModule({code:instrumented+`
var<private> edgeCalls:u32;
@group(0) @binding(23) var<storage,read_write> edgeOut:array<vec4f>;
@compute @workgroup_size(1) fn scatterProbe(@builtin(global_invocation_id) id:vec3u){
  let i=id.x;
  let n=i*3u;
  let p=vec3f(0.);
  let d=vec3f(0.,0.,1.);
  let loss=vec3f(.5,1.,2.);
  let host=RayInterior(loss,1.,1u,vec4f(.25,.4,.6,0.));
  rayOccupants.level=1u;
  rayOccupants.values[1u]=host;
  if(i<2u){
    let x0=select(p,2.*d,i==1u);
    let dir=select(d,-d,i==1u);
    let span=rayLampRange(x0,dir,2.,0u);
    let colour=rayScatter(x0,dir,2.,host);
    edgeOut[n]=vec4f(span,0.,0.);
    edgeOut[n+1u]=vec4f(colour,f32(edgeCalls));
    return;
  }
  let lamp=lamps.items[i];
  let forced=vec2u(0u,1u);
  if(i<${2+edgeX.length}u){
    let distance_=sqrt(dot(lamp.p.xyz,lamp.p.xyz));
    let blockers=rayCandidates(-.125*d,d,vec2f(0.,.25),.25,lamp.p.xyz);
    let code=rayBeamOpaque(p,lamp.p.xyz/distance_,distance_,blockers);
    let fast=rayBeam(lamp,i,p,d,0.,blockers,loss);
    edgeOut[n]=vec4f(vec2f(blockers),f32(code),distance_);
    edgeOut[n+1u]=vec4f(fast,f32(edgeCalls));
    edgeCalls=0u;
    let full=rayBeam(lamp,i,p,d,0.,forced,loss);
    edgeOut[n+2u]=vec4f(full,f32(edgeCalls));
  }else{
    // The table-light sentinel always requests visibility unless the
    // open interval (.0001, distance) is empty.
    let colour=rayBeam(lamp,32u,p,d,0.,forced,loss);
    edgeOut[n+1u]=vec4f(colour,f32(edgeCalls));
  }
}`});
  const pipe=await dev.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'scatterProbe'}});
  // A two-triangle card alone forms a BVH branch. Its left edge meets
  // the segment from the origin to (1.5,0,2.375) exactly at half length.
  const rows=new Float32Array(4*16),z=1.1875;
  rows[0]=4;
  rows.set([.75,-1,z,4,1.75,1,z],16);
  rows.set([.75,-1,z,0, 1.75,-1,z,0, .75,1,z,0, 0,0,0,1],32);
  rows.set([.75,1,z,1, 1.75,-1,z,0, 1.75,1,z,0, 0,0,0,1],48);
  const frame=new Float32Array(28*4),cones=32*8+70*4;
  frame[9*4+3]=1; // rayScatter integrates only light zero
  const lamps=new Float32Array(cones+32*4);
  lamps.set([0,0,1.95,3,1,1,1,0]);
  lamps.set([0,0,1,.9],cones);
  const points=[...edgeX.map(x=>[x,0,2.375]),...shortZ.map(s=>[0,0,s])];
  for(const [j,pos] of points.entries()){
    lamps.set([...pos,4,1,1,1,0],(j+2)*8);
    lamps[cones+(j+2)*4+3]=-1;
  }
  const count=points.length+2,size=count*3*16;
  const buffers=[];
  function alloc(usage,size){
    const b=dev.createBuffer({size,usage});
    buffers.push(b);
    return b;
  }
  try{
    const result=alloc(G.STORAGE|G.COPY_SRC,size),read=alloc(G.MAP_READ|G.COPY_DST,size);
    const entries=[[0,frame],[13,lamps],[15,rows],[16,new Float32Array(28)]].map(([binding,data])=>{
      const buffer=alloc((binding<15?G.UNIFORM:G.STORAGE)|G.COPY_DST,data.byteLength);
      dev.queue.writeBuffer(buffer,0,data);
      return {binding,resource:{buffer}};
    });
    entries.push({binding:23,resource:{buffer:result}});
    const group=dev.createBindGroup({layout:pipe.getBindGroupLayout(0),entries});
    const encoder=dev.createCommandEncoder(),pass=encoder.beginComputePass();
    pass.setPipeline(pipe);pass.setBindGroup(0,group);pass.dispatchWorkgroups(count);pass.end();
    encoder.copyBufferToBuffer(result,0,read,0,size);
    dev.queue.submit([encoder.finish()]);
    await read.mapAsync(GPUMapMode.READ);
    const values=new Float32Array(read.getMappedRange());
    if(!values.every(Number.isFinite))throw Error('non-finite probe');
    const records=Array.from({length:count},(_,i)=>Array.from(values.slice(i*12,i*12+12)));
    read.unmap();
    return {records,errors:wl.renderer.errors};
  }finally{for(const b of buffers)b.destroy();}
}

const loss=[.5,1,2];
const fall=(s,r)=>(1-(s/r)**4)**2/(s*s+.35);
function tip(reverse){
  // Only the final .05 metres are illuminated. In reverse the same
  // lit interval comes first and the observer-side attenuation changes.
  const dt=.05/8;
  return loss.map((q,k)=>{
    let sum=0;
    for(let j=0;j<8;j++){
      const start=(reverse?0:1.95)+j*dt;
      const travel=dt*(reverse?7.5-j:j+.5);
      sum+=Math.exp(-q*(start+travel))*fall(travel,3);
    }
    return sum*(-Math.expm1(-q*dt))/q*[.25,.4,.6][k]/4;
  });
}
function close(actual,expected){
  for(const [j,v] of expected.entries())
    assert.ok(Math.abs(actual[j]-v)<=2e-7+Math.abs(v)*.00005,JSON.stringify({actual,expected,j}));
}

test('07.03 spot apex, grazing opaque candidates and coincident scattering lights',async t=>{
  const run=await harness(t);
  const edgeX=[1.25,1.75,1.5,1.5+2**-18],shortZ=[0,.00005,.000099,.000101];
  await run({source},async p=>{
    const {records,errors}=await p.ev('('+probe+')('+JSON.stringify(edgeX)+','+JSON.stringify(shortZ)+')');
    assert.deepEqual(errors,[]);
    assert.equal(records.length,2+edgeX.length+shortZ.length);
    t.diagnostic(JSON.stringify({edgeX,shortZ,records}));
    for(const i of [0,1]){
      const row=records[i];
      close(row.slice(0,2),i?[0,.05]:[1.95,2]);
      close(row.slice(4,7),tip(i===1));
      assert.equal(row[7],0);
    }
    for(const [i,x] of edgeX.entries()){
      const row=records[2+i],code=row[2];
      assert.deepEqual(row.slice(0,2),[2,3]);
      // At the exact silhouette some devices round the projected hit
      // outside. A hit here must delegate. Just inside always delegates.
      if(x===1.5)assert.ok(code===0||code===2);
      else assert.equal(code,[0,1,2,2][i]);
      assert.equal(row[7],Number(code===2));
      assert.equal(row[11],1);
      assert.deepEqual(row.slice(4,7),row.slice(8,11));
      if(x<1.5)assert.ok(row[4]>0);
      if(x>1.5)assert.deepEqual(row.slice(4,7),[0,0,0]);
    }
    for(const [i,s] of shortZ.entries()){
      const row=records[2+edgeX.length+i];
      assert.equal(row[7],Number(s>.0001));
      close(row.slice(4,7),loss.map(q=>Math.exp(-s*q)*fall(s,4)));
    }
  });
});
