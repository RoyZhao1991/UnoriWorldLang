// Skerry: roll the keystone around a small island. Gather motes in quick chains, knock the tumblers into the sea,
// and keep the wisps off you. All movement comes from a fixed 120 Hz simulation; nothing follows a recorded path.
use noise from "std/noise"
use random from "std/random"
use shapes from "../shared/shapes.wl"
use island from "island.wl"

program "Skerry" { tick_rate: 120hz, frame_ms: 16.6, triangles: 1500000, draws: 900 }

// ---- tuning: change these and the game changes
const ROUND: f32 = 90s
const GRAVITY: f32 = 22.0
const PUSH: f32 = 30.0
const JUMP: f32 = 9.5
const BOUNCE: f32 = 0.45
const PULSE_RANGE: f32 = 11.0
const PULSE_POWER: f32 = 19.0
const MOTES: i32 = 34
const TUMBLERS: i32 = 16
const WISPS: i32 = 6
const BODIES: i32 = TUMBLERS + 1      // body 0 is the keystone
const SEA: f32 = 0.0
const FOV: f32 = 58deg

struct Body { pos: vec3, prev: vec3, vel: vec3, rot: quat, r: f32, ground: bool }
struct Trunk { x: f32, z: f32, r: f32 }

event Gathered(i: i32)
event Drowned(i: i32)
event Stung(from: vec3)

const REST: Body = Body { pos: vec3(0.0), prev: vec3(0.0), vel: vec3(0.0), rot: NO_ROTATION, r: 0.7, ground: false }
state body: [Body; BODIES] = [REST; BODIES]
state touched: [bool; BODIES] = [false; BODIES]      // only tumblers you moved score when they sink
state mote: [vec3; MOTES] = [vec3(0.0); MOTES]
state wisp: [vec3; WISPS] = [vec3(0.0); WISPS]
state wisp_prev: [vec3; WISPS] = [vec3(0.0); WISPS]
state wisp_vel: [vec3; WISPS] = [vec3(0.0); WISPS]
state trunk: [Trunk; island.TREES + island.STONES] = [Trunk { x: 0.0, z: 0.0, r: 0.0 }; island.TREES + island.STONES]
state trunks: i32 = 0
state score: i32 = 0
state chain: i32 = 0
state chain_left: f32 = 0.0
state time_left: f32 = ROUND
state gathered: i32 = 0
state drowned: i32 = 0
state hits: i32 = 0
state yaw_: f32 = 0.6
state pitch: f32 = 0.34
state zoom: f32 = 9.5
state eye: vec3 = vec3(0.0, 8.0, 12.0)
state eye_prev: vec3 = vec3(0.0, 8.0, 12.0)
state dragged: f32 = 0.0
state held: bool = false
state pulse_at: vec3 = vec3(0.0)
state pulse_age: f32 = 9.0
state stung: f32 = 0.0            // brief invulnerability and red flash

// ---- simulation
fn drop_point(spread: f32) -> vec3 {   // a random dry, fairly flat place
  for _k in 0..24 {
    let p = vec2(random.between(-1.0, 1.0), random.between(-1.0, 1.0)) * spread
    let y = island.height(p)
    if y > 1.0 && y < 9.0 && length(p) > 9.0 { return vec3(p.x, y, p.y) }
  }
  return vec3(9.0, island.height(vec2(9.0, 0.0)), 0.0)
}
fn spawn_mote(i: i32) { let p = drop_point(66.0); mote[i] = p + vec3(0.0, 0.95, 0.0) }
fn spawn_tumbler(i: i32) {
  let r = random.between(0.75, 1.25)
  let p = drop_point(58.0) + vec3(0.0, r + 5.0, 0.0)
  body[i] = Body { pos: p, prev: p, vel: vec3(0.0), rot: NO_ROTATION, r: r, ground: false }
  touched[i] = false
}
fn spawn_wisp(i: i32) {
  let a = random.next() * TAU
  wisp[i] = vec3(cos(a) * 60.0, 6.0, sin(a) * 60.0)
  wisp_prev[i] = wisp[i]
  wisp_vel[i] = vec3(0.0)
}
fn respawn_keystone() {
  let p = vec3(0.0, island.height(vec2(0.0)) + 2.2, 0.0)
  body[0] = Body { pos: p, prev: p, vel: vec3(0.0), rot: NO_ROTATION, r: 0.7, ground: false }
}
on start {
  for i in 0..island.TREES { let t = island.tree(i); if t.w > 0.0 { trunk[trunks] = Trunk { x: t.x, z: t.z, r: 0.26 * t.w }; trunks += 1 } }
  for i in 0..island.STONES { let s = island.stone(i); if s.w > 0.0 { trunk[trunks] = Trunk { x: s.x, z: s.z, r: s.w }; trunks += 1 } }
  respawn_keystone()
  for i in 1..BODIES { spawn_tumbler(i) }
  for i in 0..MOTES { spawn_mote(i) }
  for i in 0..WISPS { spawn_wisp(i) }
}
fn axis(neg: bool, pos: bool) -> f32 { return (if pos { 1.0 } else { 0.0 }) - (if neg { 1.0 } else { 0.0 }) }
fn view_dir() -> vec3 { return vec3(sin(yaw_) * cos(pitch), sin(pitch), cos(yaw_) * cos(pitch)) }   // from keystone toward the camera

