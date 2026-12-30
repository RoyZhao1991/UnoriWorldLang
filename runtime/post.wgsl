// Ambient occlusion + sun shafts at half resolution, bloom chain and final grade.
@group(0) @binding(0) var<uniform> F: array<vec4f, 28>;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var src: texture_2d<f32>;
@group(0) @binding(3) var aux: texture_2d<f32>;
@group(0) @binding(4) var bloomTex: texture_2d<f32>;
@group(0) @binding(5) var zTex: texture_2d<f32>; // resolved view distance and optional local ray
@group(0) @binding(6) var shadowMap: texture_depth_2d_array;
@group(0) @binding(7) var shadowCmp: sampler_comparison;
/*display*/
struct Full { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn fullscreen(@builtin(vertex_index) i: u32) -> Full { let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); return Full(vec4f(p * 2.0 - 1.0, 0.0, 1.0), vec2f(p.x, 1.0 - p.y)); }
fn ign(p: vec2f) -> f32 { return fract(52.9829189 * fract(dot(p, vec2f(0.06711056, 0.00583715)))); }
fn ray_dir(uv: vec2f) -> vec3f { let n = uv * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0); return F[7].xyz + F[5].xyz * n.x + F[6].xyz * n.y; }
// Two half-floats preserve sub-millimetre contact detail even at distance.
fn view_z(cell:vec2i)->f32 {
  // 62000 rounds to 62016 in the normal rg16float distance attachment.
  if (EMPTY_DEPTH) { return 62016.0; }
  let data=textureLoad(zTex,cell,0);
  return select(data.x+data.y,data.x,SCREEN_RAYS);
}

// Equal radial strata reserve samples for close contacts, even when the
// outer disc spans a large surface. Rotate all taps together per pixel.
const DISC = array<vec2f, 10>(
  vec2f(0.050000000, 0.000000000),
  vec2f(-0.110605332, 0.101323544),
  vec2f(0.021856431, -0.249042760),
  vec2f(0.212953601, 0.277760263),
  vec2f(-0.443121068, -0.078381878),
  vec2f(0.464065413, -0.295200428),
  vec2f(-0.168742799, 0.627714798),
  vec2f(-0.345680267, -0.665586323),
  vec2f(0.798423101, 0.291582838),
  vec2f(-0.878128279, 0.362478586));

