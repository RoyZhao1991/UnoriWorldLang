import {gpuPrograms} from './programs.js';
// Every moved triangle starts from the last authored placement, after skinning.
// Refit only its ancestors. Each depth is a separate dispatch so children
// written by different workgroups are visible before a parent reads them.
export async function rayDeformer(dev,B,plan,capacity,nodes,faces,faceType,stats,endpoints=false){
  const programs=gpuPrograms(dev);
  const G=GPUBufferUsage;
  const size=Math.max(1,capacity);
  const depth=Math.ceil(Math.log2(size));
  const stride=dev.limits.minUniformBufferOffsetAlignment;
  const allocate=(size,usage)=>dev.createBuffer({size,usage:usage|G.COPY_DST});
  const rest=allocate(size*48,G.STORAGE),parents=allocate(size*4,G.STORAGE);
  const ranges=allocate((depth+1)*stride,G.UNIFORM);
  const bgl=dev.createBindGroupLayout({entries:[
    {type:'storage'},{type:'storage'},{type:'read-only-storage'},{type:'read-only-storage'},
    {},{},{hasDynamicOffset:true,minBindingSize:16}/*rayfields:start*/,
    ...(plan.fields?[{type:'read-only-storage'}]:[])/*rayfields:end*/
  ].map((buffer,binding)=>({binding,buffer,visibility:GPUShaderStage.COMPUTE}))});
  const group=dev.createBindGroup({layout:bgl,entries:[
    ...[nodes,faces,rest,parents,B.uniforms,B.frame].map((buffer,binding)=>({binding,resource:{buffer}})),
    {binding:6,resource:{buffer:ranges,size:16}}/*rayfields:start*/,
    ...(plan.fields?[{binding:7,resource:{buffer:B.fields}}]:[])/*rayfields:end*/
  ]});
  const module=programs.createShaderModule({code:plan.code+'\n'+faceType+deformation(plan.varying,endpoints)});
  /*vertexcells:start*/const slots=plan.cells,cache=slots&&[];
  const inputs=slots&&dev.createBindGroupLayout({entries:slots.map((_,binding)=>({
    binding,visibility:GPUShaderStage.COMPUTE,buffer:{type:'read-only-storage'}
  }))});
  let active;
  if(slots)stats.rayVertexStorageBindings=0;
  /*vertexcells:end*/const layout=dev.createPipelineLayout({bindGroupLayouts:/*vertexcells:start*/slots?[bgl,inputs]:/*vertexcells:end*/[bgl]});
  const compile=entryPoint=>programs.createComputePipelineAsync({layout,compute:{module,entryPoint}});
  const motion=compile('moveFaces');
  let bounds;
  // A synchronous failure on the second call leaves the first in flight.
  // Observe its eventual rejection without waiting or masking the cause.
  try{bounds=compile('fitParents');}
  catch(error){motion.catch(()=>{});throw error;}
  const [move,refit]=await Promise.all([motion,bounds]);
  if(programs.closed)throw Error('Device lost during cinema setup (ray deformation)');
  const movers=new Set(plan.ids),shifters=new Set(plan.displaced);
  let jobs=[];
  stats.rayRefits=stats.rayVertexPasses=0;
  return {
    bytes:rest.size+parents.size+ranges.size,
    movers,shifters,/*vertexcells:start*/
    bindStorage(views,mask){
      let key=0;
      for(const i of slots)key|=mask&(1<<i);
      active=cache[key];
      if(!active){
        const entries=slots.map((i,binding)=>({binding,resource:{buffer:views[i]}}));
        active=cache[key]=dev.createBindGroup({layout:inputs,entries});
        stats.rayVertexStorageBindings++;
      }
    },/*vertexcells:end*/
    /*moving:start*/refresh(points){
      dev.queue.writeBuffer(rest,0,points);
    },/*moving:end*/update(points,levels){
      jobs=[];
      if(!points.length)return;
      const table=new Uint32Array((1+levels.length)*stride/4),indices=[];
      const range=(offset,n)=>{
        table.set([offset,n],jobs.length*stride/4);
        jobs.push(Math.ceil(n/64));
      };
      range(0,points.length/12);
      for(let d=levels.length-1;d>=0;d--){
        const ids=levels[d];
        if(!ids?.length)continue;
        range(indices.length,ids.length);
        for(const id of ids)indices.push(id);
      }
      dev.queue.writeBuffer(rest,0,new Float32Array(points));
      if(indices.length)dev.queue.writeBuffer(parents,0,new Uint32Array(indices));
      dev.queue.writeBuffer(ranges,0,table);
    },
    encode(e,track/*gridmotion:start*/,refitBounds=true/*gridmotion:end*/){
      if(!jobs.length)return;
      const p=e.beginComputePass(track({}));
      p.setPipeline(move);/*vertexcells:start*/
      if(active)p.setBindGroup(1,active);/*vertexcells:end*/
      for(let i=0;i<jobs.length;i++){/*gridmotion:start*/
        if(i&&!refitBounds)break;/*gridmotion:end*/
        if(i===1)p.setPipeline(refit);
        p.setBindGroup(0,group,[i*stride]);
        p.dispatchWorkgroups(jobs[i]);
      }
      p.end();
      stats.rayVertexPasses++;
      if(jobs.length>1/*gridmotion:start*/&&refitBounds/*gridmotion:end*/)stats.rayRefits++;
    }
  };
}

