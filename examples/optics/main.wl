// One water surface, real submerged steps. All distances are in metres.
use waves from "std/waves"
use form from "std/form"
use kit from "std/stock"
use noise from "std/noise"
program "午潮   /   Refraction" { frame_ms:16.6 }
state tickTime:f32=0.0
state running:bool=true
state mode:i32=2
state bend:bool=true
state dock:bool=true
state heading:f32=0.45
state elevation:f32=0.71
state radius:f32=5.9
state drag:bool=false
uniform seconds:f32=0.0
uniform strength:f32=0.0
uniform cloud:f32=0.0
uniform eta:f32=1.333
const WIND:vec2=vec2(0.74,0.51)
mesh Boundary {waves.tile(80,0.036)}
material Basin medium {
  displace(v){return waves.swell(v.world.xz,seconds,WIND,2.75,strength)}
  surface(f){
    var point=f
    point.time=seconds
    var m=waves.interfaceXZ(point,WIND,2.75,strength,0.072)
    m.ior=eta
    m.absorption=mix(vec3(0.52,0.112,0.067),vec3(0.86,0.49,0.84),cloud)
    m.scattering=mix(vec3(0.026,0.108,0.148),vec3(0.67,0.88,0.49),cloud)
    m.phase=0.26
    m.caustics=0.73
    return m
  }
}
material Mosaic {
  surface(f){
    let p=vec2(f.world.x+f.world.y*abs(f.normal.x),f.world.z+f.world.y*abs(f.normal.z))
    let q=p*10.0
    let grid=abs(fract(q)-vec2(0.5))
    let width=min(0.27,5.0*f.pixelSpan)
    let grout=smoothstep(0.474-width,0.475+width,max(grid.x,grid.y))
    let speck=noise.value2(floor(q)*1.57)
    let lane=abs(abs(p.x)-1.8)
    var base=vec3(0.4,0.71,0.72)
    if lane<0.1 || (lane<0.5 && abs(abs(p.y)-2.0)<0.1){base=vec3(0.009,0.038,0.083)}
    return Surface{albedo:mix(base*(0.66+0.56*speck),vec3(0.63,0.75,0.74),grout),normal:f.normal,rough:0.66}
  }
}
material Limestone {
  surface(f){
    let p=f.world.xz+vec2(f.world.y*abs(f.normal.x),f.world.y*abs(f.normal.z))
    let fleck=noise.value2(p*87.0)*0.17+noise.value2(p*6.0)*0.12
    let cut=abs(fract(p)-vec2(0.5))
    let joint=smoothstep(0.493-f.pixelSpan,0.498,max(cut.x,cut.y))
    return Surface{albedo:vec3(0.65,0.56,0.435)*(0.77+fleck-0.65*joint),normal:f.normal,rough:0.74}
  }
}
mesh Buoy {form.loopTube(vec3(0.0),vec3(0.46,0.0,0.0),vec3(0.0,0.0,0.46),0.117,0.0005)}
material Rescue {
  surface(f){
    var base=vec3(1.0,0.089,0.009)
    if abs(fract(f.uv.x*4.0)-0.5)<0.108 {base=vec3(0.93,0.91,0.79)}
    return Surface{albedo:base,normal:f.normal,rough:0.37,clearcoat:0.25}
  }
}
mesh Rails {
  for i in 0..2{
    let x=f32(i)*0.61
    form.arcTube(vec3(x,0.51,-3.0),vec3(0.0,0.0,0.33),vec3(0.0,0.36,0.0),0.0,PI,0.031,0.0005)
    form.rod(vec3(x,-1.30,-2.67),vec3(x,0.51,-2.67),0.031,0.031,20)
    form.rod(vec3(x,0.12,-3.33),vec3(x,0.51,-3.33),0.031,0.031,20)
  }
  for j in 0..4{
    let h=0.066-f32(j)*0.34
    form.rod(vec3(0.0,h,-2.67),vec3(0.61,h,-2.67),0.033,0.033,20)
  }
}
material Steel {surface(f){return Surface{albedo:vec3(0.72,0.76,0.79),normal:f.normal,metal:0.98,rough:0.17}}}
world {
  place Boundary with Basin at transform(vec3(0.0),NO_ROTATION,vec3(8.1,1.0,6.1))
  place kit.Block with Mosaic at transform(vec3(0.0,-1.70,0.0),NO_ROTATION,vec3(4.0,0.1,3.0))
  for i in 0..2{
    let sign=f32(i)*2.0-1.0
    place kit.Block with Mosaic at transform(vec3(sign*4.1,-0.8,0.0),NO_ROTATION,vec3(0.1,0.89,3.0))
    place kit.Block with Mosaic at transform(vec3(0.0,-0.8,sign*3.1),NO_ROTATION,vec3(4.0,0.89,0.1))
    place kit.Block with Limestone at transform(vec3(7.0*sign,0.111,0.0),NO_ROTATION,vec3(3.0,0.066,10.0))
    place kit.Block with Limestone at transform(vec3(0.0,0.111,6.0*sign),NO_ROTATION,vec3(4.0,0.066,3.0))
  }
  for j in 0..5{
    let h=0.12+0.148*f32(j)
    place kit.Block with Mosaic at transform(vec3(-3.7+0.6*f32(j),-h-0.67,-1.76),NO_ROTATION,vec3(0.3,0.65,1.24))
  }
  place Rails with Steel at translate(vec3(0.47,0.0,0.0))
}
on tick(dt){if running{tickTime+=dt}}
on pointer down(_p,_b){drag=true}
on pointer up(_p,_b){drag=false}
on pointer move(_p,d){if drag{heading-=4.0*d.x;elevation=clamp(elevation+d.y*2.4,0.115,1.55)}}
on pointer wheel(d){radius=clamp(radius*exp(d*0.13),1.55,10.8)}
on key "Space" down {running=!running}
on key "Digit1" down {mode=1}
on key "Digit2" down {mode=2}
on key "Digit3" down {mode=3}
on key "KeyR" down {bend=!bend}
on key "KeyH" down {dock=!dock}
sky(d,lighting){
  let h=max(d.y,0.0)
  return mix(vec3(1.15,1.27,1.35),vec3(0.14,0.43,0.88),sqrt(h))
}
on view(_a){
  seconds=tickTime
  strength=0.048
  if mode==1{strength=0.0}
  cloud=0.0
  if mode==3{cloud=1.0}
  eta=1.333
  if !bend{eta=1.0}
  let center=vec3(-0.12,0.0,-0.91)
  let direction=vec3(sin(heading)*cos(elevation),sin(elevation),cos(heading)*cos(elevation))
  camera{eye:center+direction*radius,look:center,near:0.032,fov:43deg}
  sun{dir:vec3(0.59,0.88,-0.48),color:vec3(1.42,1.33,1.15),ambient:0.50,shadow_range:16.0}
  grade{bloom:0.043,vignette:0.21,exposure:0.89}
  let p=vec2(0.62+0.16*sin(seconds*0.41),-0.29+0.16*cos(seconds*0.68))
  let shift=waves.swell(p,seconds,WIND,2.75,strength)
  draw Buoy with Rescue at translate(vec3(p.x,0.048,p.y)+shift)
  if dock{
    let s=hud_size()
    rect(vec2(30.0,s.y-76.0),vec2(740.0,46.0),vec4(#062029,0.83),8.0)
    text(vec2(50.0,s.y-53.0),16.0,vec4(#faf8ef,1.0),LEFT,"午潮     /     1 静水     2 风浪     3 浑水        R 折射        空格 暂停        拖动旋转 · 滚轮缩放        H 隐藏")
  }
}