fn drive(dt: f32) {
  let x = axis(key("KeyA") || key("ArrowLeft"), key("KeyD") || key("ArrowRight"))
  let z = axis(key("KeyW") || key("ArrowUp"), key("KeyS") || key("ArrowDown"))
  let want = vec3(cos(yaw_) * x + sin(yaw_) * z, 0.0, cos(yaw_) * z - sin(yaw_) * x)
  let grip = if body[0].ground { 1.0 } else { 0.3 }
  if length(want) > 0.0 { body[0].vel += normalize(want) * PUSH * grip * dt }
}
fn integrate(i: i32, dt: f32) {
  var b = body[i]
  b.prev = b.pos
  b.vel.y -= GRAVITY * dt
  let speed = length(b.vel)
  if speed > 26.0 { b.vel = b.vel * (26.0 / speed) }
  b.pos += b.vel * dt
  b.ground = false
  let n = island.normal_at(b.pos.xz)
  let gap = (b.pos.y - island.height(b.pos.xz)) * n.y - b.r
  if gap < 0.0 {
    b.pos -= n * gap
    let into = dot(b.vel, n)
    if into < 0.0 { b.vel -= n * into * (if into < -3.0 { 1.0 + BOUNCE } else { 1.0 }) }
    b.ground = true
    b.vel = b.vel * (1.0 - (if i == 0 { 1.5 } else { 0.55 }) * dt)
  }
  // rolling without slipping: spin about the axis perpendicular to travel
  let flat = vec3(b.vel.x, 0.0, b.vel.z)
  let v = length(flat)
  if v > 0.02 { b.rot = quat_normalize(axis_angle(vec3(flat.z, 0.0, -flat.x), v * dt / b.r) * b.rot) }
  body[i] = b
}
fn hit_trunks(i: i32) {
  let r = body[i].r
  for k in 0..trunks {
    let d = vec2(body[i].pos.x - trunk[k].x, body[i].pos.z - trunk[k].z)
    let reach = r + trunk[k].r
    let d2 = dot(d, d)
    if d2 < reach * reach && d2 > 0.000001 {
      let l = sqrt(d2)
      let n = vec3(d.x / l, 0.0, d.y / l)
      body[i].pos += n * (reach - l)
      let into = dot(body[i].vel, n)
      if into < 0.0 { body[i].vel -= n * into * (1.0 + BOUNCE) }
    }
  }
}
fn collide(i: i32, j: i32) {
  let d = body[j].pos - body[i].pos
  let reach = body[i].r + body[j].r
  let d2 = dot(d, d)
  if d2 >= reach * reach || d2 < 0.000001 { return }
  if i == 0 || touched[i] { touched[j] = true }
  let l = sqrt(d2)
  let n = d / l
  let mi = body[i].r * body[i].r * body[i].r
  let mj = body[j].r * body[j].r * body[j].r
  let share = mj / (mi + mj)
  body[i].pos -= n * ((reach - l) * share)
  body[j].pos += n * ((reach - l) * (1.0 - share))
  let closing = dot(body[j].vel - body[i].vel, n)
  if closing < 0.0 {
    let push = -(1.0 + 0.75) * closing
    body[i].vel -= n * (push * share)
    body[j].vel += n * (push * (1.0 - share))
  }
}
fn fly_wisp(i: i32, dt: f32) {
  wisp_prev[i] = wisp[i]
  let target = body[0].pos + vec3(sin(now() * 0.9 + f32(i) * 2.0) * 5.0, 0.6, cos(now() * 0.7 + f32(i) * 3.0) * 5.0) * smoothstep(3.0, 14.0, distance(wisp[i], body[0].pos))
  wisp_vel[i] += normalize(target - wisp[i]) * 7.0 * dt
  for j in 0..WISPS { if j != i { let d = wisp[i] - wisp[j]; let l = length(d); if l < 5.0 && l > 0.001 { wisp_vel[i] += d / l * (5.0 - l) * 1.4 * dt } } }
  let cap_ = 4.6 + 1.6 * (1.0 - time_left / ROUND)
  let v = length(wisp_vel[i])
  if v > cap_ { wisp_vel[i] = wisp_vel[i] * (1.0 - min(1.0, 3.0 * dt) * (1.0 - cap_ / v)) }
  wisp[i] += wisp_vel[i] * dt
  let floor_ = max(island.height(wisp[i].xz), SEA) + 0.9
  if wisp[i].y < floor_ { wisp[i].y = floor_; wisp_vel[i].y = max(wisp_vel[i].y, 0.0) }
  if stung <= 0.0 && distance(wisp[i], body[0].pos) < 1.25 { emit Stung(wisp[i]) }
}

