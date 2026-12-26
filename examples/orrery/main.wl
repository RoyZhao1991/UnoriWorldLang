// First Light at the Orrery: a 50 second film. Everything on screen is a function of film time `t`,
// so pausing, seeking and replaying always show the same frame for the same time.
use noise from "std/noise"
use shapes from "../shared/shapes.wl"
use score from "score.wl"

program "First Light at the Orrery" { tick_rate: 60hz, frame_ms: 16.6, triangles: 1500000, draws: 900 }

// ---- the place
const CORE: vec3 = vec3(0.0, 7.2, 0.0)
const TILES: i32 = 14
const TILE: f32 = 26.0

fn ground(p: vec2) -> f32 {
  let r = length(p)
  let w = p + vec2(noise.value2(p * 0.02), noise.value2(p * 0.02 + vec2(31.0, 7.0))) * 26.0
  let ridge = 1.0 - abs(2.0 * noise.value2(w * vec2(0.012, 0.026)) - 1.0)
  let dunes = ridge * ridge * 8.5 + noise.fbm2(p * 0.045, 3) * 2.2
  return dunes * smoothstep(30.0, 85.0, r) + (noise.value2(p * 0.21) - 0.5) * 0.22 * smoothstep(13.0, 18.0, r)
}
fn ground_normal(p: vec2) -> vec3 {
  let e = 0.35
  return normalize(vec3(ground(p - vec2(e, 0.0)) - ground(p + vec2(e, 0.0)), 2.0 * e, ground(p - vec2(0.0, e)) - ground(p + vec2(0.0, e))))
}
mesh Ground[TILES * TILES](k) {
  let n = 26
  let corner = vec2(f32(k % TILES), f32(k / TILES)) * TILE - vec2(f32(TILES) * TILE * 0.5)
  for j in 0..n + 1 { for i in 0..n + 1 {
    let p = corner + vec2(f32(i), f32(j)) * (TILE / f32(n))
    vert_full(vec3(p.x, ground(p), p.y), ground_normal(p), vec2(0.0))
  } }
  for j in 0..n { for i in 0..n { let a = j * (n + 1) + i; quad(a, a + n + 1, a + n + 2, a + 1) } }
  seal()
}
mesh Monolith[3](k) { shapes.slab(vec3(1.35, 4.6, 0.62), 0.22, 0.17, f32(k) * 13.0, 18) }
mesh Rock[4](k) { shapes.ball(vec3(0.0), 1.0, 22, 0.55, f32(k) * 5.3 + 2.0) }
mesh Mesa[2](k) {
  let n = 40
  var last = 0
  for j in 0..14 {
    let h = f32(j) / 13.0
    for i in 0..n {
      let a = f32(i) / f32(n) * TAU
      let d = vec3(cos(a), 0.0, sin(a))
      let s = 1.0 - 0.34 * smoothstep(0.0, 0.35, h) - 0.1 * h + 0.3 * (noise.fbm3(d * 1.9 + vec3(f32(k) * 9.0, floor(h * 5.0) * 0.12, 0.0), 4) - 0.45)
      let v = vert(d * s * (if j == 13 { 0.02 } else { 1.0 }) + vec3(0.0, min(h * 1.09, 1.0) * (0.92 + 0.1 * noise.value3(d * 3.0)), 0.0))
      if i == 0 { if j > 0 { shapes.bridge(last, v, n) }; last = v }
    }
  }
}
mesh Dais {
  crease(25deg)
  shapes.cylinder(vec3(0.0, -1.0, 0.0), 13.6, 13.4, 1.35, 96)
  shapes.cylinder(vec3(0.0, -1.0, 0.0), 11.4, 11.2, 1.8, 96)
  shapes.cylinder(vec3(0.0, -1.0, 0.0), 9.3, 9.1, 2.25, 96)
  shapes.cylinder(vec3(0.0, 1.2, 0.0), 1.5, 0.7, 1.5, 40)
  shapes.cylinder(vec3(0.0, 2.6, 0.0), 0.34, 0.2, 2.6, 24)
}
mesh Inlay { crease(25deg); shapes.band(10.2, 0.16, 0.84, 128); shapes.band(12.4, 0.12, 0.39, 128); shapes.band(6.4, 0.1, 1.28, 128) }
// ring 0 is the fixed meridian; the others nest inside it and turn
mesh Band[4](k) {
  crease(25deg)
  let r = 6.1 - f32(k) * 1.05
  shapes.band(r, 0.15, 0.24 - f32(k) * 0.03, 144)
  shapes.band(r + 0.17, 0.05, 0.1, 144)
  let teeth = 48 - k * 8
  for i in 0..teeth {
    let a = f32(i) / f32(teeth) * TAU
    let long = if i % 4 == 0 { 0.13 } else { 0.06 }
    shapes.box(vec3(cos(a), 0.0, sin(a)) * (r - 0.14 - long), vec3(long, 0.05, 0.03), yaw(-a))
  }
  for s in 0..2 { shapes.ball(vec3((r + 0.05) * (f32(s) * 2.0 - 1.0), 0.0, 0.0), 0.34 - f32(k) * 0.04, 18, 0.0, 0.0) }
}
mesh Arm {   // curved cradle holding the meridian
  let n = 14
  var last = 0
  for j in 0..25 {
    let a = -1.45 + f32(j) / 24.0 * 1.45
    let c = vec3(cos(a) * 6.75, sin(a) * 6.75, 0.0)
    let r = 0.2 + 0.16 * (1.0 - f32(j) / 24.0)
    var first = 0
    for i in 0..n {
      let b = f32(i) / f32(n) * TAU
      let v = vert(c + vec3(cos(a), sin(a), 0.0) * cos(b) * r + vec3(0.0, 0.0, sin(b) * r * 1.4))
      if i == 0 { first = v }
    }
    if j > 0 { shapes.bridge(first, last, n) }
    last = first
  }
  shapes.ball(vec3(6.6, 0.0, 0.0), 0.5, 20, 0.0, 0.0)
}
mesh Orb { shapes.ball(vec3(0.0), 1.0, 40, 0.0, 0.0) }
mesh Spark { shapes.ball(vec3(0.0), 1.0, 6, 0.0, 0.0) }
mesh Lantern {
  crease(30deg)
  shapes.cylinder(vec3(0.0, -0.32, 0.0), 0.16, 0.25, 0.22, 8)
  shapes.cylinder(vec3(0.0, -0.1, 0.0), 0.25, 0.27, 0.26, 8)
  shapes.cylinder(vec3(0.0, 0.16, 0.0), 0.27, 0.1, 0.2, 8)
}
mesh Finial from "finial.obj"
mesh Scrub[3](k) { shapes.tuft(11, 0.75, 0.3, 0.02, 40 + k * 31); displaced(0.18, 0.02) }

