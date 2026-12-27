program "Block triangle audit" { tick_rate: 60hz, aspect: 1.7777778 }

use stock from "std/stock"

input size: vec3 = vec3(1.0)
input face: i32 = 0
output area: f32 = 0.0
output volume: f32 = 0.0
output center: vec3 = vec3(0.0)

// mesh_triangles requires an exact expanded array length at declaration.
const corners: [vec4; 36] = mesh_triangles(stock.Block)

fn selected() -> i32 {
  let count = len(corners) / 3
  return ((face % count) + count) % count
}

fn pointAt(index: i32) -> vec3 {
  return corners[index].xyz * size
}

fn measure() {
  let chosen = selected()
  var twiceArea = 0.0
  var sixVolume = 0.0
  for i in 0..len(corners) / 3 {
    let k = 3 * i
    let a = pointAt(k)
    let b = pointAt(k + 1)
    let c = pointAt(k + 2)
    twiceArea += length(cross(b - a, c - a))
    sixVolume += dot(a, cross(b, c))
    // Keep the source face even when the stretch collapses its triangle.
    if i == chosen { center = (a + b + c) / 3.0 }
  }
  area = twiceArea * 0.5
  volume = abs(sixVolume) / 6.0
}

on start { measure() }
on tick(_dt) { measure() }

// Face colours in object space avoid normalizing a collapsed world normal.
material Facets display two_sided {
  surface(f) {
    let p = abs(f.local)
    var tone = #397b99
    if p.x > p.z { tone = #235070 }
    if p.y > max(p.x, p.z) { tone = #78b9c5 }
    return Surface { albedo: tone, normal: f.normal }
  }
}

on view(_alpha) {
  // View the octant containing the selected centroid, including reflections.
  let sx = if center.x < 0.0 { -1.0 } else { 1.0 }
  let sy = if center.y < 0.0 { -1.0 } else { 1.0 }
  let sz = if center.z < 0.0 { -1.0 } else { 1.0 }
  let r = max(length(size), 0.01)
  camera {
    eye: vec3(1.95 * sx, 1.55 * sy, 2.15 * sz) * r,
    look: vec3(0.0), fov: 44deg, near: 0.05 * r, range: 8.0 * r
  }
  draw stock.Block with Facets at transform(vec3(0.0), NO_ROTATION, size)

  let k = 3 * selected()
  let a = hud_project(pointAt(k))
  let b = hud_project(pointAt(k + 1))
  let c = hud_project(pointAt(k + 2))
  let mark = hud_project(center)
  let accent = vec4(#ffc354, 1.0)
  line(a.xy, b.xy, 2.5, accent)
  line(b.xy, c.xy, 2.5, accent)
  line(c.xy, a.xy, 2.5, accent)
  circle(mark.xy, 10.0, vec4(#142235, 1.0))
  circle(mark.xy, 7.0, accent)
  circle(mark.xy, 2.5, vec4(1.0))
}
