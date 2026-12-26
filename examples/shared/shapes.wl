// Mesh-building helpers shared by both programs. Faces wind counter-clockwise seen from outside.
use noise from "std/noise"

pub fn box(c: vec3, h: vec3, turn: quat) {
  var first = 0
  for i in 0..8 {
    let v = vert(c + turn * (h * vec3(f32(i & 1) * 2.0 - 1.0, f32((i >> 1) & 1) * 2.0 - 1.0, f32((i >> 2) & 1) * 2.0 - 1.0)))
    if i == 0 { first = v }
  }
  quad(first + 4, first + 5, first + 7, first + 6)
  quad(first + 1, first, first + 2, first + 3)
  quad(first, first + 4, first + 6, first + 2)
  quad(first + 5, first + 1, first + 3, first + 7)
  quad(first + 6, first + 7, first + 3, first + 2)
  quad(first, first + 1, first + 5, first + 4)
}
// a closed ring of n vertices around +y; returns the first index
pub fn ring(c: vec3, r: f32, n: i32) -> i32 {
  var first = 0
  for i in 0..n {
    let a = f32(i) / f32(n) * TAU
    let v = vert(c + vec3(cos(a) * r, 0.0, sin(a) * r))
    if i == 0 { first = v }
  }
  return first
}
pub fn bridge(low: i32, high: i32, n: i32) { for i in 0..n { let j = (i + 1) % n; quad(low + i, high + i, high + j, low + j) } }
pub fn cap(first: i32, n: i32, c: vec3, up: bool) {
  let m = vert(c)
  for i in 0..n { let j = (i + 1) % n; if up { tri(m, first + j, first + i) } else { tri(m, first + i, first + j) } }
}
pub fn cylinder(base: vec3, r0: f32, r1: f32, h: f32, n: i32) {
  let a = ring(base, r0, n)
  let b = ring(base + vec3(0.0, h, 0.0), r1, n)
  bridge(a, b, n)
  cap(a, n, base, false)
  cap(b, n, base + vec3(0.0, h, 0.0), true)
}
// sphere from latitude rings, pushed in and out by noise when rough > 0
pub fn ball(c: vec3, r: f32, n: i32, rough: f32, seed: f32) {
  let rows = n / 2
  let top = vert(c + vec3(0.0, r * lump(vec3(0.0, 1.0, 0.0), rough, seed), 0.0))
  for j in 1..rows {
    let t = f32(j) / f32(rows) * PI
    for i in 0..n {
      let a = f32(i) / f32(n) * TAU
      let d = vec3(sin(t) * cos(a), cos(t), sin(t) * sin(a))
      vert(c + d * r * lump(d, rough, seed))
    }
  }
  let bottom = vert(c - vec3(0.0, r * lump(vec3(0.0, -1.0, 0.0), rough, seed), 0.0))
  for i in 0..n {
    let k = (i + 1) % n
    tri(top, top + 1 + k, top + 1 + i)
    tri(bottom, bottom - n + i, bottom - n + k)
    for j in 0..rows - 2 { let a = top + 1 + j * n; quad(a + i, a + k, a + n + k, a + n + i) }
  }
}
fn lump(d: vec3, rough: f32, seed: f32) -> f32 { return 1.0 + rough * (noise.fbm3(d * 1.7 + vec3(seed), 4) * 2.0 - 0.95) }

// flat band (rectangular cross-section) around +y
pub fn band(r: f32, width: f32, height: f32, n: i32) {
  let a = ring(vec3(0.0, -height, 0.0), r - width, n)
  let b = ring(vec3(0.0, -height, 0.0), r + width, n)
  let c = ring(vec3(0.0, height, 0.0), r + width, n)
  let d = ring(vec3(0.0, height, 0.0), r - width, n)
  bridge(a, b, n)
  bridge(b, c, n)
  bridge(c, d, n)
  bridge(d, a, n)
}
// box whose faces are n x n grids, tapered toward the top and roughened by noise
pub fn slab(h: vec3, taper: f32, rough: f32, seed: f32, n: i32) {
  for f in 0..6 {
    let q = face(f)
    var first = 0
    for j in 0..n + 1 {
      for i in 0..n + 1 {
        let d = q * vec3(f32(i) / f32(n) * 2.0 - 1.0, f32(j) / f32(n) * 2.0 - 1.0, 1.0)
        let k = 1.0 - taper * (d.y * 0.5 + 0.5)
        let p = vec3(d.x * h.x * k, (d.y + 1.0) * h.y, d.z * h.z * k)
        // chamfer: corners and edges pull inward, noise adds chips
        let e = max(abs(d.x) + abs(d.y), max(abs(d.y) + abs(d.z), abs(d.x) + abs(d.z))) - 1.0
        let wear = smoothstep(0.72, 1.0, e) * (0.35 + noise.value3(p * 2.3 + vec3(seed)))
        let v = vert(p - d * wear * rough * 1.3 + (vec3(noise.value3(p * 1.4 + vec3(seed)), 0.0, noise.value3(p * 1.4 + vec3(seed + 9.0))) - vec3(0.5, 0.0, 0.5)) * rough)
        if i == 0 && j == 0 { first = v }
      }
    }
    for j in 0..n { for i in 0..n { let a = first + j * (n + 1) + i; quad(a, a + 1, a + n + 2, a + n + 1) } }
  }
}
fn face(f: i32) -> quat {
  if f < 4 { return yaw(f32(f) * PI * 0.5) }
  return axis_angle(vec3(1.0, 0.0, 0.0), if f == 4 { PI * 0.5 } else { -PI * 0.5 })
}
// a tuft of curved, two-sided blades that shade like the ground beneath them
pub fn tuft(blades: i32, height: f32, spread: f32, width: f32, seed: i32) {
  for b in 0..blades {
    let a = f32(b) * 2.39996 + noise.hash(seed + b) * 0.8
    let root = vec3(cos(a), 0.0, sin(a)) * spread * sqrt(noise.hash(seed + b * 7 + 1))
    let lean = vec3(cos(a), 0.0, sin(a)) * height * (0.25 + 0.5 * noise.hash(seed + b * 3 + 2))
    let side = vec3(-sin(a), 0.0, cos(a)) * width
    let h = height * (0.6 + 0.5 * noise.hash(seed + b * 5 + 3))
    var last = 0
    for k in 0..3 {
      let t = f32(k) / 3.0
      let p = root + lean * t * t + vec3(0.0, h * t, 0.0)
      let n = normalize(vec3(lean.x, height * 1.6, lean.z))
      let v = vert_full(p - side * (1.0 - t), n, vec2(0.0, t))
      vert_full(p + side * (1.0 - t), n, vec2(1.0, t))
      if k > 0 { quad(last, last + 1, v + 1, v); quad(last + 1, last, v, v + 1) }
      last = v
    }
    let tip = vert_full(root + lean + vec3(0.0, h, 0.0), vec3(0.0, 1.0, 0.0), vec2(0.5, 1.0))
    tri(last, last + 1, tip)
    tri(last + 1, last, tip)
  }
}
