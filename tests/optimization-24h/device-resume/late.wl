use s from "std/stock"
program "Display ownership" {tick_rate:60hz}
universe {adaptive:false}
storage cells:[i32;4]
compute recalc(i) manual -> cells { return i*3 }
material Tile {surface(f){return Surface{normal:f.normal,albedo:vec3(0.5,0.2,0.3)}}}
world {place s.Panel with Tile at translate(vec3(0.0))}
on view(_a){camera{eye:vec3(0.0,0.0,1.0),look:vec3(0.0)}}
