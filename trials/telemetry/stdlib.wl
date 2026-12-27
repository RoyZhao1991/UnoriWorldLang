use history from "std/window3" with {CAPACITY:32}
use sphere from "std/sphere"
program "Sensor window" { tick_rate: 60hz, aspect: 1.7777778, draws: 64, triangles: 100000 }

input sample: vec3 = vec3(0.0)
input accept: bool = true
input clear: bool = false
input target: vec3 = vec3(0.0)

output count: i32 = 0
output mean: vec3 = vec3(0.0)
output nearest: vec3 = vec3(0.0)
output age: i32 = -1
output distance2: f32 = -1.0

state azimuth: f32 = 32deg

on tick(dt) {
  if clear { history.clear() } else if accept { history.push(sample) }
  let result = history.query(target)
  count = result.count
  mean = result.mean
  nearest = result.nearest
  age = result.age
  distance2 = result.distance2

  if key("ArrowLeft") { azimuth -= dt }
  if key("ArrowRight") { azimuth += dt }
}

mesh Bead { sphere.unit(20, 12) }

const AMBER: vec3 = #ff9d27
const ICE: vec3 = #36cef5

material Signal {
  surface(f) {
    return Surface { albedo: f.tint.xyz, normal: f.normal, rough: 0.34, glow: f.tint.xyz * 0.45 }
  }
}

sky(d) { return mix(#08101f, #1b3248, 0.5 - d.y * 0.5) }

on view(_alpha) {
  camera { eye: vec3(9.0 * sin(azimuth), 4.5, 9.0 * cos(azimuth)), look: vec3(0.0), fov: 48deg }
  sun { dir: vec3(-0.4, 1.0, 0.6), color: vec3(2.4) }
  for i in 0..count {
    let radius = if i == age { 0.123 } else { 0.079 }
    let color = if i == age { AMBER } else { ICE }
    draw Bead with Signal at transform(history.recent(i), NO_ROTATION, vec3(radius)) tint vec4(color, 1.0)
  }

  let aim = hud_project(target).xy
  let ink = vec4(#edf7ff, 0.88)
  line(aim - vec2(6.0, 0.0), aim + vec2(6.0, 0.0), 1.5, ink)
  line(aim - vec2(0.0, 6.0), aim + vec2(0.0, 6.0), 1.5, ink)
  text(vec2(30.0, 28.0), 19.0, vec4(ICE, 1.0), LEFT, "SAMPLES   {count} / 32")
  if count > 0 {
    text(vec2(30.0, 58.0), 17.0, vec4(AMBER, 1.0), LEFT, "NEAREST   age {age}    d² {distance2:.3}")
  }
  text(vec2(30.0, 674.0), 15.0, ink, LEFT, "←  →   Orbit       +   Target")
}
