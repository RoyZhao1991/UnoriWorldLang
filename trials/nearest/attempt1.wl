program "Nearest" { tick_rate: 60hz }
input target: f32 = 0.0
output closest: i32 = 0

storage query: [f32; 1] from target
storage distances: [f32; 257]
storage sorted: [i32; 257]

compute measure(k) tick -> distances {
  let d = f32(k - 128) / 8.0 - query[0]
  return d * d
}
compute rank tick -> sorted = argsort(distances)
readback tick -> closest = sorted[0]

on view(_alpha) {
  camera { eye: vec3(0.0, 0.0, 4.0), look: vec3(0.0) }
}