on tick(dt) {
  if time_left <= 0.0 { eye_prev = eye; for i in 0..BODIES { body[i].prev = body[i].pos }; for i in 0..WISPS { wisp_prev[i] = wisp[i] }; return }
  time_left = max(time_left - dt, 0.0)
  chain_left = max(chain_left - dt, 0.0)
  if chain_left <= 0.0 { chain = 0 }
  stung = max(stung - dt, 0.0)
  pulse_age += dt
  drive(dt)
  for i in 0..BODIES { integrate(i, dt); hit_trunks(i) }
  for i in 0..BODIES { for j in i + 1..BODIES { collide(i, j) } }
  for i in 0..BODIES { if body[i].pos.y < SEA - 0.4 { emit Drowned(i) } }
  for i in 0..WISPS { fly_wisp(i, dt) }
  for i in 0..MOTES { if distance(mote[i], body[0].pos) < 1.45 { emit Gathered(i) } }
  // the camera eases toward its orbit and never dips under the hills
  eye_prev = eye
  var goal = body[0].pos + vec3(0.0, 1.0, 0.0) + view_dir() * zoom
  goal.y = max(goal.y, max(island.height(goal.xz), SEA) + 0.8)
  eye += (goal - eye) * min(1.0, 9.0 * dt)
}
on Gathered(i) {
  chain = min(chain + 1, 8)
  chain_left = 3.5
  score += 10 * chain
  gathered += 1
  spawn_mote(i)
}
on Drowned(i) {
  if i == 0 { time_left = max(time_left - 5.0, 0.0); chain = 0; respawn_keystone() } else { if touched[i] { score += 50; drowned += 1 }; spawn_tumbler(i) }
}
on Stung(from) {
  if stung <= 0.0 {
    stung = 1.6
    hits += 1
    time_left = max(time_left - 4.0, 0.0)
    chain = 0
    body[0].vel += normalize(body[0].pos - from + vec3(0.0, 0.6, 0.0)) * 11.0
  }
}
on key "Space" down { if body[0].ground { body[0].vel.y += JUMP } }
on key "KeyR" down { restart() }
on pointer down(_p, _button) { held = true; dragged = 0.0 }
on pointer move(_p, d) {
  if held { yaw_ -= d.x * 1.9; pitch = clamp(pitch - d.y * 1.4, -0.12, 1.35); dragged += length(d) }
}
on pointer wheel(d) { zoom = clamp(zoom * (1.0 + d * 0.12), 4.5, 26.0) }
on pointer up(p, _button) {
  if held && dragged < 0.03 && pulse_age > 0.8 && time_left > 0.0 {   // a click, not a drag: fire where the pointer meets the ground
    pulse_at = aim(p)
    pulse_age = 0.0
    for i in 1..BODIES { if distance(body[i].pos, pulse_at) < PULSE_RANGE { touched[i] = true }; body[i].vel += shove(body[i].pos) }
    for i in 0..WISPS { wisp_vel[i] += shove(wisp[i]) * 1.3 }
  }
  held = false
}
fn shove(p: vec3) -> vec3 {
  let d = p - pulse_at
  let l = length(d)
  if l > PULSE_RANGE { return vec3(0.0) }
  return (d / max(l, 0.5) + vec3(0.0, 0.45, 0.0)) * PULSE_POWER * (1.0 - l / PULSE_RANGE * 0.7)
}
fn aim(p: vec2) -> vec3 {   // march the pointer ray to the terrain
  let look = body[0].pos + vec3(0.0, 1.0, 0.0)
  let fwd = normalize(look - eye)
  let right = normalize(cross(fwd, vec3(0.0, 1.0, 0.0)))
  let up = cross(right, fwd)
  let ray = normalize(fwd + (right * p.x + up * p.y) * tan(FOV * 0.5))
  var s = 1.0
  for _k in 0..90 {
    let q = eye + ray * s
    if q.y < max(island.height(q.xz), SEA) { return q }
    s += 0.12 + s * 0.02
    if s > 45.0 { break }
  }
  return look
}

