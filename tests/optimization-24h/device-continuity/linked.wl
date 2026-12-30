use s from "std/stock"
program "Device swap" {tick_rate:60hz}
universe {adaptive:false,scenes:{select:"route",files:["leaf.wl"]}}
output route:i32=-1
output count:i32=0
input gain:i32=1
state store:bool=false
state recall:bool=false
checkpoint when store restore when recall
on key "KeyS" down {store=true}
on key "KeyL" down {recall=true}
on key "Digit1" down {route=1}
on key "Digit2" down {route=2}
on key "Space" down {count+=gain}
world {place s.Block with s.Brushed at translate(vec3(0.0))}
on view(_a){camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}}
