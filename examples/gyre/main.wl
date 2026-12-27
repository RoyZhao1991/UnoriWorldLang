// Gyre. A kinetic sculpture seen from a mirror and eye that both sit
// inside two closed media. The instrument is behind the eye, beyond both.
// All geometry, interaction, lettering and material programs are WL.
use s from "std/stock"
use form from "std/form"
program "环 流   /   GYRE" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,reflectionLayers:2,
  rayOriginSolids:2,rayMediumDepth:2,reflectionBounces:1,rayTriangles:4096,curve:"aces"}
const X:vec3=vec3(1.0,0.0,0.0)
const Z:vec3=vec3(0.0,0.0,1.0)
const PEARL:vec3=vec3(1.0,0.91,0.71)
const COPPER:vec3=vec3(1.0,0.246,0.044)
const IRIS:vec3=vec3(0.212,0.2,0.978)
state clock:f32=0.0
state spin:vec2=vec2(0.0)
state number:f32=1.42
state outer:bool=true
state core:bool=true
state go:bool=true
state labels:bool=true
state drag:i32=0
uniform beat:f32=0.0
fn adjust(delta:f32){number=clamp(number+delta,1.0,1.84)}
fn slide(x:f32){number=1.0+0.84*clamp((556.0+360.0*x)/212.0,0.0,1.0)}
on pointer down(p,_b){
  if labels && abs(450.0+360.0*p.x)<128.0 && abs(91.0+360.0*p.y)<22.0{
    drag=1
    slide(p.x)
  }else{drag=2}
}
on pointer up(_p,_b){drag=0}
on pointer move(p,d){
  if drag==1{slide(p.x)}
  if drag==2{spin+=d*4.0}
}
on pointer wheel(d){adjust(-d*0.035)}
on key "ArrowLeft" down {adjust(-0.03)}
on key "ArrowRight" down {adjust(0.03)}
on key "Digit1" down {outer=!outer}
on key "Digit2" down {core=!core}
on key "Space" down {go=!go}
on key "KeyH" down {labels=!labels}
on key "KeyR" down {outer=true;core=true;spin=vec2(0.0);number=1.42;clock=0.0;drag=0}
on tick(dt){if go && drag==0{clock+=dt}}

