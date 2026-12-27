// Linked with the material stages and sky by the compiler.
struct Inst { p: vec4f, rot: vec4f, s: vec4f, tint: vec4f }
struct Light { p: vec4f, c: vec4f }
@group(0) @binding(0) var<uniform> F: array<vec4f, 28>;
@group(0) @binding(1) var<uniform> lamps: LightBlock;
struct LightBlock {
  items: array<Light,32>, origin: vec4f, scale: vec4f, slabs: array<vec4u,64>, bounce: array<vec4f,4>
  /*spot*/,cones: array<vec4f,32>/*end-spot*/
}
/*spot*/
// Unit axis points from light to target. A negative cutoff marks ordinary
// lamps. Feather the outer quarter of the cosine range inside the cone.
fn cone_gain(i:u32,toLamp:vec3f)->f32 {
  let cone=lamps.cones[i];
  if(cone.w < -0.5){return 1.0;}
  return smoothstep(cone.w,max(cone.w+1e-6,mix(cone.w,1.0,0.25)),dot(cone.xyz,-toLamp));
}
/*end-spot*/
fn local_lights(pos:vec3f, count:u32)->u32 {
  if (!LOCAL_LIGHTS){return 0u;}
  if (count<=4u) { return (1u<<count)-1u; }
  let coord=(pos-lamps.origin.xyz)*lamps.scale.xyz;
  if(any(coord < vec3f(-0.01)) || any(coord > vec3f(64.01))){return 0u;}
  let cell=vec3u(clamp(coord,vec3f(0.0),vec3f(63.0)));
  return lamps.slabs[cell.x].x & lamps.slabs[cell.y].y & lamps.slabs[cell.z].z;
}
@group(0) @binding(2) var<uniform> U: array<vec4f, U_COUNT>;
@group(0) @binding(3) var<storage, read> insts: array<Inst>;
@group(0) @binding(4) var<storage, read> visible: array<u32>;
@group(0) @binding(5) var<storage, read> morph: array<f32>;
@group(1) @binding(0) var shadowMap: texture_depth_2d_array;
@group(1) @binding(1) var shadowCmp: sampler_comparison;
@group(1) @binding(2) var envMap: texture_2d<f32>;
@group(1) @binding(3) var envSmp: sampler;
@group(1) @binding(4) var mirrorMap: texture_2d<f32>;
@group(1) @binding(8) var ggxTable: texture_2d<f32>;
@group(2) @binding(0) var<uniform> cascade: vec4u;

fn safe_normalize2(v: vec2f) -> vec2f { let l = length(v); return select(vec2f(0.0), v / l, l > 0.0); }
fn safe_normalize3(v: vec3f) -> vec3f { let d=dot(v,v); return v*inverseSqrt(max(d,1e-37)); }
fn safe_normalize4(v: vec4f) -> vec4f { let l = length(v); return select(vec4f(0.0), v / l, l > 0.0); }
fn rot(q: vec4f, v: vec3f) -> vec3f { let t = 2.0 * cross(q.xyz, v); return v + q.w * t + cross(q.xyz, t); }
fn ign(p: vec2f) -> f32 { return fract(52.9829189 * fract(dot(p, vec2f(0.06711056, 0.00583715)))); }

struct VOut { @builtin(position) pos: vec4f, @location(0) world: vec3f, @location(1) normal: vec3f, @location(2) local: vec3f, @location(3) uv: vec2f, @location(4) @interpolate(flat) tint: vec4f /*attr*/ }
struct VIn {
  @builtin(instance_index) ii:u32, @location(0) pos:vec3f,
  @location(1) nrm:vec2f, @location(2) uv:vec2f, @location(3) parent:vec3f,
  @location(4) collapse:u32, @location(5) parentUV:vec2f
}
fn oct_dir(a:vec2f) -> vec3f {
  let z=1.0-abs(a.x)-abs(a.y);
  return normalize(vec3f(a+select(vec2f(-min(0.0,z)),vec2f(min(0.0,z)),a>=vec2f(0.0)),z));
}
fn vertex_base(v: VIn) -> VOut {
  let i = insts[visible[v.ii]]; var o: VOut;
  let level=v.collapse&7u;
  let t = select(0.0, saturate(morph[v.ii]+1.0-f32(level)),level!=0u && level!=7u);
  var normal = oct_dir(v.nrm);
  if(t>0.0) {normal=mix(normal,oct_dir(unpack2x16snorm(v.collapse & 0xfffffff8u)),t);}
  o.local = mix(v.pos,v.parent,t); var point=o.local;
  /*deform*/
  o.world = i.p.xyz + rot(i.rot, point * i.s.xyz); o.normal = normalize(rot(i.rot, normal / max(abs(i.s.xyz), vec3f(1e-5)) * sign(i.s.xyz))); o.uv = mix(v.uv,v.parentUV,t); o.tint = i.tint; return o;
}
fn project(p: vec3f) -> vec4f { let q = vec4f(p, 1.0); return vec4f(dot(F[0], q), dot(F[1], q), dot(F[2], q), dot(F[3], q)); }
fn project_shadow(p: vec3f) -> vec4f { let q = vec4f(p, 1.0); let k = 14u + cascade.x * 3u; return vec4f(dot(F[k], q), dot(F[k + 1u], q), max(dot(F[k + 2u], q), 0.0), 1.0); }