// ---- values shared with the GPU each frame
uniform film_t: f32 = 0.0        // film time; materials use this, never the running clock
uniform wake: f32 = 0.0          // how far the runes have lit around the circle
uniform dawn: f32 = 0.0
uniform heat: f32 = 0.0          // core brightness
uniform to_sun: vec3 = vec3(0.0, 1.0, 0.0)

fn grain(p: vec3) -> f32 { return noise.fbm3(p, 4) }
fn bump(p: vec3, n: vec3, amount: f32) -> vec3 {
  let e = 0.35
  let h = grain(p)
  return normalize(n - amount * vec3(grain(p + vec3(e, 0.0, 0.0)) - h, grain(p + vec3(0.0, e, 0.0)) - h, grain(p + vec3(0.0, 0.0, e)) - h))
}
material Sand {
  surface(f) {
    let p = f.world.xz
    let fade = 1.0 - smoothstep(18.0, 70.0, f.dist)
    let warp = noise.fbm2(p * 0.35, 3) * 5.0
    let phase = (p.x * 0.55 + p.y) * 5.2 + warp * 2.4
    let slope = cos(phase) * 0.16 * fade * smoothstep(12.0, 17.0, length(p))
    let speck = noise.value2(p * 38.0)
    let base = mix(#9a7650, #c59c6c, noise.fbm2(p * 0.12, 3) + 0.2)
    return Surface {
      albedo: base * (0.86 + 0.14 * sin(phase) * fade) * (0.92 + 0.16 * speck * fade)
      normal: normalize(f.normal + vec3(slope * 0.55, 0.0, slope))
      rough: 0.9
    }
  }
}
// one carved sign per cell, built from arcs, dots and strokes chosen by a hash
fn glyph(cell: vec2, q: vec2) -> f32 {
  let k = i32(cell.x) * 17 + i32(cell.y) * 5
  let s = noise.hash(k)
  let w = noise.hash(k + 1)
  let arc = max(abs(length(q - vec2(0.0, (w - 0.5) * 0.3)) - 0.21) - 0.017, if s < 0.5 { q.y - 0.02 } else { -q.x - 0.06 })
  let dot_ = length(q - vec2((s - 0.5) * 0.3, 0.27 - w * 0.5)) - 0.042
  let stem = max(abs(q.x - (w - 0.5) * 0.34) - 0.017, abs(q.y) - 0.33)
  let slash = max(abs(q.x + q.y * (s * 2.4 - 1.2)) - 0.021, abs(q.y - 0.1) - 0.2)
  let foot = max(abs(q.y + 0.31) - 0.017, abs(q.x) - 0.1 - w * 0.14)
  if w < 0.34 { return min(arc, min(dot_, foot)) }
  if w < 0.67 { return min(min(stem, slash), dot_) }
  return min(arc, min(slash, foot))
}
material Stone {
  surface(f) {
    let p = f.world
    let fine = 1.0 - smoothstep(20.0, 60.0, f.dist)
    let g = grain(p * 1.6)
    let strata = noise.value2(vec2(p.y * 3.2 + g * 1.5, f.tint.y * 17.0))
    let base = mix(#5b5048, #94826c, g * 0.8 + strata * 0.35)
    let dusty = smoothstep(0.55, 0.95, f.normal.y) * 0.7 + smoothstep(1.4, 0.0, p.y) * 0.35 * f.tint.w
    var glow = vec3(0.0)
    var cut_ = 0.0
    if f.tint.w > 0.5 && abs(f.local.x) < 0.52 && f.local.y > 1.3 && f.local.y < 7.6 && abs(f.normal.x * f.normal.x + f.normal.y * f.normal.y) < 0.9 {
      let u = vec2(f.local.x * 0.96 + 0.5, f.local.y * 0.92)
      let cell = floor(u) + vec2(floor(f.tint.y * 90.0), 0.0)
      let q = fract(u) - vec2(0.5)
      let d = glyph(cell, q)
      cut_ = 1.0 - smoothstep(-0.004, 0.012 + f.dist * 0.0006, d)
      let edge = smoothstep(0.5, 0.3, abs(q.x)) * smoothstep(0.5, 0.36, abs(q.y))
      let order = f.tint.x * 0.75 + f.local.y * 0.03
      let lit = smoothstep(order, order + 0.06, wake)
      glow = #37b8f0 * (cut_ * 4.2 + 0.16 * exp(-max(d, 0.0) * 9.0) * edge) * lit * (1.0 + 0.6 * exp(-abs(wake - order) * 24.0)) * (1.0 - 0.55 * dawn)
    }
    return Surface { albedo: mix(base, #b08d62, saturate(dusty)) * (1.0 - 0.6 * cut_), normal: bump(p * 2.4, f.normal, 0.55 * fine), rough: 0.88, glow: glow, ao: 0.6 + 0.4 * smoothstep(0.0, 1.2, p.y) }
  }
}
material Cliff {
  surface(f) {
    let bands = noise.value2(vec2(f.world.y * 0.22 + grain(f.world * 0.05) * 2.0, 3.0))
    return Surface { albedo: mix(#5a3b2c, #a06a45, bands), normal: bump(f.world * 0.22, f.normal, 0.8), rough: 0.95 }
  }
}
material Bronze {
  surface(f) {
    let g = grain(f.local * 2.6 + vec3(f.tint.x * 7.0))
    let patina = smoothstep(0.52, 0.68, g) * 0.8
    let brushed = noise.value2(vec2(atan2(f.local.z, f.local.x) * 60.0, f.local.y * 9.0))
    return Surface { albedo: mix(#d9964a, #3f7f70, patina), normal: bump(f.local * 5.0, f.normal, 0.1 + patina * 0.25), rough: mix(0.2 + brushed * 0.14, 0.75, patina), metal: 1.0 - patina }
  }
}
material Glowing { surface(f) { let rim = 0.35 + 0.65 * max(dot(f.normal, f.view), 0.0); return Surface { albedo: vec3(0.02), normal: f.normal, glow: f.tint.xyz * f.tint.w * rim } } }
material CoreFire {
  surface(f) {
    let n = noise.fbm3(f.local * 2.6 + vec3(0.0, film_t * -0.5, film_t * 0.2), 4)
    return Surface { albedo: mix(#1a1512, #3a2415, n), normal: bump(f.local * 3.0, f.normal, 0.6), rough: 0.45, metal: 0.4, glow: mix(#ff5a14, #ffe2a8, n) * (0.04 + pow(n * 1.6, 3.0)) * heat * 9.0 }
  }
}
material Planet {
  surface(f) {
    let swirl = noise.fbm3(f.local * vec3(1.6, 5.0, 1.6) + vec3(f.tint.w * 9.0), 4)
    return Surface { albedo: f.tint.xyz * (0.45 + swirl), normal: bump(f.local * 3.0 + vec3(f.tint.w * 5.0), f.normal, 0.22), rough: 0.42 + swirl * 0.3, metal: 0.15 }
  }
}
material Grass {
  displace(v) { let s = v.local.y * v.local.y; return vec3(sin(film_t * 1.7 + v.world.x * 0.3 + v.world.z * 0.2), 0.0, cos(film_t * 1.3 + v.world.x * 0.24)) * 0.09 * s }
  surface(f) { return Surface { albedo: mix(#4a3c22, #a89358, f.local.y * 1.2) * (0.7 + 0.5 * f.tint.x), normal: f.normal, rough: 0.9, ao: 0.4 + f.local.y * 0.8 } }
}
sky(d) {
  let up = max(d.y, 0.0)
  let s = max(dot(d, to_sun), 0.0)
  let night = mix(#1c2a4d, #04060e, pow(up, 0.5))
  let band = noise.fbm3(d * 3.0 + vec3(4.0), 4) * smoothstep(0.55, 0.0, abs(dot(d, normalize(vec3(0.5, 0.45, -0.6)))))
  var c = night + #6a78b8 * band * 0.16
  let g = d * 260.0
  let id = floor(g)
  let h = noise.hash3(i32(id.x), i32(id.y), i32(id.z))
  if h > 0.994 && d.y > 0.0 {
    let mag = fract(h * 7351.0)
    c += mix(#9fc0ff, #ffe0b8, fract(h * 9000.0)) * smoothstep(0.24 + 0.24 * mag, 0.0, length(g - id - vec3(0.5))) * (0.3 + 5.0 * pow(mag, 6.0)) * smoothstep(0.0, 0.2, d.y) * (1.0 - dawn)
  }
  let low = mix(#ff8b3d, #ffc27a, pow(s, 3.0)) * (0.35 + 1.5 * pow(s, 4.0))
  let morning = mix(low, #35619c * 0.75, pow(up, 0.42)) + #ffd49a * (pow(s, 90.0) * 1.5 + pow(s, 9.0) * 0.35)
  c = mix(c, morning, dawn)
  if d.y > 0.02 {
    let q = d.xz / (d.y + 0.16)
    let streak = smoothstep(0.42, 0.8, noise.fbm2(vec2(q.x * 0.7, q.y * 2.1) + vec2(3.0, 0.0), 5))
    c = mix(c, mix(#141b30, mix(#8d5a5c, #ffb070, pow(s, 2.0)) * 1.25, dawn), streak * 0.6 * smoothstep(0.02, 0.2, d.y))
  }
  c += #fff0d0 * smoothstep(0.99965, 0.9998, dot(d, to_sun)) * 60.0 * dawn
  return if d.y < 0.0 { mix(c, mix(#0a0c14, #6b4a33, dawn), smoothstep(0.0, -0.08, d.y)) } else { c }
}

// ---- what stands there, placed at compile time
fn on_ground(x: f32, z: f32, sink: f32) -> vec3 { return vec3(x, ground(vec2(x, z)) - sink, z) }
world {
  for k in 0..TILES * TILES { place Ground[k] with Sand at translate(vec3(0.0)) }
  place Dais with Stone at translate(vec3(0.0)) tint vec4(0.0, 0.3, 0.0, 0.0)
  place Inlay with Bronze at translate(vec3(0.0)) tint vec4(0.4)
  for i in 0..16 {
    let a = (f32(i) + 0.5) / 16.0 * TAU
    let h = 0.85 + noise.hash(i) * 0.3
    place Monolith[i % 3] with Stone at transform(on_ground(cos(a) * 21.0, sin(a) * 21.0, 0.3), yaw(PI * 0.5 - a) * axis_angle(vec3(1.0, 0.0, 0.0), (noise.hash(i + 40) - 0.5) * 0.08), vec3(1.0, h, 1.0)) tint vec4(f32(i) / 16.0, noise.hash(i + 9), 0.0, 1.0)
    place Finial with Bronze at transform(on_ground(cos(a) * 15.6, sin(a) * 15.6, 0.0), yaw(-a), vec3(1.0)) tint vec4(noise.hash(i))
  }
  for i in 0..26 {   // the ruined outer circle
    let a = f32(i) / 26.0 * TAU
    let fallen = noise.hash(i + 200) < 0.4
    let r = 34.0 + noise.hash(i + 100) * 4.0
    let tilt = if fallen { 1.48 } else { (noise.hash(i + 60) - 0.5) * 0.4 }
    place Monolith[(i + 1) % 3] with Stone at transform(on_ground(cos(a) * r, sin(a) * r, if fallen { -0.4 } else { 0.8 }), yaw(noise.hash(i + 300) * TAU) * axis_angle(vec3(1.0, 0.0, 0.0), tilt), vec3(0.95, 0.45 + noise.hash(i + 400) * 0.6, 1.1)) tint vec4(1.0, noise.hash(i + 500), 0.0, 0.0)
  }
  for i in 0..3400 {
    let a = noise.hash(i * 3 + 1000) * TAU
    let r = 16.0 + pow(noise.hash(i * 3 + 1001), 0.7) * 150.0
    let s = 0.05 + pow(noise.hash(i * 3 + 1002), 9.0) * 1.9
    place Rock[i & 3] with Stone at transform(on_ground(cos(a) * r, sin(a) * r, s * 0.25), axis_angle(vec3(noise.hash(i) - 0.5, 1.0, noise.hash(i + 5) - 0.5), a * 7.0), vec3(s, s * 0.7, s)) tint vec4(0.0, noise.hash(i + 77), 0.0, 0.0)
  }
  for i in 0..9000 {
    let a = noise.hash(i * 5 + 20000) * TAU
    let r = 14.5 + noise.hash(i * 5 + 20001) * 88.0
    let p = vec2(cos(a), sin(a)) * r
    if noise.value2(p * 0.09) > 0.42 { let s = 0.5 + noise.hash(i + 30000) * 0.8; place Scrub[i % 3] with Grass at transform(on_ground(p.x, p.y, 0.03), yaw(a * 9.0), vec3(s)) tint vec4(noise.hash(i + 40000)) }
  }
  for i in 0..22 {
    let a = f32(i) / 22.0 * TAU + noise.hash(i + 700) * 0.2
    let r = 205.0 + noise.hash(i + 701) * 120.0
    let s = 26.0 + noise.hash(i + 702) * 34.0
    if abs(sin(a) + 1.0) > 0.03 { place Mesa[i & 1] with Cliff at transform(vec3(cos(a) * r, -4.0, sin(a) * r), yaw(a * 5.0), vec3(s, s * (0.5 + noise.hash(i + 703) * 0.6), s)) }
  }
}

// ---- transport
state t: f32 = 0.0
state playing: bool = true
state scrubbing: bool = false
state idle: f32 = 0.0            // seconds since the viewer last touched anything

const BAR_Y: f32 = -0.9          // pointer space: y is -1..1, x is scaled by the aspect ratio
fn scrub(x: f32) { t = clamp((x / 1.2 + 1.0) * 0.5, 0.0, 1.0) * score.film.duration; idle = 0.0 }

on tick(dt) {
  idle += dt
  if playing && !scrubbing { t = min(t + dt, score.film.duration) }
}
on key "Space" down { idle = 0.0; if t >= score.film.duration { t = 0.0; playing = true } else { playing = !playing } }
on key "KeyR" down { restart() }
on key "ArrowRight" down { t = min(t + 5.0, score.film.duration); idle = 0.0 }
on key "ArrowLeft" down { t = max(t - 5.0, 0.0); idle = 0.0 }
on pointer down(p, _button) { if p.y < BAR_Y + 0.12 { scrubbing = true; scrub(p.x) } else { playing = !playing; idle = 0.0 } }
on pointer move(p, _d) { idle = 0.0; if scrubbing { scrub(p.x) } }
on pointer up(_p, _button) { scrubbing = false }

// ---- the shot
on view(alpha) {
  let ft = min(t + (if playing && !scrubbing { alpha / 60.0 } else { 0.0 }), score.film.duration)
  film_t = ft
  wake = score.film.wake(ft)
  dawn = score.film.dawn(ft)
  heat = score.film.heat(ft)
  let s = normalize(score.film.light_dir(ft))
  to_sun = normalize(score.film.sun_at(ft))
  camera { eye: score.film.eye(ft), look: score.film.look(ft), fov: score.film.fov(ft), range: 520.0 }
  sun { dir: s, color: score.film.light(ft), ambient: mix(1.0, 0.8, dawn), shadow_range: 95.0 }
  fog { color: mix(#0b1224, #c98a5c * 0.62, dawn), density: mix(0.0045, 0.0062, dawn), falloff: 0.055, base: 0.0, shafts: score.film.shafts(ft) }
  grade { exposure: mix(1.5, 0.92, dawn), bloom: 0.1, vignette: 0.4, saturation: 1.05, fade: score.film.fade(ft) }
  orrery(ft)
  lanterns(ft)
  titles(ft)
}
fn orrery(ft: f32) {
  let a = score.film.spin(ft)
  let base = translate(CORE)
  let upright = Transform { rot: axis_angle(vec3(1.0, 0.0, 0.0), PI * 0.5) }
  draw Band[0] with Bronze at base * upright tint vec4(0.1)
  for k in 0..2 { draw Arm with Bronze at base * Transform { rot: yaw(f32(k) * PI) } tint vec4(0.7) }
  // each ring hangs from the one outside it
  let r1 = base * Transform { rot: yaw(a * 0.55) }
  draw Band[1] with Bronze at r1 * upright tint vec4(0.3)
  let r2 = r1 * Transform { rot: axis_angle(vec3(0.0, 0.0, 1.0), 0.5 + a * 0.8) }
  draw Band[2] with Bronze at r2 tint vec4(0.5)
  let r3 = r2 * Transform { rot: axis_angle(vec3(1.0, 0.0, 0.0), 0.9 + a * 1.15) }
  draw Band[3] with Bronze at r3 tint vec4(0.8)
  draw Orb with CoreFire at base * Transform { rot: yaw(a * 0.7), scale: vec3(1.05 + 0.03 * sin(ft * 2.0) * heat) }
  light { at: CORE, color: #ffab5c * heat * 60.0, radius: 42.0 }
  for i in 0..5 {
    let r = 8.2 + f32(i) * 1.45
    let o = a * (1.1 - f32(i) * 0.16) + f32(i) * 2.2
    let p = CORE + vec3(cos(o) * r, sin(o * 0.7 + f32(i)) * 0.9, sin(o) * r)
    let size = 0.36 + noise.hash(i + 3) * 0.42
    let tone = if i == 0 { #c9b08a } else { if i == 1 { #4d8fb8 } else { if i == 2 { #b5533a } else { if i == 3 { #d8a860 } else { #7f8fc4 } } } }
    draw Orb with Planet at transform(p, yaw(o * 3.0), vec3(size)) tint vec4(tone, noise.hash(i))
    let m = o * 5.0
    draw Orb with Planet at transform(p + vec3(cos(m), 0.3, sin(m)) * size * 2.1, NO_ROTATION, vec3(size * 0.24)) tint vec4(#b8b2a8, 0.4)
  }
  if heat > 0.01 {
    for i in 0..320 {
      let h = noise.hash(i * 3 + 90)
      let life = fract(ft * (0.05 + 0.05 * h) + noise.hash(i * 3 + 91))
      let b = h * TAU * 3.0 + life * 5.0 + a * 0.4
      let r = 1.2 + life * (4.0 + 9.0 * noise.hash(i * 3 + 92))
      let glow = sin(life * PI) * heat
      draw Spark with Glowing at transform(CORE + vec3(cos(b) * r, -1.5 + life * 11.0, sin(b) * r), NO_ROTATION, vec3(0.018 + 0.03 * glow)) tint vec4(#ffb45e, 9.0 * glow)
    }
  }
}
fn lanterns(ft: f32) {
  let rise = score.film.rise(ft)
  for i in 0..64 {
    let h = noise.hash(i + 600)
    let a = f32(i) / 64.0 * TAU + ft * 0.018
    let r = 16.8 + 13.0 * h + sin(ft * 0.2 + h * 20.0) * 0.9
    let climb = max(rise * 1.4 - noise.hash(i + 650) * 0.4, 0.0)
    let p = vec3(cos(a) * r, 2.0 + 2.6 * noise.hash(i + 660) + sin(ft * 0.7 + h * 30.0) * 0.25 + climb * climb * 34.0, sin(a) * r)
    let flicker = 0.85 + 0.15 * sin(ft * 9.0 + h * 80.0)
    let q = axis_angle(vec3(sin(h * 40.0), 0.0, cos(h * 40.0)), 0.12 * sin(ft * 0.9 + h * 12.0))
    draw Lantern with Glowing at transform(p, q, vec3(1.15)) tint vec4(#ff9a45, 3.2 * flicker)
    if i % 4 == 0 { light { at: p, color: #ff9440 * 5.5 * flicker, radius: 11.0 } }
  }
}
fn titles(ft: f32) {
  let size = hud_size()
  let on_ = score.film.title(ft)
  if on_ > 0.0 {
    text(vec2(size.x * 0.5, 84.0), 44.0, vec4(0.97, 0.92, 0.84, on_), CENTER, "First Light at the Orrery")
    text(vec2(size.x * 0.5, 142.0), 17.0, vec4(0.85, 0.8, 0.74, on_ * 0.8), CENTER, "a film written in UnoriWorldLang")
  }
  let show = if playing { 1.0 - smoothstep(2.0, 3.0, idle) } else { 1.0 }
  if show > 0.0 {
    let w = size.y * 1.2
    let x = (size.x - w) * 0.5
    let k = ft / score.film.duration
    rect(vec2(x, 682.0), vec2(w, 4.0), vec4(1.0, 1.0, 1.0, 0.22 * show), 2.0)
    rect(vec2(x, 682.0), vec2(w * k, 4.0), vec4(1.0, 0.78, 0.5, 0.95 * show), 2.0)
    rect(vec2(x + w * k - 6.0, 678.0), vec2(12.0, 12.0), vec4(1.0, 0.86, 0.66, show), 6.0)
    text(vec2(x, 650.0), 15.0, vec4(1.0, 1.0, 1.0, 0.8 * show), LEFT, "{ft:.1} / {score.film.duration:.0} s")
    if playing { text(vec2(x + w, 650.0), 15.0, vec4(1.0, 1.0, 1.0, 0.6 * show), RIGHT, "Space pause    Arrows seek    R replay") } else { text(vec2(x + w, 650.0), 15.0, vec4(1.0, 0.86, 0.66, show), RIGHT, "Paused    Space play    Arrows seek    R replay") }
  }
}
