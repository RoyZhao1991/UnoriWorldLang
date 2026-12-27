// Particle slots stay on the GPU. A handle is (baseId + slot, generation).
// The data word is application owned and survives an emitter recycling a slot.
const cloudRecord = `
struct Item {
  p:vec4f, v:vec4f, tint:vec4f, ids:vec4u, shape:vec4f, tail:vec4f
}
fn scramble(x:u32)->u32 {
  var r=x; r=(r^(r>>16u))*0x7feb352du; r=(r^(r>>15u))*0x846ca68bu;
  return r^(r>>16u);
}
fn random(x:u32)->f32 {return f32(scramble(x)>>8u)*(1.0/16777216.0);}
`;
const cloudDynamics = cloudRecord + `
@group(0) @binding(0) var<uniform> s:array<vec4f,15>;
@group(0) @binding(1) var<storage,read_write> items:array<Item>;
@group(0) @binding(2) var<storage,read> surface:array<vec4f>;
@group(0) @binding(3) var<storage,read_write> heads:array<atomic<u32>>;
@group(0) @binding(4) var<storage,read_write> links:array<u32>;
@group(0) @binding(5) var<storage,read_write> kicks:array<vec4f>;
@group(0) @binding(6) var<storage,read> field:array<vec4f>;
@group(0) @binding(7) var<storage,read> positions:array<vec4f>;
@group(0) @binding(8) var<storage,read_write> history:array<vec4f>;

fn spawn(slot:u32, generation:u32)->Item {
  let id=slot+bitcast<u32>(s[0].y);
  let key=scramble(id^bitcast<u32>(s[0].x)^scramble(generation));
  let r=vec3f(random(key),random(key+1u),random(key+2u));
  var offset=vec3f(0.0);
  switch u32(s[1].w) {
    case 1u: {offset=2.0*r-1.0;}
    case 2u,3u: {
      let phi=r.x*6.283185307;
      let y=select(2.0*r.y-1.0,0.0,s[1].w==3.0);
      let d=sqrt(max(0.0,1.0-y*y)); offset=vec3f(cos(phi)*d,y,sin(phi)*d);
    }
    case 4u: {
      // First vertex's w is the triangle CDF. The sqrt gives uniform area.
      var lo=0u; var hi=arrayLength(&surface)/3u-1u;
      while(lo<hi) {
        let j=(lo+hi)/2u;
        if(surface[3u*j].w<=r.x){lo=j+1u;}else{hi=j;}
      }
      let a=3u*lo;
      offset=mix(surface[a].xyz,mix(surface[a+1u].xyz,surface[a+2u].xyz,r.z),sqrt(r.y));
    }
    default: {}
  }
  let pos=s[1].xyz+offset*s[2].xyz;
  let v=s[3].xyz+s[3].w*(vec3f(random(key+3u),random(key+4u),random(key+5u))*2.0-1.0);
  let age=select(0.0,s[10].y*random(key+6u)*s[4].x-s[10].z*random(key+7u),generation==0u);
  return Item(vec4f(pos,age),vec4f(v,s[4].x),s[5],vec4u(id,generation,id,0u),
      vec4f(s[4].ywz,0.0),vec4f(pos,0.0));
}

@compute @workgroup_size(128)
fn init(@builtin(global_invocation_id) gid:vec3u) {
  if(gid.x<arrayLength(&items)){items[gid.x]=spawn(gid.x,0u);}
}
fn live(a:Item)->bool{return a.p.w>=0.0 && (a.v.w<=0.0 || a.p.w<a.v.w);}
fn gridCell(p:vec3f)->vec3i{return vec3i(floor(p/s[8].z));}
fn cellHash(c:vec3i)->u32{
  let u=bitcast<vec3u>(c);
  return (u.x*73856093u)^(u.y*19349663u)^(u.z*83492791u);
}
// At most 2^20 particles. The 21-bit one-based link leaves 11 bits
// for rejecting unrelated cells before fetching the 96-byte record.
fn bucket(h:u32)->u32{
  return h&(arrayLength(&heads)-1u);
}
// One list node per particle, zero is empty. The scan budget bounds
// runtime even when the entire emitter is in one contact cell.
@compute @workgroup_size(128)
fn insert(@builtin(global_invocation_id) gid:vec3u) {
  let i=gid.x;
  if(i>=arrayLength(&items) || !live(items[i])){return;}
  let h=cellHash(gridCell(items[i].p.xyz));
  links[i]=atomicExchange(&heads[bucket(h)],(h&0xffe00000u)|(i+1u));
}
fn pairKick(a:Item,b:Item,i:u32,j:u32)->vec3f{
  let d=a.p.xyz-b.p.xyz; let d2=dot(d,d);
  if(d2>=s[8].z*s[8].z){return vec3f(0.0);}
  let dist=sqrt(d2);
  let n=select(vec3f(select(-1.0,1.0,i>j),0,0),d/max(dist,1e-10),dist>1e-10);
  let inward=min(0.0,dot(a.v.xyz-b.v.xyz,n));
  return n*(s[8].w*(s[8].z-dist)*s[2].w-0.5*(1.0+s[10].w)*inward);
}
// Gather from the previous step's positions. The barrier between dispatches
// keeps integration out of the collision pass, including across workgroups.
@compute @workgroup_size(128)
fn contacts(@builtin(global_invocation_id) gid:vec3u) {
  let i=gid.x;
  if(i>=arrayLength(&items)){return;}
  let a=items[i]; kicks[i]=vec4f(0.0);
  if(!live(a)){return;}
  let cell=gridCell(a.p.xyz); var impulse=vec3f(0.0);var tested=0u;
  for(var k=0;k<27;k++) {
    let c=cell+vec3i(k%3,(k/3)%3,k/9)-1;
    let h=cellHash(c);
    var node=atomicLoad(&heads[bucket(h)]);
    while(node!=0u && tested<256u) {
      tested++;
      let j=(node&0x001fffffu)-1u;
      let same=((node^h)&0xffe00000u)==0u;
      node=links[j];
      if(!same||i==j){continue;}
      let b=items[j];
      if(any(gridCell(b.p.xyz)!=c)){continue;}
      impulse+=pairKick(a,b,i,j);
    }
  }
  kicks[i]=vec4f(impulse,0.0);
}
fn flow(p:vec3f)->vec3f {
  if(s[11].w==0.0){return vec3f(0.0);}
  let dims=vec3u(s[11].xyz);
  let uv=clamp((p-s[12].xyz)/s[13].xyz,vec3f(0.0),vec3f(1.0))*vec3f(dims-1u);
  let l=vec3u(uv); let f=fract(uv);
  var sum=vec3f(0.0);
  for(var i=0u;i<8u;i++){
    let bits=vec3u(i&1u,(i>>1u)&1u,i>>2u);
    let q=min(l+bits,dims-1u); let w=select(1.0-f,f,bits==vec3u(1u));
    sum+=field[q.x+dims.x*(q.y+dims.y*q.z)].xyz*w.x*w.y*w.z;
  }
  return sum*s[11].w;
}
@compute @workgroup_size(128)
fn advance(@builtin(global_invocation_id) gid:vec3u) {
  let i=gid.x;if(i>=arrayLength(&items)){return;}
  let dt=s[2].w;
  var a=items[i];
  var elapsed=dt;
  if(a.p.w<0.0){elapsed=a.p.w+dt;}
  a.p.w+=dt;
  if(a.v.w>0.0 && a.p.w>=a.v.w) {
    if(s[10].x==0.0){items[i].p.w=a.v.w;return;}
    let cycles=floor(a.p.w/a.v.w);
    elapsed=a.p.w-cycles*a.v.w;
    let fresh=spawn(i,a.ids.y+u32(cycles));
    a.p=vec4f(fresh.p.xyz,elapsed); a.v=vec4f(fresh.v.xyz,a.v.w); a.tail=fresh.tail;
    a.shape.w=0.0;a.ids.y=fresh.ids.y;
  }
  if(a.p.w<0.0){items[i]=a;return;}
  let p=a.p.xyz;
  let d=s[9].xyz-p;
  let dir=d*inverseSqrt(max(1e-12,dot(d,d)));
  var acc=s[6].xyz+s[7].xyz+s[7].w*dir+s[8].x*cross(dir,vec3f(0,1,0));
  if(s[8].y!=0.0) {
    // Smooth divergence-free perturbation: each axis omits its own coordinate.
    let x=p*s[12].w+vec3f(s[13].w,0.0,-s[13].w);
    acc+=s[8].y*(sin(x.yzx)+cos(x.zxy));
  }
  acc+=flow(p);
  var v=a.v.xyz;
  if(s[8].z>0.0 && elapsed==dt /*validated-contact-step*/){v+=kicks[i].xyz;}
  v=(v+acc*elapsed)*exp(-s[6].w*elapsed);
  let next=p+v*elapsed;
  a.v=vec4f(v,a.v.w);a.p=vec4f(next,a.p.w);a.shape.w+=a.shape.z*elapsed;
  a.tail=vec4f(mix(next,a.tail.xyz,exp(-elapsed/max(1e-8,s[9].w))),0.0);
  items[i]=a;
}
// Frame-rate independent lag chain. A new generation starts with a collapsed
// ribbon. History advances only on simulation ticks, never on a redraw.
@compute @workgroup_size(128)
fn follow(@builtin(global_invocation_id) gid:vec3u) {
  let i=gid.x;if(i>=arrayLength(&items)){return;}
  let count=u32(s[14].x);let dt=s[2].w;
  let a=items[i];let gen=bitcast<f32>(a.ids.y^0x3f800000u);
  var point=a.p.xyz;
  if(s[14].y>0.0){point=positions[i].xyz;}
  let keep=exp(-dt*s[14].x/max(1e-8,s[9].w));
  for(var k=0u;k<count;k++){
    let ix=i*count+k;let prior=history[ix];
    if(live(a)&&bitcast<u32>(prior.w)==bitcast<u32>(gen)){
      point=mix(point,prior.xyz,keep);
    }
    history[ix]=vec4f(point,gen);
  }
}
`;