// ---- meshes
const TILES: i32 = 10
const TILE: f32 = 22.0
mesh Land[TILES * TILES](k) {
  let n = 30
  let corner = vec2(f32(k % TILES), f32(k / TILES)) * TILE - vec2(f32(TILES) * TILE * 0.5)
  for j in 0..n + 1 { for i in 0..n + 1 {
    let p = corner + vec2(f32(i), f32(j)) * (TILE / f32(n))
    vert_full(vec3(p.x, island.height(p), p.y), island.normal_at(p), vec2(0.0))
  } }
  for j in 0..n { for i in 0..n { let a = j * (n + 1) + i; quad(a, a + n + 1, a + n + 2, a + 1) } }
  seal()
}
mesh Water {
  let n = 24
  for j in 0..n + 1 { for i in 0..n + 1 { vert_full(vec3(f32(i) / f32(n) - 0.5, 0.0, f32(j) / f32(n) - 0.5), vec3(0.0, 1.0, 0.0), vec2(0.0)) } }
  for j in 0..n { for i in 0..n { let a = j * (n + 1) + i; quad(a, a + n + 1, a + n + 2, a + 1) } }
  seal()
  displaced(0.003, 0.003)   // the swell, 0.155 at most, over a 52-unit tile
}
mesh Trunk_ { shapes.cylinder(vec3(0.0, -0.5, 0.0), 0.26, 0.08, 4.2, 10) }
mesh Pine[3](k) {   // stacked skirts of needles with ragged hems
  displaced(0.2, 0.02)
  crease(75deg)
  let n = 26
  let layers = 5
  for l in 0..layers {
    let t = f32(l) / f32(layers)
    let base = 1.0 + t * 3.5
    let r = 1.55 * (1.0 - t * 0.78)
    let tip = vert(vec3(0.0, base + 1.5 - t * 0.35, 0.0))
    let mid = vert(vec3(0.0, base + 0.28, 0.0))
    var first = 0
    for i in 0..n {
      let a = f32(i) / f32(n) * TAU + t * 2.0
      let jag = (if i % 2 == 0 { 1.0 } else { 0.7 }) * (0.86 + 0.28 * noise.hash(i + l * 40 + k * 300))
      let v = vert(vec3(cos(a) * r * jag, base - 0.22 * jag + 0.12 * noise.hash(i * 3 + l * 17 + k), sin(a) * r * jag))
      if i == 0 { first = v }
    }
    for i in 0..n { let j = (i + 1) % n; tri(tip, first + j, first + i); tri(mid, first + i, first + j) }
  }
}
mesh Boulder[3](k) { shapes.ball(vec3(0.0), 1.0, 26, 0.34, f32(k) * 4.7 + 1.0) }
mesh Menhir[2](k) { shapes.slab(vec3(0.72, 1.7, 0.5), 0.3, 0.2, f32(k) * 21.0, 14) }
mesh Blades[4](k) { shapes.tuft(15, 0.52, 0.36, 0.028, k * 57); displaced(2.1, 0.02) }
mesh Flower {
  shapes.tuft(3, 0.42, 0.05, 0.016, 9)
  displaced(1.4, 0.02)
  for i in 0..6 {
    let a = f32(i) / 6.0 * TAU
    let c = vec3(0.0, 0.46, 0.0)
    let d = vec3(cos(a), 0.25, sin(a))
    let s = vec3(-sin(a), 0.0, cos(a)) * 0.05
    let v = vert_full(c, vec3(0.0, 1.0, 0.0), vec2(0.0, 2.0))
    vert_full(c + d * 0.09 - s, vec3(0.0, 1.0, 0.0), vec2(0.0, 2.0))
    vert_full(c + d * 0.15, vec3(0.0, 1.0, 0.0), vec2(0.0, 2.0))
    vert_full(c + d * 0.09 + s, vec3(0.0, 1.0, 0.0), vec2(0.0, 2.0))
    quad(v, v + 3, v + 2, v + 1)
    quad(v, v + 1, v + 2, v + 3)
  }
}
mesh Keystone { shapes.ball(vec3(0.0), 1.0, 48, 0.0, 0.0) }
mesh Wraith { shapes.ball(vec3(0.0), 1.0, 40, 0.0, 0.0); displaced(0.65, 0.65) }
mesh Tumbler[2](k) { shapes.ball(vec3(0.0), 1.0, 30, 0.13, f32(k) * 9.0 + 3.0) }
mesh Shard {
  crease(10deg)
  let a = shapes.ring(vec3(0.0, 0.0, 0.0), 0.2, 5)
  let top = vert(vec3(0.0, 0.42, 0.0))
  let low = vert(vec3(0.0, -0.34, 0.0))
  for i in 0..5 { let j = (i + 1) % 5; tri(top, a + j, a + i); tri(low, a + i, a + j) }
}

