use stock from "std/stock"

const COUNT: i32 = 256
const samples: [vec4; COUNT] = sample_mesh(stock.Block, "surface")

input index: i32 = 0
output point: vec3 = vec3(0.0)
output mean: vec3 = vec3(0.0)

on start {
  var total = vec3(0.0)
  for i in 0..COUNT { total += samples[i].xyz }
  mean = total / f32(COUNT)
  point = samples[0].xyz
}

on tick(_dt) {
  point = samples[index & (COUNT - 1)].xyz
}

on view(_alpha) {
  camera { eye: vec3(3.0, 2.0, 4.0), look: vec3(0.0) }
}
