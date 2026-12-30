use s from "std/stock"
program "Interrupted readback" {tick_rate:60hz}
universe {adaptive:false}
state steps:i32=0
output started:i32=-1
output sampled:i32=-1
storage cells:[i32;4]
compute seed(i) start -> cells {return i}
compute sample(i) tick -> cells {return i*3}
readback start -> started=cells[0]
readback tick -> sampled=cells[0]
on tick(_dt){steps+=1}
material Tile {surface(f){return Surface{normal:f.normal,albedo:vec3(0.5,0.2,0.3)}}}
world {place s.Panel with Tile at translate(vec3(0.0))}
on view(_a){camera{eye:vec3(0.0,0.0,1.0),look:vec3(0.0)}}
