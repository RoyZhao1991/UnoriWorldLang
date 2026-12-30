import {gpuPrograms} from './programs.js';
// The primary and reflected passes share cloud slots and their generation
// checks. A second view needs spatial bounds independent of the main camera.
// The tree keeps draw order, including ordinary noncommutative alpha.
export function cloudTree(c){
  const faces=c.mesh?c.mesh.length/9:0;
  const count=(c.count??100000)*(faces||1);
  const segments=!faces&&c.trail>0?(c.segments??1):0;
  const stride=faces?5:2+segments;
  const groups=Math.ceil(count/8),leaf=2**Math.ceil(Math.log2(groups));
  const start=4*leaf;
  return {count,faces,segments,stride,groups,leaf,start,bytes:16*(start+stride*count)};
}

// Each leaf summarizes eight consecutive primitives. Unoccupied children
// have negative radius. Reduction dispatches synchronize tree levels.
function buildShader({count,faces,segments,stride,leaf,start/*cloudgaps:start*/,gaps/*cloudgaps:end*/}){
  return `
@group(0) @binding(4) var<storage,read_write> tree:array<vec4f>;
@group(0) @binding(5) var<uniform> level:vec4u;/*cloudgaps:start*/${gaps?`
// A lower bound on the distance from the centre to any point, in
// the maximum norm. A child supplies two independent lower bounds.
// Round inwards before propagating so cancellation only costs pruning.
fn cloudNorm(v:vec3f)->f32{return max(max(abs(v.x),abs(v.y)),abs(v.z));}
fn cloudBound(p:vec3f,lo:vec4f,hi:vec4f)->f32{
  if(lo.w<0.){return 1.e30;}
  let centre=.5*(lo.xyz+hi.xyz);
  let box=cloudNorm(max(vec3f(0.),max(lo.xyz-p,p-hi.xyz)));
  let margin=.000004*(1.+cloudNorm(p)+cloudNorm(centre)+hi.w);
  return max(0.,max(box,hi.w-cloudNorm(centre-p))-margin);
}`:''}/*cloudgaps:end*/
${segments?`fn previousPoint(a:Item,k:u32)->vec3f{
  if(F[7].y>0.){
    let i=a.ids.x-bitcast<u32>(F[7].w);
    let v=past[i*u32(F[7].y)+k];
    if(bitcast<u32>(v.w)==(a.ids.y^0x3f800000u)){return v.xyz;}
    return a.p.xyz;
  }
  return select(a.p.xyz,a.tail.xyz,F[6].w>0.&&F[5].w==0.);
}`:''}
@compute @workgroup_size(64)
fn buildCloud(@builtin(global_invocation_id) gid:vec3u){
  let j=gid.x;
  if(j>=${leaf}u){return;}
  if(j==0u){tree[0]=F[6];tree[1]=F[7];}
  var lo=vec3f(1e30);var hi=-lo;var radius=-1.;
  for(var i=j*8u;i<min(j*8u+8u,${count}u);i++){
    let k=${start}u+i*${stride}u;
    let a=getItem(${faces?'i/'+faces+'u':'i'});
    // Defer distance-based LOD to the virtual eye. Never reject a point
    // merely because it lies outside the real camera frustum.
    if(!visible(a,vec4f(0.))){tree[k+1u]=vec4f(0.);continue;}
    var tint=colour(a);
    ${faces?`
    let m=(i%${faces}u)*3u;
    let u=meshPos(m,a);let v=meshPos(m+1u,a);let w=meshPos(m+2u,a);
    let e0=localScale(triangles[m+1u].xyz-triangles[m].xyz,a);
    let e1=localScale(triangles[m+2u].xyz-triangles[m].xyz,a);
    let n=poseRotate(cross(e0,e1),a);
    let l=0.25+0.75*abs(dot(n,vec3f(0.4,0.8,0.4472136)))*inverseSqrt(max(1e-20,dot(n,n)));
    tint=vec4f(tint.rgb*l,tint.w);
    lo=min(lo,min(u,min(v,w)));hi=max(hi,max(u,max(v,w)));
    radius=0.;
    tree[k]=vec4f(a.p.xyz,select(1.,-1.,marked(a)));
    tree[k+2u]=vec4f(u,0.);tree[k+3u]=vec4f(v,0.);tree[k+4u]=vec4f(w,0.);`:`
    let r=pixelRadius(a);
    tree[k]=vec4f(a.p.xyz,select(r,-r,marked(a)));
    lo=min(lo,a.p.xyz);hi=max(hi,a.p.xyz);radius=max(radius,r);${segments?`
    for(var s=0u;s<${segments}u;s++){
      let v=previousPoint(a,s);
      tree[k+2u+s]=vec4f(v,0.);
      lo=min(lo,v);hi=max(hi,v);
    }`:''}`}
    tree[k+1u]=tint;
  }
  let base=2u*(j+${leaf}u);
  tree[base]=vec4f(lo,radius);
  tree[base+1u]=vec4f(hi,0.);/*cloudgaps:start*/${gaps?`
  if(radius>=0.){
    let mid=.5*(lo+hi);
    var gap=1.e30;
    for(var i=j*8u;i<min(j*8u+8u,${count}u);i++){
      let k=${start}u+i*${stride}u;
      if(tree[k+1u].w>0.){gap=min(gap,cloudNorm(tree[k].xyz-mid));}
    }
    tree[base+1u].w=max(0.,gap-.000004*(1.+cloudNorm(mid)+gap));
  }`:''}/*cloudgaps:end*/
}
@compute @workgroup_size(64)
fn refitCloud(@builtin(global_invocation_id) gid:vec3u){
  if(gid.x>=level.x){return;}
  let k=2u*(level.x+gid.x);
  let a=tree[2u*k];let b=tree[2u*k+2u];
  tree[k]=vec4f(min(a.xyz,b.xyz),max(a.w,b.w));
  tree[k+1u]=max(tree[2u*k+1u],tree[2u*k+3u]);/*cloudgaps:start*/${gaps?`
  if(tree[k].w>=0.){
    let mid=.5*(tree[k].xyz+tree[k+1u].xyz);
    tree[k+1u].w=min(cloudBound(mid,a,tree[2u*k+1u]),cloudBound(mid,b,tree[2u*k+3u]));
  }`:''}/*cloudgaps:end*/
}`;
}

