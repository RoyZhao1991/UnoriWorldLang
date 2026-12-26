// Ambient occlusion + sun shafts at half resolution, bloom chain and final grade.
@group(0) @binding(0) var<uniform> F: array<vec4f, 24>;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var src: texture_2d<f32>;
@group(0) @binding(3) var aux: texture_2d<f32>;
@group(0) @binding(4) var bloomTex: texture_2d<f32>;
@group(0) @binding(5) var zTex: texture_2d<f32>; // view distance of each pixel's first sample, copied by z_fs
@group(0) @binding(6) var shadowMap: texture_depth_2d_array;
@group(0) @binding(7) var shadowCmp: sampler_comparison;
/*display*/
struct Full { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn fullscreen(@builtin(vertex_index) i: u32) -> Full { let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); return Full(vec4f(p * 2.0 - 1.0, 0.0, 1.0), vec2f(p.x, 1.0 - p.y)); }
fn ign(p: vec2f) -> f32 { return fract(52.9829189 * fract(dot(p, vec2f(0.06711056, 0.00583715)))); }
fn ray_dir(uv: vec2f) -> vec3f { let n = uv * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0); return F[7].xyz + F[5].xyz * n.x + F[6].xyz * n.y; }
// Reading one sample in four of a multisampled texture wastes most of every cache line, so occlusion, shafts and the upsample share this compact copy.
@group(1) @binding(0) var depthMs: texture_depth_multisampled_2d;
@fragment fn z_fs(i: Full) -> @location(0) vec4f { return vec4f(F[7].w / max(textureLoad(depthMs, vec2i(i.pos.xy), 0), 1e-6), 0.0, 0.0, 1.0); }
fn depth_at(uv: vec2f) -> f32 { let s = vec2f(textureDimensions(zTex)); return textureLoad(zTex, vec2i(clamp(uv * s, vec2f(0.0), s - 1.0)), 0).x; }

// centre of the depth texel that covers uv: positions must use the ray through it, or slanted ground occludes itself in bands
fn snap(uv: vec2f) -> vec2f { let s = vec2f(textureDimensions(zTex)); return (floor(clamp(uv * s, vec2f(0.0), s - 1.0)) + 0.5) / s; }

// Golden-angle disc: a point's angle is k * 2.3999632 plus a per-pixel turn, so one rotation of this table replaces a sine and cosine per tap.
const DISC = array<vec2f, 10>(vec2f(0.223606798, 0.000000000), vec2f(-0.285581731, 0.261616275), vec2f(0.043712833, -0.498085523), vec2f(0.359957326, 0.469500504), vec2f(-0.660565901, -0.116844726), vec2f(0.625745615, -0.398048270), vec2f(-0.209299543, 0.778584421), vec2f(-0.399157352, -0.768552801), vec2f(0.866011520, 0.316265785), vec2f(-0.900940504, 0.371895425));

