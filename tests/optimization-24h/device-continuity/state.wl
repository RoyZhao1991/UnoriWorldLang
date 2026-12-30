use s from "std/stock"
program "Durable GPU state" {tick_rate:60hz}
universe {adaptive:false}
state steps:i32=0
state store:bool=false
state recall:bool=false
checkpoint when store restore when recall
storage shadow:[i32;1] from steps
storage cells:[i32;4]
compute recalc(i) manual -> cells {return i*3+shadow[0]}
cloud {count:4,radius:1.0,life:0,trail:0.2,segments:2}
on tick(_dt){steps+=1}
on key "KeyS" down {store=true}
on key "KeyL" down {recall=true}
material Tile {surface(f){return Surface{normal:f.normal,albedo:vec3(0.5,0.2,0.3)}}}
world {place s.Panel with Tile at translate(vec3(0.0))}
on view(_a){camera{eye:vec3(0.0,0.0,1.0),look:vec3(0.0)}}