fn in_cascade(c:vec3f) -> bool {
  return max(abs(c.x),abs(c.y))<0.99 && c.z<1.0;
}
fn projection(m:u32, p:vec4f) -> vec3f {
  return vec3f(dot(F[m],p),dot(F[m+1u],p),dot(F[m+2u],p));
}
@fragment fn half_fs(i: Full) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(zTex));
  let center=floor(i.uv*size); let at=(center+0.5)/size; let z = view_z(vec2i(center));
  let dir = ray_dir(at); let j = ign(i.pos.xy); var ao = 1.0;
  if (z < 150.0) {
    // The affine ray differentials also reconstruct the four neighbouring
    // positions. Subtract depth before scaling to avoid cancellation far away.
    let ux=(2.0/size.x)*F[5].xyz;
    let uy=(-2.0/size.y)*F[6].xyz;
    let xy=vec2i(center); let hi=vec2i(size)-1;
    let zr=view_z(min(xy+vec2i(1,0),hi)); let zl=view_z(max(xy-vec2i(1,0),vec2i(0)));
    let zu=view_z(max(xy-vec2i(0,1),vec2i(0))); let zd=view_z(min(xy+vec2i(0,1),hi));
    let right=abs(zr-z)<abs(zl-z); let above=abs(zu-z)<abs(zd-z);
    let ddx=ux*select(zl,zr,right)+dir*select(z-zl,zr-z,right);
    let ddy=dir*select(z-zd,zu-z,above)-uy*select(zd,zu,above);
    let n = normalize(cross(ddx, ddy)); let radius = clamp(z * 0.06, 0.35, 1.6); let sr = min(radius / (z * length(F[6].xyz)) * 0.5, 0.15)*size.y; var occ = 0.0;
    let turn = j * 6.2831853; let cs = vec2f(cos(turn), sin(turn)); let ex = vec2f(cs.x, cs.y) * sr; let ey = vec2f(-cs.y, cs.x) * sr;
    let falloff=1.0/(radius*1.2);
    for (var k = 0; k < 10; k++) {
      let o = DISC[k];
      // Work in integer pixel space. The position is evaluated at the
      // same texel centre as the load, even on a sloping plane.
      let cell=clamp(center+round(ex*o.x+ey*o.y),vec2f(0.0),size-1.0);
      let step=cell-center;
      let sampleZ=view_z(vec2i(cell));
      let d=dir*(sampleZ-z)+(ux*step.x+uy*step.y)*sampleZ;
      let len2=dot(d,d);
      let inv=inverseSqrt(max(len2,1e-8));
      occ+=max(dot(n,d)*inv-0.12,0.0)*(1.0-smoothstep(0.0,1.0,len2*inv*falloff-1.0/3.0));
    }
    ao = mix(clamp(1.0 - occ * 0.2, 0.0, 1.0), 1.0, smoothstep(90.0, 150.0, z));
  }
  var shaft = 0.0; let g = F[11].z;
  if (SHAFTS && g > 0.0) {
    let len=length(dir); let far=min(z,F[23].w*0.95);
    let mu=dot(dir/len,F[8].xyz);
    let den=max(0.04,1.64-1.6*mu);
    let scale=g*0.01*(0.126*inverseSqrt(den)/den+0.03)*far*len;
    // Stratify along the path. The optical contribution bounds the error
    // of the visibility integral. Concentrate work on bright, long rays.
    let peak=max(F[9].x,max(F[9].y,F[9].z));
    let bins=clamp(ceil(sqrt(peak*scale)*12.0),1.0,6.0);
    let steps=i32(bins)*4;
    let inv=1.0/f32(steps);
    let eye=vec4f(F[4].xyz,1.0); let ray=vec4f(dir*far,0.0);
    let a=projection(14u,eye); let da=projection(14u,ray);
    let b=projection(17u,eye); let db=projection(17u,ray);
    let c=projection(20u,eye); let dc=projection(20u,ray);
    let dh=ray.y*F[11].x; let h=(eye.y-F[11].y)*F[11].x;
    // A uniform segment has unit total weight, including at the near plane.
    // Keep opposite subpixel offsets within each two-stratum pair.
    for(var k=0;k<steps;k++){
      let u=(f32(k)+select(j,1.0-j,(k&1)!=0))*inv;
      let near=a+da*u;let mid=b+db*u;let outer=c+dc*u;
      let useNear=in_cascade(near);let useMid=in_cascade(mid);
      let pos=select(select(outer,mid,useMid),near,useNear);
      let level=select(select(2,1,useMid),0,useNear);
      let sample=textureSampleCompareLevel(shadowMap,shadowCmp,pos.xy*vec2f(0.5,-0.5)+0.5,level,pos.z-0.001);
      shaft+=select(1.0,sample,useNear||useMid||in_cascade(outer))*exp(-max(h+dh*u,0.0));
    }
    shaft*=scale*inv;
  }
  return vec4f(ao, min(z, 6e4), shaft, 1.0);
}
@fragment fn blur_fs(i: Full) -> @location(0) vec4f {
  let s = (4.0/3.0) / vec2f(textureDimensions(src));
  let c=textureLoad(src,vec2i(i.pos.xy),0);
  var w=4.0004; var a=c.xz*w;
  // Same 5x5 support and flat-depth weights [1,2,2,2,1], grouped
  // into three bilinear footprints per axis. Range weights stay bilateral.
  let inv=1.0/(c.y*0.04+0.02);
  for (var y=-1; y<=1; y++) { for(var x=-1; x<=1; x++) {
    if(x==0 && y==0){continue;}
    let t=textureSampleLevel(src,smp,i.uv+vec2f(f32(x),f32(y))*s,0.0);
    let k=(exp(-abs(t.y-c.y)*inv)+1e-4)*f32((2+abs(x))*(2+abs(y)));
    a+=t.xz*k; w+=k;
  }}
  return vec4f(a.x / w, c.y, a.y / w, 1.0);
}
@fragment fn down_fs(i: Full) -> @location(0) vec4f {
  let s = 1.0 / vec2f(textureDimensions(src)); var c = vec3f(0.0); var w = 0.0;
  // Four bilinear reads integrate the 3x3 tent. Tame outliers per footprint.
  for (var y = 0; y < 2; y++) { for (var x = 0; x < 2; x++) {
    let uv = i.uv + (vec2f(f32(x),f32(y))-0.5) * s;
    let t = clamp(textureSampleLevel(src,smp,uv,0.0).rgb,vec3f(0.0),vec3f(200.0));
    let k = 1.0 / (1.0 + 0.25 * max(t.r, max(t.g, t.b)));
    c += t*k; w += k;
  }}
  return vec4f(c / w, 1.0);
}
// Resolve every remaining frequency band in one additive pass. The
// texture view starts at mip 1. Level 0 stays in the render target.
@fragment fn up_fs(i: Full) -> @location(0) vec4f {
  var radiance=vec3f(0.0);
  // Trilinear LOD k+1/2 gives half the sum of two bilinear bands.
  let count=textureNumLevels(src);
  for(var n=1u;n<count;n+=2u){
    radiance+=2.0*textureSampleLevel(src,smp,i.uv,f32(n)-0.5).rgb;
  }
  if(count%2u!=0u){radiance+=textureSampleLevel(src,smp,i.uv,f32(count-1u)).rgb;}
  return vec4f(radiance,1.0);
}
@fragment fn sky_copy(i: Full) -> @location(0) vec4f { return textureLoad(src, vec2i(i.pos.xy), 0); }
@fragment fn copy_fs(i: Full) -> @location(0) vec4f { return textureSampleLevel(src, smp, i.uv, 0.0); }
// Octahedral unit sphere. A folded border keeps bilinear footprints
// continuous across the four mirrored edges without longitude or poles.
fn probe_uv(d:vec3f)->vec2f {
  let a=d.xy/max(dot(abs(d),vec3f(1.0)),1e-12);
  let b=(1.0-abs(a.yx))*select(vec2f(-1.0),vec2f(1.0),a>=vec2f(0.0));
  return vec2f(0.5)+select(a,b,d.z<0.0)*0.4375;
}
fn probe_dir(uv:vec2f)->vec3f {
  let a=(uv-0.5)*(16.0/7.0);
  let b=select(a,vec2f(2.0*sign(a.x)-a.x,-a.y),abs(a.x)>1.0);
  let q=select(b,vec2f(-b.x,2.0*sign(b.y)-b.y),abs(b.y)>1.0);
  let z=1.0-abs(q.x)-abs(q.y);
  return normalize(vec3f(q+select(vec2f(min(z,0.0)),vec2f(-min(z,0.0)),q<vec2f(0.0)),z));
}
@fragment fn filter_env(i:Full)->@location(0) vec4f {
  let level=textureNumLevels(src);
  let n=probe_dir(i.uv);
  let t=normalize(cross(n,select(vec3f(0,0,1),vec3f(0,1,0),abs(n.z)>0.95)));
  let b=cross(n,t);
  var c=vec3f(0.0);var weight=0.0;
  // The first four bands importance sample the GGX half vector.
  // Band 5 integrates cosine irradiance. Band 6 is the spherical mean.
  let diffuse=level==5u;let mean=level==6u;
  let steps=array<u32,6>(8u,16u,32u,64u,128u,256u)[level-1u];
  let rough=f32(level)/(10.0-f32(level));
  let a2=rough*rough*rough*rough;
  var pair=vec2f(1.0,0.0);
  for(var k=0u;k<steps;k++){
    let u=(f32(k)+0.5)/f32(steps);
    // Conditional GGX CDF restricted to the upper hemisphere (N=V).
    let q=a2*u/(1.0-u+a2);
    let z=select((1.0-q)/(1.0+q),sqrt(1.0-u),diffuse);
    let cosL=select(z,1.0-2.0*u,mean);
    let d=n*cosL+(t*pair.x+b*pair.y)*sqrt(max(0.0,1.0-cosL*cosL));
    let w=select(z,1.0,diffuse||mean);
    let lod=min(2.0,max(0.0,f32(level)-2.0));
    c+=textureSampleLevel(src,smp,probe_uv(d),lod).rgb*w;
    weight+=w;
    pair=vec2f(-0.73736888*pair.x-0.67549029*pair.y,0.67549029*pair.x-0.73736888*pair.y);
  }
  return vec4f(c/weight,1.0);
}
fn aces(v: vec3f) -> vec3f { // Hill ACES fit
  let a = mat3x3f(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * v; let b = (a * (a + 0.0245786) - 0.000090537) / (a * (0.983729 * a + 0.4329510) + 0.238081);
  return clamp(mat3x3f(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * b, vec3f(0.0), vec3f(1.0));
}
// occlusion and shafts upsampled from the half-resolution texels at a similar depth, so they stop at silhouettes
fn half_at(uv: vec2f, z: f32) -> vec2f {
  // The sampler clamps all four neighbours. Gather order is BL, BR, TR, TL.
  let f=fract(uv*vec2f(textureDimensions(aux))-0.5);
  let depth=textureGather(1,aux,smp,uv);
  let b=vec4f(1.0-f.x,f.x,f.x,1.0-f.x)*vec4f(f.y,f.y,1.0-f.y,1.0-f.y);
  let g=(b+1e-3)*(exp(-abs(depth-z)/(z*0.04+0.02))+1e-4);
  let w=g/dot(g,vec4f(1.0));
  let ao=dot(textureGather(0,aux,smp,uv),w);
  if (SHAFTS) {return vec2f(ao,dot(textureGather(2,aux,smp,uv),w));}
  return vec2f(ao,0.0);
}
// Camera-relative layers of short exposure streaks, depth clipped. No
// meshes, shadow casters or draws per drop. Advection is in world space.
fn rain(uv:vec2f, z:f32, layer:f32) -> f32 {
  if(z<layer){return 0.0;}
  let p = F[4].xyz + ray_dir(uv)*layer;
  // Visible centres have r.y >= .64. Cull only outside the union of
  // all possible streaks, with an outward margin for float rounding.
  let y=(p.y+F[4].w*7.4)*0.79;
  let v=fract(y);
  const cutoff=0.64;
  const spread=8.1;
  if(v<0.18+0.64*cutoff-1.0/spread-1e-5 || v>0.82+1.0/spread+1e-5){return 0.0;}
  let right = normalize(F[5].xyz);
  let q = vec2f((dot(p,right)+p.y*0.095)*7.8,y);
  let id = floor(q);
  let rnd = fract(vec3f(id.xyx)*vec3f(0.1031,0.1030,0.0973));
  let h = rnd + dot(rnd,rnd.yzx+33.33);
  let r = fract((h.xx+h.yz)*h.zy);
  let delta = abs(fract(q)-mix(vec2f(0.18),vec2f(0.82),r));
  let mask = saturate(1.0-delta.x*max(7.0,34.0/layer))*saturate(1.0-delta.y*spread);
  return mask*step(cutoff,r.y);
}
/*local-reflection*/
// One bounce from this frame. The HDR pyramid contains direct and
// environment lighting, before any local ray correction or final grading.
@group(1) @binding(0) var coupling:texture_2d<f32>;
@group(1) @binding(1) var radiance:texture_2d<f32>;
@group(1) @binding(2) var distant:texture_2d<f32>;
@group(1) @binding(3) var trilinear:sampler;
/*volume*/
@group(1) @binding(4) var<uniform> volumes:array<vec4f,49>;
// On a miss or near an edge, intersect a bounded set of analytic world
// volumes. Direction is unit length. Works for origins inside enclosures.
fn local_volume(uv:vec2f,z:f32,chart:vec3f,dir:vec3f)->vec3f {
  let origin=F[4].xyz+ray_dir(uv)*z;
  let inv=select(vec3f(-1.0),vec3f(1.0),dir>=vec3f(0.0))/max(abs(dir),vec3f(1e-7));
  var best=1e25;
  var signal=vec3f(0.0);
  var coverage=0.0;
  for(var i=1u;i<=3u*u32(volumes[0].x);i+=3u){
    let center=volumes[i];
    let offset=center.xyz-origin;
    let extent=volumes[i+1].xyz;
    let cone=max(0.0001,length(offset)*max(chart.z*chart.z,1.0/F[6].w));
    var alpha=1.0;
    var near:f32;
    var far:f32;
    if(center.w>0.0){
      let t=dot(offset,dir);
      let miss=offset-dir*t;
      let radial=length(miss);
      if(radial>=center.w+cone){continue;}
      alpha=smoothstep(-cone,cone,center.w-radial)*min(1.0,center.w*center.w/(cone*cone));
      let s=sqrt(max(0.0,center.w*center.w-radial*radial));
      near=t-s; far=t+s;
    }else{
      let a=(offset-extent-cone)*inv;let b=(offset+extent+cone)*inv;
      let lo=min(a,b);let hi=max(a,b);
      near=max(lo.x,max(lo.y,lo.z));far=min(hi.x,min(hi.y,hi.z));
      if(far<near){continue;}
      // Compare against the three projected edge normals, not the
      // thickness of the slab: even a thin head-on panel can fill a ray.
      let ad=abs(dir);
      let span=ad.yzx*extent.zxy+ad.zxy*extent.yzx;
      let norm2=dir.yzx*dir.yzx+dir.zxy*dir.zxy;
      let gap=select(vec3f(-1e20),(abs(cross(dir,offset))-span)*inverseSqrt(max(norm2,vec3f(1e-12))),norm2>vec3f(1e-12));
      let distance=max(gap.x,max(gap.y,gap.z));
      let face=extent.yzx*extent.zxy;
      let area=dot(ad,face);
      alpha=(1.0-smoothstep(-cone,cone,distance))*min(1.0,area/(cone*cone));
      if(alpha<=0.0){continue;}
    }
    let t=select(far,near,near>0.0001);
    if(t>0.0001 && t<best){
      best=t;signal=volumes[i+2].xyz;
      coverage=alpha;
    }
  }
  if(coverage==0.0){return vec3f(0.0);}
  let sky=textureSampleLevel(distant,trilinear,chart.xy,10.0*chart.z/(1.0+chart.z)).rgb*F[8].w;
  return (signal-sky)*coverage;
}
/*end-volume*/
fn bounce_light(uv:vec2f,opaqueZ:f32)->vec3f {
  let sz=vec2f(textureDimensions(zTex));let xy=vec2i(uv*sz);
  let energy=textureLoad(coupling,xy,0);
  if(all(energy.rgb==vec3f(0.0)) || (energy.w>=0.0 && energy.w<0.99)){return vec3f(0.0);}
  let z=select(opaqueZ,-energy.w,energy.w<0.0);
  let chart=textureLoad(zTex,xy,0).yzw;
  let dir=probe_dir(chart.xy);
  let ray=vec3f(dot(F[0].xyz,dir)*0.5,-dot(F[1].xyz,dir)*0.5,dot(F[3].xyz,dir));
  let delta=ray.xy-ray.z*(uv-0.5);
  var stride=max(z*0.009,3.0*z/max(1.0,length(delta*sz)));
  var gap=0.0;
  var t=0.0;
  for(var k=0;k<10;k++){
    t+=stride;
    let w=z+t*ray.z;
    if(w<=0.0){break;}
    let p=uv+delta*(t/w);
    let edge=0.5-max(abs(p.x-0.5),abs(p.y-0.5));
    if(edge<=0.0){break;}
    let dz=w-textureLoad(zTex,vec2i(p*sz),0).x;
    if(dz>=0.0){
      if(gap>=0.0 || dz>max(0.004*w,0.8*stride)){break;}
      let h=t-stride*dz/(dz-gap);
      let pos=uv+delta*(h/(z+h*ray.z));
      let rough=chart.z;
      let sharp=textureSampleLevel(src,smp,pos,0.0).rgb;
      // Project the GGX cone into pixels at the hit. The first radiance
      // mip spans four input pixels. Near hits remain sharp at any FOV.
      let radius=rough*rough*h*sz.y/max(0.0001,length(F[6].xyz)*(z+h*ray.z));
      var resolved=sharp;
      if(radius>1.0){
        let cone=textureSampleLevel(radiance,trilinear,pos,max(0.0,log2(radius)-2.0)).rgb;
        resolved=mix(sharp,cone,smoothstep(1.0,4.0,radius));
      }
      let sky=textureSampleLevel(distant,trilinear,chart.xy,10.0*rough/(1.0+rough)).rgb*F[8].w;
      let weight=smoothstep(0.0,0.052,edge);
      let hit=resolved-sky;
      /*volume*/
      if(weight<1.0){return mix(local_volume(uv,z,chart,dir),hit,weight)*energy.rgb;}
      /*end-volume*/
      return hit*energy.rgb*weight;
    }
    gap=dz;
    stride*=1.67;
  }
  var other=vec3f(0.0);
  /*volume*/other=local_volume(uv,z,chart,dir)*energy.rgb;/*end-volume*/
  return other;
}

/*end-reflection*/
/*local-fog*/
// Integrated extinction and premultiplied radiance on the eye segment.
// Each hit occupies a domain in world space, independent of the view.
struct FogRegion {
  center:vec4f, extent:vec4f, color:vec4f, shift:vec4f, shape:vec4f, light:vec4f
}
struct FogList { count:vec4f, regions:array<FogRegion> }
@group(0) @binding(9) var<storage,read> fogList:FogList;
@group(0) @binding(10) var lattice:texture_3d<f32>;
@group(0) @binding(11) var tile3d:sampler;
@group(0) @binding(12) var localAir:texture_2d<f32>;
fn cloud_noise(q:vec3f)->f32 {
  let f=fract(q);
  let uv=(floor(q)+f*f*(3.0-2.0*f)+0.5)/64.0;
  return textureSampleLevel(lattice,tile3d,uv,0.0).r;
}
fn cloud_shadow(x:vec3f)->f32{
  for(var k=0u;k<3u;k++){
    let p=projection(14u+k*3u,vec4f(x,1.0));
    if(in_cascade(p)){
      return textureSampleCompareLevel(shadowMap,shadowCmp,p.xy*vec2f(0.5,-0.5)+0.5,i32(k),p.z-0.0005);
    }
  }
  return 1.0;
}
fn cloud_mask(a:FogRegion,r:vec3f,fade:vec3f)->f32 {
  let h=a.extent.xyz;
  var weight=exp(-a.color.w*max(0.0,r.y+h.y));
  if(a.extent.w>0.0){
    if(a.shape.w>0.0){
      weight*=smoothstep(0.0,1.0,(1.0-length(r/h))*min(h.x*fade.x,min(h.y*fade.y,h.z*fade.z)));
    }else{
      let b=smoothstep(vec3f(0.0),vec3f(1.0),(h-abs(r))*fade);
      weight*=b.x*b.y*b.z;
    }
  }
  if(a.shape.y>0.0){
    let q=r*a.shift.w+a.shift.xyz;
    let u=q-dot(q,vec3f(2.0/3.0));
    let detail=cloud_noise(q.zxy*2.83+5.3)-0.5;
    let fine=cloud_noise(u.yzx*6.57+17.2)-0.5;
    let n=0.5+0.55*(cloud_noise(u+vec3f(detail,-fine,detail+fine)*0.39)-0.5)+0.29*detail+0.16*fine;
    weight*=mix(1.0,smoothstep(0.88,1.12,n+1.24*a.shape.x-0.12),a.shape.y);
  }
  return weight;
}
// Rasterize one conservative footprint per region rather than evaluating
// every particle at every pixel. A volume intersecting the eye plane
// expands to the viewport. The fragment shader clips the actual ray.
struct FogPixel { @builtin(position) pos:vec4f, @location(0) uv:vec2f, @location(1) @interpolate(flat) id:u32 }
@vertex fn mist_vs(@builtin(vertex_index) i:u32,@builtin(instance_index) j:u32)->FogPixel {
  let a=fogList.regions[j];
  let c=vec4f(a.center.xyz,1.0);
  let h=a.extent.xyz;
  let z=dot(c,F[3]);
  let dz=dot(h,abs(F[3].xyz));
  var corner=vec2f(f32(i&1u),f32(i>>1u))*2.0-1.0;
  if(z+dz<=0.0){corner=vec2f(2.0);}
  else if(z>dz){
    let xy=vec2f(dot(c,F[0]),dot(c,F[1]));
    let r=vec2f(dot(h,abs(F[0].xyz)),dot(h,abs(F[1].xyz)));
    let num=xy+corner*r;
    let bound=num/select(vec2f(z+dz),vec2f(z-dz),num*corner>vec2f(0.0));
    corner=clamp(bound+corner*vec2f(2.0)/vec2f(F[5].w,F[6].w),vec2f(-1.0),vec2f(1.0));
  }
  return FogPixel(vec4f(corner,0.0,1.0),corner*vec2f(0.5,-0.5)+0.5,j);
}
@fragment fn mist_fs(i:FogPixel)->@location(0) vec4f{
  let a=fogList.regions[i.id];
  let pixels=vec2f(textureDimensions(zTex));
  let cell=floor(i.uv*pixels);
  let ray=ray_dir((cell+0.5)/pixels);
  let distance=view_z(vec2i(cell))*length(ray);
  let dir=normalize(ray);
  let inv=1.0/select(dir,vec3f(1e-8),abs(dir)<vec3f(1e-8));
  let jitter=0.5+0.16*(ign(i.pos.xy)-0.5);
  let sun=F[8].xyz;
  let mu=dot(dir,sun);
  let c=F[4].xyz-a.center.xyz;
  let h=a.extent.xyz;
  let b0=(-h-c)*inv;
  let b1=(h-c)*inv;
  let near=min(b0,b1);
  let far=max(b0,b1);
  var start=max(max(0.0,near.x),max(near.y,near.z));
  var end=min(min(distance,far.x),min(far.y,far.z));
  if(end<=start){return vec4f(0.0);}
  if(a.shape.w>0.0){
    let o=c/h;
    let d=dir/h;
    let m=dot(d,d);
    let mid=-dot(o,d)/m;
    let foot=o+mid*d;
    let delta=1.0-dot(foot,foot);
    if(delta<=0.0){return vec4f(0.0);}
    let halfLen=sqrt(delta/m);
    start=max(start,mid-halfLen);
    end=min(end,mid+halfLen);
    if(end<=start){return vec4f(0.0);}
  }
  let fade=1.0/max(vec3f(1e-7),min(h,vec3f(a.extent.w)));
  let n=i32(a.light.w);
  let ds=(end-start)/a.light.w;
  let origin=c+dir*(start+ds*jitter);
  let step=dir*ds;
  let shadow=a.light.z>0.0 && a.light.y>0.0 && any(F[9].xyz>vec3f(0.0));
  var depth=0.0;
  var lit=0.0;
  for(var k=0;k<n;k++){
    let r=origin+f32(k)*step;
    let w=cloud_mask(a,r,fade);
    depth+=w;
    if(shadow && w>0.0){lit+=w*cloud_shadow(r+a.center.xyz);}
  }
  if(depth<=0.0){return vec4f(0.0);}
  let g=a.shape.z;
  let den=max(0.0025,1.0+g*g-2.0*g*mu);
  let phase=(1.0-g*g)*inverseSqrt(den)/den;
  // Add optical depths, not particle alpha. Order-independent for the
  // same scattering colour, a mixed-source approximation otherwise.
  let sigma=ds*a.center.w;
  let light=vec3f(depth*F[8].w*a.light.x)+F[9].xyz*(a.light.y*phase*0.25*select(depth,lit,shadow));
  return vec4f(a.color.xyz*sigma*light,sigma*depth);
}
// Bilateral upsampling at depth steps prevents background haze covering
// an object in front of the volume. No atmosphere on screen-space UI.
fn mist_at(uv:vec2f,z:f32)->vec4f {
  let depth=textureGather(1,aux,smp,uv);
  let dz=abs(depth-min(z,6e4));
  let tol=z*0.035+0.015;
  if(all(dz<vec4f(tol))){return textureSampleLevel(localAir,smp,uv,0.0);}
  let f=fract(uv*vec2f(textureDimensions(aux))-0.5);
  let bilinear=vec4f(1.0-f.x,f.x,f.x,1.0-f.x)*vec4f(f.y,f.y,1.0-f.y,1.0-f.y);
  let w=(bilinear+0.001)*exp(-dz/tol);
  let weights=w/max(1e-5,dot(w,vec4f(1.0)));
  return vec4f(dot(textureGather(0,localAir,smp,uv),weights),dot(textureGather(1,localAir,smp,uv),weights),
               dot(textureGather(2,localAir,smp,uv),weights),dot(textureGather(3,localAir,smp,uv),weights));
}
/*end-local-fog*/
// Packed unsigned HDR has a narrower mantissa than binary16. Only the
// high-end clamp needs to reproduce rounding through the half-float image.
@fragment fn stored_limit()->@location(0) vec4f{return vec4f(62000.0);}
override packed_transport:bool=false;
override allow_immersion:bool=true;
override neutral_balance:bool=false;
fn visibility_at(i:Full,z:f32)->vec2f {
  if(SHAFTS || z<150.0){return half_at(i.uv,min(z,6e4));}
  return vec2f(1.0,0.0);
}
/*cached-visibility*/
@group(1) @binding(5) var visibilityMap:texture_2d<f32>;
@fragment fn visibility_fs(i:Full)->@location(0) f32 {
  return visibility_at(i,view_z(vec2i(i.pos.xy))).x;
}
@fragment fn cached_grade_fs(i:Full)->@location(0) vec4f {
  let pixel=vec2i(i.pos.xy);
  let h=vec2f(textureLoad(visibilityMap,pixel,0).x,0.0);
  var z=0.0;
  if (allow_immersion) {z=view_z(pixel);}
  return encode_output(i,false,z,h);
}
/*end-cached-visibility*/
@fragment fn grade_fs(i: Full) -> @location(0) vec4f {
  let z=view_z(vec2i(i.pos.xy));
  return encode_output(i,false,z,visibility_at(i,z));
}
@fragment fn preview_fs(i: Full) -> @location(0) vec4f {
  let z=view_z(vec2i(i.pos.xy));
  return encode_output(i,true,z,visibility_at(i,z));
}
fn encode_output(i: Full, preview:bool, z:f32, h:vec2f) -> vec4f {
  /*coverage*/
  var c=textureLoad(src,vec2i(i.pos.xy),0).rgb;
  if(packed_transport){
    c=min(c,textureLoad(bloomTex,vec2i(0),0).rgb);
  }
  /*dof*/
  // Fixed sampling in the HDR image, before display compositing. Reject
  // nearer occluders on background samples to keep a sharp subject edge.
  let focus=F[25].y;
  if(focus>0.0 && F[25].z>0.0 && display.a<0.001){
    let dimensions=vec2f(textureDimensions(src));
    let blur=min(12.0,F[25].z*dimensions.y/720.0*abs(1.0-focus/max(0.001,z)));
    if(blur>0.45){
      var sum=c;
      var total=1.0;
      for(var sample=0u;sample<10u;sample++){
        let pos=clamp(i.pos.xy+DISC[sample]*blur,vec2f(0.5),dimensions-vec2f(0.5));
        let depth=view_z(vec2i(pos));
        let weight=smoothstep(z*0.87,z*0.99+0.00001,depth);
        sum+=textureSampleLevel(src,smp,pos/dimensions,0.0).rgb*weight;
        total+=weight;
      }
      c=sum/total;
    }
  }
  /*end-dof*/
  /*rays*/
  c = c / max(1.0-display.a,1e-4) * h.x;
  if(F[26].w<=0.0){c+=F[9].xyz*h.y;}
  if (RAIN && F[11].w > 0.0 && F[26].w<=0.0) {
    c += min(F[11].w,1.0) * (rain(i.uv,z,2.1) + rain(i.uv,z,5.7)*0.46) * (F[10].xyz + 0.09);
  }
  // Beer attenuation and integrated in-scatter on the eye segment.
  // The resolved depth includes the exit surface. Never fog the HUD.
  if(allow_immersion && F[26].w>0.0){
    let dir=ray_dir(i.uv);
    let range=length(dir)*z;
    let extinction=F[26].xyz;
    let l=F[8].xyz;
    let towards=saturate(dot(normalize(dir),l));
    // Integrate the illumination at the midpoint of the optically
    // active segment. Downward rays receive less light than upward rays.
    let distance=min(range,2.0/max(0.0001,dot(extinction,vec3f(0.2126,0.7152,0.0722))));
    let depth=max(0.0,F[26].w-0.5*distance*normalize(dir).y);
    let sun=F[9].xyz*exp(-extinction*depth/max(0.15,l.y))*saturate(l.y*2.0);
    let ambient=F[8].w*exp(-extinction*depth)*0.32;
    let source=F[27].xyz*(ambient+sun*(0.22+0.45*towards*towards));
    c=mix(source,c,exp(-extinction*range));
  }
  if(!packed_transport){c = mix(c, textureSampleLevel(bloomTex, smp, i.uv, 0.0).rgb / 5.0, F[12].y);}
  /*local-fog*/
  if(fogList.count.x>0.0){
    let air=mist_at(i.uv,z);
    let transmit=exp(-air.a);
    c=c*transmit+air.rgb*((1.0-transmit)/max(air.a,1e-8));
  }
  /*end-local-fog*/
  if(!neutral_balance){
    c = c * F[12].x * F[13].xyz; c = mix(vec3f(dot(c, vec3f(0.2126, 0.7152, 0.0722))), c, F[12].w);
  }
  c = max(c, vec3f(0.0));
  if (CURVE == 0) { c = aces(c * (1.4 / HEADROOM)) * HEADROOM; }
  else if (CURVE == 1) { c = min(c, vec3f(HEADROOM)); }
  else { c = c / (1.0 + c / HEADROOM); }
  let q = i.uv - 0.5; c *= 1.0 - F[12].z * smoothstep(0.15, 0.95, dot(q, q) * 2.4);
  if(!neutral_balance){c *= 1.0 - F[13].w;}
  c=display.rgb+(1.0-display.a)*c;
  // The scene and display overlays share linear sRGB primaries. Change
  // primaries once, before the common extended sRGB transfer function.
  if (P3 && !preview) {
    c = mat3x3f(0.82246197,0.03319420,0.01708263,
                0.17753803,0.96680580,0.07239744,
                0.0,0.0,0.91051993) * c;
  }
  let s = select(1.055 * pow(c, vec3f(1.0 / 2.4)) - 0.055, c * 12.92, c < vec3f(0.0031308));
  if (HEADROOM > 1.0 && !preview) { return vec4f(s,1.0); }
  return vec4f(s + (ign(i.pos.xy) - 0.5) / 255.0, 1.0);
}