mesh Bath {crease(45deg);form.box(vec3(0.0),vec3(1.0),NO_ROTATION)}
mesh Foil {
  for i in 0..89{
    let u=f32(i)/88.0
    let a=TAU*u
    let spoke=vec3(cos(a),sin(a),0.0)
    let rim=spoke*(1.0+0.073*cos(3.0*a))+Z*0.215*sin(3.0*a)
    let angle=2.0*a+0.24
    let crossbar=spoke*cos(angle)+Z*sin(angle)
    let normal=Z*cos(angle)-spoke*sin(angle)
    let half=0.022+0.01*cos(3.0*a)
    let k=vert_full(rim-half*crossbar,normal,vec2(u,0.0))
    vert_full(rim+half*crossbar,normal,vec2(u,1.0))
    if i>0{quad(k-2,k-1,k+1,k)}
  }
}
material Mirror {
  surface(f){return Surface{normal:f.normal,metal:1.0,rough:0.0,albedo:vec3(1.0)}}
}
material Fluid medium two_sided {
  surface(f){
    return Medium{normal:f.normal,ior:f.tint.w,boundary:true,rough:0.0,absorption:f.tint.xyz}
  }
}
material Ribbon two_sided {
  surface(f){
    let phi=f.tint.w
    let n=normalize(f.normal)
    let r=reflect(-f.view,n)
    let a=f.uv.x*TAU
    let phase=beat*0.73+phi*TAU
    let lamp=pow(0.5+0.5*cos(a*3.0-0.34*phase+0.31),12.0)
    let rim=pow(abs(2.0*f.uv.y-1.0),7.0)
    let facing=abs(dot(n,f.view))
    let glint=exp(-68.0*(r.y-0.53)*(r.y-0.53))
    let metal=0.045+0.24*pow(1.0-facing,2.0)+0.63*lamp+0.18*glint
    let grain=0.86+0.14*cos(38.0*f.uv.y)
    let tint=mix(f.tint.xyz,PEARL,0.82*lamp)
    let thread=tint*(metal*grain+rim*(0.20+0.93*lamp))
    let sheen=mix(thread,IRIS*0.16+thread,0.5+0.5*sin(2.0*a+phase))
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:sheen+PEARL*glint*0.27}
  }
}
material Dusk {
  surface(f){
    let p=f.world.xy-vec2(2.05,0.17)
    let r=length(p)
    let edge=exp(-1.4*(r-2.14)*(r-2.14))
    let pool=exp(-0.087*dot(p,p))
    let haze=smoothstep(-3.12,-0.3,p.y+0.38*p.x)
    let lift=mix(COPPER,IRIS,haze)
    let mist=vec3(0.007,0.006,0.017)+pool*(lift*0.055+vec3(0.026,0.016,0.044)*edge)
    let thread=0.083*exp(-7800.0*(r-2.76)*(r-2.76))
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:mist+PEARL*thread}
  }
}
sky(_d){return vec3(0.0)}
world{
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(1.8,1.0,1.0)) radiance vec3(0.0)
  place s.Panel with Dusk at transform(vec3(0.0,0.0,16.0),yaw(180deg),vec3(44.0))
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.268}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.126,vignette:0.32}
  beat=clock
  if outer{
    let a=transform(vec3(0.0),yaw(-0.048),vec3(8.5,6.7,6.3))
    draw Bath with Fluid at a tint vec4(0.021,0.036,0.043,1.18)
  }
  if core{
    let b=transform(vec3(0.0),yaw(0.071+0.048*sin(beat*0.31)),vec3(5.2,3.8,3.75))
    draw Bath with Fluid at b tint vec4(0.026,0.044,0.012,number)
  }
  let look=yaw(spin.x-0.26+0.18*sin(beat*0.33))*axis_angle(X,spin.y+0.28)
  for i in 0..22 {
    let u=f32(i)/22.0
    let twist=TAU*u+0.127*beat
    let turn=look*axis_angle(Z,twist)*axis_angle(X,0.97+0.13*cos(2.0*twist+0.28*beat))*yaw(0.12)
    let pose=transform(vec3(1.37,0.06,10.8),turn,vec3(1.61))
    let color=mix(COPPER,IRIS,0.5+0.5*cos(twist-0.7))
    draw Foil with Ribbon at pose tint vec4(color,u)
  }
  if labels{
    let paper=vec4(#f7eada,1.0)
    let low=vec4(#aaa4bc,1.0)
    let warm=vec4(#ffb077,1.0)
    line(vec2(82.0,68.0),vec2(114.0,68.0),1.6,warm)
    text(vec2(130.0,58.0),14.0,low,LEFT,"U N O R I     /     O P T I C S")
    text(vec2(78.0,217.0),76.0,paper,LEFT,"环 流")
    text(vec2(84.0,320.0),19.0,warm,LEFT,"G Y R E       /       0 6")
    text(vec2(83.0,412.0),14.0,low,LEFT,"内层折射率")
    text(vec2(297.0,406.0),22.0,paper,RIGHT,"{number:.2}")
    let x=84.0+212.0*(number-1.0)/0.84
    line(vec2(84.0,451.0),vec2(296.0,451.0),1.5,vec4(#4f485d,1.0))
    line(vec2(84.0,451.0),vec2(x,451.0),1.5,warm)
    circle(vec2(x,451.0),4.7,warm)
    text(vec2(84.0,651.0),14.0,low,LEFT,"拖动旋转      滚轮调折射率      1 外层      2 内层      空格暂停      R 复位      H 隐藏")
  }
}
