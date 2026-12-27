// Shared local dimensions. One coordinate unit is 100 mm.
use form from "std/form"
use metal from "std/finish"
use parts from "std/parts"
use joint from "std/joint"
use mech from "std/mechanics"
use gears from "std/gears"

pub const Z:vec3=vec3(0.0,0.0,1.0)
pub const A:vec3=vec3(-0.704,0.0,0.0)
pub const B:vec3=vec3(1.088,0.0,0.0)
pub const M:f32=0.064
pub const NA:i32=34
pub const NB:i32=22
pub const RAD:f32=0.445
const RIM:f32=0.735
const H:f32=0.118
const SHAFT:f32=0.120
const BORE:f32=0.121
const NAVY:vec3=#1a3442
const SILVER:vec3=#bacece
const COPPER:vec3=#f0a458
const INK:vec3=#15242a

material Steel {
  surface(f) {
    let r=length(f.local.xy)
    let d=0.048*sin(490.0*r)*saturate(1.0-96.0*f.pixelSpan)
    let shade=0.94+0.16*abs(f.normal.y)+d
    let col=f.tint.xyz*shade
    return Surface{normal:f.normal,albedo:col,metal:0.89,rough:f.tint.w+d,clearcoat:0.1,anisotropy:0.38,tangent:vec3(-f.local.y,f.local.x+0.00001,0.0)}
  }
}
material Ceramic {
  surface(f){
    return Surface{normal:f.normal,albedo:f.tint.xyz,metal:0.37,rough:0.38,clearcoat:0.71,coat_rough:0.19}
  }
}
material Deck {
  surface(f){
    let r=min(length(f.local.xy-A.xy)-1.15,length(f.local.xy-B.xy)-0.77)
    let k=1.0-smoothstep(0.003,0.012,abs(r-0.052))
    let n=metal.grain(f.local.xy,f.dist)
    return Surface{normal:f.normal,albedo:mix(#112835,#91a9b0,0.55*k)*(1.0+0.13*n),rough:0.43,metal:0.57}
  }
}
mesh Floor {
  form.box(vec3(0.0,-1.583,0.0),vec3(32.0,0.014,32.0),NO_ROTATION)
}
material Slate {
  surface(f){
    let a=metal.footprint(f.world.xz-vec2(0.0,-0.23),vec2(2.12,0.50))
    let fade=1.0-smoothstep(3.0,8.0,length(f.world.xz))
    return Surface{normal:f.normal,albedo:#152330*fade,rough:0.69,ao:fade*a,mirror:0.10*fade*a,glow:mix(vec3(0.012,0.020,0.032),vec3(0.036,0.066,0.112),smoothstep(-0.2,0.42,-f.view.y))*(1.0-fade)}
  }
}
mesh Body {
  form.bezel(translate(vec3(0.0,0.0,-0.465)),vec3(2.07,1.35,0.195),0.29,0.054,11)
  for j in 0..2 {
    form.bezel(translate(vec3((f32(j)*2.0-1.0)*1.39,-1.42,-0.215)),vec3(0.51,0.15,0.59),0.084,0.021,6)
  }
}
mesh Lip {parts.frame(translate(vec3(0.0,0.0,-0.255)),vec3(2.017,1.294,0.028),0.245,0.040,12)}
mesh Plate {form.bezel(translate(vec3(0.0,0.0,-0.237)),vec3(1.97,1.242,0.041),0.192,0.012,10)}
mesh Pin {
  form.rod(Z*(-0.25),Z*0.25,SHAFT,SHAFT,56)
  form.rod(Z*0.25,Z*0.265,SHAFT,0.109,56)
  form.band(-0.123,0.285,0.073,0.16,64)
}
mesh Bolt {
  form.band(0.012,0.061,0.015,0.015,28)
  parts.hub(translate(Z*0.003),0.044,0.047,0.007,6)
}
mesh Socket {form.rod(Z*0.050,Z*0.051,0.022,0.022,6)}
pub part Housing() {
  place Body with Ceramic tint vec4(NAVY,1.0)
  place Lip with Steel tint vec4(SILVER,0.37)
  place Plate with Deck
  for i in 0..2 {
    place Pin with Steel at translate(if i==0 {A} else {B}) tint vec4(SILVER,0.25)
    let side=f32(i*2-1)
    for j in 0..3 {
      let t=translate(vec3(side*1.88,1.06*f32(j-1),-0.195))
      place Bolt with Steel at t tint vec4(SILVER,0.31)
      place Socket with Ceramic at t tint vec4(INK,1.0)
    }
  }
}
world {
  let fit=joint.fit(translate(A),BORE*2.0,translate(vec3(0.0)),SHAFT*2.0,vec2(0.0019,0.0021))
  joint.check(fit,translate(A),0.00001,0.001)
  require(abs(length(B-A)-gears.pitch(NA,M)-gears.pitch(NB,M))<0.00001,"gear center distance must equal the sum of pitch radii")
  mount Housing()
  place Floor with Slate at translate(vec3(0.0))
}
mesh Driver {gears.gear(NA,M,gears.pitch(NA,M)*RIM,H)}
mesh Follower {gears.gear(NB,M,gears.pitch(NB,M)*RIM,H)}
mesh Bearing {
  form.band(0.165,0.247,0.285,0.247-BORE,72)
  form.band(0.187,0.177,0.022,0.177-BORE,72)
}
mesh Racing {
  form.band(0.168,0.231,0.005,0.008,72)
  form.band(0.168,0.201,0.005,0.005,72)
}
mesh Fillet {
  form.band(0.121,0.823,0.007,0.063,128)
  form.band(-0.114,0.823,0.007,0.063,128)
}
mesh Spoke {form.bezel(translate(vec3(0.489,0.0,0.0)),vec3(0.31,0.066,0.076),0.034,0.012,4)}
mesh Stroke {form.bezel(translate(vec3(0.515,0.0,0.076)),vec3(0.212,0.024,0.004),0.016,0.002,3)}
mesh Fastener {
  parts.hub(translate(Z*0.117),0.032,0.028,0.005,6)
}
pub part Wheel(big:bool,col:vec3,glint:vec3) {
  let n=if big {NA} else {NB}
  let r=gears.pitch(n,M)
  if big {place Driver with Steel tint vec4(col,0.29)}
  else {place Follower with Steel tint vec4(col,0.29)}
  place Bearing with Steel tint vec4(col,0.24)
  place Racing with Steel tint vec4(glint,0.36)
  place Fillet with Steel at Transform{scale:vec3(r,r,1.0)} tint vec4(glint,0.31)
  let spokes=if big {8} else {6}
  for i in 0..spokes {
    let spin=axis_angle(Z,TAU*f32(i)/f32(spokes))
    let t=transform(vec3(0.0),spin,vec3(r,r,1.0))
    place Spoke with Steel at t tint vec4(col,0.34)
    place Stroke with Steel at t tint vec4(glint,0.28)
    place Fastener with Steel at translate(spin*vec3(0.864*r,0.0,0.0)) tint vec4(glint,0.36)
  }
}
mesh Knob {parts.hub(translate(Z*(-0.090)),RAD,0.180,0.030,100)}
mesh Crown {
  form.band(0.104,0.417,0.015,0.029,100)
  form.band(0.102,0.299,0.013,0.008,90)
  form.band(0.126,0.160,0.036,0.026,66)
}
mesh Button {parts.hub(translate(Z*0.088),0.133,0.048,0.018,12)}
mesh Ticks {
  for i in 0..32 {
    let q=axis_angle(Z,TAU*f32(i)/32.0)
    form.box(q*vec3(0.244,0.0,0.092),vec3(if i%4==0 {0.033} else {0.014},0.0045,0.002),q)
  }
}
pub part Cover(col:vec3) {
  place Knob with Ceramic tint vec4(col,1.0)
  place Crown with Steel tint vec4(COPPER,0.239)
  place Button with Steel tint vec4(SILVER,0.28)
  place Ticks with Steel tint vec4(SILVER,0.33)
  for i in 0..6 {
    let t=translate(axis_angle(Z,TAU*f32(i)/6.0)*vec3(0.345,0.0,0.090))
    place Fastener with Steel at form.at(t,-0.117) tint vec4(SILVER,0.295)
  }
}
// Query the moving components in the same local frames as the assembly.
pub fn hitWheel(big:bool,o:vec3,d:vec3)->f32 {
  let n=if big {NA} else {NB}
  let r=gears.pitch(n,M)
  var best=gears.hit(o,d,n,M,r*RIM,H)
  best=min(best,mech.sleeve(o-Z*0.0225,d,BORE,0.247,0.1425))
  best=min(best,mech.sleeve(o-Z*0.176,d,BORE,0.177,0.011))
  let count=if big {8} else {6}
  for i in 0..count {
    let inv=axis_angle(Z,-TAU*f32(i)/f32(count))
    let p=inv*o
    let dir=inv*d
    let hit=mech.cuboid(p-vec3(0.489*r,0.0,0.0),dir,vec3(0.31*r,0.066*r,0.076))
    best=min(best,hit)
    best=min(best,mech.sleeve(p-vec3(0.864*r,0.0,0.131),dir,0.0,0.032,0.014))
  }
  return best
}
pub fn hitCover(o:vec3,d:vec3)->f32 {
  let disk=mech.sleeve(o,d,0.0,RAD,0.090)
  let cap=mech.sleeve(o-Z*0.112,d,0.0,0.133,0.024)
  return min(disk,cap)
}
