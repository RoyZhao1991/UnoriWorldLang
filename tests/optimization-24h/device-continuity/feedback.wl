use s from "std/stock"
program "Feedback across device changes" {tick_rate:60hz}
universe {adaptive:false}
output started:i32=-1
storage mirror:[i32;1] from started
storage seeds:[i32;4]
storage history:[i32;1]
compute seed(i) start -> seeds {return i}
compute integrate(i) tick -> history {return history[i]+mirror[0]}
readback start -> started=seeds[0]
material Tile {surface(f){return Surface{normal:f.normal,albedo:vec3(0.5,0.2,0.3)}}}
world {place s.Panel with Tile at translate(vec3(0.0))}
on view(_a){camera{eye:vec3(0.0,0.0,1.0),look:vec3(0.0)}}
