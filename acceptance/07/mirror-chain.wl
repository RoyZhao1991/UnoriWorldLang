// The eye sees only the front mirror. The central ray turns from +Z
// to +X at the first folding mirror, then from +X to +Z at the second.
// Space pauses motion. Press 1, 2 or 3 to close one shutter, 0 to open.
use s from "std/stock"
program "07.03 · Folded light path" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,reflectionBounces:3,rayMaterials:true,rayTriangles:10,curve:"linear"}

input animate:bool=true
input rail:f32=0.0
input shift:f32=0.0
input gain:f32=1.0
input shutter:i32=0
input hide:bool=false
input fold:bool=true
input finish:f32=0.05
input alloy:f32=1.0
// Current folding mirror X, signal X and closed shutter number.
output optics:vec3=vec3(4.0,4.0,0.0)
state elapsed:f32=0.0
state moving:bool=true
state manual:i32=0
uniform strength:f32=1.0
uniform polish:f32=0.05
uniform metalFraction:f32=1.0
on key "Space" down {moving=!moving}
on key "Digit0" down {manual=0}
on key "Digit1" down {manual=1}
on key "Digit2" down {manual=2}
on key "Digit3" down {manual=3}
on tick(dt){
  if animate && moving{elapsed+=dt}
  let t=if animate {elapsed} else {0.0}
  let stop=if shutter>0 {shutter} else {manual}
  optics=vec3(4.0+rail+0.26*sin(1.4*t),4.0+shift+0.34*sin(1.8*t),f32(stop))
}

material Front {
  surface(f){return Surface{normal:f.normal,metal:1.0,rough:0.05,albedo:vec3(1.0)}}
}
material Fold {
  surface(f){
    return Surface{normal:f.normal,metal:metalFraction,rough:polish,albedo:f.tint.xyz,glow:vec3(0.04,0.12,0.26)}
  }
}
material Return {
  surface(f){
    return Surface{normal:f.normal,metal:1.0,rough:0.05,albedo:f.tint.xyz,glow:vec3(0.27,0.06,0.025)}
  }
}
material Signal {
  surface(f){
    let wave=0.36+0.22*cos(TAU*(2.0*f.uv.x+3.0*f.uv.y))+0.1*f.view.x
    let color=vec3(0.08+0.80*f.uv.x,0.08+0.80*f.uv.y,wave)
    return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0,rough:0.05,glow:strength*color,unlit:true}
  }
}
sky(_d){return vec3(0.0)}
world{
  place s.Panel with Front at transform(vec3(0.0),NO_ROTATION,vec3(1.6,1.0,1.0))
  place s.Panel with Fold at transform(vec3(0.0,0.0,5.0),yaw(135deg),vec3(4.0,2.4,1.0)) tint vec4(0.88,0.74,0.96,1.0)
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.37069590}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  strength=gain
  polish=finish
  metalFraction=alloy
  let back=quat(0.0,1.0,0.0,0.0)
  if fold{
    draw s.Panel with Return at transform(vec3(optics.x,0.0,5.0),yaw(-45deg),vec3(4.0,2.4,1.0)) tint vec4(0.92,0.96,0.71,1.0)
  }
  if !hide{
    let p=vec3(optics.y,0.0,8.0)
    draw s.Panel with Signal at transform(p,back,vec3(3.5,1.9,1.0))
  }
  let stop=i32(optics.z)
  if stop==1{
    draw s.Panel with Front at transform(vec3(0.0,0.0,3.3),back,vec3(0.44,0.68,1.0)) radiance vec3(0.95,0.1,0.14)
  }
  if stop==2{
    draw s.Panel with Front at transform(vec3(2.0,0.0,5.0),yaw(-90deg),vec3(0.74,1.04,1.0)) radiance vec3(0.15,0.9,0.21)
  }
  if stop==3{
    draw s.Panel with Front at transform(vec3(4.0,0.0,6.7),back,vec3(1.1,1.3,1.0)) radiance vec3(0.17,0.26,0.97)
  }
}
