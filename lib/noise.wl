// std/noise: pure hash and gradient-free value noise; the same code runs in Wasm and WGSL.
pub fn hash(n: i32) -> f32 { return scramble(n * 374761393) }
fn scramble(m: i32) -> f32 {
  var h = (m ^ ((m >> 13) & 0x7ffff)) * 1274126177
  h = h ^ ((h >> 16) & 0xffff)
  return f32(h & 0xffffff) / 16777216.0
}
// Corners of a lattice cell are a fixed step apart, and (n + d) * K = n * K + d * K holds exactly in wrapping i32 (proved in
// tests/rules.test.mjs), so a cell needs one product and then only additions: STEP_X = 1619 * K, STEP_Y = 31337 * K, STEP_Z = 6971 * K.
const STEP_X: i32 = 1148306531
const STEP_Y: i32 = 1457185177
const STEP_Z: i32 = 1121554635
pub fn hash2(x: i32, y: i32) -> f32 { return hash(x * 1619 + y * 31337) }
pub fn hash3(x: i32, y: i32, z: i32) -> f32 { return hash(x * 1619 + y * 31337 + z * 6971) }
pub fn value2(p: vec2) -> f32 {
  let i = floor(p)
  let f = p - i
  let u = f * f * (vec2(3.0) - 2.0 * f)
  let m = (i32(i.x) * 1619 + i32(i.y) * 31337) * 374761393
  let n = m + STEP_Y
  return mix(mix(scramble(m), scramble(m + STEP_X), u.x), mix(scramble(n), scramble(n + STEP_X), u.x), u.y)
}
pub fn value3(p: vec3) -> f32 {
  let i = floor(p)
  let f = p - i
  let u = f * f * (vec3(3.0) - 2.0 * f)
  let m = (i32(i.x) * 1619 + i32(i.y) * 31337 + i32(i.z) * 6971) * 374761393
  let n = m + STEP_Y
  let o = m + STEP_Z
  let q = o + STEP_Y
  let a = mix(mix(scramble(m), scramble(m + STEP_X), u.x), mix(scramble(n), scramble(n + STEP_X), u.x), u.y)
  let b = mix(mix(scramble(o), scramble(o + STEP_X), u.x), mix(scramble(q), scramble(q + STEP_X), u.x), u.y)
  return mix(a, b, u.z)
}
pub fn fbm2(p: vec2, octaves: i32) -> f32 {
  var sum = 0.0
  var amp = 0.5
  var q = p
  for _i in 0..octaves { sum += amp * value2(q); q = vec2(q.x * 1.62 + q.y * 1.18, q.y * 1.62 - q.x * 1.18) + vec2(17.3, 9.1); amp *= 0.5 }
  return sum
}
pub fn fbm3(p: vec3, octaves: i32) -> f32 {
  var sum = 0.0
  var amp = 0.5
  var q = p
  for _i in 0..octaves { sum += amp * value3(q); q = q * 2.03 + vec3(17.3, 9.1, 5.7); amp *= 0.5 }
  return sum
}
// distance to the nearest and second nearest cell point: x = f1, y = f2
pub fn cells(p: vec2) -> vec2 {
  let i = floor(p)
  var best = vec2(8.0, 8.0)
  for oy in -1..2 {
    for ox in -1..2 {
      let c = i + vec2(f32(ox), f32(oy))
      let k = vec2(hash2(i32(c.x), i32(c.y)), hash2(i32(c.x) + 57, i32(c.y) + 113))
      let d = distance(p, c + k)
      if d < best.x { best = vec2(d, best.x) } else if d < best.y { best.y = d }
    }
  }
  return best
}