// The query stage reuses the projection, capsule coverage and LOD of the
// drawing stage. Pixels are viewport pixels with a top-left origin.
const cloudProjection = cloudRecord + `
@group(0) @binding(0) var<uniform> F:array<vec4f,8>;
@group(0) @binding(1) var<storage,read> dots:array<Item>;
@group(0) @binding(2) var<storage,read> externalPos:array<vec4f>;
@group(0) @binding(3) var<storage,read> triangles:array<vec4f>;
@group(0) @binding(8) var<storage,read> externalColor:array<vec4f>;
@group(0) @binding(9) var<storage,read> past:array<vec4f>;
fn project(p:vec3f)->vec4f{
  let q=vec4f(p,1.0);
  return vec4f(dot(F[0],q),dot(F[1],q),dot(F[2],q),dot(F[3],q));
}
fn px(c:vec4f)->vec2f {
  return (vec2f(0.5)+vec2f(0.5,-0.5)*c.xy/max(c.w,1e-8))*F[4].xy;
}
fn slot(i:u32)->u32 {
  return select(i,u32(F[5].y),i>=u32(F[5].x));
}
/*slot-bindings*/
fn getItem(i:u32)->Item {
  var a=dots[i];
  if(F[5].w>0.0){a.p=vec4f(externalPos[i].xyz,a.p.w);}
  if(F[5].z>0.0){let c=externalColor[i];a.tint=vec4f(max(c.rgb,vec3f(0.0)),saturate(c.a));}
  /*slot-values*/
  return a;
}
fn marked(a:Item)->bool {
  return a.ids.x==bitcast<u32>(F[4].z) && (F[7].z==0.0 || a.ids.y==bitcast<u32>(F[4].w));
}
fn visible(a:Item,c:vec4f)->bool {
  if(a.p.w<0.0 || (a.v.w>0.0 && a.p.w>=a.v.w) || a.tint.w<=0.0){return false;}
  if(marked(a)){return true;}
  if(a.ids.x-bitcast<u32>(F[7].w)>=u32(F[5].x)){return false;}
  if(c.w>F[6].x && F[6].y>F[6].x){
    let f=mix(1.0,F[6].z,smoothstep(F[6].x,F[6].y,c.w));
    return random(a.ids.x)<f;
  }
  return true;
}
fn colour(a:Item)->vec4f {
  return select(a.tint,vec4f(3.0,1.3,0.15,1.0),marked(a));
}
fn pixelRadius(a:Item)->f32 {
  return select(a.shape.x,max(a.shape.x*1.4,3.0),marked(a));
}
fn endpoint(a:Item,c:vec4f,index:u32)->vec2f {
  if(index==0u){return px(c);}
  if(F[7].y>0.0) {
    let slotIndex=a.ids.x-bitcast<u32>(F[7].w);
    let v=past[slotIndex*u32(F[7].y)+index-1u];
    if(bitcast<u32>(v.w)!=(a.ids.y^0x3f800000u)){return px(c);}
    let end=project(v.xyz);
    if(end.w>0.0 && end.z<=end.w){return px(end);}
    return px(c);
  }
  if(F[6].w>0.0 && F[5].w==0.0) {
    let p=project(a.tail.xyz);
    if(p.w>0.0 && p.z<=p.w){return px(p);}
  }
  return px(c);
}
fn coverage(x:vec2f,p:vec2f,t:vec2f,r:f32,k:u32)->f32 {
  let d=t-p;
  let raw=dot(d,x-p)/max(1e-9,dot(d,d));
  if(k>0u && raw<=0.0){return 0.0;}
  let u=saturate(raw);
  let dist=length(x-(p+u*d))/max(1e-6,r);
  return (1.0-smoothstep(0.2,1.0,dist))*(1.0-0.94*(f32(k)+u)/max(1.0,F[7].y));
}
fn rotateY(p:vec3f,angle:f32)->vec3f {
  let b=cos(angle);let s=sin(angle);
  return vec3f(p.x*b+p.z*s,p.y,p.z*b-p.x*s);
}
fn localScale(p:vec3f,a:Item)->vec3f {
  return p/*axis-scale*/;
}
fn poseRotate(p:vec3f,a:Item)->vec3f {
  let v=rotateY(p,a.shape.w);
  /*quaternion*/
  return v;
}
fn meshPos(i:u32,a:Item)->vec3f {
  return a.p.xyz+poseRotate(localScale(triangles[i].xyz,a)*a.shape.y,a);
}
`;

