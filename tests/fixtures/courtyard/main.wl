// Listening to Rain · a pavilion by a mountain lake, just after sunset.
use s from "../../../examples/shared/shapes.wl"
use c from "craft.wl"
use n from "std/noise"
program "听雨 · Listening to Rain" { tick_rate: 60hz, frame_ms: 16.6, triangles: 1500000, lod_px: 0.8 }
mesh Roof { c.roof_tiles() }
mesh Ridge { c.crown() }
mesh Panel { c.lattice() }
mesh Cube { s.box(vec3(0.0),vec3(1.0),NO_ROTATION) }
mesh Post { s.cylinder(vec3(0.0),0.145,0.12,3.6,18); s.cylinder(vec3(0.0),0.22,0.19,0.25,18) }
mesh Bowl { s.ball(vec3(0.0),1.0,24,0.0,0.0) }
mesh Rock[4](i) { s.ball(vec3(0.0),1.0,15,0.62,f32(i)*9.1) }
mesh Alps[3](i) { c.ridge(i+5) }
mesh Branch { c.bough() }
mesh Leaves[4](i) { c.spray(i) }
mesh Plane {
  vert(vec3(-85.0,0.0,40.0)); vert(vec3(85.0,0.0,40.0))
  vert(vec3(85.0,0.0,-85.0)); vert(vec3(-85.0,0.0,-85.0))
  quad(0,1,2,3)
}
state t: f32 = 0.0
state hold: bool = false
state dragging: bool = false
state slide: f32 = 0.0
state lift: f32 = 0.0
state lit: bool = true
state show: bool = true
state mirror: bool = true
uniform time_: f32 = 0.0
uniform lamp: f32 = 1.0
const WARM: vec3 = #ff9943
const WOOD: vec3 = #632e20
const DARK: vec3 = #27232a

