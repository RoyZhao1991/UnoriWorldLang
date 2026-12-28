// Shared WGSL definitions for raster, picking and secondary rays.
// Only closed, internal bindings vary. No runtime WGSL parsing or renaming.
function pointKernels(hash,footprint,segments){
  return {
    random:`fn ${hash}(x:u32)->u32 {
  var r=x; r=(r^(r>>16u))*0x7feb352du; r=(r^(r>>15u))*0x846ca68bu;
  return r^(r>>16u);
}
`,
    coverage:`fn ${footprint}(x:vec2f,p:vec2f,t:vec2f,r:f32,k:u32)->f32 {
  let d=t-p;
  let raw=dot(d,x-p)/max(1e-9,dot(d,d));
  if(k>0u && raw<=0.0){return 0.0;}
  let u=saturate(raw);
  let dist=length(x-(p+u*d))/max(1e-6,r);
  return (1.0-smoothstep(0.2,1.0,dist))*(1.0-0.94*(f32(k)+u)/max(1.0,${segments}));
}
`
  };
}
export const primary=pointKernels('scramble','coverage','F[7].y');
export const secondary=pointKernels('cloudHash','cloudCoverage','cloudTree[1].y');

export const cloudRecord = `
struct Item {
  p:vec4f, v:vec4f, tint:vec4f, ids:vec4u, shape:vec4f, tail:vec4f
}
${primary.random}fn random(x:u32)->f32 {return f32(scramble(x)>>8u)*(1.0/16777216.0);}
`;

export const projectionBody = `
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
${primary.coverage}fn rotateY(p:vec3f,angle:f32)->vec3f {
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

export const cloudProjection = cloudRecord + projectionBody;
