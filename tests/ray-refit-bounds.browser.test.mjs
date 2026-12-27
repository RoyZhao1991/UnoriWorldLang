import test from 'node:test';
import assert from 'node:assert/strict';
import {harness} from './compute-harness.mjs';

// The wide face reaches from 2^25 to -1 in world space. Losing the low
// bit of (b-a) and adding a again produces 0 instead of -1. Either leaf
// can be the one subject to displacement when the parent is refitted.
const scene=moveWide=>`cinema {reflection:1.0,rayMaterials:true,rayTriangles:2}
input mirrorX:bool=false
input amount:f32=0.0
uniform shift:f32=0.0
mesh Wide {
  displaced(1.0,0.01)
  let a=vert(vec3(1.0,-1.0,2.0))
  let b=vert(vec3(-0.0000000298023223876953125,-1.0,2.0))
  let c=vert(vec3(-0.0000000298023223876953125,1.0,2.0))
  tri(a,b,c)
}
mesh Narrow {
  displaced(1.0,0.01)
  let a=vert(vec3(2.0,-1.0,3.0))
  let b=vert(vec3(3.0,-1.0,3.0))
  let c=vert(vec3(2.0,1.0,3.0))
  tri(a,b,c)
}
material Moving {
  displace(v){return vec3(0.0,0.0,shift)}
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.5)}}
}
material Fixed {surface(f){return Surface{normal:f.normal,albedo:vec3(0.5)}}}
on view(_a){
  camera{eye:vec3(0.0),look:vec3(0.0,0.0,-1.0)}
  shift=amount
  let s=if mirrorX {-1.0} else {1.0}
  draw Wide with ${moveWide?'Moving':'Fixed'} at Transform{scale:vec3(s*33554432.0,1.0,1.0)}
  draw Narrow with ${moveWide?'Fixed':'Moving'} at Transform{scale:vec3(s,1.0,1.0)}
}`;

async function probe(){
  // Capture the live storage binding used by cinema. The test never
  // uploads, emulates or edits any node in the renderer's BVH.
  const proto=GPUDevice.prototype,create=proto.createShaderModule,bind=proto.createBindGroup;
  let shader,nodes;
  proto.createShaderModule=function(desc){
    if(desc.code.includes('fn rayHit('))shader=desc.code;
    return create.call(this,desc);
  };
  proto.createBindGroup=function(desc){
    const scene=desc.entries.find(e=>e.binding===15)?.resource?.buffer;
    if(scene)nodes=scene;
    return bind.call(this,desc);
  };
  try{await wl.restart();wl.frame(0);}
  finally{proto.createShaderModule=create;proto.createBindGroup=bind;}
  if(!shader||!nodes)throw Error('missing cinema shader or ray scene');
  const dev=wl.renderer.device,G=GPUBufferUsage;
  const module=dev.createShaderModule({code:shader+`
@group(0) @binding(22) var<storage,read_write> boundsProbe:array<vec4f>;
@compute @workgroup_size(1) fn probeRefit(@builtin(global_invocation_id) id:vec3u){
  let p=vec3f(select(-0.5,0.5,id.x==1u),0.0,0.0);
  let d=vec3f(0.0,0.0,1.0);
  let hit=rayHit(p,d,4.0,false);
  let occlusion=rayHit(p,d,4.0,true);
  boundsProbe[id.x]=vec4f(hit.w,occlusion.w,rayScene[1].a.x,rayScene[1].b.x);
}`});
  const pipe=await dev.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'probeRefit'}});
  const result=dev.createBuffer({size:32,usage:G.STORAGE|G.COPY_SRC});
  const read=dev.createBuffer({size:32,usage:G.MAP_READ|G.COPY_DST});
  const group=dev.createBindGroup({layout:pipe.getBindGroupLayout(0),entries:[
    {binding:15,resource:{buffer:nodes}},{binding:22,resource:{buffer:result}}
  ]});
  const rows=[],stats=wl.world.cinema.stats;
  try{
    for(const mirrorX of [false,true])for(const amount of [.25,.5]){
      const prior=stats.rayRefits;
      wl.io.write({mirrorX,amount});wl.step(1);wl.frame(0);
      if(stats.rayTriangles!==2||stats.rayRefits!==prior+1)throw Error('expected a two-face GPU refit');
      const encoder=dev.createCommandEncoder(),pass=encoder.beginComputePass();
      pass.setPipeline(pipe);pass.setBindGroup(0,group);pass.dispatchWorkgroups(2);pass.end();
      encoder.copyBufferToBuffer(result,0,read,0,32);
      dev.queue.submit([encoder.finish()]);
      await read.mapAsync(GPUMapMode.READ);
      const sample=Array.from(new Float32Array(read.getMappedRange()));
      read.unmap();
      const i=mirrorX?4:0;
      rows.push({mirrorX,amount,values:sample.slice(i,i+4)});
    }
  }finally{result.destroy();read.destroy();}
  return {rows,errors:wl.renderer.errors};
}

test('07.03 GPU refit conservatively encloses moving and fixed siblings across large signed spans',async t=>{
  const run=await harness(t);
  for(const moveWide of [true,false])await run({source:scene(moveWide)},async p=>{
    const {rows,errors}=await p.ev('('+probe+')()');
    assert.deepEqual(errors,[]);
    assert.equal(rows.length,4);
    for(const {mirrorX,amount,values} of rows){
      const [hit,shadow,lo,hi]=values;
      const context=JSON.stringify({moveWide,mirrorX,amount,values});
      assert.ok(mirrorX?lo<=-33554432&&hi>=1:lo<=-1&&hi>=33554432,context);
      const expected=2+(moveWide?amount:0);
      assert.ok(Math.abs(hit-expected)<1e-6&&Math.abs(shadow-expected)<1e-6,context);
    }
  });
});