const cloudDisplay = cloudProjection + `
struct Vary {
  @builtin(position) pos:vec4f,
  @location(0) @interpolate(flat) tint:vec4f,
  @location(1) @interpolate(flat) endpoints:vec4f,
  @location(2) @interpolate(flat) radius:f32,
  @location(3) @interpolate(flat) segment:u32
}
// Keep the same diagonal, winding and interpolants with four vertex invocations.
@vertex fn quad(@builtin(vertex_index) j:u32,@builtin(instance_index) i:u32)->Vary {
  return projectVertex(array<u32,4>(1,2,0,5)[j],i);
}
@vertex fn draw(@builtin(vertex_index) j:u32,@builtin(instance_index) i:u32)->Vary {
  return projectVertex(j,i);
}
fn projectVertex(j:u32,i:u32)->Vary {
  var o:Vary;
  o.pos=vec4f(-3,0,0,1);
  let a=getItem(slot(i));
  let c=project(a.p.xyz);
  if(!visible(a,c)){return o;}
  o.tint=colour(a);
  if(F[7].x>0.0) {
    o.pos=project(meshPos(j,a));
    let k=j-j%3u;
    // Transform edges before crossing so a non-uniform or mirrored scale
    // affects the light just as it affects the silhouette.
    let e0=localScale(triangles[k+1u].xyz-triangles[k].xyz,a);
    let e1=localScale(triangles[k+2u].xyz-triangles[k].xyz,a);
    let n=poseRotate(cross(e0,e1),a);
    let l=0.25+0.75*abs(dot(n,vec3f(0.4,0.8,0.4472136)))*inverseSqrt(max(1e-20,dot(n,n)));
    o.tint=vec4f(o.tint.rgb*l,o.tint.w);
    return o;
  }
  if(c.w<=0.0 || c.z<0.0 || c.z>c.w){return o;}
  o.segment=j/6u;
  let p=endpoint(a,c,o.segment);let t=endpoint(a,c,o.segment+1u);let r=pixelRadius(a);
  if(o.segment>0u&&all(t==p)){return o;}
  let corner=array<vec2f,6>(vec2f(-1,-1),vec2f(1,-1),vec2f(1,1),vec2f(-1,-1),vec2f(1,1),vec2f(-1,1))[j%6u];
  let d=t-p;
  let len=length(d);
  let u=select(vec2f(1,0),d/max(1e-7,len),len>1e-7);
  let off=u*(corner.x*(0.5*len+r)+0.5*len)+vec2f(-u.y,u.x)*(corner.y*r);
  o.pos=vec4f(c.xy+((p-px(c))+off)*vec2f(2,-2)*c.w/F[4].xy,c.zw);
  o.endpoints=vec4f(p,t);o.radius=r;
  return o;
}
fn shaded(o:Vary)->vec4f {
  var col=o.tint;
  if(o.radius>0.0){col.w*=coverage(o.pos.xy,o.endpoints.xy,o.endpoints.zw,o.radius,o.segment);}
  if(col.w<=0.0){discard;}
  return col;
}
@fragment fn shade(o:Vary)->@location(0) vec4f {return shaded(o);}
struct Weighted { @location(0) accum:vec4f, @location(1) extinction:f32 }
@fragment fn weighted(o:Vary)->Weighted {
  let col=shaded(o); let alpha=saturate(col.a);
  let d=1.0/o.pos.w;
  let weight=alpha*(0.05+alpha*alpha)/(1.0+0.03*d*d);
  return Weighted(vec4f(min(col.rgb,vec3f(512.0))*weight,weight),-log(max(1e-6,1.0-alpha)));
}
`;
const cloudSearch = cloudProjection + `
struct Result { a:Item, xyza:vec4f }
struct Hits { count:atomic<u32>, pad0:u32, pad1:u32, pad2:u32, records:array<Result> }
@group(0) @binding(4) var scene:texture_2d<f32>;
@group(0) @binding(5) var<uniform> q:array<vec4f,36>;
@group(0) @binding(6) var<storage,read_write> hits:Hits;
@group(0) @binding(7) var<storage,read_write> winners:array<vec2u>;
fn inRegion(p:vec2f)->bool {
  if(any(p<q[0].xy)||any(p>q[0].zw)){return false;}
  let n=u32(q[3].x);
  if(n==0u){return true;}
  var inside=false;var a=q[n+3u].xy;
  for(var i=0u;i<n;i++){
    let b=q[i+4u].xy;
    if((a.y>p.y)!=(b.y>p.y) && p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x){inside=!inside;}
    a=b;
  }
  return inside;
}
fn wedge(a:vec2f,b:vec2f)->f32{return a.x*b.y-a.y*b.x;}
fn triangleDepth(a:Item,x:vec2f)->f32 {
  var nearest=1e35;
  for(var i=0u;i<arrayLength(&triangles);i+=3u) {
    let v0=project(meshPos(i,a));let v1=project(meshPos(i+1u,a));let v2=project(meshPos(i+2u,a));
    // Homogeneous barycentrics also work when one vertex is behind the eye.
    let ndc=(x/F[4].xy-0.5)*vec2f(2,-2);
    let p=v0.xy-ndc*v0.w; let r=v1.xy-ndc*v1.w; let t=v2.xy-ndc*v2.w;
    let d=vec3f(wedge(r,t),wedge(t,p),wedge(p,r));
    let sum=d.x+d.y+d.z;
    if(abs(sum)<1e-15){continue;}
    let b=d/sum;
    if(any(b<vec3f(-1e-6))){continue;}
    let w=dot(b,vec3f(v0.w,v1.w,v2.w));
    let z=dot(b,vec3f(v0.z,v1.z,v2.z));
    if(z>=0.0 && z<=w && w>0.0){nearest=min(nearest,w);}
  }
  return select(0.0,nearest,nearest<1e35);
}
fn sampleAt(i:u32)->Result {
  var empty:Result;
  let a=getItem(i);
  let c=project(a.p.xyz);
  let lo=bitcast<vec3u>(q[1].xyz);
  if(!visible(a,c) || a.ids.z<lo.x || a.ids.z>lo.y || (a.ids.w&lo.z)!=lo.z){return empty;}
  let p=px(c);var probe=p;
  var depth=c.w;var alpha=colour(a).w;
  if(q[1].w>0.0 && F[7].x>0.0) {
    probe=q[0].xy;
    depth=triangleDepth(a,probe);
    if(depth<=0.0){return empty;}
  }else{
    if(c.w<=0.0 || c.z<0.0 || c.z>c.w){return empty;}
    if(q[1].w>0.0){
      probe=q[0].xy;
      var opacity=0.0;
      var last=p;
      for(var k=0u;k<max(1u,u32(F[7].y));k++){
        let end=endpoint(a,c,k+1u);
        opacity=max(opacity,coverage(probe,last,end,pixelRadius(a),k));
        last=end;
      }
      alpha*=opacity;
    } else if(!inRegion(p)){return empty;}
  }
  if(alpha<=0.0 || alpha<q[2].z || depth<q[2].x || depth>q[2].y){return empty;}
  if(any(probe<vec2f(0.0))||any(probe>=F[4].xy)){return empty;}
  if(q[2].w>0.0){
    let wall=textureLoad(scene,vec2i(probe),0).x;
    if(wall<62000.0 && depth>wall+max(1e-6,wall*0.0005)){return empty;}
  }
  return Result(a,vec4f(p,depth,alpha));
}
// A nearest pick reduces in two stages and always reads just one record.
// Region selection appends matching records up to the caller's byte budget.
var<workgroup> bestDepth:atomic<u32>;
var<workgroup> bestSlot:atomic<u32>;
fn minimum(i:u32,z:u32,l:u32)->vec2u {
  if(l==0u){atomicStore(&bestDepth,0xffffffffu);atomicStore(&bestSlot,0xffffffffu);}
  workgroupBarrier();
  atomicMin(&bestDepth,z);
  workgroupBarrier();
  let d=atomicLoad(&bestDepth);
  if(z==d){atomicMin(&bestSlot,i);}
  workgroupBarrier();
  return vec2u(atomicLoad(&bestSlot),d);
}
@compute @workgroup_size(128)
fn search(@builtin(global_invocation_id) g:vec3u,@builtin(local_invocation_index) l:u32,@builtin(workgroup_id) w:vec3u){
  var z=0xffffffffu; var i=0xffffffffu;
  if(g.x<u32(q[3].y)) {
    let index=slot(g.x);
    let r=sampleAt(index);
    if(r.xyza.z>0.0){
      i=index;
      z=bitcast<u32>(r.xyza.z);
      if(q[3].z==0.0){
        let k=atomicAdd(&hits.count,1u);
        if(k<arrayLength(&hits.records)){hits.records[k]=r;}
      }
    }
  }
  if(q[3].z>0.0){
    let win=minimum(i,z,l);
    if(l==0u){winners[w.x]=win;}
  }
}
@compute @workgroup_size(128)
fn reduce(@builtin(local_invocation_index) l:u32) {
  var best=vec2u(0xffffffffu);
  for(var j=l;j<arrayLength(&winners);j+=128u){
    let w=winners[j];
    if(w.y<best.y || (w.y==best.y && w.x<best.x)){best=w;}
  }
  let win=minimum(best.x,best.y,l);
  if(l==0u && win.x!=0xffffffffu) {
    atomicStore(&hits.count,1u);
    hits.records[0]=sampleAt(win.x);
  }
}
`;

