program "Five samples" { tick_rate: 60hz }
input sample: f32 = 0.0
output avg: f32 = 0.0
output hi: f32 = 0.0
output n: i32 = 0

state samples: [f32; 5] = [0.0; 5]
state cursor: i32 = 0

on key "KeyR" down {
  cursor = 0
  n = 0
  avg = 0.0
  hi = 0.0
}

on tick(_dt) {
  samples[cursor] = sample
  cursor = (cursor + 1) % 5
  if n < 5 { n += 1 }
  var total = 0.0
  hi = sample
  for i in 0..n {
    total += samples[i]
    hi = max(hi, samples[i])
  }
  avg = total / f32(n)
}

on view(_alpha) {
  camera { eye: vec3(0.0, 0.0, 5.0), look: vec3(0.0) }
  let mag = abs(avg)
  let color = if avg < 0.0 { #ff754c } else { #3ac6ff }
  circle(hud_size() * 0.5, 10.0 + 240.0 * (mag / (1.0 + mag)), vec4(color, 1.0))
}