fn shadow_at(world: vec3f, n: vec3f, jitter: f32) -> f32 {
  for (var k = 0u; k < 3u; k++) {
    let m=14u+3u*k;
    let x=F[m]; let y=F[m+1u]; let depth=F[m+2u];
    let q=vec4f(world,1.0);
    let c=vec3f(dot(x,q),dot(y,q),dot(depth,q));
    let edge = 0.985 - jitter * 0.08;
    if (max(abs(c.x), abs(c.y)) < edge && c.z < 1.0) {
      let uv=c.xy*vec2f(0.5,-0.5)+0.5;
      // Receiver-plane PCF. Convert one texel into depth units using the
      // actual cascade projection. Each tap compares against its own plane.
      let texel=F[23][k];
      let r=1024.0*texel;
      let dz=length(depth.xyz);
      let slope=vec2f(dot(x.xyz,n),-dot(y.xyz,n))*r/max(dot(n,F[8].xyz),0.12);
      let bias=(0.18+0.58*(abs(slope.x)+abs(slope.y)))*texel*dz;
      let z=c.z-bias;
      let fade = select(0.0, smoothstep(0.8, 0.98, max(abs(c.x), abs(c.y))), k == 2u);
      var penumbra=0.0; var weight=0.0;
      /*penumbra*/
      // Finite solar disc. Estimate the blocker distance in metres,
      // project its angular radius, and widen the receiver-plane filter
      // only if the source extends beyond the existing tent footprint.
      let angle=F[25].x;
      if(angle>0.0){
        let pixel=vec2i(uv*2048.0);
        let radius=clamp(i32(0.9*angle/texel),2,7);
        let west=textureLoad(shadowMap,pixel-vec2i(radius,0),k,0);
        let east=textureLoad(shadowMap,pixel+vec2i(radius,0),k,0);
        let north=textureLoad(shadowMap,pixel-vec2i(0,radius),k,0);
        let south=textureLoad(shadowMap,pixel+vec2i(0,radius),k,0);
        let plane=vec4f(-slope.x,slope.x,-slope.y,slope.y)*f32(radius)*texel*dz;
        let gaps=max(vec4f(0.0),vec4f(z)+plane-vec4f(west,east,north,south));
        let blocker=dot(gaps,vec4f(1.0))/max(1.0,dot(step(vec4f(0.00001),gaps),vec4f(1.0)));
        let r=min(8.0,angle*blocker/(texel*dz));
        if(r>0.82){
          var sum=0.0;
          let spin=6.2831853*jitter;
          let rotation=mat2x2f(cos(spin),sin(spin),-sin(spin),cos(spin));
          var tap=rotation*vec2f(1.0,0.0);
          for(var j=0;j<12;j++){
            let offset=tap*(r*sqrt((f32(j)+0.5)/12.0));
            sum+=textureSampleCompareLevel(shadowMap,shadowCmp,uv+offset/2048.0,k,z+dot(offset,slope)*texel*dz);
            tap=mat2x2f(-0.737369,0.67549,-0.67549,-0.737369)*tap;
          }
          penumbra=sum/12.0;
          if(r>=2.0){return mix(penumbra,1.0,fade);}
          weight=smoothstep(0.82,2.0,r);
        }
      }
      /*end-penumbra*/
      // Continuous 1:2:1 tent. Four weighted bilinear comparisons cover
      // its 4x4 footprint, including sub-texel movement, without rotation.
      let f=fract(uv*2048.0-0.5);
      let lo=3.0-2.0*f; let hi=1.0+2.0*f;
      let low=(f-1.0)/lo-f; let high=1.0+f/hi-f;
      let a=uv+low/2048.0;
      let b=uv+high/2048.0;
      let qlo=low*slope*(texel*dz);
      let qhi=high*slope*(texel*dz);
      let s0=textureSampleCompareLevel(shadowMap,shadowCmp,a,k,z+qlo.x+qlo.y);
      let s1=textureSampleCompareLevel(shadowMap,shadowCmp,vec2f(b.x,a.y),k,z+qhi.x+qlo.y);
      let s2=textureSampleCompareLevel(shadowMap,shadowCmp,vec2f(a.x,b.y),k,z+qlo.x+qhi.y);
      let s3=textureSampleCompareLevel(shadowMap,shadowCmp,b,k,z+qhi.x+qhi.y);
      let s=lo.y*(lo.x*s0+hi.x*s1)+hi.y*(lo.x*s2+hi.x*s3);
      return mix(mix(s/16.0,penumbra,weight),1.0,fade);
    }
  }
  return 1.0;
}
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
fn env(uv: vec2f, lod: f32) -> vec3f { return textureSampleLevel(envMap, envSmp, uv, lod).rgb; }
// Inverse of r = band / (10 - band). Spend more resolution on gloss.
fn spec_band(r:f32)->f32 { return 10.0*r/(1.0+r); }
// Both the eye ray and the reflected air segment use the same source
// function and path integral. Only the eye segment attenuates screen rays.
const SKY_DISTANCE = 4000.0;
fn air_fraction(y:f32, elevation:f32, dist:f32) -> f32 {
  let k = F[11].x * elevation;
  let h = exp(-F[11].x * max(y - F[11].y, -20.0));
  let t = k * dist;
  var path = dist;
  if(abs(t)>=1e-4){path=(1.0-exp(-clamp(t,-60.0,60.0)))/k;}
  return saturate(1.0 - exp(-F[10].w * h * path));
}
fn air_color(dir: vec3f) -> vec3f {
  let sun = max(dot(dir,F[8].xyz),0.0);
  return F[10].xyz + F[9].xyz * pow5(sun*sun) * 0.08;
}
fn fog(col: vec3f, dir: vec3f, dist: f32) -> vec3f {
  if (!HEIGHT_FOG || F[10].w == 0.0 || F[26].w>0.0) { return col; }
  let a = air_fraction(F[4].y,dir.y,dist);
  if(SCREEN_RAYS){rayWeight*=1.0-a;}
  return mix(col,air_color(dir),a);
}
fn pow5(x:f32)->f32 { let s=x*x; return s*s*x; }
// GGX with height-correlated Smith visibility. Clamp only after summing
// the projected masking lengths so grazing highlights retain their width.
fn lobe(nv:f32,nl:f32,nh:f32,a:f32)->f32 {
  let a2=a*a;
  let d=fma(nh*nh,a2-1.0,1.0);
  let g=vec2f(nv,nl);
  let projected=sqrt(g*g*(1.0-a2)+a2);
  return a2/(6.2831853*d*d*max(1e-5,dot(g.yx,projected)));
}
// Integrated GGX, correlated visibility and directional albedo. The
// compiler packs a 32x32 grid in rg8unorm. No per-frame preintegration.
fn integrated(f0:vec3f,rough:f32,nv:f32)->vec4f {
  let uv=vec2f(sqrt(saturate(nv)),(rough-0.06)/0.94)*(31.0/32.0)+0.5/32.0;
  let eb=textureSampleLevel(ggxTable,envSmp,uv,0.0).rg;
  let bias=eb.y*eb.y;
  let grazing=saturate(50.0*max(f0.r,max(f0.g,f0.b)));
  return vec4f(f0*eb.x+(grazing-f0)*bias,eb.x);
}
// Elliptical GGX and correlated Smith masking share the two slope widths.
// Reversing the signed strength swaps the two axes, conserving their product.
// Rotate and stretch the view once per surface. The projected light and
// half vector share the same two dot products for every area or point light.
struct Liquid { n:vec3f, nv:f32, coverage:f32, rough:f32, depth:vec3f }
fn measured(index:f32,mu:f32)->vec3f{
  let a=clamp(mu,0.0,1.0)*16.0;
  let i=17u*(u32(clamp(index,1.0,6.0))-1u)+u32(floor(a));
  return mix(materialSpectra[i],materialSpectra[min(i+1u,101u)],fract(a));
}
struct LayersBRDF { response:vec2f, water:Liquid, top:vec3f, tv:f32, u:vec3f, b:vec3f, view:vec2f, scale:vec2f, v2:f32, extinction:vec3f, grazing:vec3f, view5:f32 }
fn brushed_lobe(a:f32,l:vec3f,invH:f32,nv:f32,nl:f32,nh:f32,m:LayersBRDF)->f32 {
  let a2=a*a;
  let xy=vec2f(dot(m.u,l),dot(m.b,l));
  let sum=m.view+xy;
  let d=dot(sum*sum,m.scale)*invH+a2*nh*nh;
  let z2=vec2f(nv*nv,nl*nl);
  let projected=sqrt(vec2f(m.v2,dot(xy*xy,m.scale.yx))*a2+z2);
  return a2/(6.2831853*d*d*max(1e-5,dot(vec2f(nl,nv),projected)));
}
// Optical path through an index-1.5 dielectric. Snell refraction
// bounds the path at grazing incidence. Zero absorption folds to 1.
fn film(depth:vec3f,mu:f32,nu:f32)->vec3f {
  let lengths=3.0*inverseSqrt(vec2f(5.0)+4.0*vec2f(mu*mu,nu*nu));
  return exp(-depth*(lengths.x+lengths.y));
}
// Dielectric interface. Film index 4/3 gives F0=1/49 and sin² ratio 9/16.
// The liquid/varnish interface beneath it has F0=1/289.
fn liquid_loss(depth:vec3f,mu:f32,nu:f32)->vec3f {
  let lengths=4.0*inverseSqrt(vec2f(7.0)+9.0*vec2f(mu*mu,nu*nu));
  return exp(-depth*(lengths.x+lengths.y));
}
fn brdf(n:vec3f,v:vec3f,l:vec3f,nv:f32,cosine:f32,diffuse:vec3f,f0:vec3f,rough:f32,coat:f32,finish:f32,spread:f32,wrap:vec3f,fuzz:f32,layers:LayersBRDF)->vec3f {
  let nl=saturate(cosine);
  let sum=v+l;
  let invLen=inverseSqrt(max(dot(sum,sum),1e-14));
  let invH=invLen*invLen;
  let nh=saturate(dot(n,sum)*invLen); let vh=saturate(dot(v,sum)*invLen);
  let grazing=pow5(1.0-vh);
  var f=fma(layers.grazing,vec3f(grazing),f0);
  if(layers.response.x>0.0 && layers.response.y>0.0){
    let baseline=measured(layers.response.x,1.0);
    let schlick=mix(baseline,vec3f(1.0),grazing);
    f=saturate(f+(measured(layers.response.x,vh)-schlick)*layers.response.y);
  }
  // Per-channel diffuse wrap only. Specular never leaks behind the light.
  let projected=max(vec3f(cosine)+wrap,vec3f(0.0));
  let edge=2.0*vh*vh*rough-0.5;
  let fd=(1.0+edge*pow5(1.0-nl))*(1.0+edge*layers.view5);
  var spec:f32;
  if(!BRUSHED || layers.scale.x==1.0){spec=lobe(nv,nl,nh,rough*rough);}
  else {spec=brushed_lobe(rough*rough,l,invH,nv,nl,nh,layers);}
  var base=diffuse*(1.0-f)*fd*projected+f*spec*nl;
  if(FIBRES && fuzz>0.0) {
    let inv=1.0/max(rough,0.15);
    let velvet=(2.0+inv)*pow(max(0.0,1.0-nh*nh),0.5*inv)*0.15915494;
    let fibers=(1.0+wrap)*sqrt(max(vec3f(0.0),diffuse))*velvet*nl/max(4.0*(nl+nv-nl*nv),0.001);
    base=base*(1.0-0.2*fuzz)+fibers*fuzz;
  }
  let water=layers.water;
  if(COATED && coat>0.0){
    let a=min(1.0,finish+spread);
    let tl=saturate(dot(layers.top,l)); let th=saturate(dot(layers.top,sum)*invLen);
    let f=mix(0.04,1.0/289.0,water.coverage);
    let transmission=(1.0-f)*(1.0-f)*(1.0-pow5(1.0-layers.tv))*(1.0-pow5(1.0-tl));
    let fc=coat*(f+(1.0-f)*grazing);
    base=base*mix(vec3f(1.0),transmission*film(layers.extinction,layers.tv,tl),coat)+vec3f(fc*lobe(layers.tv,tl,th,a*a)*tl);
  }
  if(LIQUID && water.coverage>0.0){
    let a=min(1.0,water.rough+spread);
    let tl=saturate(dot(water.n,l)); let th=saturate(dot(water.n,sum)*invLen);
    let transmission=(48.0*48.0/2401.0)*(1.0-pow5(1.0-water.nv))*(1.0-pow5(1.0-tl));
    let fc=water.coverage*((1.0+48.0*grazing)/49.0);
    base=base*mix(vec3f(1.0),transmission*liquid_loss(water.depth,water.nv,tl),water.coverage)+vec3f(fc*lobe(water.nv,tl,th,a*a)*tl);
  }
  return base;
}
/*mapped*/
// Build an orthonormal tangent frame from the final UV chart, even when
// rotated, nonuniformly scaled or mirrored. Degenerate charts stay flat.
fn map_normal(f:S_core_Fragment, uv:vec2f, rg:vec2f, strength:f32)->vec3f {
  let p=f.world_; let normal=f.normal_;
  let dx=dpdx(p); let dy=dpdy(p);
  let u=dpdx(uv); let v=dpdy(uv);
  let det=u.x*v.y-u.y*v.x;
  let dt=(dx*v.y-dy*u.y)*sign(det);
  let t=dt-normal*dot(normal,dt);
  let b=cross(normal,t);
  let hand=sign(dot(b,dy*u.x-dx*v.x)*det);
  let xy=clamp((rg*255.0-128.0)/127.0,vec2f(-1.0),vec2f(1.0));
  let z=sqrt(max(1e-6,1.0-dot(xy,xy)));
  let inv=inverseSqrt(max(1e-30,dot(t,t)));
  let world=normal*z+(t*xy.x+b*(xy.y*hand))*(inv*strength);
  return select(normal,normalize(world),hand!=0.0 && dot(t,t)>1e-30);
}
/*end-mapped*/
// Surface gradient from world differentials. One scalar works across
// arbitrary UV charts, mirrored instances and non-uniform scale.
fn relief(p:vec3f, s:S_core_Surface) -> S_core_Surface {
  let n=safe_normalize3(s.normal_);
  let x=dpdx(p); let y=dpdy(p);
  let u=cross(y,n); let v=cross(n,x);
  let det=dot(x,u);
  let inv=select(0.0,1.0/det,abs(det)>1e-12);
  let h=vec3f(s.height_,s.coat_height_,s.grain_);
  let dx=dpdx(h); let dy=dpdy(h);
  var result=s;
  let top=select(n,s.coat_normal_,dot(s.coat_normal_,s.coat_normal_)>0.0);
  result.normal_=normalize(n-(dx.x*u+dy.x*v)*inv);
  result.coat_normal_=normalize(top-(dx.y*u+dy.y*v)*inv);
  if(dot(s.tangent_,s.tangent_)==0.0){result.tangent_=(dx.z*u+dy.z*v)*inv;}
  return result;
}
// GGX alpha is squared perceptual roughness. Add the variance of
// unresolved geometric slopes over a pixel before evaluating either lobe.
fn normal_variance(n:vec3f)->f32 {
  let dx=dpdx(n);let dy=dpdy(n);
  return min(0.018,(dot(dx,dx)+dot(dy,dy))*(1.0/12.0));
}
fn filtered_width(r:f32, variance:f32)->f32 {
  let a=clamp(r,0.06,1.0);
  return sqrt(sqrt(min(1.0,a*a*a*a+variance)));
}
fn horizon_visibility(ray:vec3f, ng:vec3f, rough:f32)->f32 {
  let width=rough*rough;
  return smoothstep(-max(0.02,width),0.0,dot(ray,ng));
}
// Phase approximation shared by volumes and particulate matter. The
// integral over the sphere is 4 pi, independent of the chosen asymmetry.
// The cubic fit overshoots unity near the upper end of the input
// range. Keep |k| below one by the same margin used in the denominator.
fn phase_k(g:f32)->f32 {return clamp(g*(1.55-0.55*g*g),-0.999,0.999);}
fn phase_gain(k:f32,mu:f32)->f32 {
  let a=max(0.001,1.0-k*mu);
  return (1.0-k*k)/(a*a);
}
/*particle*/
fn suspended(o:VOut,s:S_core_Surface,v:vec3f)->vec3f {
  let k=phase_k(clamp(s.phase_,-0.95,0.95));
  // The coarsest probe band is the spherical mean. A particle has no
  // tangent plane for a varnish, Fresnel reflection or a cosine lobe.
  var light=env(vec2f(0.5),6.0)*F[8].w + irradiance(o.world,vec3f(0.0,1.0,0.0)).rgb;
  let sun=F[8].xyz;
  let visibility=shadow_at(o.world,sun,ign(o.pos.xy));
  light+=F[9].xyz*(0.25*visibility*phase_gain(k,dot(-v,sun)));
  for(var mask=local_lights(o.world,u32(F[9].w));mask!=0u;mask=mask&(mask-1u)){
    let lamp=lamps.items[firstTrailingBit(mask)];
    let delta=lamp.p.xyz-o.world;
    let d2=dot(delta,delta);let r2=lamp.p.w*lamp.p.w;
    if(d2>=r2){continue;}
    let falloff=1.0-(d2/r2)*(d2/r2);
    let mu=dot(-v,delta)*inverseSqrt(max(d2,1e-7));
    light+=lamp.c.xyz/*spot*/*cone_gain(firstTrailingBit(mask),delta*inverseSqrt(max(d2,1e-7)))/*end-spot*/*(0.125*phase_gain(k,mu)*falloff*falloff/(d2+0.35));
  }
  return s.glow_+s.albedo_*light;
}
/*end-particle*/
fn shade(o: VOut, s: S_core_Surface, v: vec3f, distanceToEye: f32, variance:f32) -> vec4f {
  if (s.unlit_) { return vec4f(fog(s.glow_, -v, distanceToEye), 1.0); }
  /*particle*/
  if (s.particle_) {
    if(s.opacity_<=0.0){return vec4f(0.0);}
    return vec4f(fog(suspended(o,s,v),-v,distanceToEye),1.0);
  }
  /*end-particle*/
  let n = normalize(s.normal_); let n1 = max(1.0,s.ior_);
  // A buried dielectric interfaces with the coat rather than air.
  let coatWeight=select(0.0,saturate(s.clearcoat_),COATED);
  let bareFresnel=(n1-1.0)/(n1+1.0); let buried=(n1-1.5)/(n1+1.5);
  let wet=select(0.0,saturate(s.film_weight_),LIQUID);
  let immersed=(3.0*n1-4.0)/(3.0*n1+4.0);
  let dielectric=mix(mix(bareFresnel*bareFresnel,immersed*immersed,wet),buried*buried,coatWeight);
  let slope=saturate(s.film_rough_);
  let extra=wet*0.125*slope*slope*slope*slope;
  let finish=filtered_width(s.coat_rough_,variance+extra);
  // RMS slope proxy for a pair of independent transmissions through
  // a rough varnish (eta 1.5). No extra blur through a polished film.
  let a=clamp(s.coat_rough_,0.0,1.0);
  let scatter=coatWeight*(2.0/9.0)*a*a*a*a;
  let rough=filtered_width(s.rough_,variance+scatter+extra);
  let metal=saturate(s.metal_);
  var spec=s.albedo_;
  if(s.spectrum_>0.0 && metal>0.0){spec=mix(spec,measured(s.spectrum_,1.0),0.78);}
  let f0 = mix(vec3f(dielectric), spec, metal); let ng = normalize(o.normal);
  let wrap=select(vec3f(0.0),saturate(s.scatter_)*(1.0-metal),TRANSLUCENT); let fringe=max(wrap.x,max(wrap.y,wrap.z));
  let fuzz=select(0.0,saturate(s.sheen_)*(1.0-metal),FIBRES); let diffuse=s.albedo_*(1.0-metal); let lambert=diffuse*0.318309886/((1.0+wrap)*(1.0+wrap));
  let nv=saturate(dot(n,v)); let viewCos=max(nv,1e-3);
  let top=select(n,safe_normalize3(s.coat_normal_),dot(s.coat_normal_,s.coat_normal_)>0.0);
  let tv=max(dot(top,v),1e-3);
  let tangent=s.tangent_-n*dot(n,s.tangent_);
  let strength=select(0.0,clamp(s.anisotropy_,-1.0,1.0),dot(tangent,tangent)>1e-10);
  let ratio=1.0-0.9*abs(strength);
  let axisU=safe_normalize3(tangent); let axisV=cross(n,axisU);
  let viewXY=vec2f(dot(v,axisU),dot(v,axisV));
  let scale=select(vec2f(ratio,1.0/ratio),vec2f(1.0/ratio,ratio),strength<0.0);
  let wn=select(top,safe_normalize3(s.film_normal_),dot(s.film_normal_,s.film_normal_)>0.0);
  let water=Liquid(wn,max(dot(wn,v),1e-3),wet,filtered_width(slope,variance),max(s.film_depth_,vec3f(0.0)));
  let layers=LayersBRDF(vec2f(s.spectrum_,metal),water,top,tv,axisU,axisV,viewXY,scale,dot(viewXY*viewXY,scale.yx),max(s.coat_depth_,vec3f(0.0)),(1.0-f0)*saturate(50.0*max(f0.r,max(f0.g,f0.b))),pow5(1.0-viewCos));
  // A single direction for the distant field, tilted toward the view
  // along the broader axis. Local sources use the full elliptical lobe.
  var bent=n;
  if(BRUSHED && strength!=0.0){
    let axis=select(axisU,axisV,strength<0.0);
    bent=normalize(n+axis*(dot(v,axis)*abs(strength)*rough));
  }
  let r = reflect(-v, bent); let un = probe_uv(n); let ur = probe_uv(r); let ambientField = irradiance(o.world, n);
  // Match the first angular moment of the wrapped diffuse lobe.
  // The last two bands are cosine irradiance and the spherical mean.
  let amb = env(un, 5.0+dot(wrap,vec3f(1.0/6.0))) * F[8].w + ambientField.rgb;
  let response=integrated(f0,rough,nv); let fr=response.rgb;
  // A local normal can aim the lobe below the geometric surface. Attenuate
  // its occluded tail. A smooth lobe has a much narrower transition.
  let horizon=horizon_visibility(r,ng,rough);
  let fiberEdge=fuzz*pow5(1.0-nv);
  // An unresolved cavity can return diffuse light from its walls.
  // Sum the geometric series per channel, excluding specular and emission.
  let returned=diffuse*(1.0-fr);
  let escape=saturate(s.ao_);
  let cavity=returned/max(vec3f(1e-4),1.0-(1.0-escape)*saturate(returned));
  var indirect=(cavity+sqrt(max(diffuse,vec3f(0.0)))*fiberEdge*0.35)*amb+
    fr*env(ur,spec_band(rough))*F[8].w*horizon;
  // Return energy lost between microfacets of rough conductors.
  if(metal>0.0){
    let loss=1.0-response.a;
    let avg=f0+(1.0-f0)*(1.0/21.0);
    let multiple=fr*avg*loss/max(vec3f(0.001),1.0-avg*loss);
    indirect+=multiple*amb*metal;
  }
  // Dielectric varnish over a rough base. Reuse the environment pyramid.
  // A literal zero removes the second lobe in materials without a finish.
  if (SCREEN_RAYS && s.scene_reflection_>0.0) {
    rayData=vec3f(ur,rough);
    rayWeight=fr*horizon;
  }
  if (COATED && s.clearcoat_ > 0.0) {
    let f=mix(0.04,1.0/289.0,wet);
    let interfaceF=integrated(vec3f(f),finish,tv).x;
    let fresnel=interfaceF*coatWeight;
    let tr=reflect(-v,top); let visibility=horizon_visibility(tr,ng,finish);
    let transmitted=film(layers.extinction,tv,0.6666667)*((1.0-f)*20.0/21.0);
    let reflected=env(probe_uv(tr),spec_band(finish))*F[8].w;
    let transmittance=mix(vec3f(1.0),transmitted*(1.0-interfaceF),coatWeight);
    indirect=indirect*transmittance+reflected*(visibility*fresnel);
    if (SCREEN_RAYS && s.scene_reflection_>0.0) {
      rayWeight*=transmittance;
      // Only replace the lobe actually traced. Never subtract the top
      // environment from the substrate. Keep the more reflective lobe.
      if(visibility*fresnel>max(rayWeight.x,max(rayWeight.y,rayWeight.z))){
        rayData=vec3f(probe_uv(tr),finish);
        rayWeight=vec3f(visibility*fresnel);
      }
    }
  }
  if(LIQUID && wet>0.0){
    let wr=reflect(-v,wn);
    let fresnel=integrated(vec3f(1.0/49.0),water.rough,water.nv).x;
    let weight=wet*fresnel*horizon_visibility(wr,ng,water.rough);
    let transmission=liquid_loss(water.depth,water.nv,0.6666667)*((1.0-fresnel)*(48.0/49.0)*(20.0/21.0));
    let attenuation=mix(vec3f(1.0),transmission,wet);
    indirect=indirect*attenuation+env(probe_uv(wr),spec_band(water.rough))*(weight*F[8].w);
    if (SCREEN_RAYS && s.scene_reflection_>0.0) {
      rayWeight*=attenuation;
      if(weight>max(rayWeight.x,max(rayWeight.y,rayWeight.z))){
        rayWeight=vec3f(weight);
        rayData=vec3f(probe_uv(wr),water.rough);
      }
    }
  }
  if(SCREEN_RAYS && s.scene_reflection_>0.0){
    rayWeight*=saturate(s.scene_reflection_)*saturate(s.ao_)*ambientField.a*(1.0-smoothstep(0.24,0.56,rayData.z));
  }
  var c = s.glow_ + indirect * (saturate(s.ao_) * ambientField.a); let sun = F[8].xyz; let nl = dot(n, sun);
  if ((nl > -fringe || (coatWeight>0.0 && dot(top,sun)>0.0) || (wet>0.0 && dot(wn,sun)>0.0)) && dot(F[9].xyz, vec3f(1.0)) > 0.0) {
    let visibility=shadow_at(o.world,ng,ign(o.pos.xy));
    if(visibility>0.0){ c += brdf(n, v, sun, viewCos, nl, lambert, f0, rough, coatWeight, finish, 0.0, wrap, fuzz, layers) * F[9].xyz * 3.14159265 * visibility; }
  }
  // Tangent-plane quadrature: two diffusion lengths and an unscattered
  // central sample. Exchange diffuse energy only, leaving glints sharp.
  let radius=clamp(s.diffusion_,vec3f(0.0),vec3f(0.12));
  let reach=max(radius.r,max(radius.g,radius.b));
  if(TRANSLUCENT && fringe>0.0 && reach>0.0 && distanceToEye<21.0){
    let noise=ign(o.pos.xy);
    let ax=select(vec3f(1,0,0),vec3f(0,1,0),abs(ng.y)<0.8);
    let tangentD=normalize(cross(ax,ng));
    let binormal=cross(ng,tangentD);
    let center=shadow_at(o.world,ng,noise);
    var spill=vec3f(center);
    if(reach>distanceToEye*0.00026 && nl>0.0){
      let a=tangentD*reach;
      let b=binormal*reach*2.8;
      let nearD=0.5*(shadow_at(o.world+a,ng,noise)+shadow_at(o.world-a,ng,noise));
      let farD=0.5*(shadow_at(o.world+b,ng,noise)+shadow_at(o.world-b,ng,noise));
      let len=max(radius,vec3f(0.000001));
      let shortD=exp(-vec3f(reach)/len);
      let longD=exp(-vec3f(reach*2.8)/(3.0*len));
      spill=(vec3f(center)+shortD*nearD+longD*farD)/(1.0+shortD+longD);
    }
    let transmitted=exp(-max(0.0,s.wall_)/max(radius,vec3f(0.000001)))*saturate(-nl)*center;
    let part=wrap*diffuse*(1.0-fr);
    c=max(vec3f(0.0),c+F[9].xyz*part*((spill-center)*saturate(nl)*0.52+transmitted*0.52));
  }
  let nLights = u32(F[9].w);
  // Each bit represents a conservative light box. Coalesce all lanes
  // that miss the radial support before evaluating the layered BSDF.
  for (var m=local_lights(o.world,nLights); m!=0u; m=m&(m-1u)) {
    let i=firstTrailingBit(m);
    let d = lamps.items[i].p.xyz - o.world; let d2 = dot(d, d); let r = lamps.items[i].p.w; let cosine = dot(n,d); if (d2 >= r * r || (cosine <= 0.0 && fringe==0.0 && (coatWeight==0.0 || dot(top,d)<=0.0) && (wet==0.0 || dot(wn,d)<=0.0))) { continue; }
    // Finite source radius broadens the specular lobe. Size zero is a point.
    let size = max(0.0, lamps.items[i].c.w);
    let spread = 0.5 * size * inverseSqrt(d2 + size * size + 1e-6);
    let inv = inverseSqrt(d2 + 1e-6); let q = d2 / (r * r); let w = (1.0 - q * q);
    c += brdf(n, v, d * inv, viewCos, cosine * inv, lambert, f0, min(1.0,rough+spread), coatWeight, finish, spread, wrap, fuzz, layers) * lamps.items[i].c.xyz /*spot*/* cone_gain(i,d*inv) /*end-spot*/* (w * w * 3.14159265 / (d2 + 0.35));
  }
  return vec4f(fog(c, -v, distanceToEye), 1.0);
}

