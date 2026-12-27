import test from 'node:test';
import assert from 'node:assert/strict';
import {harness} from './compute-harness.mjs';
import {topologyCache} from '../runtime/ray-geometry.js';

// The red face at z=2 extends from -1 to 0 in x. Along y=0 a ray hits
// exactly when -1 <= origin.x + 2*direction.x <= 0 and the lamp is farther.
// Exercise both closed edges and small *nonzero* components in either sense.
const e=2**-35;
const probes=[
  ['on upper edge',0,0,0,3,true],
  ['on corner',0,1,0,3,true],
  ['inside',-.25,0,0,3,true],
  ['outside',.25,0,0,3,false],
  ['nearer lamp',0,0,0,1,false],
  ['tiny negative enters',e,0,-e,3,true],
  ['tiny negative falls short',3*e,0,-e,3,false],
  ['tiny positive stays inside',-3*e,0,e,3,true],
  ['tiny positive crosses out',-e,0,e,3,false]
];

// Same four faces and authored IDs, two possible BVH partitions. In the
// first, the red face's parent ends at x=0. In the second it spans x=0.
// The flattened root has two interior children, each with two leaves.
function tree(orient,order){
  const objects=[0,-2,2,3].map((x,id)=>({
    positions:new Float32Array([[x,-1,2],[x,1,2],[x+(x>0?1:-1),0,2]].flatMap(orient)),
    indices:new Uint16Array([0,1,2]),radiance:id?[0,1,0]:[1,0,0]
  }));
  const rows=new Float32Array(8*16),slots=new Uint32Array(4);
  rows.set([8,1]);
  for(const [node,skip] of [[1,8],[2,5],[5,8]])
    rows.set([-4,-4,-4,skip,4,4,4],node*16);
  for(const [i,rank] of order.entries()){
    const k=[3,4,6,7][i]*16;
    slots[rank]=k;
    rows[k+3]=rank;
    rows[k+15]=1;
  }
  assert.equal(topologyCache(objects,rows,null,slots).update(objects),true);
  return Array.from(rows);
}

// Capture the exact shader handed to WebGPU during renderer startup. Only
// append an entry point to invoke rayHit with known rays and light ranges.
async function query(cases){
  let shader;
  const proto=GPUDevice.prototype,create=proto.createShaderModule;
  proto.createShaderModule=function(desc){
    if(desc.code.includes('fn rayHit('))shader=desc.code;
    return create.call(this,desc);
  };
  try{await wl.restart();}finally{proto.createShaderModule=create;}
  if(!shader)throw Error('Missing cinema shader');
  const device=wl.renderer.device,G=GPUBufferUsage;
  const module=device.createShaderModule({code:shader+`
@group(0) @binding(21) var<storage,read> probeRays:array<vec4f>;
@group(0) @binding(22) var<storage,read_write> probeResults:array<vec4f>;
@compute @workgroup_size(1) fn probeParallel(@builtin(global_invocation_id) id:vec3u){
  let i=2u*id.x;
  let p=probeRays[i];
  let d=probeRays[i+1u].xyz;
  probeResults[i]=rayHit(p.xyz,d,p.w,false);
  probeResults[i+1u]=rayHit(p.xyz,d,p.w,true);
}`});
  const pipe=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'probeParallel'}});
  const size=cases[0].rays.length*4;
  const scene=device.createBuffer({size:cases[0].rows.length*4,usage:G.STORAGE|G.COPY_DST});
  const input=device.createBuffer({size,usage:G.STORAGE|G.COPY_DST});
  const output=device.createBuffer({size,usage:G.STORAGE|G.COPY_SRC});
  const read=device.createBuffer({size,usage:G.MAP_READ|G.COPY_DST});
  const group=device.createBindGroup({layout:pipe.getBindGroupLayout(0),
    entries:[scene,input,output].map((buffer,i)=>({binding:[15,21,22][i],resource:{buffer}}))});
  const results=[];
  try{
    for(const {rows,rays} of cases){
      device.queue.writeBuffer(scene,0,new Float32Array(rows));
      device.queue.writeBuffer(input,0,new Float32Array(rays));
      const encoder=device.createCommandEncoder(),pass=encoder.beginComputePass();
      pass.setPipeline(pipe);
      pass.setBindGroup(0,group);
      pass.dispatchWorkgroups(rays.length/8);
      pass.end();
      encoder.copyBufferToBuffer(output,0,read,0,size);
      device.queue.submit([encoder.finish()]);
      await read.mapAsync(GPUMapMode.READ);
      results.push(Array.from(new Float32Array(read.getMappedRange())));
      read.unmap();
    }
  }finally{for(const b of [scene,input,output,read])b.destroy();}
  return {results,errors:wl.renderer.errors};
}

test('parallel light and reflection rays hit closed bounds in both BVH partitions',async t=>{
  const cases=[];
  for(const axis of [0,1,2])for(const sign of [1,-1]){
    const orient=([x,y,z])=>[[sign*z,x,y],[y,sign*z,x],[x,y,sign*z]][axis];
    const rays=probes.flatMap(([,x,y,dx,limit])=>[...orient([x,y,0]),limit,...orient([dx,0,1]),0]);
    for(const order of [[0,1,2,3],[1,2,3,0]])
      cases.push({axis,sign,order,rows:tree(orient,order),rays});
  }
  const run=await harness(t);
  await run(`use s from "std/stock"
cinema {reflection:1.0,rayTriangles:8}
material Mirror {surface(q){return Surface{normal:q.normal,albedo:vec3(0.9),rough:0.1,metal:1.0}}}
world {place s.Block with Mirror at Transform{scale:vec3(1.4,1.4,0.5)}}`,async p=>{
    const {results,errors}=await p.ev('('+query+')('+JSON.stringify(cases)+')');
    assert.deepEqual(errors,[]);
    assert.equal(results.length,cases.length);
    for(const [i,values] of results.entries()){
      const {axis,sign,order}=cases[i];
      const label='direction '+(sign>0?'+':'-')+'XYZ'[axis]+' tree '+order;
      for(const [j,[name,,,,,hit]] of probes.entries())for(const mode of [0,1]){
        const at=8*j+4*mode;
        const tag=label+' '+name+(mode?' any':' nearest');
        assert.deepEqual(values.slice(at,at+3),hit?[1,0,0]:[0,0,0],tag);
        assert.ok(Math.abs(values[at+3]-(hit?2:0))<1e-6,tag+' distance '+values[at+3]);
      }
      if(i%2)assert.deepEqual(values,results[i-1],label);
    }
  });
});