// Generate only the channels declared by this program. Vertex shaders
// directly read the active compute buffers. A query already needs seven
// storage bindings, so its extra streams share one raw u32 address space.
// No user-provided identifier or expression is inserted into shader code.
const cloudStreams={rotations:4,scales:4,radii:1,data:1,flags:1};
function cloudShader(code,streams,query){
  let bindings='',values='';
  if(query&&streams.length)bindings='@group(0) @binding(10) var<storage,read> channels:array<u32>;\n';
  for(const [index,{key,width,offset}] of streams.entries()){
    const type=width===4?'vec4f':key==='radii'?'f32':'u32';
    let read;
    if(query){
      const words=width===4?'vec4u(channels[j],channels[j+1u],channels[j+2u],channels[j+3u])':'channels[j]';
      read='let j='+offset+'u+i*'+width+'u;return '+(type==='u32'?words:'bitcast<'+type+'>('+words+')')+';';
    }else{
      bindings+='@group(0) @binding('+(10+index)+') var<storage,read> stream_'+key+':array<'+type+'>;\n';
      read='return stream_'+key+'[i];';
    }
    bindings+='fn read_'+key+'(i:u32)->'+type+'{'+read+'}\n';
    if(key==='radii')values+='a.shape.x=max(0.0,read_radii(i));if(a.shape.x<=0.0){a.tint.w=0.0;}';
    if(key==='data')values+='a.ids.z=read_data(i);';
    if(key==='flags')values+='a.ids.w=read_flags(i);';
  }
  const has=key=>streams.some(s=>s.key===key);
  return code.replace('/*slot-bindings*/',bindings).replace('/*slot-values*/',values)
    .replace('/*axis-scale*/',has('scales')?'*read_scales(a.ids.x-bitcast<u32>(F[7].w)).xyz':'')
    .replace('/*quaternion*/',has('rotations')?`
      let raw=read_rotations(a.ids.x-bitcast<u32>(F[7].w));
      let norm2=dot(raw,raw);
      if(norm2>1e-20){
        let rotor=raw*inverseSqrt(norm2);
        let twice=2.0*cross(rotor.xyz,v);
        return v+rotor.w*twice+cross(rotor.xyz,twice);
      }
    `:'');
}

const orderedContacts = `
// Deterministic, explicitly bounded solver. Smaller sets can bypass hashing
// entirely. The capacity check on the host bounds this loop to 513 slots.
@compute @workgroup_size(128)
fn allContacts(@builtin(global_invocation_id) gid:vec3u){
  let i=gid.x;
  if(i>=arrayLength(&items)){return;}
  let a=items[i];
  var v=vec3f(0);
  if(live(a)){
    for(var j=0u;j<arrayLength(&items);j++){
      if(j!=i && live(items[j])){v+=pairKick(a,items[j],i,j);}
    }
  }
  kicks[i]=vec4f(v,0.0);
}

// The first word is reset before insertion. The second latches any overflow
// until the next reset. A failed step must not apply asymmetric partial forces.
@group(0) @binding(9) var<storage,read_write> pressure:array<atomic<u32>>;
fn rejectContacts(){
  atomicStore(&pressure[0],1u);
  atomicStore(&pressure[1],1u);
}
fn slotOf(node:u32)->u32{return (node&0x001fffffu)-1u;}
fn nextNode(node:u32)->u32{return links[slotOf(node)];}
fn probeLimit()->u32{return u32(s[14].z)+64u;}

// Insertion order depends on the GPU schedule. After insertion, disjoint
// lists can be sorted independently. Merge runs in place, with O(1) private
// words and at most ceil(log2(576)) passes. Equal-cell keys sort by slot.
@compute @workgroup_size(128)
fn orderBuckets(@builtin(global_invocation_id) gid:vec3u){
  if(gid.x>=arrayLength(&heads)){return;}
  var first=atomicLoad(&heads[gid.x]);
  if(first==0u || nextNode(first)==0u){return;}
  var count=0u;
  var p=first;
  while(p!=0u){
    if(count>=probeLimit()){rejectContacts();return;}
    count++;
    p=nextNode(p);
  }
  for(var width=1u;width<count;width*=2u){
    var start=first;
    var tail=0u;
    while(start!=0u){
      var a=start;
      var b=start;
      var left=0u;
      while(left<width && b!=0u){left++;b=nextNode(b);}
      var right=0u;
      while(left>0u || (right<width && b!=0u)){
        var node=0u;
        if(left>0u && (right==width || b==0u || a<b)){
          node=a;
          a=nextNode(a);
          left--;
        }else{
          node=b;
          b=nextNode(b);
          right++;
        }
        if(tail==0u){first=node;}else{links[slotOf(tail)]=node;}
        tail=node;
      }
      start=b;
    }
    links[slotOf(tail)]=0u;
  }
  atomicStore(&heads[gid.x],first);
}
@compute @workgroup_size(128)
fn checkedContacts(@builtin(global_invocation_id) gid:vec3u){
  let i=gid.x;
  if(i>=arrayLength(&items) || atomicLoad(&pressure[0])!=0u){return;}
  let a=items[i];
  kicks[i]=vec4f(0.0);
  if(!live(a)){return;}
  let cell=gridCell(a.p.xyz);
  var v=vec3f(0.0);
  var tested=0u;
  var probes=0u;
  for(var k=0;k<27;k++){
    let c=cell+vec3i(k%3,(k/3)%3,k/9)-1;
    let h=cellHash(c);
    var node=atomicLoad(&heads[bucket(h)]);
    while(node!=0u){
      if(probes>=probeLimit()){rejectContacts();return;}
      probes++;
      let j=slotOf(node);
      let matches=((node^h)&0xffe00000u)==0u;
      node=nextNode(node);
      if(matches && i!=j && all(gridCell(items[j].p.xyz)==c)){
        if(tested>=u32(s[14].z)){rejectContacts();return;}
        tested++;
        v+=pairKick(a,items[j],i,j);
      }
    }
  }
  kicks[i]=vec4f(v,0.0);
}
`;

