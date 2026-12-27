// Optional HDR pipeline, inserted before the stock bloom, atmospheric
// volumes, display surfaces and output transfer function.
export async function createCinema({dev,meta,mod,B,pipes,needed,g0,gMain,vbl,rays,smp,black,tex,dirty}){
  const cfg={gi:0,reflection:0,contact:0,scatter:0,shutter:0,focus:5,aperture:0,flare:0,taa:0,
    exposure:0,contrast:1,saturation:1,oit:false,...meta.cinema};
  const limits={gi:[0,1],reflection:[0,1],contact:[0,1],scatter:[0,1],shutter:[0,2],focus:[.001,62000],
    aperture:[0,48],flare:[0,2],taa:[0,.98],exposure:[-12,12],contrast:[.25,4],saturation:[0,3]};
  const G=GPUBufferUsage, X=GPUTextureUsage, hdr='rgba16float';
  const storage=size=>dev.createBuffer({size,usage:G.STORAGE|G.COPY_DST});
  const uniform=size=>dev.createBuffer({size,usage:G.UNIFORM|G.COPY_DST});
  const binding=buffer=>({buffer});
  const prior=uniform(64), priorObjects=storage(B.insts.size), params=uniform(96);
  const motionLayout=dev.createBindGroupLayout({entries:[
    {binding:5,visibility:GPUShaderStage.VERTEX,buffer:{}},
    {binding:6,visibility:GPUShaderStage.VERTEX,buffer:{type:'read-only-storage'}}
  ]});
  const poses=dev.createBindGroup({layout:motionLayout,entries:[
    {binding:5,resource:binding(prior)},{binding:6,resource:binding(priorObjects)}
  ]});
  const sceneLayout=dev.createPipelineLayout({bindGroupLayouts:[g0,gMain]});
  const auxLayout=dev.createPipelineLayout({bindGroupLayouts:[g0,gMain,motionLayout]});
  const sum={srcFactor:'one',dstFactor:'one',operation:'add'};
  const add={color:sum,alpha:sum};
  let hasOIT=!!(cfg.oit&&meta.cloud),hasSolid=false;
  const ready=Array.from(needed,async i=>{
    const m=meta.materials[i];
    if(m.display||m.medium||!m.entry.fs||(m.blend&&!cfg.oit))return;
    const oit=!!m.blend;
    if(oit)hasOIT=true;else hasSolid=true;
    const targets=oit?[{format:hdr,blend:add},{format:'r16float',blend:add}]:
      [{format:hdr},{format:hdr},{format:'rgba8unorm'}];
    pipes[i].cinema=await dev.createRenderPipelineAsync({
      layout:oit?sceneLayout:auxLayout,
      vertex:{module:mod,entryPoint:oit?m.entry.vs:'motion_vs_'+i,buffers:vbl},
      fragment:{module:mod,entryPoint:(oit?'translucent_':'motion_fs_')+i,targets},
      primitive:{cullMode:m.twoSided?'none':'back'},multisample:{count:4},
      depthStencil:{format:'depth32float',depthWriteEnabled:false,depthCompare:oit?'greater':'greater-equal'}
    });
  });
  const post=dev.createShaderModule({code:'const packedRays='+rays+';\n'+cinemaShader()});
  const e=(await post.getCompilationInfo()).messages.filter(w=>w.type==='error');
  if(e.length)throw Error('cinema WGSL: '+e.map(w=>w.lineNum+' '+w.message).join('\n'));
  const schedule=['sources','bounce','transport','temporal','lens'];
  // Identical layouts for all full-screen passes. Distinct read and write
  // views, including the two history images. No read-after-write aliases.
  const frag=GPUShaderStage.FRAGMENT;
  const layout=dev.createBindGroupLayout({entries:[
    {buffer:{}},{buffer:{}},{sampler:{}},...Array.from({length:8},()=>({texture:{}})),
    {buffer:{type:'read-only-storage'}},{buffer:{type:'read-only-storage'}},{buffer:{}},{buffer:{}},{buffer:{type:'read-only-storage'}}
  ].map((r,binding)=>({...r,binding,visibility:frag}))});
  const pipelineLayout=dev.createPipelineLayout({bindGroupLayouts:[layout]});
  const effects={};
  for(const name of schedule)ready.push(dev.createRenderPipelineAsync({
    layout:pipelineLayout,vertex:{module:post,entryPoint:'full'},fragment:{module:post,entryPoint:name,targets:[{format:hdr}]}
  }).then(p=>{effects[name]=p;}));
  await Promise.all(ready);
  const stats={history:0,frames:0,extraLights:0,droppedEntries:0,peakTile:0,bytes:0,passes:0,oit:hasOIT};
  const maxLights=4096,tileSize=32,perTile=48,planes=8;
  const lamps=storage(maxLights*32);
  let lightData=new Float32Array(),next=0,lastTime=-Infinity,jitter=[0,0],screen;
  const reset=()=>{stats.history=0;next=0;lastTime=-Infinity;jitter=[0,0];dirty();};
  function set(patch){
    for(const [k,v] of Object.entries(patch)){
      if(!Object.hasOwn(limits,k)||!Number.isFinite(v)||v<limits[k][0]||v>limits[k][1])throw RangeError('cinema.'+k);
    }
    Object.assign(cfg,patch);dirty();
  }
  function lights(values){
    if(!Array.isArray(values)||values.length>maxLights)throw RangeError('expected <=4096 cinema lights');
    const data=new Float32Array(values.length*8);
    for(let i=0;i<values.length;i++){
      const {position:p,color:c,radius:r}=values[i],n=i*8;
      if(p?.length!==3||c?.length!==3||!(r>0)||!Number.isFinite(r)||!p.every(Number.isFinite)
        ||!c.every(x=>Number.isFinite(x)&&x>=0))throw RangeError('cinema light '+i);
      data.set(p,n);data[n+3]=r;data.set(c,n+4);
      data[n+7]=Math.max(...c);
    }
    if(!data.every(Number.isFinite))throw RangeError('cinema light outside f32 range');
    stats.extraLights=values.length;
    if(values.length)dev.queue.writeBuffer(lamps,0,data);
    lightData=data;dirty();
  }
  // A sphere intersects a tile only if its projected support on both
  // screen axes overlaps. Use the four corners of each enclosing interval
  // for a conservative perspective bound. A light crossing near is global.
  function binLights(F){
    const {w,h,nx,ny,indices,tiles}=screen, data=lightData;
    stats.droppedEntries=0;stats.peakTile=0;
    if(!data.length)return;
    indices.fill(0);
    const scaleX=Math.hypot(F[0],F[1],F[2]),scaleY=Math.hypot(F[4],F[5],F[6]);
    const candidates=[];let near=Infinity,far=0;
    for(let k=0;k<data.length;k+=8){
      const dot=j=>F[j]*data[k]+F[j+1]*data[k+1]+F[j+2]*data[k+2]+F[j+3];
      const z=dot(12),r=data[k+3];
      if(z+r<F[31])continue;
      let x0=0,y0=0,x1=nx-1,y1=ny-1;
      if(z-r>F[31]){
        const span=(v,R,pixels)=>{
          const lo=(v-R)/(v-R<0?z-r:z+r),hi=(v+R)/(v+R<0?z+r:z-r);
          return [Math.floor((lo+1)*pixels/(tileSize*2)),Math.floor((hi+1)*pixels/(tileSize*2))];
        };
        [x0,x1]=span(dot(0),r*scaleX,w);[y0,y1]=span(-dot(4),r*scaleY,h);
        x0=Math.max(0,x0);y0=Math.max(0,y0);
        x1=Math.min(x1,nx-1);y1=Math.min(y1,ny-1);
        if(x0>x1||y0>y1)continue;
      }
      near=Math.min(near,z-r);far=Math.max(far,z+r);
      const coverage=r*scaleY*h/(tileSize*Math.max(.001,z));
      candidates.push({id:k/8,x0,x1,y0,y1,z,r,importance:data[k+7]*Math.min(1,coverage*coverage)});
    }
    const tie=id=>Math.imul(id,2654435769)>>>0;
    candidates.sort((a,b)=>b.importance-a.importance||tie(a.id)-tie(b.id));
    near=Number.isFinite(near)?Math.max(near,F[31]):0;
    const dz=planes/Math.max(.001,far-near);
    screen.start=near;screen.dz=dz;
    let full=0;
    for(const {id,x0,x1,y0,y1,z,r} of candidates){
      const firstZ=Math.max(0,Math.floor((z-r-near)*dz));
      const lastZ=Math.min(planes-1,Math.floor((z+r-near)*dz));
      if(full===nx*ny*planes){stats.droppedEntries+=(x1-x0+1)*(y1-y0+1)*(lastZ-firstZ+1);continue;}
      for(let j=firstZ;j<=lastZ;j++)for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
        const base=((j*ny+y)*nx+x)*(perTile+1);
        if(indices[base]===perTile){stats.droppedEntries++;continue;}
        indices[base+(++indices[base])]=id;
        if(indices[base]===perTile)full++;
        stats.peakTile=Math.max(stats.peakTile,indices[base]);
      }
    }
    dev.queue.writeBuffer(tiles,0,indices);
  }
  // Flatten a binary tree in depth-first order. Interior nodes store a skip
  // index so rays have a fixed register footprint even for deep hierarchies.
  const capacity=meta.cinema.rayTriangles??8192;
  const geometryBuffer=storage(Math.max(1,2*capacity)*64);
  let objects=[];
  function geometry(list){
    if(!Array.isArray(list))throw TypeError('Expected an array of ray meshes');
    const tris=[];
    for(const {positions,indices,radiance,offset=[0,0,0]} of list){
      if(!positions?.length||positions.length%3||!indices?.length||indices.length%3||
        radiance?.length!==3||offset?.length!==3||!radiance.every(x=>Number.isFinite(x)&&x>=0&&x<=62000)||
        !offset.every(Number.isFinite)||tris.length+indices.length/3>capacity)throw RangeError('Invalid ray geometry or capacity exceeded');
      const at=i=>{
        if(!Number.isInteger(i)||i<0||i*3>=positions.length)throw RangeError('Invalid triangle index');
        const p=offset.map((x,j)=>positions[i*3+j]+x);
        if(!p.every(x=>Number.isFinite(x)&&Math.abs(x)<1e15))throw RangeError('Invalid vertex');
        return p;
      };
      for(let j=0;j<indices.length;j+=3){
        const a=at(indices[j]),b=at(indices[j+1]),c=at(indices[j+2]);
        const lo=a.map((v,i)=>Math.min(v,b[i],c[i])),hi=a.map((v,i)=>Math.max(v,b[i],c[i]));
        tris.push({a,b,c,lo,hi,radiance});
      }
    }
    const rows=new Float32Array(Math.max(1,2*tris.length)*16);
    let used=1;
    function flatten(set){
      const pos=16*used++;
      if(set.length===1){
        const {a,b,c,radiance}=set[0];
        rows.set([...a,0,...b.map((x,i)=>x-a[i]),0,...c.map((x,i)=>x-a[i]),0,...radiance,1],pos);
        return;
      }
      const lo=[Infinity,Infinity,Infinity],hi=lo.map(x=>-x);
      for(const tri of set)for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],tri.lo[k]);hi[k]=Math.max(hi[k],tri.hi[k]);}
      const axis=[0,1,2].sort((a,b)=>(hi[b]-lo[b])-(hi[a]-lo[a]))[0];
      const mid=set.length>>1;
      set.sort((a,b)=>a.lo[axis]+a.hi[axis]-b.lo[axis]-b.hi[axis]);
      flatten(set.slice(0,mid));flatten(set.slice(mid));
      rows.set([...lo,used,...hi,0],pos);
    }
    if(tris.length)flatten(tris);
    rows[0]=used;
    objects=structuredClone(list);stats.rayTriangles=tris.length;
    dev.queue.writeBuffer(geometryBuffer,0,rows);dirty();
  }

  function resize(w,h,all,depth,hdrView,z){
    reset();
    const nx=Math.ceil(w/tileSize),ny=Math.ceil(h/tileSize);
    const indices=new Uint32Array(nx*ny*planes*(perTile+1)),tiles=storage(indices.byteLength);
    all.push(tiles);
    stats.bytes=tiles.size+prior.size+priorObjects.size+params.size+lamps.size+geometryBuffer.size;
    stats.targetBytes=0;
    function make(format=hdr,ms=1){
      const t=tex(w,h,format,ms===4?{ms,usage:X.TRANSIENT_ATTACHMENT??0}:{});
      all.push(t);
      stats.targetBytes+=w*h*(format===hdr?8:format==='r16float'?2:4)*ms;
      return t.createView();
    }
    function aux(formats){
      const resolved=formats.map(f=>make(f));
      const colorAttachments=formats.map((f,i)=>({view:make(f,4),resolveTarget:resolved[i],
        loadOp:'clear',clearValue:[0,0,0,0],storeOp:'discard'}));
      return {resolved,pass:{colorAttachments,depthStencilAttachment:{view:depth.createView(),depthReadOnly:true}}};
    }
    const geometry=hasSolid&&aux([hdr,hdr,'rgba8unorm']);
    const transparent=hasOIT&&aux([hdr,'r16float']);
    const [velocity,normal,base]=geometry?geometry.resolved:[black,black,black];
    const [acc,tau]=transparent?transparent.resolved:[black,black];
    const scene=make(),diffuse=make(),outgoing=make(),hist=[make(),make()];
    const stage=(name,src,extra,dst)=>{
      const resources=[binding(B.frame),binding(params),smp,z,src,extra,velocity,normal,base,acc,tau,binding(lamps),binding(tiles),binding(B.lights),binding(prior),binding(geometryBuffer)];
      const group=dev.createBindGroup({layout,entries:resources.map((resource,binding)=>({resource,binding}))});
      return [{colorAttachments:[{view:dst,loadOp:'clear',storeOp:'store',clearValue:[0,0,0,0]}]},effects[name],group];
    };
    // Ping-pong: scene -> diffuse -> outgoing; re-use diffuse after the
    // second bounce and scene after temporal, once their inputs are dead.
    const source=stage('sources',hdrView,black,scene);
    const first=stage('bounce',scene,scene,diffuse);
    const second=stage('bounce',diffuse,scene,outgoing);
    const integrate=stage('transport',outgoing,black,diffuse);
    const direct=stage('transport',scene,black,diffuse);
    const history=hist.map((dst,i)=>[stage('temporal',diffuse,hist[i^1],dst),stage('lens',dst,black,scene)]);
    screen={w,h,nx,ny,indices,tiles,source,first,second,integrate,direct,history,geometry,transparent};
    return scene;
  }
  const samples=[[.5,1/3],[.25,2/3],[.75,1/9],[.125,4/9],[.625,7/9],[.375,2/9],[.875,5/9],[.0625,8/9]];
  function prepare(input,time){
    if(time<lastTime||time-lastTime>.25)reset();
    lastTime=time;
    const a=samples[stats.history%8],{w,h}=screen;
    const j=cfg.taa?[a[0]-.5,a[1]-.5]:[0,0];
    const F=input.slice(),dx=j[0]*2/w,dy=-j[1]*2/h;
    for(let i=0;i<4;i++){
      F[i]+=dx*F[12+i];F[4+i]+=dy*F[12+i];
      if(i<3)F[28+i]-=dx*F[20+i]+dy*F[24+i];
    }
    dev.queue.writeBuffer(B.frame,0,F);
    binLights(F);
    dev.queue.writeBuffer(params,0,new Float32Array([
      cfg.gi,cfg.reflection,cfg.contact,cfg.scatter,
      cfg.shutter,cfg.focus,cfg.aperture,cfg.flare,
      cfg.taa,cfg.exposure,cfg.contrast,cfg.saturation,
      +!!stats.history,screen.nx,+!!stats.extraLights,+hasOIT,
      j[0]-jitter[0],j[1]-jitter[1],w,h,
      screen.start??0,screen.dz??0,screen.ny,planes
    ]));
    jitter=j;
  }
  function encode(e,begin,run,bind){
    const {geometry,transparent,source,first,second,integrate,direct,history}=screen;
    if(geometry)bind(begin(geometry.pass),poses);
    if(transparent)bind(begin(transparent.pass),null);
    run(source);
    if(cfg.gi>0){run(first);run(second);run(integrate);}else run(direct);
    for(const pass of history[next])run(pass);
    next^=1;
    e.copyBufferToBuffer(B.frame,0,prior,0,64);
    e.copyBufferToBuffer(B.insts,0,priorObjects,0,B.insts.size);
    stats.history++;stats.frames++;
    stats.passes=4+2*(cfg.gi>0)+!!geometry+!!transparent;
  }
  function save(){
    const patch=Object.fromEntries(Object.keys(limits).map(k=>[k,cfg[k]]));
    const list=Array.from({length:lightData.length/8},(_,i)=>({
      position:Array.from(lightData.subarray(8*i,8*i+3)),color:Array.from(lightData.subarray(8*i+4,8*i+7)),radius:lightData[8*i+3]}));
    return {patch,list,objects:structuredClone(objects)};
  }
  function load(data){set(data.patch);lights(data.list);geometry(data.objects??[]);reset();}
  return {api:{stats,set,lights,geometry,reset,save,load},resize,prepare,encode,hasOIT};
}