function deformation(varying,endpoints){return `
struct RayMeshNode { a:vec4f, b:vec4f, c:vec4f, color:vec4f }
struct RestFace { a:vec4f, b:vec4f, c:vec4f }
@group(0) @binding(0) var<storage,read_write> nodes:array<RayMeshNode>;
@group(0) @binding(1) var<storage,read_write> faces:array<RayFace>;
@group(0) @binding(2) var<storage,read> rest:array<RestFace>;
@group(0) @binding(3) var<storage,read> parents:array<u32>;
@group(0) @binding(5) var<uniform> frame:array<vec4f,28>;
@group(0) @binding(6) var<uniform> span:vec4u;
fn corner(id:u32,world:vec3f,local:vec4f,n:vec4f,tint:vec4f)->RayVertex{
  let v=S_core_Vertex(world,local.xyz,n.xyz,tint,frame[4].w,vec2f(local.w,n.w));
  return rayVertex(id,v);
}
@compute @workgroup_size(64) fn moveFaces(@builtin(global_invocation_id) gid:vec3u){
  if(gid.x>=span.y){return;}
  let r=rest[gid.x];
  let k=u32(r.a.w);
  let id=u32(r.b.w);
  let slot=u32(r.c.w);
  let f=faces[slot];
  let a=corner(id,r.a.xyz,f.a,f.na,f.tint);
  let b=corner(id,r.b.xyz,f.b,f.nb,f.tint);
  let c=corner(id,r.c.xyz,f.c,f.nc,f.tint);
  nodes[k].a=vec4f(a.world,nodes[k].a.w);
  nodes[k].b=vec4f(b.world${endpoints?'':'-a.world'},0.0);
  nodes[k].c=vec4f(c.world${endpoints?'':'-a.world'},0.0);
  ${varying?'faces[slot].va=a.attr;faces[slot].vb=b.attr;faces[slot].vc=c.attr;':''}
}
struct Bounds { lo:vec3f, hi:vec3f }
fn bounds(r:RayMeshNode)->Bounds{
  let a=r.a.xyz;
  if(r.color.w==0.0){return Bounds(a,r.b.xyz);}
  ${endpoints?`let b=r.b.xyz;let c=r.c.xyz;
  return Bounds(min(a,min(b,c)),max(a,max(b,c)));`:`
  let b=a+r.b.xyz;let c=a+r.c.xyz;
  // Stored edges are rounded differences. Re-adding a large origin can
  // erase the entire small endpoint, on a static sibling as well as on a
  // moved leaf. Bound the two f32 operations per axis using their operands,
  // never the possibly cancelled result. Apply this only once at the leaf.
  let scale=max(abs(a),max(abs(r.b.xyz),abs(r.c.xyz)));
  let pad=max(scale*0.000000476837158203125,vec3f(1.0e-36));
  return Bounds(min(a,min(b,c))-pad,max(a,max(b,c))+pad);`}
}
@compute @workgroup_size(64) fn fitParents(@builtin(global_invocation_id) gid:vec3u){
  if(gid.x>=span.y){return;}
  let k=parents[span.x+gid.x];
  let left=nodes[k+1u];
  let right=nodes[select(k+2u,u32(left.a.w),left.color.w==0.0)];
  let a=bounds(left);let b=bounds(right);
  nodes[k].a=vec4f(min(a.lo,b.lo),nodes[k].a.w);
  nodes[k].b=vec4f(max(a.hi,b.hi),0.0);
}
`;}