material Wood {
  surface(f) {
    let grain = n.value3(f.world*vec3(12.0,1.9,12.0))
    let worn = 0.83 + 0.37*grain
    return Surface { albedo: f.tint.xyz*worn, normal:f.normal, rough:0.39, ao:0.82 }
  }
}
material Slate {
  surface(f) {
    let p = f.world
    let patina = n.value3(p*3.0)
    let edge = (1.0-smoothstep(0.0,0.09,fract(p.z*4.0))) * smoothstep(0.2,0.8,f.normal.y)
    return Surface { albedo:mix(#16232a,#466473,patina*0.77)*(1.0-0.4*edge), normal:f.normal,
      rough:0.23 + 0.12*patina, metal:0.15 }
  }
}
material Stone {
  surface(f) {
    let v = n.fbm3(f.world*1.9,3)
    let moss = smoothstep(0.24,0.8,v)*max(0.0,f.normal.y)
    let base = mix(#34323a,#95a1a0,v) * (0.4+0.6*smoothstep(0.0,0.7,f.world.y))
    return Surface {albedo:mix(base,#566447,moss),normal:f.normal,rough:0.42,ao:0.55+0.45*v}
  }
}
material Maple {
  surface(f) {
    let m=0.68+0.25*sin(f.local.x*42.0+f.local.y*13.0)
    return Surface {albedo:f.tint.xyz*m,normal:f.normal,rough:0.65,glow:f.tint.xyz*m*0.13}
  }
}
material Silk {
  surface(f) {
    let a=0.5+0.5*cos(f.local.y*73.0)
    let burn = 1.0-smoothstep(0.12,1.0,abs(f.local.y))
    return Surface {albedo:#e94813,normal:f.normal,rough:0.73,
      glow:mix(#f9330b,#ffb13f,burn*0.83)*(1.7+burn*4.1)*(0.63+0.37*a)*lamp}
  }
}
material Paper {
  surface(f) {
    let shade = 0.56+0.44*cos(f.local.x*3.2)*cos(f.local.y*2.7)
    return Surface {albedo:#7b4221,normal:f.normal,glow:mix(#ff581b,#ffbc57,shade)*lamp*f.tint.w*(shade+0.5),rough:0.92}
  }
}
material Hills {
  surface(f) {
    let density=smoothstep(-4.0,7.0,f.local.y)
    return Surface {albedo:vec3(0.0),glow:mix(#4e7a86,#172f44,density)*f.tint.x,normal:f.normal}
  }
}
material Pool {
  surface(f) {
    let q=f.world.xz
    let cell=floor(q*1.8)
    let seed=n.hash2(i32(cell.x),i32(cell.y))
    let r=length(fract(q*1.8)-vec2(0.5))
    let age=fract(time_*0.72+seed)
    let ring=sin(93.0*(r-age*0.45))*smoothstep(0.14,0.0,abs(r-age*0.45))*(1.0-age)
    let wave=n.value2(q*vec2(3.0,24.0)+vec2(time_*0.47,time_*1.7))-0.5
    let bend=vec3((n.value2(q*9.0+vec2(time_*0.7))-0.5)*0.026,1.0,wave*0.086+ring*0.055)
    return Surface {albedo:#061a20,normal:normalize(bend),rough:0.095,metal:0.38,mirror:0.98}
  }
}
sky(d) {
  let haze=pow(max(0.0,d.y),0.46)
  let whorl=n.fbm2(d.xz/(max(d.y,0.0)+0.085)*vec2(1.0,3.0),4)
  let moon=max(dot(d,normalize(vec3(-0.31,0.231,-1.0))),0.0)
  let cloud=mix(#bac5c1,#1b405f,min(1.0,haze*1.83))*mix(0.63,1.2,whorl)
  return cloud+#ffbd78*(0.91*pow(moon,25.0)+5.0*smoothstep(0.9994,0.99953,moon))
}
fn bar(p:vec3,h:vec3,col:vec3) {
  place Cube with Wood at transform(p,NO_ROTATION,h) tint vec4(col,1.0)
}
fn lamp_at(p:vec3,k:f32) {
  place Bowl with Silk at transform(p,NO_ROTATION,vec3(0.225,0.327,0.225)*k)
  bar(p+vec3(0.0,0.41,0.0)*k,vec3(0.009,0.20,0.009)*k,DARK)
  bar(p+vec3(0.0,0.30,0.0)*k,vec3(0.103,0.036,0.103)*k,DARK)
  bar(p-vec3(0.0,0.30,0.0)*k,vec3(0.103,0.036,0.103)*k,DARK)
  bar(p-vec3(0.0,0.49,0.0)*k,vec3(0.014,0.17,0.014)*k,#a51f0c)
}
fn hall(p:vec3) {
  place Cube with Stone at transform(p+vec3(0.0,0.17,0.0),NO_ROTATION,vec3(4.8,0.32,3.1))
  place Roof with Slate at translate(p+vec3(0.0,4.45,0.0))
  place Ridge with Wood at translate(p+vec3(0.0,4.45,0.0)) tint vec4(#553c26,1.0)
  for i in 0..4 {
    let x=(f32(i)-1.5)*2.88
    for j in 0..2 {
      let k=f32(j*2-1)
      place Post with Wood at translate(p+vec3(x,0.49,k*2.04)) tint vec4(WOOD,1.0)
      for b in 0..4 {
        let u=f32(b)
        bar(p+vec3(x,3.69+u*0.167,k*(2.04+u*0.19)),vec3(0.21+u*0.095,0.064,0.23),WOOD)
      }
      bar(p+vec3(x,4.13,0.0),vec3(0.12,0.16,2.75),WOOD)
    }
    lamp_at(p+vec3(x,3.42,2.64),1.0)
  }
  bar(p+vec3(0.0,4.24,0.0),vec3(4.42,0.13,2.44),DARK)
  for j in 0..4 {
    let z=2.4+f32(j)*0.2
    bar(p+vec3(0.0,4.04+f32(j)*0.046,z),vec3(4.6,0.069,0.09),if j==1 { #bc7b34 } else { WOOD })
  }
  for i in 0..3 {
    let x=(f32(i)-1.0)*2.88
    place Cube with Paper at transform(p+vec3(x,1.94,-0.86),NO_ROTATION,vec3(1.43,1.25,0.06)) tint vec4(1.0,1.0,1.0,if i==1 { 1.6 } else { 0.84 })
    place Panel with Wood at translate(p+vec3(x,0.72,-0.7)) tint vec4(DARK,1.0)
    bar(p+vec3(x,3.51,-0.81),vec3(1.44,0.38,0.14),WOOD)
    bar(p+vec3(x,0.55,-0.81),vec3(1.44,0.18,0.14),WOOD)
  }
  for i in 0..29 {
    let x=(f32(i)-14.0)*0.32
    if abs(x)>1.5 { bar(p+vec3(x,0.87,2.75),vec3(0.037,0.38,0.043),WOOD) }
  }
  for j in 0..2 {
    let x=f32(j*2-1)*3.08
    bar(p+vec3(x,1.26,2.75),vec3(1.55,0.055,0.08),WOOD)
    bar(p+vec3(x,0.76,2.75),vec3(1.55,0.037,0.053),WOOD)
  }
  for i in 0..4 {
    place Cube with Stone at transform(p+vec3(0.0,0.39-f32(i)*0.124,3.18+f32(i)*0.35),NO_ROTATION,vec3(1.64,0.079,0.19))
  }
}
const CENTER_HALL:vec3=vec3(1.75,0.0,-7.0)
world {
  place Plane with Pool at translate(vec3(0.0))
  hall(CENTER_HALL)
  for i in 0..3 {
    place Alps[i] with Hills at transform(vec3(0.0,-2.8+f32(i)*0.65,-24.0-f32(i)*14.0),NO_ROTATION,vec3(1.0,1.0+f32(i)*0.45,1.0)) tint vec4(0.32+0.19*f32(i),0.0,0.0,1.0)
  }
  for i in 0..84 {
    let x=if i<32 { (n.hash(i)-0.5)*36.0 } else { (if i%2==0 { -1.0 } else { 1.0 })*(5.8+n.hash(i)*1.6) }
    let z=if i<32 { -10.7+n.hash(i+12)*2.0 } else { n.hash(i+243)*16.0-6.0 }
    let a=0.36+n.hash(i+789)*0.89
    place Rock[i%4] with Stone at transform(vec3(x,0.0,z),yaw(n.hash(i+43)*TAU),vec3(a,a*(0.42+n.hash(i+112)),a))
  }
  for i in 0..7 {
    let u=f32(i)*2.5
    let parent=vec3(-5.47,0.0,2.1-u)
    place Branch with Wood at translate(parent) tint vec4(DARK,1.0)
    for j in 0..28 {
      let seed=i*91+j
      let p=vec3(n.hash(seed+83)*5.7-1.23,4.41+n.hash(seed+20)*2.02,n.hash(seed+225)*3.3-1.65)
      place Leaves[j%4] with Maple at transform(parent+p,yaw(n.hash(seed)),vec3(0.51+n.hash(seed+1)*0.55)) tint vec4(mix(#78230c,#fa5312,n.hash(seed+22)),1.0)
    }
  }
  lamp_at(vec3(-3.35,3.76,2.51),1.28)
  for i in 0..7 {
    let z=6.0-f32(i)*2.87
    let x=5.45
    bar(vec3(x,1.6,z),vec3(0.122,1.88,0.122),WOOD)
    bar(vec3(x,3.37,z),vec3(0.176,0.14,1.44),DARK)
    bar(vec3(x,0.31,z),vec3(0.55,0.17,1.44),WOOD)
    bar(vec3(x-0.38,1.19,z),vec3(0.053,0.053,1.44),WOOD)
    lamp_at(vec3(x-0.49,2.84,z),0.9)
  }
}
on tick(dt) { if !hold { t+=dt } }
on key "Space" down { hold = !hold }
on key "KeyL" down { lit = !lit }
on key "KeyM" down { mirror = !mirror }
on key "KeyH" down { show = !show }
on key "KeyR" down { restart() }
on pointer down(_p,_b) { dragging=true }
on pointer move(_p,d) { if dragging { slide=clamp(slide-d.x*4.0,-3.0,3.0);lift=clamp(lift-d.y*2.4,-0.74,2.1) } }
on pointer up(_p,_b) { dragging=false }
on view(a) {
  time_=t+(if hold { 0.0 } else { a/60.0 })
  lamp=if lit { 0.95+0.05*sin(time_*2.3) } else { 0.0 }
  camera { eye:vec3(slide,1.86+lift,10.6),look:vec3(0.05,2.24,-6.0),fov:39deg,range:110.0 }
  sun { dir:normalize(vec3(-0.55,0.71,-0.37)),color:#ffdcc4*0.93,ambient:1.03,shadow_range:44.0 }
  fog {color:#7d9fad,density:0.023,falloff:0.056,base:0.25,shafts:0.12}
  grade {exposure:1.11,bloom:0.113,vignette:0.48,saturation:1.09}
  if mirror { reflection {height:0.0} }
  if lit {
    for i in 0..4 { light {at:CENTER_HALL+vec3((f32(i)-1.5)*2.88,3.29,2.96),color:WARM*lamp*3.8,radius:4.8} }
    for i in 0..6 { light {at:vec3(4.72,2.79,6.0-f32(i)*2.87),color:WARM*lamp*2.3,radius:3.9} }
    light {at:vec3(-3.36,3.63,2.64),color:WARM*lamp*7.4,radius:6.3}
    light {at:vec3(1.6,1.94,-4.93),color:WARM*lamp*5.6,radius:4.5}
  }
  if show {
    text(vec2(38.0,663.0),25.0,vec4(1.0,0.95,0.81,0.94),LEFT,"听 雨")
    text(vec2(38.0,690.0),11.0,vec4(0.96,0.94,0.91,0.8),LEFT,"L I S T E N I N G   T O   R A I N")
  }
}