// Buffers bound through bindPositions, bindField or bindChannels remain owned by the caller.
// Positions are an optional render/query override, never a CPU readback loop.
export function createCloud(device,options={}) {
  const d=device, G=GPUBufferUsage, X=GPUTextureUsage, q=d.queue, stride=96, resultSize=stride+16;
  const n=options.count??100000, base=options.baseId??1;
  const emitters=['point','box','sphere','ring','surface'];
  const uint=(v,what='value',max=4294967295)=>{
    if(!Number.isSafeInteger(v)||v<0||v>max)throw RangeError('cloud '+what+' out of range');return v;
  };
  const value=(v,what='value',min=-Infinity,max=Infinity)=>{
    if(!Number.isFinite(Math.fround(v))||typeof v!=='number'||v<min||v>max)throw RangeError('cloud '+what+' out of range');return v;
  };
  function tuple(v,size,key) {
    if(v?.length!==size)throw RangeError('cloud '+key+' requires '+size+' components');
    return Array.from(v,x=>value(x,key));
  }
  const rgba=c=>{
    const a=c?.length===3?[...tuple(c,3,'color'),1]:tuple(c,4,'color');
    value(a[3],'opacity',0,1);return a;
  };
  if(!uint(n,'count',1048576)||!uint(base,'baseId',4294967296-n)||n*stride>d.limits.maxStorageBufferBindingSize)
    throw RangeError('cloud capacity exceeds device or ID limits');
  const stats={count:n,bytes:0,steps:0,density:1,drawn:0,selected:null,queries:0};
  const owned=new Set();
  function buf(size,usage=G.STORAGE) {
    const b=d.createBuffer({size,usage:usage|G.COPY_SRC|G.COPY_DST});
    stats.bytes+=size;owned.add(b);return b;
  }
  function drop(b){if(owned.delete(b)){stats.bytes-=b.size;b.destroy();}}
  const defaults={count:n,baseId:base,seed:1,origin:[0,0,0],extent:[1,1,1],emitter:'box',
    velocity:[0,0,0],spread:0,life:0,radius:1,color:[1,1,1,1],
    gravity:[0,0,0],flow:[0,0,0],drag:0,attract:0,vortex:0,noise:0,frequency:1,target:null,
    density:1,lodNear:0,lodFar:0,lodDensity:0.25,trail:0,segments:1,collision:0,contactLimit:0,stiffness:40,restitution:0.6,
    spin:0,scale:1,loop:true,stagger:0,delay:0,mesh:null,surface:null,additive:true,positions:null,colors:null,
    rotations:null,scales:null,radii:null,data:null,flags:null};
  function pack(coords,area){
    if(!coords)return;
    if(!coords.length||coords.length%9!==0||coords.length*16/3>d.limits.maxStorageBufferBindingSize)
      throw RangeError('cloud expects flat xyz triangle coordinates');
    const vertices=new Float32Array(coords.length*4/3);
    let sum=0;
    for(let i=0;i<coords.length;i+=9) {
      const k=i*4/3;
      for(let j=0;j<9;j++)vertices[k+j+Math.floor(j/3)]=value(coords[i+j],'vertex');
      if(area){
        const a=vertices[k+4]-vertices[k],b=vertices[k+5]-vertices[k+1],c=vertices[k+6]-vertices[k+2];
        const x=vertices[k+8]-vertices[k],y=vertices[k+9]-vertices[k+1],z=vertices[k+10]-vertices[k+2];
        sum+=Math.hypot(b*z-c*y,c*x-a*z,a*y-b*x);
        vertices[k+3]=sum;
      }
    }
    if(area){
      if(!sum||!Number.isFinite(Math.fround(sum)))throw RangeError('cloud surface area must be finite and positive');
      for(let j=3;j<vertices.length;j+=12)vertices[j]/=sum;
    }
    return vertices;
  }
  function settings(baseConfig,delta) {
    const o={...baseConfig,...delta};
    for(const k of Object.keys(delta))if(!Object.hasOwn(defaults,k))throw Error('unknown cloud option '+k);
    if(n!==o.count||base!==o.baseId)throw RangeError('cloud count and baseId are immutable');
    for(const k of Object.keys(cloudStreams)){
      if(o[k]!=null&&(typeof o[k]!=='string'||!o[k]))throw TypeError('cloud '+k+' needs a storage name');
      if(baseConfig!==defaults&&o[k]!==baseConfig[k])throw RangeError('cloud '+k+' binding is immutable');
    }
    if((o.scales||o.rotations)&&!o.mesh)throw RangeError('cloud scales and rotations require a mesh');
    if(o.radii&&o.mesh)throw RangeError('cloud radii apply to points only');
    if(!emitters.includes(o.emitter)||o.emitter==='surface'&&!o.surface)throw RangeError('cloud emitter or surface');
    for(const k of ['gravity','velocity','extent','origin','flow'])o[k]=tuple(o[k],3,k);
    if(o.target!=null)o.target=tuple(o.target,3,'target');
    o.color=rgba(o.color);
    uint(o.seed,'seed');
    uint(o.contactLimit,'contactLimit',512);
    if(baseConfig!==defaults&&o.contactLimit!==baseConfig.contactLimit)throw RangeError('cloud contactLimit is immutable');
    if(o.contactLimit&&(o.positions||!(o.collision>0)))throw RangeError('cloud contactLimit requires simulated positions and a positive collision distance');
    if(!uint(o.segments,'segments',4))throw RangeError('cloud needs one to four segments');
    for(const k of ['spin','attract','vortex'])value(o[k],k);
    for(const k of ['density','stagger','restitution','lodDensity'])value(o[k],k,0,1);
    for(const k of ['delay','life','spread','drag','trail','collision','stiffness','noise','frequency','lodNear','lodFar'])value(o[k],k,0);
    for(const k of ['radius','scale'])value(o[k],k,1e-12);
    for(const k of ['loop','additive'])if(typeof o[k]!=='boolean')throw TypeError('cloud '+k+' must be a boolean');
    for(const k of ['mesh','surface'])if(k in delta&&o[k])o[k]=Float32Array.from(o[k]);
    return o;
  }
  let config=settings(defaults,options);
  const streams=[];
  let packedWords=0,queryScratch;
  for(const [key,width] of Object.entries(cloudStreams))if(config[key]){
    streams.push({key,width,offset:packedWords,buffer:null});
    packedWords+=n*width;
  }
  const drawing=streams.filter(s=>s.key!=='data'&&s.key!=='flags');
  function bindChannels(compute){
    guard();
    for(const s of streams){
      const b=compute.buffer(config[s.key]);
      if(!b||!(b.usage&G.STORAGE)||!(b.usage&G.COPY_SRC)||b.size<n*s.width*4||b.size>d.limits.maxStorageBufferBindingSize)
        throw RangeError('invalid cloud storage for '+s.key);
      s.buffer=b;
    }
  }
  function queryStreams(encoder){
    if(streams.length<2)return streams.map(s=>s.buffer);
    queryScratch??=buf(packedWords*4);
    for(const s of streams)encoder.copyBufferToBuffer(s.buffer,0,queryScratch,s.offset*4,n*s.width*4);
    return [queryScratch];
  }
  const initialMesh=pack(config.mesh,false),initialSurface=pack(config.surface,true);
  const items=buf(n*stride),blank=buf(16),blankRW=buf(16),simulation=buf(15*16,G.UNIFORM),view=buf(8*16,G.UNIFORM);
  const fallback=d.createTexture({size:[1,1],format:'rg16float',usage:X.TEXTURE_BINDING});
  const clearView=fallback.createView();
  function upload(values) {
    if(!values)return blank;
    const b=buf(values.byteLength);q.writeBuffer(b,0,values);return b;
  }
  let mesh=upload(initialMesh),surface=upload(initialSurface);
  let heads,links,kicks,field,external,externalColor,selected,screen,groups,history,follow;
  let elapsed=0,disposed=false,annotation=null;
  function guard(){if(disposed)throw Error('cloud is destroyed');}
  const bounded=config.contactLimit>0,direct=bounded&&n<=config.contactLimit+1;
  const pressure=bounded&&!direct?buf(8):null;
  const check=pressure?d.createBuffer({size:4,usage:G.COPY_DST|G.MAP_READ}):null;
  if(check){owned.add(check);stats.bytes+=check.size;}
  let pendingCheck=false,dirtyCheck=false,epoch=0;
  // A four-byte read accompanies the regular simulation command buffer.
  // Coalesce multiple ticks during a map, then sample the latest bit once
  // more even if that batch was immediately followed by a pause.
  function pollContacts(){
    const owner=epoch;
    pendingCheck=true;
    check.mapAsync(GPUMapMode.READ).then(()=>{
      if(!disposed){
        const bit=new Uint32Array(check.getMappedRange())[0];
        check.unmap();
        if(epoch===owner)stats.contactOverflow=bit;
      }
    },()=>{
      if(epoch===owner)stats.contactOverflow=-1;
    }).finally(()=>{
      pendingCheck=false;
      if(dirtyCheck&&!disposed&&stats.contactOverflow!==1){
        dirtyCheck=false;
        const e=d.createCommandEncoder();
        e.copyBufferToBuffer(pressure,4,check,0,4);
        q.submit([e.finish()]);
        pollContacts();
      }
    });
  }
  function resizeGrid(){
    if(config.collision>0&&!kicks){
      if(!direct){heads=buf(4*2**Math.ceil(Math.log2(n)));links=buf(n*4);}
      kicks=buf(n*16);
    }else if(!config.collision&&heads){
      drop(heads);drop(links);drop(kicks);heads=links=kicks=null;
    }
  }
  function resizeRibbon(){
    const bytes=config.trail>0&&!config.mesh&&(config.segments>1||external)?16*config.segments*n:0;
    if((history?.size??0)!==bytes){
      if(history)drop(history);
      history=bytes?buf(bytes):null;
    }
  }
  resizeRibbon();
  resizeGrid();
  const dynamics=bounded?cloudDynamics.replace('/*validated-contact-step*/',pressure?'&& atomicLoad(&pressure[0])==0u':'')+orderedContacts:cloudDynamics;
  const mod=d.createShaderModule({code:dynamics}),drawModule=d.createShaderModule({code:cloudShader(cloudDisplay,drawing,false)});
  const compute=(module,entryPoint)=>d.createComputePipeline({layout:'auto',compute:{module,entryPoint}});
  const init=compute(mod,'init'),advance=compute(mod,'advance');
  let insert,contacts,order,find,reduce;
  const bind=(pipe,resources)=>d.createBindGroup({
    layout:pipe.getBindGroupLayout(0),
    entries:resources.flatMap((b,binding)=>b?[{binding,resource:b.size!==undefined?{buffer:b}:b}]:[])
  });
  function uniforms(dt) {
    const a=new Float32Array(60),u=new Uint32Array(a.buffer),o=config;
    u.set([o.seed,base]);
    a.set([...o.origin,emitters.indexOf(o.emitter),...o.extent,dt,
      ...o.velocity,o.spread,o.life,o.radius,o.spin,o.scale,...o.color,
      ...o.gravity,o.drag,...o.flow,o.attract,o.vortex,o.noise,o.collision,o.stiffness,
      ...o.target??o.origin,o.trail,+o.loop,o.stagger,o.delay,o.restitution,
      ...field?.dims??[1,1,1],field?.gain??0,...field?.origin??[0,0,0],o.frequency,
      ...field?.extent??[1,1,1],elapsed,config.segments,external?1:0,config.contactLimit],4);
    q.writeBuffer(simulation,0,a);
  }
  function run(pass,pipe,group,count){
    pass.setPipeline(pipe);pass.setBindGroup(0,group);pass.dispatchWorkgroups(Math.ceil(count/128));
  }
  function reset(){
    guard();stats.steps=0;elapsed=0;uniforms(0);epoch++;dirtyCheck=false;
    stats.contactOverflow=direct?0:-1;
    const encoder=d.createCommandEncoder();
    if(pressure)encoder.clearBuffer(pressure);
    if(history)encoder.clearBuffer(history);
    const p=encoder.beginComputePass();
    run(p,init,bind(init,[simulation,items,surface]),n);
    advanceHistory(p);
    p.end();q.submit([encoder.finish()]);
  }
  function advanceHistory(p){
    if(!history)return;
    follow??=compute(mod,'follow');
    run(p,follow,bind(follow,[simulation,items,null,null,null,null,null,external??blank,history]),n);
  }
  function step(dt) {
    guard();value(dt,'dt',0);
    if(!dt)return;
    if(!groups) {
      groups={update:bind(advance,[simulation,items,surface,null,null,kicks??blankRW,field?.buffer??blank,null,null,pressure])};
      if(direct){
        contacts??=compute(mod,'allContacts');
        groups.contact=bind(contacts,[simulation,items,null,null,null,kicks]);
      }else if(heads){
        insert??=compute(mod,'insert');contacts??=compute(mod,pressure?'checkedContacts':'contacts');
        groups.put=bind(insert,[simulation,items,null,heads,links]);
        groups.contact=bind(contacts,[simulation,items,null,heads,links,kicks,null,null,null,pressure]);
        if(pressure){
          order??=compute(mod,'orderBuckets');
          groups.order=bind(order,[simulation,null,null,heads,links,null,null,null,null,pressure]);
        }
      }
    }
    uniforms(dt);
    const encoder=d.createCommandEncoder();
    if(heads)encoder.clearBuffer(heads);
    if(pressure)encoder.clearBuffer(pressure,0,4);
    const p=encoder.beginComputePass();
    if(heads){
      run(p,insert,groups.put,n);
      if(pressure)run(p,order,groups.order,heads.size/4);
    }
    if(kicks)run(p,contacts,groups.contact,n);
    run(p,advance,groups.update,n);
    advanceHistory(p);
    p.end();
    const inspect=pressure&&stats.contactOverflow!==1;
    if(inspect&&!pendingCheck)encoder.copyBufferToBuffer(pressure,4,check,0,4);
    q.submit([encoder.finish()]);
    stats.steps++;elapsed+=dt;
    if(inspect){
      if(pendingCheck)dirtyCheck=true;
      else pollContacts();
    }
  }
  const pipelines=new Map();
  function configure(o) {
    guard();const next=settings(config,o);
    const geom='mesh' in o?pack(next.mesh,false):null;
    const emit='surface' in o?pack(next.surface,true):null;
    if('mesh' in o){if(mesh!==blank)drop(mesh);mesh=upload(geom);}
    if('surface' in o){if(surface!==blank)drop(surface);surface=upload(emit);}
    if('mesh' in o||'surface' in o||!!next.collision!==!!config.collision)groups=null;
    config=next;stats.density=config.density;resizeGrid();resizeRibbon();
  }
  function budget(measuredMs,targetMs) {
    guard();value(measuredMs,'measuredMs',0);value(targetMs,'targetMs',1e-8);
    let x=config.density;
    if(measuredMs>targetMs*1.1)x=Math.max(Math.min(x,0.02),x*0.9);
    else if(measuredMs<targetMs*0.8&&x>0)x=Math.min(1,x+0.025);
    stats.density=config.density=x;return x;
  }
  function checkBuffer(buffer,count) {
    if(buffer && (!(buffer.usage&G.STORAGE)||buffer.size<count*16||buffer.size>d.limits.maxStorageBufferBindingSize))
      throw RangeError('cloud needs a storage vec4f buffer of sufficient length');
  }
  function bindColors(buffer) {
    guard();checkBuffer(buffer,n);
    if(buffer&&!(buffer.usage&G.COPY_SRC))throw RangeError('cloud colors must support copy source for tracking');
    externalColor=buffer;
  }
  function bindPositions(buffer) {
    guard();checkBuffer(buffer,n);
    if(buffer&&!(buffer.usage&G.COPY_SRC))throw RangeError('cloud positions must support copy source for tracking');
    if(bounded&&buffer)throw RangeError('cloud contactLimit requires simulated positions');
    const changedSource=!!external!==!!buffer;
    external=buffer;resizeRibbon();
    // The initial simulation may have already filled a multi-segment ribbon
    // from its emitter. Start the history at the bound WL position instead.
    // Swapping ping-pong buffers on subsequent ticks must preserve the trail.
    if(changedSource&&history){
      uniforms(0);
      const encoder=d.createCommandEncoder();
      encoder.clearBuffer(history);
      const pass=encoder.beginComputePass();
      advanceHistory(pass);
      pass.end();q.submit([encoder.finish()]);
    }
  }
  function bindField(buffer,{dims,origin=[0,0,0],extent=[1,1,1],gain=1}={}) {
    guard();groups=null;if(!buffer){field=null;return;}
    dims=tuple(dims,3,'dims');extent=tuple(extent,3,'extent');
    if(!dims.every(x=>uint(x,'dimension',1<<24)>0)||!extent.every(x=>x>0))throw RangeError('cloud field shape');
    checkBuffer(buffer,dims[0]*dims[1]*dims[2]);
    field={buffer,dims,origin:tuple(origin,3,'field origin'),extent,gain:value(gain,'gain')};
  }
  function write(offset,records){
    guard();uint(offset,'offset',n);uint(records.length,'records',n-offset);
    if(!records.length)return;
    const o=config,a=new Float32Array(records.length*24),u=new Uint32Array(a.buffer);
    for(let i=0;i<records.length;i++){
      const r=records[i],id=base+offset+i;
      const pos=tuple(r.position??o.origin,3,'position');
      a.set([...pos,value(r.age??0,'age'),...tuple(r.velocity??o.velocity,3,'velocity'),value(r.life??o.life,'life',0),
        ...rgba(r.color??o.color)],i*24);
      u.set([id,uint(r.generation??0),uint(r.data??id),uint(r.flags??0)],i*24+12);
      a.set([value(r.radius??o.radius,'radius',1e-12),value(r.scale??o.scale,'scale',1e-12),
        value(r.spin??o.spin),value(r.angle??0),...tuple(r.tail??pos,3,'tail'),0],i*24+16);
    }
    q.writeBuffer(items,offset*stride,a);
    if(history){
      const e=d.createCommandEncoder(),size=config.segments*16;
      e.clearBuffer(history,offset*size,records.length*size);
      q.submit([e.finish()]);
    }
  }
  function select(id,generation=null){
    guard();
    selected=!id?null:{id:base+uint(id-base,'id',n-1),generation:generation==null?null:uint(generation)};
    stats.selected=selected?.id??null;
  }
  function refresh(){
    const {width,height,frame}=screen;
    const a=new Float32Array(32),u=new Uint32Array(a.buffer);
    const visible=Math.floor(n*config.density),extra=selected&&selected.id-base>=visible;
    a.set(frame);a.set([width,height],16);
    u.set([selected?.id??0,selected?.generation??0],18);
    a.set([visible,selected?selected.id-base:0,externalColor?1:0,external?1:0,
      config.lodNear,config.lodFar,config.lodDensity,config.trail,config.mesh?1:0,history?config.segments:0,selected?.generation==null?0:1,0],20);
    u[31]=base;
    q.writeBuffer(view,0,a);
    return visible+(extra?1:0);
  }
  /*cloudrays:start*/let reflectTree,reflectShape;
  function reflectCloud(encoder,shape,tree,make){
    guard();
    if(!reflectTree){
      reflectShape=shape;
      reflectTree=make(d,shape,tree,cloudShader(cloudProjection,drawing,false),buf);
    }
    if(shape!==reflectShape||(config.mesh?.length??0)!==shape.faces*9||
        (!config.mesh&&config.trail>0?config.segments:0)!==shape.segments)
      throw Error('cloud reflection layout changed outside the WL declaration');
    reflectTree(encoder,[view,items,external??blank,mesh,null,null,null,null,externalColor??blank,history??blank,...drawing.map(s=>s.buffer)]);
  }
  /*cloudrays:end*/function draw(pass,{frame,width,height,formats=['rgba16float'],samples=1,depth=null,oit=false}){
    guard();screen={frame:Float32Array.from(frame).slice(0,16),width,height,depth};
    const instances=refresh();
    stats.drawn=instances;
    if(!instances)return;
    const strip=!config.mesh&&(!history||config.segments===1);
    const key=samples+' '+formats.join(' ')+' '+config.additive+' '+oit+' '+strip;
    if(!pipelines.has(key)){
      const color={operation:'add',srcFactor:'src-alpha',dstFactor:config.additive?'one':'one-minus-src-alpha'};
      const alpha={operation:'add',srcFactor:'one',dstFactor:'one-minus-src-alpha'};
      const sum={operation:'add',srcFactor:'one',dstFactor:'one'};
      const targets=formats.map((format,i)=>oit?{format,blend:{color:sum,alpha:sum}}:
          i?{format,writeMask:0}:{format,blend:{color,alpha}});
      const pipe=d.createRenderPipeline({layout:'auto',vertex:{module:drawModule,entryPoint:strip?'quad':'draw'},
        fragment:{module:drawModule,entryPoint:oit?'weighted':'shade',targets},
        primitive:{topology:strip?'triangle-strip':'triangle-list'},multisample:{count:samples},
        depthStencil:{format:'depth32float',depthWriteEnabled:false,depthCompare:'greater'}});
      pipelines.set(key,pipe);
    }
    const pipe=pipelines.get(key);
    pass.setPipeline(pipe);pass.setBindGroup(0,bind(pipe,[view,items,external??blank,mesh,null,null,null,null,externalColor??blank,history??blank,...drawing.map(s=>s.buffer)]));
    pass.draw(strip?4:config.mesh?config.mesh.length/3:6*(history?config.segments:1),instances);
    updateAnnotation();
  }
  async function download(encoder,src,offset,bytes,append=[]) {
    const staging=d.createBuffer({size:bytes+append.length*16,usage:G.MAP_READ|G.COPY_DST});
    try {
      encoder.copyBufferToBuffer(src,offset,staging,0,bytes);
      append.forEach(({buffer,offset,size=16},i)=>encoder.copyBufferToBuffer(buffer,offset,staging,bytes+i*16,size));
      q.submit([encoder.finish()]);
      await staging.mapAsync(GPUMapMode.READ);
      return staging.getMappedRange().slice(0);
    }finally{staging.destroy();}
  }
  function unpack(bytes,offset=0) {
    const a=new Float32Array(bytes,offset),u=new Uint32Array(bytes,offset);
    return {id:u[12],generation:u[13],data:u[14],flags:u[15],position:Array.from(a.subarray(0,3)),
      age:a[3],velocity:Array.from(a.subarray(4,7)),life:a[7],color:Array.from(a.subarray(8,12)),
      radius:a[16],scale:a[17],spin:a[18],angle:a[19],tail:Array.from(a.subarray(20,23))};
  }
  async function track(id){
    guard();const slot=uint(id-base,'id',n-1),v=screen;
    const overrides=[external,externalColor].filter(Boolean).map(buffer=>({buffer,offset:slot*16}));
    const hasPos=!!external,hasColor=!!externalColor,first=stride+overrides.length*16;
    for(const s of streams)overrides.push({buffer:s.buffer,offset:slot*s.width*4,size:s.width*4});
    const bytes=await download(d.createCommandEncoder(),items,slot*stride,stride,overrides);
    if(hasPos)new Float32Array(bytes,0,3).set(new Float32Array(bytes,stride,3));
    if(hasColor) {
      const c=new Float32Array(bytes,stride+(hasPos?16:0),4);
      new Float32Array(bytes,32,4).set([Math.max(0,c[0]),Math.max(0,c[1]),Math.max(0,c[2]),Math.max(0,Math.min(1,c[3]))]);
    }
    const hit=unpack(bytes);
    streams.forEach(({key},j)=>{
      const at=first+j*16;
      if(key==='data'||key==='flags')hit[key]=new Uint32Array(bytes,at,1)[0];
      if(key==='radii')hit.radius=Math.max(0,new Float32Array(bytes,at,1)[0]);
      if(key==='scales')hit.scaleXYZ=Array.from(new Float32Array(bytes,at,3));
      if(key==='rotations')hit.rotation=Array.from(new Float32Array(bytes,at,4));
    });
    if(hit.age<0||(hit.life>0&&hit.age>=hit.life))return null;
    if(v) {
      const m=v.frame,p=hit.position;
      const row=i=>m[i]*p[0]+m[i+1]*p[1]+m[i+2]*p[2]+m[i+3];
      const z=row(8),depth=row(12);
      hit.x=(0.5+0.5*row(0)/depth)*v.width;hit.y=(0.5-0.5*row(4)/depth)*v.height;hit.depth=depth;
      hit.inFrame=depth>0&&z>=0&&z<=depth&&hit.x>=0&&hit.x<v.width&&hit.y>=0&&hit.y<v.height;
    }
    return hit;
  }
  function annotate(id,node,{generation=null,label}={}) {
    select(id,generation);
    if(annotation)annotation.node.hidden=true;
    annotation=!id?null:{id,generation,node,pending:false,label};
    updateAnnotation();
  }
  function updateAnnotation(){
    const a=annotation;
    if(!a||a.pending||!screen)return;
    const {width,height}=screen;
    a.pending=true;
    track(a.id).then(hit=>{
      if(a!==annotation)return;
      const e=a.node;
      e.hidden=!hit?.inFrame||(a.generation!=null&&hit.generation!==a.generation);
      if(!e.hidden) {
        e.textContent=String(a.label?a.label(hit):hit.data);
        e.style.position='absolute';e.style.left=100*hit.x/width+'%';e.style.top=100*hit.y/height+'%';
      }
    }).catch(()=>{if(a===annotation)a.node.hidden=true;}).finally(()=>{a.pending=false;});
  }
  async function search(opts,point,nearest){
    guard();if(!screen)throw Error('cloud query requires a rendered view');
    const {rect=[0,0,screen.width,screen.height],polygon=[],depth=[0,3e38],
      flags=0,data=[0,4294967295],alpha=0.01,through=false}=opts;
    const limit=nearest?1:uint(opts.limit??Math.min(4096,n),'limit',1048576);
    const slots=Math.max(1,Math.min(n,limit));
    if(polygon.length>32||(polygon.length>0&&polygon.length<3))throw RangeError('cloud polygons require 3 to 32 corners');
    const area=tuple(rect,4,'rect'),z=tuple(depth,2,'depth');
    if(area[0]>area[2]||area[1]>area[3]||z[0]>z[1]||data[0]>data[1])throw RangeError('cloud query bounds are inverted');
    const a=new Float32Array(36*4),u=new Uint32Array(a.buffer);
    a.set(point?tuple(point,2,'point'):area);
    u.set([uint(data[0]),uint(data[1]),uint(flags)],4);
    a.set([point?1:0,...z,value(alpha,'alpha',0,1),screen.depth&&!through?1:0],7);
    for(let i=0;i<polygon.length;i++)a.set(tuple(polygon[i],2,'corner'),16+i*4);
    const count=refresh();
    stats.queries++;
    if(!count)return {hits:[],total:0,truncated:false};
    a.set([polygon.length,count,nearest?1:0],12);
    if(!find){
      const searchModule=d.createShaderModule({code:cloudShader(cloudSearch,streams,true)});
      find=compute(searchModule,'search');reduce=compute(searchModule,'reduce');
    }
    const params=buf(a.byteLength,G.UNIFORM);
    const out=buf(16+slots*resultSize);
    const winners=buf(Math.ceil(count/128)*8);
    try{
      q.writeBuffer(params,0,a);
      const encoder=d.createCommandEncoder();
      const args=[view,items,external??blank,mesh,screen.depth??clearView,params,out,winners,
        externalColor??blank,history??blank,...queryStreams(encoder)];
      const p=encoder.beginComputePass();
      run(p,find,bind(find,args),count);
      if(nearest)run(p,reduce,bind(reduce,args),128);
      p.end();
      const bytes=await download(encoder,out,0,out.size);
      const total=new Uint32Array(bytes)[0],hits=[];
      for(let i=0;i<Math.min(total,limit);i++){
        const offset=16+resultSize*i;
        const [x,y,depth,alpha]=new Float32Array(bytes,offset+stride,4);
        hits.push({...unpack(bytes,offset),x,y,depth,alpha});
      }
      hits.sort((a,b)=>a.depth-b.depth||a.id-b.id);
      return {hits,total,truncated:total>limit};
    }finally{drop(out);drop(winners);drop(params);}
  }
  async function snapshot(){
    guard();
    const snap={count:n,baseId:base,config:structuredClone(config),selected:selected&&{...selected},steps:stats.steps,elapsed};
    let flag;
    [snap.particles,snap.history,flag]=await Promise.all([
      download(d.createCommandEncoder(),items,0,n*stride),
      history?download(d.createCommandEncoder(),history,0,history.size):null,
      pressure?download(d.createCommandEncoder(),pressure,4,4):null
    ]);
    if(flag)snap.contactOverflow=new Uint32Array(flag)[0];
    else if(direct)snap.contactOverflow=0;
    return snap;
  }
  function restore(snap){
    guard();
    if(snap.count!==n||snap.baseId!==base||!(snap.particles instanceof ArrayBuffer)||snap.particles.byteLength!==stride*n)
      throw RangeError('incompatible cloud snapshot');
    uint(snap.steps,'snapshot steps',Number.MAX_SAFE_INTEGER);value(snap.elapsed,'snapshot time',0);
    if(snap.selected){
      uint(snap.selected.id-base,'id',n-1);if(snap.selected.generation!=null)uint(snap.selected.generation);
    }
    const cfg=snap.config;
    if(cfg.trail>0&&!cfg.mesh&&(cfg.segments>1||external)&&
       (!(snap.history instanceof ArrayBuffer)||snap.history.byteLength!==n*16*cfg.segments))
      throw RangeError('incompatible cloud ribbon snapshot');
    if(pressure)uint(snap.contactOverflow,'contact status',1);
    configure(snap.config);
    if(pressure){
      epoch++;dirtyCheck=false;stats.contactOverflow=snap.contactOverflow;
      q.writeBuffer(pressure,0,new Uint32Array([0,snap.contactOverflow]));
    }
    select(snap.selected?.id,snap.selected?.generation);
    if(history)q.writeBuffer(history,0,snap.history);
    q.writeBuffer(items,0,snap.particles);
    stats.steps=snap.steps;elapsed=snap.elapsed;
  }
  function destroy(){
    if(disposed)return;
    disposed=true;
    if(annotation)annotation.node.hidden=true;
    annotation=null;
    for(const b of owned)drop(b);
    fallback.destroy();pipelines.clear();
  }
  stats.density=config.density;
  reset();
  return {stats,get additive(){return config.additive;},reset,configure,budget,step,write,bindPositions,bindColors,bindField,bindChannels,draw,/*cloudrays:start*/reflectCloud,/*cloudrays:end*/
    select,track,annotate,query:(o={})=>search(o,null,false),
    layers:(x,y,o={})=>search(o,[x,y],false),
    async pick(x,y,o={}){return (await search(o,[x,y],true)).hits[0]??null;},
    snapshot,restore,destroy};
}