export function cloudBuilder(dev,shape,tree,common,allocate){
  const programs=gpuPrograms(dev);
  const code=common+buildShader(shape);
  const module=programs.createShaderModule({code});
  const pipeline=entryPoint=>programs.createComputePipeline({layout:'auto',compute:{module,entryPoint}});
  const build=pipeline('buildCloud');
  const reduce=shape.leaf>1&&pipeline('refitCloud');
  const levels=[];
  for(let w=shape.leaf>>1;w;w>>=1){
    const param=allocate(16,GPUBufferUsage.UNIFORM);
    dev.queue.writeBuffer(param,0,new Uint32Array([w,0,0,0]));
    const group=dev.createBindGroup({layout:reduce.getBindGroupLayout(0),entries:[
      {binding:4,resource:{buffer:tree}},{binding:5,resource:{buffer:param}}
    ]});
    levels.push({group,width:Math.ceil(w/64)});
  }
  // A WL kernel can swap buffers each step. Retain only two recent sets
  // to avoid holding arbitrary caller-owned GPU resources indefinitely.
  const recent=[];
  return (encoder,resources)=>{
    const views=[...resources];
    if(!shape.faces)views[3]=null;
    if(!shape.segments)views[9]=null;
    views[4]=tree;
    let cached=recent.find(r=>views.every((v,i)=>r.views[i]===v));
    if(!cached){
      const entries=views.flatMap((buffer,binding)=>buffer?[{binding,resource:{buffer}}]:[]);
      const group=dev.createBindGroup({layout:build.getBindGroupLayout(0),entries});
      cached={group,views};
      if(recent.length===2)recent.shift();
      recent.push(cached);
    }
    const pass=encoder.beginComputePass();
    pass.setPipeline(build);pass.setBindGroup(0,cached.group);
    pass.dispatchWorkgroups(Math.ceil(shape.leaf/64));
    if(reduce)pass.setPipeline(reduce);
    for(const r of levels){pass.setBindGroup(0,r.group);pass.dispatchWorkgroups(r.width);}
    pass.end();
  };
}
