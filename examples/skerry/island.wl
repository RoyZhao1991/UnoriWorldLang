// The island: one height function drives the mesh, the physics, the scatter and the shoreline shading.
use noise from "std/noise"

pub const TREES: i32 = 720
pub const STONES: i32 = 26

pub fn height(p: vec2) -> f32 {
  let r = length(p) / 96.0
  let shore = 1.0 - smoothstep(0.42, 1.02, r + (noise.fbm2(p * 0.021 + vec2(40.0, 12.0), 3) - 0.48) * 0.62)
  let hills = noise.fbm2(p * 0.028 + vec2(7.0, 3.0), 4)
  let start = smoothstep(7.0, 22.0, length(p))
  return shore * (5.9 + (hills * hills * 24.0 - 5.2) * start) - 3.4 + noise.value2(p * 0.23) * 0.35 * start
}
pub fn normal_at(p: vec2) -> vec3 {
  let e = 0.22
  return normalize(vec3(height(p - vec2(e, 0.0)) - height(p + vec2(e, 0.0)), 2.0 * e, height(p - vec2(0.0, e)) - height(p + vec2(0.0, e))))
}
// tree i as (x, y, z, size); size is 0 where nothing grows
pub fn tree(i: i32) -> vec4 {
  let p = vec2(noise.hash(i * 2 + 1) - 0.5, noise.hash(i * 2 + 2) - 0.5) * 176.0
  let y = height(p)
  let grove = noise.value2(p * 0.05 + vec2(3.0, 50.0))
  if y < 0.9 || length(p) < 17.0 || grove < 0.42 || normal_at(p).y < 0.84 { return vec4(p.x, y, p.y, 0.0) }
  return vec4(p.x, y, p.y, 0.8 + noise.hash(i + 900) * 0.75)
}
// standing stones form loose rings; w is the collision radius
pub fn stone(i: i32) -> vec4 {
  let a = f32(i) * 2.39996
  let r = 15.0 + sqrt(f32(i)) * 11.0
  let p = vec2(cos(a), sin(a)) * r
  let y = height(p)
  return vec4(p.x, y, p.y, if y < 0.3 { 0.0 } else { 0.95 })
}