fn in_cascade(c:vec3f) -> bool {
  return max(abs(c.x),abs(c.y))<0.99 && c.z<1.0;
}
fn projection(m:u32, p:vec4f) -> vec3f {
  return vec3f(dot(F[m],p),dot(F[m+1u],p),dot(F[m+2u],p));
}
@fragment fn half_fs(i: Full) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(zTex));
  let at = snap(i.uv); let z = depth_at(at); let dir = ray_dir(at); let px = 1.0 / vec2f(F[5].w, F[6].w); let j = ign(i.pos.xy); var ao = 1.0;
  if (z < 150.0) {
    let zr = depth_at(at + vec2f(px.x, 0.0)); let zl = depth_at(at - vec2f(px.x, 0.0)); let zu = depth_at(at - vec2f(0.0, px.y)); let zd = depth_at(at + vec2f(0.0, px.y));
    let p = dir * z; let ddx = select(p - ray_dir(at - vec2f(px.x, 0.0)) * zl, ray_dir(at + vec2f(px.x, 0.0)) * zr - p, abs(zr - z) < abs(zl - z));
    let ddy = select(p - ray_dir(at + vec2f(0.0, px.y)) * zd, ray_dir(at - vec2f(0.0, px.y)) * zu - p, abs(zu - z) < abs(zd - z));
    let n = normalize(cross(ddx, ddy)); let radius = clamp(z * 0.06, 0.35, 1.6); let sr = min(radius / (z * length(F[6].xyz)) * 0.5, 0.15); var occ = 0.0;
    let turn = j * 2.3999632; let cs = vec2f(cos(turn), sin(turn)); let ex = vec2f(cs.x, cs.y) * sr; let ey = vec2f(-cs.y, cs.x) * sr; let aspect = vec2f(F[6].w / F[5].w, 1.0);
    for (var k = 0; k < 10; k++) {
      let o = DISC[k];
      // Snap once, then use the same texel in the screen ray and the load.
      let cell = floor(clamp((at + (ex * o.x + ey * o.y) * aspect)*size, vec2f(0.0), size-1.0));
      let uv = (cell+0.5)/size;
      let d = ray_dir(uv) * textureLoad(zTex, vec2i(cell), 0).x - p; let l = length(d); occ += max(dot(n, d) / max(l, 1e-4) - 0.12, 0.0) * smoothstep(radius * 1.6, radius * 0.4, l);
    }
    ao = mix(clamp(1.0 - occ * 0.2, 0.0, 1.0), 1.0, smoothstep(90.0, 150.0, z));
  }
  var shaft = 0.0; let g = F[11].z;
  if (SHAFTS && g > 0.0) {
    let len = length(dir); let far = min(z, F[23].z * 0.95); let d = dir / len; let mu = dot(d, F[8].xyz); let hg = 0.36 / pow(1.64 - 1.6 * mu, 1.5) * 0.35 + 0.03; const STEPS = 24;
    // a sample's cascade coordinates are linear in its distance along the ray: origin and slope are found once per pixel instead of per step
    let eye = vec4f(F[4].xyz, 1.0); let ray = dir * far;
    // Scalarize the three projections. No dynamically indexed arrays
    // inside the march and only one comparison sample per covered step.
    let slope = vec4f(ray,0.0);
    let a = projection(14u,eye); let da = projection(14u,slope);
    let b = projection(17u,eye); let db = projection(17u,slope);
    let c = projection(20u,eye); let dc = projection(20u,slope);
    for (var s = 0; s < STEPS; s++) {
      let t = (f32(s) + j) / f32(STEPS); let u = t * t;
      let near = a+da*u; let mid = b+db*u; let farPoint = c+dc*u;
      let useNear = in_cascade(near); let useMid = in_cascade(mid);
      let pos = select(select(farPoint,mid,useMid),near,useNear);
      let level = select(select(2,1,useMid),0,useNear);
      let sample = textureSampleCompareLevel(shadowMap, shadowCmp, pos.xy * vec2f(0.5,-0.5)+0.5, level, pos.z-0.001);
      let vis = select(1.0,sample,useNear || useMid || in_cascade(farPoint));
      shaft += vis * exp(-max(eye.y + ray.y * u - F[11].y, 0.0) * F[11].x) * t;
    }
    shaft *= g * 0.01 * hg * far * len * 2.0 / f32(STEPS);
  }
  return vec4f(ao, min(z, 6e4), shaft, 1.0);
}
@fragment fn blur_fs(i: Full) -> @location(0) vec4f {
  let s = 1.0 / vec2f(textureDimensions(src)); let c = textureSampleLevel(src, smp, i.uv, 0.0); var a = vec2f(0.0); var w = 0.0;
  // Same 5x5 support and flat-depth weights [1,2,2,2,1], grouped
  // into three bilinear footprints per axis. Range weights stay bilateral.
  let inv=1.0/(c.y*0.04+0.02);
  for (var y=-1; y<=1; y++) { for(var x=-1; x<=1; x++) {
    let t=textureSampleLevel(src,smp,i.uv+vec2f(f32(x),f32(y))*(4.0/3.0)*s,0.0);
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
  for(var n=0u;n<textureNumLevels(src);n++){
    radiance+=textureSampleLevel(src,smp,i.uv,f32(n)).rgb;
  }
  return vec4f(radiance,1.0);
}
@fragment fn copy_fs(i: Full) -> @location(0) vec4f { return textureSampleLevel(src, smp, i.uv, 0.0); }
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
  let p = F[4].xyz + ray_dir(uv)*layer;
  let right = normalize(F[5].xyz);
  let q = vec2f((dot(p,right)+p.y*0.095)*7.8,(p.y+F[4].w*7.4)*0.79);
  let id = floor(q);
  let rnd = fract(vec3f(id.xyx)*vec3f(0.1031,0.1030,0.0973));
  let h = rnd + dot(rnd,rnd.yzx+33.33);
  let r = fract((h.xx+h.yz)*h.zy);
  let delta = abs(fract(q)-mix(vec2f(0.18),vec2f(0.82),r));
  let mask = saturate(1.0-delta.x*max(7.0,34.0/layer))*saturate(1.0-delta.y*8.1);
  return mask*step(layer,z)*step(0.64,r.y);
}
@fragment fn grade_fs(i: Full) -> @location(0) vec4f {
  let z = depth_at(i.uv);
  /*coverage*/
  let h = half_at(i.uv, min(z,6e4)); var c = textureSampleLevel(src, smp, i.uv, 0.0).rgb / max(1.0-display.a,1e-4) * h.x + F[9].xyz * h.y;
  if (RAIN && F[11].w > 0.0) {
    c += min(F[11].w,1.0) * (rain(i.uv,z,2.1) + rain(i.uv,z,5.7)*0.46) * (F[10].xyz + 0.09);
  }
  c = mix(c, textureSampleLevel(bloomTex, smp, i.uv, 0.0).rgb / 5.0, F[12].y) * F[12].x * F[13].xyz; c = mix(vec3f(dot(c, vec3f(0.2126, 0.7152, 0.0722))), c, F[12].w);
  c = aces(max(c, vec3f(0.0)) * 1.4); let q = i.uv - 0.5; c *= 1.0 - F[12].z * smoothstep(0.15, 0.95, dot(q, q) * 2.4); c *= 1.0 - F[13].w;
  c=display.rgb+(1.0-display.a)*c;
  let s = select(1.055 * pow(c, vec3f(1.0 / 2.4)) - 0.055, c * 12.92, c < vec3f(0.0031308)); return vec4f(s + (ign(i.pos.xy) - 0.5) / 255.0, 1.0);
}
