// A spherical query on a GPU-resident lattice. The result is a dense
// prefix of IDs, from nearest to farthest, followed by -1.
use s from "std/stock"
program "Spatial order" {tick_rate:60hz}
input centre:vec4=vec4(0.0,0.0,0.0,3.5)
storage query:[vec4;1] from centre
storage points:[vec4;1331]
storage distance2:[f32;1331]
storage permutation:[i32;1331]
storage hits:[i32;1331]

compute lattice(i) start -> points {
  return vec4(f32(i%11-5),f32(i/11%11-5),f32(i/121-5),1.0)
}
compute scores(i) frame -> distance2 {
  let q=query[0]
  let d=points[i].xyz-q.xyz
  let a=dot(d,d)
  return if q.w>=0.0 && a<=q.w*q.w {a} else {1.0e30}
}
compute nearest frame -> permutation = argsort(distance2)
compute filter(i) frame -> hits {
  let id=permutation[i]
  return if distance2[id]<1.0e30 {id} else {-1}
}

material Distances display {
  surface(f){
    let slot=i32(clamp(f.uv.x,0.0,0.99999)*256.0)
    let id=hits[slot]
    let scale=if id<0 {0.0} else {1.0/(1.0+0.1*distance2[max(0,id)])}
    let ink=if f.uv.y<scale {vec3(0.12,0.62,0.84)} else {vec3(0.012,0.016,0.027)}
    return Surface{normal:f.normal,albedo:ink}
  }
}
world {place s.Block with Distances at Transform{scale:vec3(2.0,1.0,0.05)}}
on view(_a){camera{eye:vec3(0.0,0.0,3.0),look:vec3(0.0)}}