// A second, half-size view of the scene. Transparent texels retain the
// existing atmosphere. Reflection is evaluated only in the primary pass.
fn mirror_distance(p:vec3f)->f32 {return dot(F[24].xyz,p)-F[24].w;}
fn mirrored(p:vec3f)->vec3f {return p-2.0*F[24].xyz*mirror_distance(p);}
// Oblique near clip: the most upward ray bounds the depth interval.
fn project_mirror(p:vec3f)->vec4f {
  let q=project(mirrored(p));
  let n=F[24].xyz;
  let maxRise=max(0.0001,-dot(n,F[7].xyz)+abs(dot(n,F[5].xyz))+abs(dot(n,F[6].xyz)));
  return vec4f(q.xy,q.w-(mirror_distance(p)-0.0001)/maxRise,q.w);
}
// Premultiplied planar capture shared by coated solids and media.
fn plane_uv(v:vec3f,r:vec3f)->vec3f {
  let direction=reflect(r,F[24].xyz)-v;
  let z=dot(direction,F[3].xyz);
  let q=vec2f(0.5)+vec2f(dot(direction,F[0].xyz),-dot(direction,F[1].xyz))*(0.5/max(z,1e-5));
  let edge=0.5-max(abs(q.x-0.5),abs(q.y-0.5));
  return vec3f(q,select(0.0,smoothstep(0.0,0.024,edge),z>0.0));
}
fn plane_sample(v:vec3f,n:vec3f,rough:f32)->vec4f {
  let p=plane_uv(v,reflect(-v,n));
  if(p.z<=0.0){return vec4f(0.0);}
  return textureSampleLevel(mirrorMap,mirrorSmp,p.xy,clamp(rough*5.0,0.0,3.0))*p.z;
}
fn coat(o: VOut, s: S_core_Surface, v: vec3f, base: vec4f) -> vec4f {
  if (s.mirror_ <= 0.0 || all(F[24].xyz == vec3f(0.0))) { return base; }
  let n = normalize(s.normal_);
  let hit=plane_sample(v,n,s.rough_);
  let grazing = 1.0 - saturate(dot(n, v));
  let k=saturate(s.mirror_)*mix(0.25+0.75*pow5(grazing),1.0,saturate(s.metal_));
  if(SCREEN_RAYS){rayWeight*=1.0-k*hit.a;}
  return vec4f(base.rgb * (1.0 - k * hit.a) + hit.rgb * k, 1.0);
}
@group(1) @binding(5) var mirrorSmp: sampler;

// ---- full-screen passes
struct Full { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn fullscreen(@builtin(vertex_index) i: u32) -> Full { let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); return Full(vec4f(p * 2.0 - 1.0, 0.0, 1.0), vec2f(p.x, 1.0 - p.y)); }
fn ray_dir(uv: vec2f) -> vec3f { let n = uv * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0); return F[7].xyz + F[5].xyz * n.x + F[6].xyz * n.y; } // view depth 1
@fragment fn sky_fs(i: Full) -> @location(0) vec4f { let d = normalize(ray_dir(i.uv)); return vec4f(fog(max(user_sky(d,false), vec3f(0.0)), d, SKY_DISTANCE), 1.0); }
@fragment fn env_fs(i: Full) -> @location(0) vec4f {  return vec4f(clamp(user_sky(probe_dir(i.uv),true),vec3f(0.0),vec3f(60.0)),1.0);
}

@vertex fn clear_depth(@builtin(vertex_index) i:u32)->@builtin(position) vec4f {
  let p=vec2f(f32((i<<1u)&2u),f32(i&2u));
  return vec4f(p*2.0-1.0,1.0,1.0);
}
