// Use ?quality=native for fixed-resolution playback.
program "Fold" {triangles:10}
use stock from "std/stock"
cinema {curve:"linear",reflection:1.0,rayMaterials:true,rayTriangles:10,
  reflectionBounces:2,reflectionLayers:1}

input red:f32=0.25
input green:f32=0.5
input closed:bool=false

sky(d){return vec3(0.0)}
material Mirror {
  surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0,rough:0.0}}
}
material Film blend {
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:f.tint.xyz,opacity:f.tint.w}}
}
fn panel(x:f32,z:f32,a:f32)->Transform {
  return transform(vec3(x,0.0,z),yaw(a),vec3(2.0))
}
on view(alpha){
  camera {eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.37069590}
  sun {dir:vec3(0.0,1.0,0.0),color:vec3(0.0),ambient:0.0}
  grade {bloom:0.0,vignette:0.0}
  draw stock.Panel with Mirror at panel(0.0,0.0,0deg)
  draw stock.Panel with Film at panel(0.0,3.0,180deg) tint vec4(1.0,0.0,0.0,red)
  draw stock.Panel with Mirror at panel(0.0,5.0,135deg)
  draw stock.Panel with Film at panel(2.0,5.0,-90deg) tint vec4(0.0,1.0,0.0,green)
  if !closed {
    draw stock.Panel with stock.Lamp at panel(4.0,5.0,-90deg) tint vec4(0.0,0.0,1.0,1.0)
  }
}
