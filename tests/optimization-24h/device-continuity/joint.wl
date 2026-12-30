use s from "std/stock"
program "Checkpoint after readback" {tick_rate:60hz}
universe {adaptive:false}
state steps:i32=0
output sampled:i32=-1
state store:bool=false
state recall:bool=false
checkpoint when store restore when recall
storage cells:[i32;1]
readback tick -> sampled=cells[0]
on tick(_dt){steps+=1}
on key "KeyS" down {store=true}
on key "KeyL" down {recall=true}
world {place s.Block with s.Brushed at translate(vec3(0.0))}
on view(_a){camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}}
