// Ambient occlusion + sun shafts at half resolution, bloom chain and final grade.
@group(0) @binding(0) var<uniform> F: array<vec4f, 24>;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var src: texture_2d<f32>;
@group(0) @binding(3) var aux: texture_2d<f32>;
@group(0) @binding(4) var bloomTex: texture_2d<f32>;
@group(0) @binding(5) var depthMs: texture_depth_multisampled_2d;
@group(0) @binding(6) var shadowMap: texture_depth_2d_array;
@group(0) @binding(7) var shadowCmp: sampler_comparison;
struct Full { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn fullscreen(@builtin(vertex_index) i: u32) -> Full { let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); return Full(vec4f(p * 2.0 - 1.0, 0.0, 1.0), vec2f(p.x, 1.0 - p.y)); }
fn ign(p: vec2f) -> f32 { return fract(52.9829189 * fract(dot(p, vec2f(0.06711056, 0.00583715)))); }
fn ray_dir(uv: vec2f) -> vec3f { let n = uv * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0); return F[7].xyz + F[5].xyz * n.x + F[6].xyz * n.y; }
fn depth_at(uv: vec2f) -> f32 { let s = vec2f(textureDimensions(depthMs)); return F[7].w / max(textureLoad(depthMs, vec2i(clamp(uv * s, vec2f(0.0), s - 1.0)), 0), 1e-6); }

// centre of the depth texel that covers uv: positions must use the ray through it, or slanted ground occludes itself in bands
fn snap(uv: vec2f) -> vec2f { let s = vec2f(textureDimensions(depthMs)); return (floor(clamp(uv * s, vec2f(0.0), s - 1.0)) + 0.5) / s; }

