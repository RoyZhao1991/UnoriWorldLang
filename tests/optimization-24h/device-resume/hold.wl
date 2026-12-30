use s from "std/stock"
program "Playback ownership" {tick_rate:60hz}
universe {adaptive:false}
state steps:i32=0
state clicks:i32=0
storage cells:[i32;4]
compute recalc(i) tick -> cells {return i*3}
on tick(_dt){steps+=1}
on key "KeyR" down {clicks+=1}
material Tile {surface(f){return Surface{normal:f.normal,albedo:vec3(0.5,0.2,0.3)}}}
world {place s.Panel with Tile at translate(vec3(0.0))}
on view(_a){
  camera{eye:vec3(0.0,0.0,1.0),look:vec3(0.0)}
  if clicks==0 {text(vec2(120.0,40.0),18.0,vec4(1.0),CENTER,"waiting")}
  else {text(vec2(120.0,40.0),18.0,vec4(1.0),CENTER,"received")}
}