// HDR texture A is current radiance. Texture B is either direct light or
// previous radiance with eye-space depth in alpha. All taps use the target
// resolution, independent of the host device pixel ratio.
function cinemaShader(){return `
@group(0) @binding(0) var<uniform> F:array<vec4f,28>;
struct Controls { light:vec4f, lens:vec4f, tone:vec4f, flags:vec4f, jitterSize:vec4f, cluster:vec4f }
@group(0) @binding(1) var<uniform> Q:Controls;
@group(0) @binding(2) var smp:sampler;
@group(0) @binding(3) var zTex:texture_2d<f32>;
@group(0) @binding(4) var image:texture_2d<f32>;
@group(0) @binding(5) var other:texture_2d<f32>;
@group(0) @binding(6) var velocity:texture_2d<f32>;
@group(0) @binding(7) var normals:texture_2d<f32>;
@group(0) @binding(8) var base:texture_2d<f32>;
@group(0) @binding(9) var sums:texture_2d<f32>;
@group(0) @binding(10) var depthSum:texture_2d<f32>;
struct Light { p:vec4f,c:vec4f }
@group(0) @binding(11) var<storage,read> extra:array<Light>;
@group(0) @binding(12) var<storage,read> tileList:array<u32>;
@group(0) @binding(13) var<uniform> local:array<Light,32>;
@group(0) @binding(14) var<uniform> prior:array<vec4f,4>;

@vertex fn full(@builtin(vertex_index) id:u32)->@builtin(position) vec4f {
  return vec4f(vec2f(f32((id<<1u)&2u),f32(id&2u))*2.0-1.0,0.0,1.0);
}
fn extent()->vec2f{return Q.jitterSize.zw;}
fn pixel(uv:vec2f)->vec2i{return vec2i(clamp(uv*extent(),vec2f(0.0),extent()-1.0));}
fn inside(uv:vec2f)->bool{return all(uv>vec2f(0.0))&&all(uv<vec2f(1.0));}
fn unit(v:vec3f)->vec3f{return v*inverseSqrt(max(dot(v,v),1e-12));}
fn energy(c:vec3f)->f32{return dot(c,vec3f(0.2126,0.7152,0.0722));}
fn radiance(uv:vec2f)->vec3f{return textureSampleLevel(image,smp,uv,0.0).rgb;}
fn depth(p:vec2i)->f32{
  let v=textureLoad(zTex,p,0);return select(v.x+v.y,v.x,packedRays);
}
fn ray(uv:vec2f)->vec3f {
  let ndc=uv*vec2f(2.0,-2.0)+vec2f(-1.0,1.0);
  return F[7].xyz+F[5].xyz*ndc.x+F[6].xyz*ndc.y;
}
fn screen(q:vec3f)->vec3f {
  let x=vec4f(q,1.0);
  let d=dot(x,F[3]);
  return vec3f(vec2f(dot(x,F[0]),dot(x,F[1]))/max(d,0.0001)*vec2f(0.5,-0.5)+0.5,d);
}
struct RayMeshNode { a:vec4f, b:vec4f, c:vec4f, color:vec4f }
@group(0) @binding(15) var<storage,read> rayScene:array<RayMeshNode>;
fn rayHit(p:vec3f,d:vec3f,limit:f32,anyHit:bool)->vec4f{
  let end=u32(rayScene[0].a.x);
  var k=1u;
  var result=vec4f(0.0);
  var best=limit;
  let inv=1.0/select(vec3f(1e-10),d,abs(d)>vec3f(1e-10));
  while(k<end){
    let node=rayScene[k];
    k++;
    if(node.color.w==0.0){
      let a=(node.a.xyz-p)*inv;let b=(node.b.xyz-p)*inv;
      let near=min(a,b);let far=max(a,b);
      if(max(0.0,max(near.x,max(near.y,near.z)))>min(best,min(far.x,min(far.y,far.z)))){k=u32(node.a.w);}
      continue;
    }
    let h=cross(d,node.c.xyz);
    let det=dot(node.b.xyz,h);
    if(abs(det)<1e-10){continue;}
    let v=p-node.a.xyz;
    let s=dot(v,h)/det;
    if(s<0.0||s>1.0){continue;}
    let w=cross(v,node.b.xyz);
    let t=dot(d,w)/det;
    if(t<0.0||s+t>1.0){continue;}
    let dist=dot(node.c.xyz,w)/det;
    if(dist>0.0001&&dist<best){
      best=dist;result=node.color;
      if(anyHit){return result;}
    }
  }
  return result;
}

fn contact(p:vec3f,toLight:vec3f,z:f32)->f32 {
  if(Q.light.z==0.0){return 0.0;}
  if(rayHit(p,unit(toLight),length(toLight),true).w>0.0){return Q.light.z;}
  let reach=min(1.0,z*0.6/max(length(toLight),0.0001));
  // Concentrate samples near the receiver. Reject thin self intersection
  // as well as geometry far in front of the marched point.
  for(var i=1;i<=10;i++){
    let t=f32(i)/11.0;
    let a=screen(p+toLight*(t*t*reach));
    if(a.z<F[7].w||!inside(a.xy)){break;}
    let delta=a.z-depth(pixel(a.xy));
    if(delta>max(.0015,z*.002)&&delta<max(.015,z*.08)){
      return Q.light.z*(1.0-.45*t);
    }
  }
  return 0.0;
}
fn incident(l:Light,world:vec3f,n:vec3f,z:f32,albedo:vec3f,subtract:bool)->vec3f {
  let delta=l.p.xyz-world;
  let d2=dot(delta,delta);let radius2=l.p.w*l.p.w;
  if(d2>=radius2||dot(n,delta)<=0.0){return vec3f(0.0);}
  let falloff=1.0-d2*d2/(radius2*radius2);
  let incoming=l.c.rgb*(max(0.0,dot(n,unit(delta)))*falloff*falloff/(.35+d2));
  let shadow=contact(world+n*(z*.001),delta,z);
  return incoming*albedo*select(1.0-shadow,-shadow,subtract);
}
@fragment fn sources(@builtin(position) q:vec4f)->@location(0) vec4f {
  let p=vec2i(q.xy);let uv=q.xy/extent();
  var c=textureLoad(image,p,0).rgb;
  let nr=textureLoad(normals,p,0);let z=depth(p);
  if(z<61000.0&&dot(nr.xyz,nr.xyz)>.5){
    let n=unit(nr.xyz);
    let world=F[4].xyz+ray(uv)*z;
    let mat=textureLoad(base,p,0);
    let albedo=mat.rgb*(1.0-mat.w);
    // Existing local lights have already been shaded. Only subtract
    // the occluded diffuse estimate; retain emission and indirect light.
    if(Q.light.z>0.0){
      var loss=vec3f(0.0);
      for(var i=0u;i<min(32u,u32(F[9].w));i++){
        loss-=incident(local[i],world,n,z,albedo,true);
      }
      c-=min(c*.9,loss);
    }
    if(Q.flags.z>0.0){
      let tile=vec2u(q.xy)/32u;
      let level=u32(clamp((z-Q.cluster.x)*Q.cluster.y,0.0,Q.cluster.w-1.0));
      let first=((level*u32(Q.cluster.z)+tile.y)*u32(Q.flags.y)+tile.x)*49u;
      let count=tileList[first];
      for(var i=1u;i<=count;i++){
        c+=incident(extra[tileList[first+i]],world,n,z,albedo,false);
      }
    }
  }
  if(Q.flags.w>0.0){
    let total=textureLoad(sums,p,0);
    let retain=exp(-textureLoad(depthSum,p,0).x);
    c=mix(total.rgb/max(total.a,1e-7),c,retain);
  }
  return vec4f(clamp(c,vec3f(0.0),vec3f(62000.0)),1.0);
}

// Two iterations of L = direct + R(L). Occlusion and the two geometric
// cosines bound the contribution of nearby visible surfaces. Weight
// normalisation prevents energy growth with increasing sample count.
@fragment fn bounce(@builtin(position) q:vec4f)->@location(0) vec4f {
  let p=vec2i(q.xy);let uv=q.xy/extent();let z=depth(p);
  let direct=textureLoad(other,p,0).rgb;
  let normal=textureLoad(normals,p,0).xyz;
  if(z>61000.0||dot(normal,normal)<.5){return vec4f(direct,1.0);}
  let n=unit(normal);let origin=z*ray(uv);let mat=textureLoad(base,p,0);
  var sum=vec3f(0.0);var total=0.0;
  var tap=vec2f(1.0,0.0);
  for(var i=0;i<16;i++){
    let fraction=(f32(i)+.5)/16.0;
    let cell=vec2i(q.xy+tap*(2.0+extent().y*.16*fraction*fraction));
    tap=mat2x2f(-.73737,.67549,-.67549,-.73737)*tap;
    if(any(cell<vec2i(0))||any(cell>=vec2i(extent()))){continue;}
    let point=(vec2f(cell)+.5)/extent();
    let delta=depth(cell)*ray(point)-origin;
    let d=unit(delta);let cosine=dot(n,d);
    let facing=textureLoad(normals,cell,0).xyz;
    let facingCos=select(max(0.0,-dot(facing,d)),1.0,dot(facing,facing)<.1);
    let radial=1.0/(1.0+45.0*dot(delta,delta)/(z*z));
    let weight=max(0.0,cosine)*facingCos*radial;
    if(weight<.001){continue;}
    let center=screen(F[4].xyz+origin+delta*.5);
    if(depth(pixel(center.xy))+.04*z<center.z){continue;}
    sum+=textureLoad(image,cell,0).rgb*weight;total+=weight;
  }
  let result=direct+sum*(Q.light.x/max(2.0,total))*mat.rgb*(1.0-mat.w);
  return vec4f(min(result,vec3f(62000.0)),1.0);
}

// World-space reflection ray against the frontmost visible depth.
// Refine the first crossing and reduce confidence at the viewport edge.
fn trace(origin:vec3f,dir:vec3f,z:f32,rough:f32)->vec4f {
  var start=0.0;
  for(var i=1;i<=26;i++){
    let t=f32(i)/26.0;
    let step=z*(.002+1.4*t*t);
    let v=screen(origin+dir*step);
    if(v.z<F[7].w||!inside(v.xy)){break;}
    let gap=v.z-depth(pixel(v.xy));
    if(gap>.0005*z&&gap<.012*z+(step-start)*1.6){
      var hi=step;var lo=start;
      for(var k=0;k<5;k++){
        let mid=(lo+hi)*.5;let a=screen(origin+dir*mid);
        if(a.z>depth(pixel(a.xy))){hi=mid;}else{lo=mid;}
      }
      let hit=screen(origin+dir*hi);
      let edge=min(hit.xy,1.0-hit.xy);
      let residual=abs(hit.z-depth(pixel(hit.xy)))/z;
      let confidence=smoothstep(.0,.075,min(edge.x,edge.y))*(1.0-t*t)*(1.0-smoothstep(.008,.025,residual));
      let radius=rough*rough*hi/max(z,.001)*.04;
      let shift=vec2f(radius,0.0);
      let c=(radiance(hit.xy)*2.0+radiance(hit.xy+shift)+radiance(hit.xy-shift)+radiance(hit.xy+shift.yx)+radiance(hit.xy-shift.yx))/6.0;
      return vec4f(c,confidence);
    }
    start=step;
  }
  return vec4f(0.0);
}
@fragment fn transport(@builtin(position) q:vec4f)->@location(0) vec4f {
  let p=vec2i(q.xy);let uv=q.xy/extent();let z=depth(p);
  let dir=ray(uv);let view=unit(dir);
  var c=textureLoad(image,p,0).rgb;
  let nr=textureLoad(normals,p,0);let rough=saturate(nr.w);
  if(Q.light.y>0.0&&z<61000.0&&rough<.85&&dot(nr.xyz,nr.xyz)>.5){
    let n=unit(nr.xyz);let r=reflect(view,n);
    let startRay=F[4].xyz+z*(dir+.002*n);
    var hit=trace(startRay,r,z,rough);
    if(hit.w<1.0){
      let alt=rayHit(startRay,r,1e12,false);
      if(alt.w>0.0){hit=vec4f(mix(alt.rgb,hit.rgb,hit.w),1.0);}
    }
    let mat=textureLoad(base,p,0);
    let f0=mix(vec3f(.04),mat.rgb,mat.a);
    let fr=mix(f0,vec3f(1.0),pow(1.0-saturate(-dot(n,view)),5.0));
    let weight=Q.light.y*hit.w*(1.0-smoothstep(.15,.85,rough))*fr;
    c=mix(c,hit.rgb,weight);
  }
  if(Q.light.w>0.0){
    // Stratified extinction in exponential height density, terminated at
    // the visible surface. Blue-biased molecular and grey aerosol lobes.
    let distance_=min(z*length(dir),80000.0);
    let mu=dot(view,F[8].xyz);
    let rayleigh=vec3f(.26,.55,1.0);
    let mie=vec3f(.15);let sigma=rayleigh+mie;
    let phase=rayleigh*(.75*(1.0+mu*mu))+mie*(.3916*inverseSqrt(pow(max(.03,1.6084-1.56*mu),3.0)));
    let H=min(8000.0,8.0/max(Q.light.w,1e-6));
    let dy=view.y*distance_/H;
    let air=exp(clamp(-F[4].y/H,-4.0,4.0));
    let path=air*distance_*select((1.0-exp(clamp(-dy,-8.0,8.0)))/select(dy,1.0,abs(dy)<.001),1.0,abs(dy)<.001);
    let trans=exp(-sigma*Q.light.w*path);
    let sun=F[9].rgb*smoothstep(-.16,.18,F[8].y);
    c=c*trans+(1.0-trans)*(phase/sigma*sun+F[8].w*.22);
  }
  return vec4f(min(c,vec3f(62000.0)),z);
}

// Velocity uses the previous pose of this instance in the previous
// camera. Sky, uncovered pixels and media fall back to camera reprojection.
fn correspondence(p:vec2i,uv:vec2f,z:f32)->vec3f{
  let v=textureLoad(velocity,p,0);
  if(v.w>.98){return vec3f(uv+v.xy,v.z);}
  let q=vec4f(F[4].xyz+z*ray(uv),1.0);let d=dot(q,prior[3]);
  return vec3f(vec2f(dot(q,prior[0]),dot(q,prior[1]))/max(d,.0001)*vec2f(.5,-.5)+.5,select(d,62000.0,z>61000.0));
}
@fragment fn temporal(@builtin(position) q:vec4f)->@location(0) vec4f{
  let p=vec2i(q.xy);let uv=q.xy/extent();
  let center=textureLoad(image,p,0);
  if(Q.flags.x==0.0||Q.tone.x==0.0){return center;}
  let prev=correspondence(p,uv,center.a);
  if(prev.z<=0.0||!inside(prev.xy)){return center;}
  let old=textureSampleLevel(other,smp,prev.xy,0.0);
  if(abs(old.a-prev.z)>max(.004,prev.z*.022)){return center;}
  var lo=center.rgb;var hi=lo;
  for(var j=-1;j<=1;j++){for(var i=-1;i<=1;i++){
    let neighbor=textureLoad(image,clamp(p+vec2i(i,j),vec2i(0),vec2i(extent())-1),0);
    if(abs(neighbor.w-center.w)>.04*center.w){continue;}
    lo=min(lo,neighbor.rgb);hi=max(hi,neighbor.rgb);
  }}
  let delta=length((uv-prev.xy)*extent()-Q.jitterSize.xy);
  let clip=clamp(old.rgb,lo,hi);
  let change=abs(energy(clip-center.rgb))/(.05+energy(center.rgb+clip));
  let w=Q.tone.x*(1.0-.75*change)/(1.0+.035*delta);
  return vec4f(mix(center.rgb,clip,w),center.w);
}
fn circle(z:f32)->f32{return clamp(Q.lens.z*(1.0-Q.lens.y/max(z,1e-4)),-48.0,48.0);}
fn highlight(uv:vec2f)->vec3f{
  let c=radiance(uv);
  return c*max(0.0,1.0-1.0/max(energy(c),.0001));
}
@fragment fn lens(@builtin(position) q:vec4f)->@location(0) vec4f{
  let p=vec2i(q.xy);let uv=q.xy/extent();let center=textureLoad(image,p,0);
  var c=center.rgb;
  let z=center.a;
  var trail=vec2f(0.0);
  if(Q.lens.x>0.0&&Q.flags.x!=0.0){
    let previous=correspondence(p,uv,z);
    if(previous.z>0.0){
      let velocityPx=((previous.xy-uv)*extent()+Q.jitterSize.xy)*Q.lens.x;
      trail=velocityPx*min(1.0,56.0/max(length(velocityPx),.001));
    }
  }
  // Extend a fast foreground silhouette into the neighbouring background
  // only when its swept path reaches this pixel. Reject more distant paths.
  var carried=false;
  if(Q.lens.x>0.0&&Q.flags.x!=0.0){
    var closest=z;
    for(var k=0;k<8;k++){
      let dir=array<vec2f,8>(vec2f(1,0),vec2f(-1,0),vec2f(0,1),vec2f(0,-1),
        vec2f(.707,.707),vec2f(-.707,.707),vec2f(.707,-.707),vec2f(-.707,-.707))[k];
      for(var j=0;j<2;j++){
        let offset=dir*select(4.0,15.0,j==1);
        let u=uv+offset/extent();
        if(!inside(u)){continue;}
        let cell=pixel(u);let vz=textureLoad(image,cell,0).a;
        if(vz>=closest*.97){continue;}
        let v=textureLoad(velocity,cell,0);
        if(v.w<.99){continue;}
        let speed=(v.xy*extent()+Q.jitterSize.xy)*Q.lens.x;
        let span=length(speed);
        if(span<.45||abs(dot(speed,dir))<.86*span){continue;}
        let sweep=speed*min(1.0,56.0/span);
        // A probe finds a candidate velocity, not the distance to the edge.
        // When it lies beyond the shutter interval, verify the actual end
        // of the swept segment against the candidate's depth instead.
        if(length(offset)>.5*length(sweep)){
          let end=uv+.5*sign(dot(speed,dir))*sweep/extent();
          if(!inside(end)||abs(textureLoad(image,pixel(end),0).a-vz)>.03*vz){continue;}
        }
        closest=vz;trail=sweep;carried=true;
      }
    }
  }
  let coc=circle(z);
  if(abs(coc)>.4||length(trail)>.45){
    var sum=c;var weight=1.0;
    var tap=vec2f(1.0,0.0);
    // Uniform area samples over the aperture plus a permuted exposure
    // time. Read before tone mapping to preserve out-of-focus highlights.
    for(var k=0;k<24;k++){
      let t=(f32((k*7)%24)+.5)/24.0-.5;
      let radius=abs(coc)*sqrt((f32(k)+.5)/24.0);
      let angle=(atan2(tap.y,tap.x)+3.14159265)*6.0/6.2831853;
      let blade=.8660254/cos((fract(angle)-.5)*1.04719755);
      let v=uv+(tap*radius*blade+t*trail)/extent();
      var sample_=textureSampleLevel(image,smp,v,0.0);
      // A bilinear tap straddling two depth planes invents a third focal
      // distance and carries the sharp foreground's colour into a blurred
      // background. Use the actual surface sample at such discontinuities.
      if(abs(coc)>.4&&abs(sample_.w-z)>max(.001,.002*z)){
        let surface=textureLoad(image,pixel(v),0);
        if(abs(surface.w-sample_.w)>max(.001,.002*surface.w)){sample_=surface;}
      }
      let sampleCoc=circle(sample_.w);let spread=abs(sampleCoc);
      let same=abs(sample_.w-z)<max(.001,.025*z);
      var w=select(smoothstep(radius-1.0,radius+1.0,spread),1.0,same);
      // A nearer plane on the far side of focus has a smaller footprint
      // for this aperture ray. Mixed MSAA edge pixels are in that interval
      // too. They must not deposit sharp foreground colour into the far blur.
      // Near-field defocus and covered shutter sweeps still contribute.
      if(coc>.4&&sampleCoc>=-.4&&sample_.w<z*.975){w=0.0;}
      if(sample_.w<z*.96&&spread<.5*radius){w=0.0;}
      if(carried&&sample_.w<z*.97&&textureLoad(velocity,pixel(v),0).w>.97){w=1.0;}
      // Do not blend past the outer edge of the framebuffer.
      if(!inside(v)){w=0.0;}
      sum+=sample_.rgb*w;weight+=w;
      tap=mat2x2f(-.73737,.67549,-.67549,-.73737)*tap;
    }
    c=sum/weight;
  }
  if(Q.lens.w>0.0){
    var glow=vec3f(0.0);
    for(var k=1;k<=8;k++){
      let r=f32(k)/8.0;
      let axis=vec2f(.12*r*r,0.0);
      glow+=(highlight(uv-axis)+highlight(uv+axis))*(1.0-r)*vec3f(.08,.1,.14);
      let reflected=.5+(.5-uv)*(.28+1.15*r);
      if(inside(reflected)){glow+=highlight(reflected)*vec3f(.035,.052,.048);}
    }
    c+=glow*Q.lens.w;
  }
  c*=exp2(Q.tone.y);
  c=mix(vec3f(energy(c)),c,Q.tone.w);
  if(Q.tone.z!=1.0){c=.18*pow(clamp(c/.18,vec3f(0.0),vec3f(4e8)),vec3f(Q.tone.z));}
  return vec4f(clamp(c,vec3f(0.0),vec3f(62000.0)),1.0);
}
`;}
