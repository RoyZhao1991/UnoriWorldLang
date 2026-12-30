use light from "std/light"
use asset from "std/stock"
program "Capacity" {tick_rate:60hz}
universe {adaptive:false}
output route:i32=-1
on key "Digit0" down {route=0}
output localKeys:i32=0
on key "Digit1" up {localKeys+=1}
on key "Space" down {localKeys+=1}
input drive:f32=0.3
output phase:f32=0.0
on tick(dt){phase+=dt*drive}
material Enamel { surface(f){return Surface{albedo:f.tint.xyz,normal:f.normal,rough:0.31}} }
world {
  light.volume(vec3(-3.0,-2.0,-3.0),vec3(3.0,4.0,3.0),0.5)
  light.source(vec3(0.7,2.5,0.0),vec3(0.25),vec3(7.5,2.0,0.2))
  light.reflector(vec3(0.0,-0.25,0.0),vec3(0.0,1.0,0.0),0.7,vec3(0.8))
  place asset.Block with asset.Brushed at transform(vec3(0.0,-0.42,0.0),NO_ROTATION,vec3(3.1,0.12,1.0)) tint vec4(#53606e,1.0)
}
on view(_alpha){
  text(vec2(48.0,56.0),27.0,vec4(#f5ecdb,1.0),LEFT,"容量增长")
  camera {eye:vec3(3.3,2.9,7.0),look:vec3(0.0,0.6,0.0),fov:42deg}
  sun {dir:vec3(0.4,1.0,0.3),color:vec3(3.2,2.7,2.4)}
  for k in 0..5 {
    let a=f32(k)
    let h=0.90+0.32*cos(phase-a*1.3)
    draw asset.Pipe with Enamel at transform(vec3(a-2.0,h-0.3,0.0),NO_ROTATION,vec3(0.33,h,0.45)) tint vec4(#51cae8,1.0)
  }
}
