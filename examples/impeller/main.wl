// A second authoring test. One closed airfoil, N rigid instances.
// The compiler samples the surface in metres. Animation only moves frames.
use form from "std/form"
use studio from "../shared/studio.wl"
program "Vane   /   双级叶轮" { frame_ms:16.6,lod_px:0.48 }

const N:i32=19
const Z:vec3=vec3(0.0,0.0,1.0)
// Chord, twist (radians), lateral sweep and leading edge setback.
spline blade {
  0.00:[0.097,1.13,0.0,-0.032]
  0.18:[0.128,1.05,0.016,0.018]
  0.60:[0.168,0.73,0.045,0.035]
  0.88:[0.212,0.57,-0.003,-0.008]
  1.00:[0.235,0.51,-0.056,-0.031]
}
mesh Foil {
  crease(65deg)
  let S=28
  var last=0
  for j in 0..21 {
    let t=f32(j)/20.0
    let b=blade(t)
    let c=0.247+0.731*t
    require(b.x*cos(b.y)<TAU*c/f32(N),"blade exceeds the available pitch")
    var start=0
    for i in 0..S {
      let a=f32(i)*TAU/f32(S)
      let u=cos(a)
      let v=sin(a)
      let x=0.5*b.x*u
      let y=b.x*(0.102*v*v+0.040*v*(1.0+0.65*u))
      let angle=b.z+(x*cos(b.y)-y*sin(b.y))/c
      let n=vert(vec3(c*cos(angle),c*sin(angle),x*sin(b.y)+y*cos(b.y)+b.w))
      if i==0 {start=n}
    }
    if j==0 {form.cap(start,S,true)} else {form.bridge(last,start,S,true,false)}
    if j==20 {form.cap(start,S,false)}
    last=start
  }
}
material Alloy {
  surface(f){
    let k=saturate((length(f.local.xy)-0.255)*1.45)
    let face=mix(#111a24,#aec2d4,k*0.83+0.134)
    let trim=smoothstep(0.89,0.984,length(f.local.xy))
    return Surface{albedo:mix(face,#ebbd72,trim),normal:f.normal,metal:0.91,rough:0.267,ao:0.38+0.62*k}
  }
}
spline spinner { -0.11:0.268, 0.09:0.264, 0.22:0.219, 0.34:0.14, 0.413:0.052, 0.424:0.009 }
mesh Nose {
  var prev=0
  for k in 0..27 {
    let z=0.424-0.534*pow(1.0-f32(k)/26.0,2.0)
    let h=form.ring(z,spinner(z),64)
    if k>0 {form.bridge(prev,h,64,true,false)} else {form.cap(h,64,true)}
    if k==26 {form.cap(h,64,false)}
    prev=h
  }
}
material Ceramic {
  surface(f){
    let a=atan2(f.local.y,f.local.x)
    let d=length(f.local.xy)
    let mark=smoothstep(0.944,0.971,sin(a+d*24.0))*(1.0-smoothstep(0.219,0.227,d))
    return Surface{albedo:mix(#171925,#eee9d4,mark),normal:f.normal,metal:0.43,rough:0.32,clearcoat:0.8}
  }
}

// Cross section of the rolled intake lip, ordered from outside to inside.
const lip:[vec2;9]=[vec2(-0.042,1.099),vec2(0.081,1.098),vec2(0.143,1.088),vec2(0.183,1.067),vec2(0.192,1.037),vec2(0.187,1.019),vec2(0.169,1.007),vec2(0.116,0.997),vec2(-0.05,0.991)]
mesh Lip {
  crease(65deg)
  var prev=0
  for j in 0..len(lip) {
    let v=lip[j]
    let h=form.ring(v.x,v.y,120)
    if j>0 {form.bridge(prev,h,120,true,false)}
    prev=h
  }
}
mesh Shell {
  form.band(-0.03,1.097,0.77,0.108,104)
  form.band(-0.79,1.055,0.29,0.095,104)
  form.band(-1.078,0.974,0.20,0.119,100)
  form.band(-1.276,0.924,0.26,0.11,100)
  form.rod(vec3(0.0,0.0,-1.54),vec3(0.0,0.0,-1.53),0.885,0.885,90)
}
mesh Collar {
  form.band(-0.071,1.099,0.009,0.012,112)
  form.band(-0.173,1.106,0.047,0.014,112)
  form.band(-0.224,1.099,0.008,0.015,112)
  form.band(-0.594,1.109,0.016,0.016,112)
  form.band(-0.624,1.109,0.016,0.016,112)
  form.band(-0.764,1.128,0.035,0.04,112)
  form.band(-0.918,1.061,0.014,0.017,112)
  form.band(-1.12,0.99,0.056,0.02,112)
  form.band(-1.388,0.931,0.094,0.018,112)
}
mesh Stud {
  form.rod(Z*(-0.179),Z*0.064,0.264,0.262,64)
  form.band(0.101,0.268,0.019,0.042,72)
  form.band(-0.059,0.276,0.045,0.022,72)
}
mesh Screw {
  form.rod(vec3(1.09,0.0,-0.195),vec3(1.122,0.0,-0.195),0.015,0.013,6)
  form.rod(vec3(1.059,0.0,-0.834),vec3(1.059,0.0,-0.762),0.023,0.023,8)
}
material Metal {surface(f){return Surface{albedo:f.tint.xyz,normal:f.normal,rough:f.tint.w,metal:0.85,clearcoat:0.26}}}
part Housing() {
  place Lip with Metal tint vec4(#c6d0d9,0.271)
  place Shell with Metal tint vec4(#2c3a54,0.355)
  place Collar with Metal tint vec4(#cda56a,0.315)
  for i in 0..56 {
    place Screw with Metal at Transform{rot:axis_angle(Z,f32(i)*TAU/56.0)} tint vec4(#b7c5da,0.33)
  }
}
world { mount Housing() }
part Stage(accent:vec4){
  place Stud with Metal tint accent
  for i in 0..N {
    place Foil with Alloy at Transform{rot:axis_angle(Z,f32(i)*TAU/f32(N))}
  }
}
state angle:f32=0.649
state tilt:f32=0.26
state zoom:f32=4.66
state phase:f32=0.0
state travel:f32=0.0
state split:bool=false
state moving:bool=true
state drag:bool=false
state hud:bool=true
on pointer down(_p,_b){drag=true}
on pointer up(_p,_b){drag=false}
on pointer move(_p,d){if drag {angle-=d.x*3.5;tilt=clamp(tilt+d.y*2.6,-1.5,1.5)}}
on pointer wheel(d){zoom=clamp(zoom*exp(d*0.12),0.87,13.0)}
on key "Space" down {moving=!moving}
on key "KeyE" down {split=!split}
on key "KeyH" down {hud=!hud}
on key "Digit1" down {angle=0.0;tilt=0.0}
on key "Digit2" down {angle=0.95;tilt=0.22;split=true}
on key "Digit3" down {angle=1.57;tilt=0.14;split=true}
on tick(dt){
  if moving { phase=(phase+dt*0.39)%TAU }
  travel=saturate(travel+(if split {dt} else {-dt}))
}
sky(d,lighting){return studio.backdrop(d,lighting)}
on view(a) {
  let e=smoothstep(0.0,1.0,travel)
  let s=hud_size()
  let aim=vec3(0.0,0.0,-0.38+0.72*e)
  let at=vec3(sin(angle)*cos(tilt),sin(tilt),cos(angle)*cos(tilt))
  camera {eye:aim+at*((zoom+1.62*e)*max(1.0,864.0/s.x)),look:aim,near:0.035,fov:36deg}
  grade {bloom:0.067,vignette:0.58,exposure:1.03}
  sun {dir:normalize(vec3(-0.55,0.68,0.78)),color:vec3(0.76),ambient:0.58,shadow_range:9.0}
  let rotor=transform(Z*(1.49*e),axis_angle(Z,phase),vec3(1.0))
  draw Nose with Ceramic at form.at(rotor,0.63*e)
  mount Stage(vec4(#b49052,0.253)) at rotor
  mount Stage(vec4(#818b9a,0.293)) at transform(Z*(-0.43+1.08*e),axis_angle(Z,-phase*0.75),vec3(0.99))
  if hud {
    let ink=vec4(0.98,0.98,0.94,1.0)
    let gold=vec4(0.95,0.81,0.55,1.0)
    text(vec2(36.0,33.0),12.0,gold,LEFT,"U N O R I    /    A T E L I E R")
    text(vec2(34.0,54.0),33.0,ink,LEFT,"VANE  19")
    if s.x>675.0 {text(vec2(s.x-36.0,34.0),14.0,gold,RIGHT,"02     /     双级叶轮")}
    text(vec2(36.0,662.0),16.0,ink,LEFT,"E   拆解与组装      空格   启停")
    if s.x>675.0 {text(vec2(s.x-36.0,662.0),14.0,ink,RIGHT,"拖动环视     滚轮缩放     1–3  视角     H  隐藏")}
  }
}
