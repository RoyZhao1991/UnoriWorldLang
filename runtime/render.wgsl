// Linked with the material stages and sky by the compiler.
struct Inst { p: vec4f, rot: vec4f, s: vec4f, tint: vec4f }
struct Light { p: vec4f, c: vec4f }
@group(0) @binding(0) var<uniform> F: array<vec4f, 25>;
@group(0) @binding(1) var<uniform> lamps: LightBlock;
struct LightBlock {
  items: array<Light,32>, origin: vec4f, scale: vec4f, slabs: array<vec4u,64>, bounce: array<vec4f,4>
}
fn local_lights(pos:vec3f, count:u32)->u32 {
  if (count<=4u) { return (1u<<count)-1u; }
  let cell=vec3u(clamp((pos-lamps.origin.xyz)*lamps.scale.xyz,vec3f(0.0),vec3f(63.0)));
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
@group(2) @binding(0) var<uniform> cascade: vec4u;

fn safe_normalize2(v: vec2f) -> vec2f { let l = length(v); return select(vec2f(0.0), v / l, l > 0.0); }
fn safe_normalize3(v: vec3f) -> vec3f { let l = length(v); return select(vec3f(0.0), v / l, l > 0.0); }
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

const DISC = array<vec2f, 9>(vec2f(0.235702260, 0.000000000), vec2f(-0.301029576, 0.275767767), vec2f(0.046077371, -0.525028241), vec2f(0.379428337, 0.494896985), vec2f(-0.696297598, -0.123165155), vec2f(0.659593793, -0.419579718), vec2f(-0.220621090, 0.820700041), vec2f(-0.420748793, -0.810125785), vec2f(0.912856295, 0.333373409)); // golden-angle disc
fn shadow_at(world: vec3f, n: vec3f, jitter: f32) -> f32 {
  for (var k = 0u; k < 3u; k++) {
    let r = 1.0 / length(F[14u + k * 3u].xyz); let texel = 2.0 * r / 2048.0;
    let q = vec4f(world + n * texel * 1.8, 1.0); let c = vec3f(dot(F[14u + k * 3u], q), dot(F[15u + k * 3u], q), dot(F[16u + k * 3u], q));
    let edge = 0.985 - jitter * 0.08;
    if (max(abs(c.x), abs(c.y)) < edge && c.z < 1.0) {
      let uv = c.xy * vec2f(0.5, -0.5) + 0.5; let a = jitter * 6.2831853; let cs = vec2f(cos(a), sin(a)); var s = 0.0;
      let rad = max(1.3, 0.035 / texel) / 2048.0; // near-constant world-space penumbra
      let ex = vec2f(cs.x, cs.y) * rad; let ey = vec2f(-cs.y, cs.x) * rad;
      for (var i = 0; i < 9; i++) { let o = DISC[i]; s += textureSampleCompareLevel(shadowMap, shadowCmp, uv + ex * o.x + ey * o.y, k, c.z - 0.0004); }
      let fade = select(0.0, smoothstep(0.8, 0.98, max(abs(c.x), abs(c.y))), k == 2u);
      return mix(s / 9.0, 1.0, fade);
    }
  }
  return 1.0;
}
// Reduce to a single octant. The polynomial is odd on [-1,1].
// Check both angular coordinates against the environment texel size.
fn env_uv(d: vec3f) -> vec2f {
  let x = vec2f(d.x, length(d.xz));
  let y = vec2f(d.z, d.y);
  let v = min(abs(x),abs(y)) / max(max(abs(x),abs(y)),vec2f(1e-20));
  let r = v*v;
  let u = v*(0.999866+r*(-0.3302995+r*(0.180141+r*(-0.085133+r*0.0208351))));
  let a = select(u,1.570796327-u,abs(y)>abs(x));
  let b = select(a,3.141592654-a,x<vec2f(0.0));
  return vec2f(0.5)+select(b,-b,y<vec2f(0.0))*vec2f(0.159154943,-0.318309886);
}
fn env(uv: vec2f, lod: f32) -> vec3f { return textureSampleLevel(envMap, envSmp, uv, lod).rgb; }
fn fog(col: vec3f, dir: vec3f, dist: f32) -> vec3f {
  if (F[10].w == 0.0) { return col; }
  let k = F[11].x * dir.y; let h = exp(-F[11].x * max(F[4].y - F[11].y, -20.0)); let t = k * dist;
  let path = select((1.0 - exp(-clamp(t, -60.0, 60.0))) / k, dist, abs(t) < 1e-4);
  let a = 1.0 - exp(-F[10].w * h * path); let sun = max(dot(dir,F[8].xyz),0.0); let glow = pow5(sun*sun);
  return mix(col, F[10].xyz + F[9].xyz * glow * 0.08, clamp(a, 0.0, 1.0));
}
fn pow5(x:f32)->f32 { let s=x*x; return s*s*x; }
// GGX with height-correlated Smith visibility. Clamp only after summing
// the projected masking lengths so grazing highlights retain their width.
fn lobe(nv:f32,nl:f32,nh:f32,a:f32)->f32 {
  let a2=a*a;
  let d=1.0-nh*nh*(1.0-a2);
  let g=vec2f(nv,nl);
  let projected=sqrt(g*g*(1.0-a2)+a2);
  return a2/(6.2831853*d*d*max(1e-5,dot(g.yx,projected)));
}
// Separable approximation of the integrated environment BRDF.
fn integrated(f0:vec3f,rough:f32,nv:f32)->vec3f {
  let r=vec4f(1.0,0.0425,1.04,-0.04)+rough*vec4f(-1.0,-0.0275,-0.572,0.022);
  let bias=min(r.x*r.x,exp2(-9.28*nv))*r.x+r.y;
  let ab=vec2f(-1.04,1.04)*bias+r.zw;
  return saturate(f0*ab.x+ab.y*saturate(50.0*f0.g));
}
fn brdf(n:vec3f,v:vec3f,l:vec3f,nv:f32,cosine:f32,diffuse:vec3f,f0:vec3f,rough:f32,coat:f32,finish:f32,spread:f32,wrap:vec3f,fuzz:f32)->vec3f {
  let nl=saturate(cosine);
  let h=normalize(v+l);
  let nh=saturate(dot(n,h)); let vh=saturate(dot(v,h));
  let grazing=pow5(1.0-vh);
  let f=f0+(1.0-f0)*grazing;
  // Per-channel diffuse wrap only. Specular never leaks behind the light.
  let projected=max(vec3f(cosine)+wrap,vec3f(0.0))/((1.0+wrap)*(1.0+wrap));
  let fd90=0.5+2.0*vh*vh*rough;
  let fd=(1.0+(fd90-1.0)*pow5(1.0-nl))*(1.0+(fd90-1.0)*pow5(1.0-nv));
  var base=diffuse*(1.0-f)*fd*projected+f*lobe(nv,nl,nh,rough*rough)*nl;
  if(fuzz>0.0) {
    let inv=1.0/max(rough,0.15);
    let velvet=(2.0+inv)*pow(max(0.0,1.0-nh*nh),0.5*inv)*0.15915494;
    let fibers=sqrt(max(vec3f(0.0),diffuse))*velvet*nl/max(4.0*(nl+nv-nl*nv),0.001);
    base=base*(1.0-0.2*fuzz)+fibers*fuzz;
  }
  if(coat<=0.0){return base;}
  let a=min(1.0,finish+spread);
  let fc=coat*(0.04+0.96*grazing);
  return base*(1.0-fc)*(1.0-fc)+vec3f(fc*lobe(nv,nl,nh,a*a)*nl);
}
fn shade(o: VOut, s: S_core_Surface, v: vec3f, distanceToEye: f32) -> vec4f {
  if (s.unlit_) { return vec4f(fog(s.glow_, -v, distanceToEye), 1.0); }
  let n = normalize(s.normal_); let rough = clamp(s.rough_, 0.06, 1.0); let n1 = max(1.0,s.ior_);
  let r0 = (n1-1.0)/(n1+1.0);
  let finish=clamp(s.coat_rough_,0.06,1.0);
  let metal=saturate(s.metal_); let f0 = mix(vec3f(r0*r0), s.albedo_, metal); let ng = normalize(o.normal);
  let wrap=saturate(s.scatter_)*(1.0-metal); let fringe=max(wrap.x,max(wrap.y,wrap.z));
  let fuzz=saturate(s.sheen_)*(1.0-metal); let diffuse=s.albedo_*(1.0-metal); let lambert=diffuse*0.318309886;
  let coatWeight=saturate(s.clearcoat_); let nv=saturate(dot(n,v)); let viewCos=max(nv,1e-3);
  var c = s.glow_; let sun = F[8].xyz; let nl = dot(n, sun);
  if (nl > -fringe && dot(F[9].xyz, vec3f(1.0)) > 0.0) { c += brdf(n, v, sun, viewCos, nl, lambert, f0, rough, coatWeight, finish, 0.0, wrap, fuzz) * F[9].xyz * 3.14159265 * shadow_at(o.world, ng, ign(o.pos.xy)); }
  let nLights = u32(F[9].w);
  for (var m=local_lights(o.world,nLights); m!=0u; m=m&(m-1u)) {
    let i=firstTrailingBit(m);
    let d = lamps.items[i].p.xyz - o.world; let d2 = dot(d, d); let r = lamps.items[i].p.w; let cosine = dot(n,d); if (d2 > r * r || (cosine <= 0.0 && fringe==0.0)) { continue; }
    // Finite source radius broadens the specular lobe. Size zero is a point.
    let size = max(0.0, lamps.items[i].c.w);
    let spread = 0.5 * size * inverseSqrt(d2 + size * size + 1e-6);
    let inv = inverseSqrt(d2 + 1e-6); let q = d2 / (r * r); let w = (1.0 - q * q); c += brdf(n, v, d * inv, viewCos, cosine * inv, lambert, f0, min(1.0,rough+spread), coatWeight, finish, spread, wrap, fuzz) * lamps.items[i].c.xyz * (w * w * 3.14159265 / (d2 + 0.35));
  }
  let r = reflect(-v, n); let un = env_uv(n); let ur = env_uv(r); let ambientField = irradiance(o.world, n);
  let amb = env(un, 5.5) * F[8].w + ambientField.rgb;
  let fr=integrated(f0,rough,nv); let horizon = clamp(1.0 + dot(r, ng) * 1.2, 0.0, 1.0);
  let fiberEdge=fuzz*pow5(1.0-nv);
  var indirect=(diffuse*(1.0-fr)+sqrt(max(diffuse,vec3f(0.0)))*fiberEdge*0.35)*amb+
    fr*env(ur,rough*6.0)*F[8].w*horizon;
  // Dielectric varnish over a rough base. Reuse the environment pyramid.
  // A literal zero removes the second lobe in materials without a finish.
  if (s.clearcoat_ > 0.0) {
    let fresnel = integrated(vec3f(0.04),finish,nv).x * coatWeight;
    indirect=indirect*(1.0-fresnel)*(1.0-fresnel)+env(ur,finish*6.0)*(F[8].w*horizon*fresnel);
  }
  c += indirect * (s.ao_ * ambientField.a);
  return vec4f(fog(c, -v, distanceToEye), 1.0);
}

// A second, half-size view of the scene. Transparent texels retain the
// existing atmosphere. Reflection is evaluated only in the primary pass.
fn mirrored(p: vec3f) -> vec3f { return vec3f(p.x, 2.0 * F[24].x - p.y, p.z); }
fn coat(o: VOut, s: S_core_Surface, v: vec3f, base: vec4f) -> vec4f {
  if (s.mirror_ <= 0.0 || F[24].y == 0.0) { return base; }
  let n = safe_normalize3(s.normal_);
  let uv = o.pos.xy / vec2f(F[5].w, F[6].w);
  let delta = n - vec3f(0.0, 1.0, 0.0);
  let bend = vec2f(dot(delta, F[0].xyz), -dot(delta, F[1].xyz)) * 0.12;
  let hit = textureSampleLevel(mirrorMap, mirrorSmp, clamp(uv + bend, vec2f(0.0), vec2f(1.0)), clamp(s.rough_ * 5.0, 0.0, 3.0));
  let grazing = 1.0 - clamp(dot(n, v), 0.0, 1.0);
  let k = saturate(s.mirror_) * (0.25 + 0.75 * pow5(grazing));
  return vec4f(base.rgb * (1.0 - k * hit.a) + hit.rgb * k, 1.0);
}
@group(1) @binding(5) var mirrorSmp: sampler;

// ---- full-screen passes
struct Full { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn fullscreen(@builtin(vertex_index) i: u32) -> Full { let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); return Full(vec4f(p * 2.0 - 1.0, 0.0, 1.0), vec2f(p.x, 1.0 - p.y)); }
fn ray_dir(uv: vec2f) -> vec3f { let n = uv * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0); return F[7].xyz + F[5].xyz * n.x + F[6].xyz * n.y; } // view depth 1
@fragment fn sky_fs(i: Full) -> @location(0) vec4f { let d = normalize(ray_dir(i.uv)); return vec4f(fog(max(user_sky(d,false), vec3f(0.0)), d, 4000.0), 1.0); }
@fragment fn env_fs(i: Full) -> @location(0) vec4f { let a = (i.uv.x - 0.5) * 6.2831853; let t = i.uv.y * 3.14159265; return vec4f(min(max(user_sky(vec3f(cos(a) * sin(t), cos(t), sin(a) * sin(t)),true), vec3f(0.0)), vec3f(60.0)), 1.0); }