// ---- materials
uniform to_sun: vec3 = vec3(0.4, 0.6, 0.3)
uniform alarm: f32 = 0.0
uniform hero: vec3 = vec3(0.0)
uniform ring_: vec4 = vec4(0.0)       // pulse centre and radius

fn grain(p: vec3) -> f32 { return noise.fbm3(p, 4) }
fn bump(p: vec3, n: vec3, amount: f32) -> vec3 {
  let e = 0.3
  let h = grain(p)
  return normalize(n - amount * vec3(grain(p + vec3(e, 0.0, 0.0)) - h, grain(p + vec3(0.0, e, 0.0)) - h, grain(p + vec3(0.0, 0.0, e)) - h))
}
material Turf {
  surface(f) {
    let p = f.world.xz
    let broad = noise.fbm2(p * 0.07, 3)
    let fine = noise.fbm2(p * 2.6, 3)
    let steep = smoothstep(0.86, 0.72, f.normal.y + (fine - 0.45) * 0.14)
    let beach = smoothstep(1.35, 0.7, f.world.y + (fine - 0.4) * 0.7)
    let grass = mix(mix(#33521c, #6d8a2c, broad * 1.25), #a39a45, smoothstep(0.55, 0.85, noise.value2(p * 0.045 + vec2(9.0)))) * (0.62 + 0.6 * fine)
    let rock = mix(#5d574e, #978c7c, noise.value2(vec2(f.world.y * 2.6 + fine * 2.0, 1.0)))
    let sand = mix(#c9ae7c, #e4cf9f, fine) * mix(0.52, 1.0, smoothstep(0.0, 0.42, f.world.y))
    let wave = exp(-abs(distance(f.world, ring_.xyz) - ring_.w) * 3.2) * step(0.01, ring_.w)
    return Surface {
      albedo: mix(mix(grass, rock, steep), sand, beach)
      normal: bump(f.world * 1.3, f.normal, 0.2 + 0.5 * steep)
      rough: mix(0.95, 0.45, beach * smoothstep(0.35, 0.05, f.world.y))
      glow: #ffc65c * wave * 2.2 * smoothstep(PULSE_RANGE, 2.0, ring_.w)
    }
  }
}
fn swell(p: vec2, t: f32) -> f32 { return sin(p.x * 0.21 + t * 0.9) * 0.07 + sin(p.y * 0.27 - t * 1.1 + p.x * 0.09) * 0.06 + sin((p.x + p.y) * 0.55 + t * 1.7) * 0.025 }
material Ocean {
  displace(v) { return vec3(0.0, swell(v.world.xz, v.time), 0.0) }
  surface(f) {
    let p = f.world.xz
    let t = f.time
    let e = 0.12
    let near = 1.0 - smoothstep(12.0, 120.0, f.dist)
    let q = p * 0.75 + vec2(t * 0.35, t * 0.22)
    let r = p * 1.9 - vec2(t * 0.5, t * -0.3)
    let c = noise.fbm2(q, 3) + 0.4 * noise.value2(r)
    let dx = noise.fbm2(q + vec2(e, 0.0), 3) + 0.4 * noise.value2(r + vec2(e, 0.0)) - c
    let dz = noise.fbm2(q + vec2(0.0, e), 3) + 0.4 * noise.value2(r + vec2(0.0, e)) - c
    let depth = max(f.world.y - island.height(p), 0.0)
    let shallow = exp(-depth * 0.85)
    let body_ = mix(#06364a, #2fa79a, shallow)
    let lap = sin(depth * 5.5 - t * 1.6 + c * 5.0) * 0.5 + 0.5
    let foam = smoothstep(0.62, 0.95, lap * exp(-depth * 1.7) + c * 0.3 - 0.12) + smoothstep(0.16, 0.0, depth)
    return Surface { albedo: mix(body_ * 0.75, vec3(0.88), saturate(foam)), normal: normalize(vec3(-dx * 1.15 * near, 1.0, -dz * 1.15 * near)), rough: mix(0.09, 0.7, saturate(foam)), glow: body_ * 0.05 }
  }
}
material Bark { surface(f) { return Surface { albedo: mix(#3a2819, #6b4c31, noise.value2(vec2(atan2(f.local.z, f.local.x) * 5.0, f.local.y * 1.5))), normal: bump(f.world * vec3(4.0, 1.0, 4.0), f.normal, 0.7), rough: 0.95 } } }
material Needles {
  displace(v) { let k = v.local.y * 0.018; return vec3(sin(v.time * 1.1 + v.world.x * 0.2), 0.0, cos(v.time * 0.9 + v.world.z * 0.23)) * k }
  surface(f) {
    let g = noise.value3(f.local * 7.0)
    let rim = smoothstep(0.2, 1.5, length(f.local.xz))
    let back = pow(max(dot(-f.view, to_sun), 0.0), 3.0)
    return Surface { albedo: mix(#16301f, #3f6b30, g * 0.55 + rim * 0.5) * (0.75 + 0.5 * f.tint.x) + #6b7a1e * 0.35 * back * rim, normal: bump(f.local * 6.0, f.normal, 0.7), rough: 0.85, ao: 0.35 + 0.65 * rim }
  }
}
material Meadow {
  displace(v) {
    let lift = v.local.y * v.local.y * 3.2
    let gust = noise.value2(v.world.xz * 0.11 + vec2(v.time * 0.8, v.time * 0.3))
    let away = v.world - hero
    let d = max(length(away), 0.05)
    return (vec3(0.5, 0.0, 0.25) * (gust - 0.3) + vec3(away.x, -0.5, away.z) / d * 0.8 * smoothstep(1.7, 0.5, d)) * lift
  }
  surface(f) {
    let petal = step(1.5, f.uv.y)
    let blade = mix(#2f4d18, #9db044, f.local.y * 1.7) * (0.7 + 0.6 * f.tint.x)
    return Surface { albedo: mix(blade, f.tint.yzw, petal), normal: normalize(mix(vec3(0.0, 1.0, 0.0), f.normal, 0.4)), rough: 0.8, ao: 0.35 + min(f.local.y * 2.0, 0.65), glow: blade * 0.18 * pow(max(dot(-f.view, to_sun), 0.0), 3.0) }
  }
}
material Granite {
  surface(f) {
    let g = grain(f.world * 1.8)
    let moss = smoothstep(0.35, 0.8, f.normal.y + (g - 0.5) * 0.9)
    return Surface { albedo: mix(mix(#57534e, #a39b8e, g), #57702c, moss * 0.75), normal: bump(f.world * 2.6, f.normal, 0.7), rough: 0.9 }
  }
}
material Polished {
  surface(f) {
    let g = grain(f.local * 2.2)
    let vein = 1.0 - smoothstep(0.0, 0.035, abs(g - 0.47))
    let belt = 1.0 - smoothstep(0.02, 0.05, abs(f.local.y))
    let gold = max(vein, belt)
    return Surface { albedo: mix(mix(#12303d, #2c6d78, g), #ffc35a, gold), normal: f.normal, rough: mix(0.16, 0.28, gold), metal: gold, glow: #ffb040 * gold * 0.55 + #ff3018 * alarm * 0.8 }
  }
}
material Clay {
  surface(f) {
    let g = grain(f.local * 2.4 + vec3(f.tint.x * 9.0))
    let band_ = smoothstep(0.02, 0.0, abs(abs(f.local.y) - 0.45) - 0.05)
    return Surface { albedo: mix(mix(#7c3a26, #c47546, g), #ecd9b4, band_ * 0.9), normal: bump(f.local * 3.0, f.normal, 0.45), rough: 0.75 }
  }
}
material Gleam { surface(f) { let e = 0.4 + 0.6 * pow(1.0 - max(dot(f.normal, f.view), 0.0), 2.0); return Surface { albedo: f.tint.xyz * 0.4, normal: f.normal, rough: 0.2, glow: f.tint.xyz * f.tint.w * e } } }
material Shade {
  displace(v) { return v.normal * (noise.value3(v.local * 3.0 + vec3(0.0, v.time * -2.2, v.tint.x * 30.0)) - 0.3) * 0.55 }
  surface(f) { let rim = pow(1.0 - max(dot(f.normal, f.view), 0.0), 2.2); return Surface { albedo: vec3(0.015, 0.01, 0.025), normal: f.normal, rough: 0.6, glow: mix(#7a35ff, #ff3a5e, f.tint.y) * rim * 3.4 } }
}
sky(d) {
  let up = max(d.y, 0.0)
  let s = max(dot(d, to_sun), 0.0)
  var c = mix(#b5d3e2, #1f62b4, pow(up, 0.42)) * 1.12 + #ffdca6 * (pow(s, 6.0) * 0.28 + pow(s, 60.0) * 0.5)
  if d.y > 0.015 {
    let q = d.xz / (d.y + 0.12)
    let n = noise.fbm2(q * 0.95 + vec2(12.0, 4.0), 5)
    let lit = noise.fbm2(q * 0.95 + vec2(12.0, 4.0) + to_sun.xz * 0.22, 4)
    let cloud = smoothstep(0.44, 0.7, n) * smoothstep(0.015, 0.16, d.y)
    c = mix(c, mix(#fff4e2 * 1.25, #8fa3b8, saturate((lit - 0.3) * 2.0)) + #ffd9a0 * pow(s, 8.0) * 0.5, cloud * 0.88)
  }
  c += #fff3da * smoothstep(0.9996, 0.9999, dot(d, to_sun)) * 45.0
  return if d.y < 0.0 { mix(c, #29504f * 0.8, smoothstep(0.0, -0.12, d.y)) } else { c }
}

// ---- the island, placed at compile time
fn stand(p: vec2, sink: f32) -> vec3 { return vec3(p.x, island.height(p) - sink, p.y) }
fn lean(p: vec2, turn: f32) -> quat { return rotation_between(vec3(0.0, 1.0, 0.0), island.normal_at(p)) * yaw(turn) }
world {
  for k in 0..TILES * TILES { place Land[k] with Turf at translate(vec3(0.0)) }
  for j in 0..16 { for i in 0..16 {
    let c = vec2(f32(i) - 7.5, f32(j) - 7.5) * 52.0
    place Water with Ocean at transform(vec3(c.x, SEA, c.y), NO_ROTATION, vec3(52.0, 1.0, 52.0))
  } }
  for i in 0..island.TREES {
    let t = island.tree(i)
    if t.w > 0.0 {
      let x = transform(t.xyz, yaw(f32(i) * 1.7), vec3(t.w, t.w * (0.9 + noise.hash(i) * 0.35), t.w))
      place Trunk_ with Bark at x
      place Pine[i % 3] with Needles at x tint vec4(noise.hash(i + 50), 0.0, 0.0, 0.0)
    }
  }
  for i in 0..island.STONES { let s = island.stone(i); if s.w > 0.0 { place Menhir[i & 1] with Granite at transform(s.xyz - vec3(0.0, 0.25, 0.0), yaw(f32(i) * 2.1) * axis_angle(vec3(1.0, 0.0, 0.0), (noise.hash(i) - 0.5) * 0.22), vec3(1.0, 0.75 + noise.hash(i + 8) * 0.6, 1.0)) } }
  for i in 0..1500 {
    let p = vec2(noise.hash(i * 2 + 5001) - 0.5, noise.hash(i * 2 + 5002) - 0.5) * 205.0
    let s = 0.07 + pow(noise.hash(i + 7000), 6.0) * (if island.height(p) < 0.6 { 1.7 } else { 0.4 })
    if island.height(p) > -1.6 && length(p) > 6.0 { place Boulder[i % 3] with Granite at transform(stand(p, s * 0.3), axis_angle(vec3(0.3, 1.0, noise.hash(i)), f32(i)), vec3(s * 1.2, s * 0.8, s)) }
  }
  for i in 0..30000 {
    let p = vec2(noise.hash(i * 2 + 9001) - 0.5, noise.hash(i * 2 + 9002) - 0.5) * 158.0
    let y = island.height(p)
    if y > 1.2 && island.normal_at(p).y > 0.8 && noise.value2(p * 0.12) + noise.hash(i + 3) * 0.5 > 0.5 {
      let q = lean(p, f32(i))
      if i % 11 == 0 {
        let tone = if i % 3 == 0 { #ffffff } else { if i % 3 == 1 { #ffb53d } else { #c58cff } }
        place Flower with Meadow at transform(stand(p, 0.02), q, vec3(0.9 + noise.hash(i) * 0.6)) tint vec4(noise.hash(i + 4), tone)
      } else { place Blades[i & 3] with Meadow at transform(stand(p, 0.03), q, vec3(0.75 + noise.hash(i) * 0.85)) tint vec4(noise.hash(i + 4), 0.0, 0.0, 0.0) }
    }
  }
}

// ---- drawing
on view(alpha) {
  let ball = mix(body[0].prev, body[0].pos, alpha)
  let from = mix(eye_prev, eye, alpha)
  let clock = now()
  to_sun = normalize(vec3(0.62, 0.4, 0.38))
  alarm = stung * 0.6
  hero = ball
  ring_ = vec4(pulse_at, if pulse_age < 0.7 { pulse_age / 0.7 * PULSE_RANGE } else { 0.0 })
  camera { eye: from, look: ball + vec3(0.0, 1.0, 0.0), fov: FOV, range: 480.0 }
  sun { dir: to_sun, color: vec3(3.6, 3.05, 2.3), ambient: 0.95, shadow_range: 85.0 }
  fog { color: #b9cdd2 * 0.8, density: 0.0021, falloff: 0.03, base: 0.0, shafts: 0.07 }
  grade { exposure: 0.92, bloom: 0.055, vignette: 0.22, saturation: 1.12 }
  draw Keystone with Polished at transform(ball, body[0].rot, vec3(body[0].r))
  light { at: ball + vec3(0.0, 0.5, 0.0), color: mix(#ffbe5a, #ff3a20, saturate(stung)) * 2.2, radius: 6.0 }
  for i in 1..BODIES { draw Tumbler[i & 1] with Clay at transform(mix(body[i].prev, body[i].pos, alpha), body[i].rot, vec3(body[i].r)) tint vec4(noise.hash(i)) }
  for i in 0..MOTES {
    let p = mote[i] + vec3(0.0, sin(clock * 2.2 + f32(i)) * 0.14, 0.0)
    draw Shard with Gleam at transform(p, yaw(clock * 1.6 + f32(i)), vec3(1.25)) tint vec4(#ffd05a, 4.5)
    if distance(p, from) < 34.0 { light { at: p, color: #ffc04a * 1.8, radius: 4.0 } }
  }
  for i in 0..WISPS {
    let p = mix(wisp_prev[i], wisp[i], alpha)
    draw Wraith with Shade at transform(p, NO_ROTATION, vec3(0.62)) tint vec4(noise.hash(i), stung, 0.0, 0.0)
    light { at: p, color: #8a4dff * 2.4, radius: 5.0 }
  }
  hud()
}
fn hud() {
  let size = hud_size()
  let ink = vec4(1.0, 0.99, 0.95, 0.96)
  let soft = vec4(1.0, 0.99, 0.95, 0.72)
  rect(vec2(24.0, 22.0), vec2(178.0, 82.0), vec4(0.04, 0.09, 0.1, 0.42), 10.0)
  text(vec2(40.0, 32.0), 14.0, soft, LEFT, "Score")
  text(vec2(40.0, 50.0), 40.0, ink, LEFT, "{score}")
  if chain > 1 {
    text(vec2(186.0, 54.0), 24.0, vec4(1.0, 0.82, 0.4, 1.0), RIGHT, "x{chain}")
    rect(vec2(40.0, 94.0), vec2(146.0 * chain_left / 3.5, 3.0), vec4(1.0, 0.82, 0.4, 0.95), 1.5)
  }
  let w = 260.0
  let x = (size.x - w) * 0.5
  rect(vec2(x, 30.0), vec2(w, 8.0), vec4(0.04, 0.09, 0.1, 0.42), 4.0)
  rect(vec2(x, 30.0), vec2(w * time_left / ROUND, 8.0), if time_left < 15.0 { vec4(1.0, 0.42, 0.3, 0.95) } else { vec4(1.0, 0.92, 0.72, 0.95) }, 4.0)
  text(vec2(size.x * 0.5, 44.0), 18.0, ink, CENTER, "{time_left:.0} s")
  if now() < 9.0 { text(vec2(size.x * 0.5, 672.0), 16.0, soft, CENTER, "WASD roll    Space jump    Drag to look    Wheel zoom    Click to pulse    R restart") }
  if time_left <= 0.0 {
    let p = vec2(size.x * 0.5 - 200.0, 214.0)
    rect(p, vec2(400.0, 250.0), vec4(0.03, 0.07, 0.08, 0.82), 14.0)
    text(p + vec2(200.0, 28.0), 20.0, soft, CENTER, "Round over")
    text(p + vec2(200.0, 58.0), 68.0, ink, CENTER, "{score}")
    text(p + vec2(200.0, 146.0), 17.0, soft, CENTER, "{gathered} motes, {drowned} tumblers sunk, {hits} stings")
    text(p + vec2(200.0, 196.0), 18.0, vec4(1.0, 0.82, 0.4, 1.0), CENTER, "Press R to play again")
  }
}
