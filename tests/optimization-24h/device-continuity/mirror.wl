use s from "std/stock"
program "Durable GPU state" {tick_rate:60hz}
universe {adaptive:false}
state steps:i32=0
storage shadow:[i32;1] from steps
const points:[vec4;4]=sample_mesh(s.Panel,"surface")
storage statics:[vec4;4] from points
on tick(_dt){steps+=1}
material Tile {surface(f){return Surface{normal:f.normal,albedo:vec3(0.5,0.2,0.3)}}}
world {place s.Panel with Tile at translate(vec3(0.0))}
on view(_a){camera{eye:vec3(0.0,0.0,1.0),look:vec3(0.0)}}