@fragment fn half_fs(i: Full) -> @location(0) vec4f {
  let at = snap(i.uv); let z = depth_at(at); let dir = ray_dir(at); let px = 1.0 / vec2f(F[5].w, F[6].w); let j = ign(i.pos.xy); var ao = 1.0;
  if (z < 150.0) {
    let zr = depth_at(at + vec2f(px.x, 0.0)); let zl = depth_at(at - vec2f(px.x, 0.0)); let zu = depth_at(at - vec2f(0.0, px.y)); let zd = depth_at(at + vec2f(0.0, px.y));
    let p = dir * z; let ddx = select(p - ray_dir(at - vec2f(px.x, 0.0)) * zl, ray_dir(at + vec2f(px.x, 0.0)) * zr - p, abs(zr - z) < abs(zl - z));
    let ddy = select(p - ray_dir(at + vec2f(0.0, px.y)) * zd, ray_dir(at - vec2f(0.0, px.y)) * zu - p, abs(zu - z) < abs(zd - z));
    let n = normalize(cross(ddx, ddy)); let radius = clamp(z * 0.06, 0.35, 1.6); let sr = min(radius / (z * length(F[6].xyz)) * 0.5, 0.15); var occ = 0.0;
    for (var k = 0; k < 10; k++) {
      let a = (f32(k) + j) * 2.3999632; let r = sr * sqrt((f32(k) + 0.5) / 10.0); let uv = snap(at + vec2f(cos(a) * r * F[6].w / F[5].w, sin(a) * r));
      let d = ray_dir(uv) * depth_at(uv) - p; let l = length(d); occ += max(dot(n, d) / max(l, 1e-4) - 0.12, 0.0) * smoothstep(radius * 1.6, radius * 0.4, l);
    }
    ao = mix(clamp(1.0 - occ * 0.2, 0.0, 1.0), 1.0, smoothstep(90.0, 150.0, z));
  }
  var shaft = 0.0; let g = F[11].z;
  if (g > 0.0) {
    let len = length(dir); let far = min(z, F[23].z * 0.95); let d = dir / len; let mu = dot(d, F[8].xyz); let hg = 0.36 / pow(1.64 - 1.6 * mu, 1.5) * 0.35 + 0.03; let STEPS = 24;
    for (var s = 0; s < STEPS; s++) {
      let t = (f32(s) + j) / f32(STEPS); let w = F[4].xyz + dir * far * t * t; let q = vec4f(w, 1.0); var vis = 1.0;
      for (var k = 0u; k < 3u; k++) { let c = vec3f(dot(F[14u + k * 3u], q), dot(F[15u + k * 3u], q), dot(F[16u + k * 3u], q)); if (max(abs(c.x), abs(c.y)) < 0.99 && c.z < 1.0) { vis = textureSampleCompareLevel(shadowMap, shadowCmp, c.xy * vec2f(0.5, -0.5) + 0.5, k, c.z - 0.001); break; } }
      shaft += vis * exp(-max(w.y - F[11].y, 0.0) * F[11].x) * hg * far * len * 2.0 * t / f32(STEPS);
    }
    shaft *= g * 0.01;
  }
  return vec4f(ao, shaft, min(z, 6e4), 1.0);
}
@fragment fn blur_fs(i: Full) -> @location(0) vec4f {
  let s = 1.0 / vec2f(textureDimensions(src)); let c = textureSampleLevel(src, smp, i.uv, 0.0); var a = vec2f(0.0); var w = 0.0;
  for (var y = -2; y < 2; y++) { for (var x = -2; x < 2; x++) { let t = textureSampleLevel(src, smp, i.uv + (vec2f(f32(x), f32(y)) + 0.5) * s, 0.0); let k = exp(-abs(t.z - c.z) / (c.z * 0.04 + 0.02)) + 1e-4; a += t.xy * k; w += k; } }
  return vec4f(a / w, c.z, 1.0);
}
@fragment fn down_fs(i: Full) -> @location(0) vec4f {
  let s = 1.0 / vec2f(textureDimensions(src)); var c = vec3f(0.0); var w = 0.0;
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) { let t = min(textureSampleLevel(src, smp, i.uv + vec2f(f32(x), f32(y)) * s, 0.0).rgb, vec3f(200.0)); let k = f32((2 - abs(x)) * (2 - abs(y))) / (1.0 + 0.25 * max(t.r, max(t.g, t.b))); c += t * k; w += k; } }
  return vec4f(c / w, 1.0);
}
@fragment fn up_fs(i: Full) -> @location(0) vec4f {
  let s = 1.0 / vec2f(textureDimensions(src)); var c = vec3f(0.0);
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) { c += textureSampleLevel(src, smp, i.uv + vec2f(f32(x), f32(y)) * s, 0.0).rgb * f32((2 - abs(x)) * (2 - abs(y))) / 16.0; } }
  return vec4f(c, 1.0);
}
@fragment fn copy_fs(i: Full) -> @location(0) vec4f { return textureSampleLevel(src, smp, i.uv, 0.0); }
fn aces(v: vec3f) -> vec3f { // Hill ACES fit
  let a = mat3x3f(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * v; let b = (a * (a + 0.0245786) - 0.000090537) / (a * (0.983729 * a + 0.4329510) + 0.238081);
  return clamp(mat3x3f(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * b, vec3f(0.0), vec3f(1.0));
}
// occlusion and shafts upsampled from the half-resolution texels at a similar depth, so they stop at silhouettes
fn half_at(uv: vec2f) -> vec2f {
  let s = vec2f(textureDimensions(aux)); let q = uv * s - 0.5; let f = fract(q); let z = min(depth_at(uv), 6e4); var a = vec2f(0.0); var w = 0.0;
  for (var k = 0; k < 4; k++) { let o = vec2f(f32(k & 1), f32(k >> 1u)); let t = textureLoad(aux, vec2i(clamp(floor(q) + o, vec2f(0.0), s - 1.0)), 0); let b = mix(1.0 - f, f, o); let g = (b.x * b.y + 1e-3) * (exp(-abs(t.z - z) / (z * 0.04 + 0.02)) + 1e-4); a += t.xy * g; w += g; }
  return a / w;
}
@fragment fn grade_fs(i: Full) -> @location(0) vec4f {
  let h = half_at(i.uv); var c = textureSampleLevel(src, smp, i.uv, 0.0).rgb * h.x + F[9].xyz * h.y;
  c = mix(c, textureSampleLevel(bloomTex, smp, i.uv, 0.0).rgb / 5.0, F[12].y) * F[12].x * F[13].xyz; c = mix(vec3f(dot(c, vec3f(0.2126, 0.7152, 0.0722))), c, F[12].w);
  c = aces(max(c, vec3f(0.0)) * 1.4); let q = i.uv - 0.5; c *= 1.0 - F[12].z * smoothstep(0.15, 0.95, dot(q, q) * 2.4); c *= 1.0 - F[13].w;
  let s = select(1.055 * pow(c, vec3f(1.0 / 2.4)) - 0.055, c * 12.92, c < vec3f(0.0031308)); return vec4f(s + (ign(i.pos.xy) - 0.5) / 255.0, 1.0);
}
