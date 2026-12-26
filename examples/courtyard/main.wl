// Listening to Rain · a pavilion by a mountain lake, just after sunset.
use profile from "std/profile"
use space from "std/space"
use g from "garden.wl"
use s from "../shared/shapes.wl"
use c from "craft.wl"
use n from "std/noise"
program "听雨 · Listening to Rain" { tick_rate: 60hz, frame_ms: 16.6, triangles: 1500000, lod_px: 0.8 }
// Four continuous roof patches. The end caps share the hip lines.
patch Roof[4](i,u,v) {
  let sign_=f32(i%2*2-1)
  let x=sign_*(2.0*u-1.0)
  if i<2 { return c.roof(x,1.0-v,sign_) }
  let p=c.roof(sign_,v,1.0)
  return vec3(p.x,p.y-(1.0-x*x)*v*v*0.46,p.z*x)
}
patch Fascia[4](i,u,v) {
  let sign_=f32(i%2*2-1)
  let x=sign_*(2.0*u-1.0)
  let p=if i<2 { c.roof(x,1.0,sign_) } else { vec3(5.0*sign_,0.39-(1.0-x*x)*0.46,-3.1*x) }
  return p-vec3(0.0,0.19*(1.0-v),0.0)
}
patch Trunk(u,v) {
  let h=vec3(0.19,2.64,0.11)
  let join=vec3(0.52,0.86,0.23)
  let p=if v<0.5 {
    g.at_(vec3(0.0,-0.4,0.0),vec3(1.0,0.86,0.15),h-join,h,2.0*v)
  } else {
    g.at_(h,h+join,vec3(0.96,3.84,-0.39),vec3(1.65,4.38,-0.23),2.0*v-1.0)
  }
  let a=TAU*u+sin(v*6.5)*0.22
  let r=(0.156+0.63*pow(1.0-v,2.24))*(1.0+0.072*sin(7.0*a)+0.058*sin(a*3.0+v*5.6))
  return p+vec3(r*sin(a),-0.57*r*sin(a)*v,r*cos(a))
}
mesh Ribs { seal(); c.rolls() }
mesh Ridge { seal(); c.crown() }
mesh Hook { seal(); c.hook() }
mesh Moon { seal(); c.flower() }
mesh Panel { seal(); c.lattice() }
mesh Cube { s.box(vec3(0.0),vec3(1.0),NO_ROTATION) }
// Turned wood, stone and brass. Straight shafts need one vertical segment.
patch Post(u,v) { return profile.lathe(u,3.6*v,0.158-0.021*v) }
patch Plinth(u,v) {
  let r=0.189+0.049*cos(PI*v)+0.045*sin(PI*v*3.0)
  return profile.lathe(u,v*0.31,r)
}
patch Collar(u,v) { return profile.lathe(u,v*0.105,0.158+0.025*sin(v*PI)) }
patch Bell(u,v) spans(8,1) {
  let q=profile.polygon(u,8)*(0.133-0.083*v+0.024*sin(PI*v*2.0))
  return vec3(q.x,0.27*v,q.y)
}
patch Bowl(u,v) {
  let a=(v-0.5)*2.58
  return profile.lathe(u,sin(a),pow(cos(a),0.68))
}
// The extrados and intrados use the same bow, with a wavy fret below.
patch Fillet[2](i,u,v) {
  let sign_=f32(i*2-1)
  let p=c.roof(sign_*(2.0*u-1.0),1.0,sign_)
  return p+vec3(0.0,-0.159+0.021*sin(TAU*v),sign_*0.021*cos(TAU*v))
}
patch Arcade(u,v) {
  let x=2.0*u-1.0
  let low=3.655-0.75*pow(abs(x),5.0)+0.019*profile.wave(6.0*u)
  return vec3(1.445*x,mix(low,4.13,v),0.0)
}
patch Bead(u,v) {
  let x=v*2.0-1.0
  let a=TAU*u
  return vec3(1.445*x,3.655-0.75*pow(abs(x),5.0)+0.019*profile.wave(6.0*v)+0.027*cos(a),0.027*sin(a))
}
patch Rosette(u,v) spans(10,1) {
  let q=profile.star(u,5,0.54)*(0.109-0.088*v)
  return vec3(q.x,q.y,0.075*v)
}
patch Oculus(u,v) {
  let q=profile.point(v)*(1.043+0.064*sin(u*TAU))
  return vec3(q.x,q.y,0.094*cos(u*TAU))
}
// The footbridge curves over the water; all members use one centreline.
patch Bridge[2](i,u,v) {
  let q=c.path(1.0-v)
  if i==0 { return q+vec3(1.86*u-0.93,0.0,0.0) }
  return c.path(u)+vec3(-0.93,-0.63*(1.0-v)+0.42*sin(u*PI)*(1.0-v),0.0)
}
patch Handrail[2](i,u,v) {
  let q=c.path(v)
  let a=TAU*u
  let r=if i==0 { 0.071 } else { 0.036 }
  return q+vec3(-0.84+r*cos(a),0.8-f32(i)*0.43+r*sin(a),0.0)
}
mesh Brass {
  for j in 0..2 {
    let h=f32(j*2-1)*0.936
    s.cylinder(vec3(0.0,h-0.084,0.0),0.49,0.49,0.168,24)
    s.cylinder(vec3(0.0,h-0.018,0.0),0.52,0.52,0.036,24)
  }
  s.cylinder(vec3(0.0,1.0,0.0),0.033,0.033,1.47,8)
  s.cylinder(vec3(0.0,-1.32,0.0),0.064,0.064,0.38,8)
  s.cylinder(vec3(0.0,-1.74,0.0),0.144,0.078,0.42,12)
}
patch Rock[4](i,u,v) {
  let a=(v-0.5)*3.132
  let d=vec3(cos(a)*sin(TAU*u),sin(a),cos(a)*cos(TAU*u))
  let t=f32(i)*3.42
  let r=0.91+0.14*sin(3.0*d.y+t+1.95*d.x)*cos(d.z*2.25+t)
  return d*r+vec3(0.48*d.y,0.07*d.x,0.2*d.x)
}
mesh Grass { g.sedge() }
mesh Drift { seal(); g.autumn() }
mesh Alps[3](i) { c.ridge(i+5) }
mesh Branch { g.tree() }
mesh Leaves[4](i) { g.spray(i) }
mesh Plane {
  vert(vec3(-85.0,0.0,40.0)); vert(vec3(85.0,0.0,40.0))
  vert(vec3(85.0,0.0,-85.0)); vert(vec3(-85.0,0.0,-85.0))
  quad(0,1,2,3)
}
state t: f32 = 0.0
state guides: bool = false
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

material Bark {
  surface(f) {
    let p=f.world*vec3(8.0,1.23,8.0)
    let v=n.fbm3(p,3)
    let cracks=smoothstep(0.07,0.0,abs(v-0.41))
    let moss=smoothstep(0.32,0.76,f.normal.y+v*0.35)
    return Surface{albedo:mix(#392022,#6b6830,moss)*(0.54+v-0.44*cracks),normal:f.normal,rough:0.67}
  }
}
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
    let edge = smoothstep(0.64,0.96,cos(p.z*22.0)) * smoothstep(0.2,0.8,f.normal.y)
    let sky_=mix(#142635,#5388a7,0.82*patina+0.18*f.normal.y)
    return Surface { albedo:sky_*(1.0-0.53*edge), glow:sky_*(0.13-0.07*edge), normal:f.normal,
      rough:0.23 + 0.12*patina, metal:0.15 }
  }
}
material Stone {
  surface(f) {
    let v = n.fbm3(f.world*1.9,3)
    let moss = smoothstep(0.24,0.8,v)*max(0.0,f.normal.y)
    let base = mix(#34323a,#95a1a0,v) * (0.4+0.6*smoothstep(0.0,0.7,f.world.y))
    return Surface {albedo:mix(base,#566447,moss),normal:normalize(f.normal+vec3(v-0.5,0.5-n.value3(f.world*23.0),0.0)*0.32),rough:0.64,ao:0.55+0.45*v}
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
    let a=0.43+0.57*smoothstep(-0.96,-0.47,cos(f.local.y*68.0))
    let burn = 1.0-smoothstep(0.12,1.0,abs(f.local.y))
    return Surface {albedo:#e94813,normal:f.normal,rough:0.73,
      glow:mix(#af1304,#ff9922,burn*0.93)*(1.8+burn*5.7)*(0.35+0.65*a)*(1.0-0.26*smoothstep(0.92,0.97,cos(f.uv.x*16.0*TAU)))*lamp}
  }
}
material Paper {
  surface(f) {
    let q=f.local.xy
    let pale=1.0-smoothstep(0.64,0.77,length(q))
    let edge=mix(0.76,1.0,pale)
    let m=vec2(q.x*1.43-0.32,q.y*1.25)
    let wash=0.56+0.44*cos(q.x*3.2)*cos(q.y*2.7)
    let hill=0.16*n.fbm2(vec2(m.x*4.0,0.0),4)-0.31
    let distant=smoothstep(hill-0.014,hill,m.y+0.15*cos(m.x*6.1))
    let near=smoothstep(0.08,0.1,m.y+0.51+0.136*sin(3.9*m.x)-0.25*hill)
    let disk=1.0-smoothstep(0.11,0.123,length(m-vec2(0.32,0.24)))
    let weight=if f.tint.w>1.0 && length(m)<1.04 { (0.19+0.58*distant+0.33*near)*(1.0-0.84*disk) } else { 1.0 }
    let shade=(wash*edge+0.43)*weight
    return Surface {albedo:#7b4221,normal:f.normal,glow:mix(#ff581b,#ffbc57,min(1.0,shade))*lamp*f.tint.w*shade,rough:0.92}
  }
}
material Hills {
  surface(f) {
    let w=n.fbm2(f.local.xy*vec2(0.14,1.61),3)
    let density=smoothstep(1.9,6.5,f.local.y+1.28*w)
    return Surface {albedo:vec3(0.0),glow:mix(#83b5c0,#10293d,density)*f.tint.x*(0.5+w),normal:f.normal}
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
  let moon=max(dot(d,normalize(vec3(-0.094,0.173,-1.0))),0.0)
  let cloud=mix(#84abae,#0e294c,min(1.0,haze*1.83))*mix(0.63,1.2,whorl)
  return cloud+#ffbd78*(0.27*pow(moon,25.0)+5.0*smoothstep(0.99957,0.99965,moon))
}
fn bar(p:vec3,h:vec3,col:vec3) {
  place Cube with Wood at transform(p,NO_ROTATION,h) tint vec4(col,1.0)
}
fn lamp_at(p:vec3,k:f32) {
  place Bowl with Silk at transform(p,NO_ROTATION,vec3(0.225,0.327,0.225)*k)
  place Brass with Wood at transform(p,NO_ROTATION,vec3(0.225,0.327,0.225)*k) tint vec4(#581f10,1.0)
}
fn column(p:vec3,k:f32) {
  place Post with Wood at transform(p,NO_ROTATION,vec3(k,1.0,k)) tint vec4(WOOD,1.0)
  place Plinth with Stone at transform(p,NO_ROTATION,vec3(k,1.0,k))
  for i in 0..2 {
    place Collar with Wood at transform(p+vec3(0.0,0.29+f32(i)*2.83,0.0),NO_ROTATION,vec3(k,1.0,k)) tint vec4(#de9140,1.0)
  }
}
fn hall(p:vec3) {
  place Cube with Stone at transform(p+vec3(0.0,0.17,0.0),NO_ROTATION,vec3(4.8,0.32,3.1))
  for i in 0..4 {
    let top=translate(p+vec3(0.0,4.45,0.0))
    place Roof[i] with Slate at top
    place Fascia[i] with Wood at top tint vec4(#451c12,1.0)
  }
  place Ribs with Slate at translate(p+vec3(0.0,4.45,0.0))
  place Ridge with Wood at translate(p+vec3(0.0,4.45,0.0)) tint vec4(#553c26,1.0)
  for i in 0..4 {
    let x=(f32(i)-1.5)*2.88
    for j in 0..2 {
      let k=f32(j*2-1)
      column(p+vec3(x,0.49,k*2.04),1.0)
      for b in 0..4 {
        let u=f32(b)
        bar(p+vec3(x,3.69+u*0.167,k*(2.04+u*0.19)),vec3(0.21+u*0.095,0.064,0.23),WOOD)
      }
      bar(p+vec3(x,4.13,0.0),vec3(0.12,0.16,2.75),WOOD)
    }
    lamp_at(p+vec3(x,3.42,2.64),1.0)
  }
  for d in 0..2 {
    place Fillet[d] with Wood at translate(p+vec3(0.0,4.45,0.0)) tint vec4(#d98e42,1.0)
    let tip=p+vec3(f32(d*2-1)*4.94,4.35,3.06)
    place Bell with Wood at translate(tip) tint vec4(#aa652e,1.0)
    place Rosette with Wood at translate(tip-vec3(0.0,0.1,0.0)) tint vec4(#ffbb67,1.0)
  }
  bar(p+vec3(0.0,4.24,0.0),vec3(4.42,0.13,2.44),DARK)
  for j in 0..4 {
    let z=2.4+f32(j)*0.2
    bar(p+vec3(0.0,4.04+f32(j)*0.046,z),vec3(4.6,0.069,0.09),if j==1 { #bc7b34 } else { WOOD })
  }
  for i in 0..3 {
    let x=(f32(i)-1.0)*2.88
    place Cube with Paper at transform(p+vec3(x,1.94,-0.86),NO_ROTATION,vec3(1.43,1.25,0.06)) tint vec4(1.0,1.0,1.0,if i==1 { 1.6 } else { 0.84 })
    place Arcade with Wood at translate(p+vec3(x,0.0,2.02)) tint vec4(#49221e,1.0)
    place Bead with Wood at translate(p+vec3(x,0.0,2.05)) tint vec4(#e08f49,1.0)
    if i==1 {
      place Oculus with Wood at translate(p+vec3(0.32,1.94,-0.57)) tint vec4(#411314,1.0)
      place Moon with Wood at translate(p+vec3(0.32,1.94,-0.68)) tint vec4(#2c191a,1.0)
    } else { place Panel with Wood at translate(p+vec3(x,0.72,-0.7)) tint vec4(DARK,1.0) }
    bar(p+vec3(x,3.51,-0.81),vec3(1.44,0.38,0.14),WOOD)
    bar(p+vec3(x,0.55,-0.81),vec3(1.44,0.18,0.14),WOOD)
  }
  for i in 0..29 {
    let x=(f32(i)-14.0)*0.32
    if abs(x)>1.5 { place Post with Wood at transform(p+vec3(x,0.49,2.75),NO_ROTATION,vec3(0.245,0.22,0.245)) tint vec4(WOOD,1.0) }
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
// Anchor frames. Both lamps and illumination follow the bridge path.
fn pier(i:i32)->Transform {
  return space.anchor(translate(c.path(f32(i)/24.0)),vec3(-0.84,0.0,0.0))
}
fn hanging(i:i32)->Transform {
  return space.anchor(pier(i),vec3(-0.57,1.92,0.0))
}
const CENTER_HALL:vec3=vec3(1.75,0.0,-7.0)
world {
  place Plane with Pool at translate(vec3(0.0))
  hall(CENTER_HALL)
  for i in 0..3 {
    place Alps[i] with Hills at transform(vec3(0.0,-2.8+f32(i)*0.65,-24.0-f32(i)*14.0),NO_ROTATION,vec3(1.0,1.0+f32(i)*0.45,1.0)) tint vec4(0.18+0.1*f32(i),0.0,0.0,1.0)
  }
  for i in 0..15 {
    let x=if i<10 { -6.17+0.68*sin(f32(i)*3.45) } else { 8.3+1.6*n.hash(i) }
    let z=if i<10 { 4.12-f32(i)*1.47 } else { -5.2+f32(i-10)*2.57 }
    let a=0.49+n.hash(i+789)*0.78
    place Rock[i%4] with Stone at transform(vec3(x,0.0,z),yaw(n.hash(i+43)*TAU),vec3(a,a*(0.26+n.hash(i+112)*0.61),a))
  }
  place Drift with Maple at translate(vec3(0.0)) tint vec4(#ff510b,1.0)
  for i in 0..24 {
    let a=0.52+0.71*n.hash(i)
    let z=3.77-f32(i)*0.63
    place Grass with Maple at transform(vec3(-5.74+0.48*sin(f32(i)*4.3),-0.09,z),yaw(n.hash(i)*TAU),vec3(a)) tint vec4(mix(#122a25,#a38e3b,n.hash(i+83)),1.0)
  }
  let pose=translate(vec3(-6.41,0.0,2.6))
  place Branch with Bark at pose
  place Trunk with Bark at pose
  for j in 0..54 {
    let p=g.shoot(j)
    place Leaves[j%4] with Maple at transform(transform_point(pose,p),yaw(n.hash(j)*TAU),vec3(0.66+n.hash(j+1)*0.62)) tint vec4(mix(#a11208,#ff5808,n.hash(j+22)),1.0)
  }
  lamp_at(vec3(-4.45,3.46,2.51),1.43)
  for i in 0..2 {
    place Bridge[i] with Wood at translate(vec3(0.0)) tint vec4(#582219,1.0)
    place Handrail[i] with Wood at translate(vec3(0.0)) tint vec4(#ad4724,1.0)
  }
  for i in 0..25 {
    let p=pier(i).pos
    if i%7==2 && i>2 {
      column(p,0.88)
      lamp_at(hanging(i).pos,1.04)
      place Hook with Wood at translate(p) tint vec4(#842d14,1.0)
    } else {
      place Post with Wood at transform(p,NO_ROTATION,vec3(0.31,0.22,0.31)) tint vec4(WOOD,1.0)
    }
  }
}
on tick(dt) { if !hold { t+=dt } }
on key "Space" down { hold = !hold }
on key "KeyL" down { lit = !lit }
on key "KeyM" down { mirror = !mirror }
on key "KeyG" down { guides = !guides }
on key "KeyH" down { show = !show }
on key "KeyR" down { restart() }
on pointer down(_p,_b) { dragging=true }
on pointer move(_p,d) { if dragging { slide=clamp(slide-d.x*4.0,-3.0,3.0);lift=clamp(lift-d.y*2.4,-0.74,2.1) } }
on pointer up(_p,_b) { dragging=false }
on view(a) {
  time_=t+(if hold { 0.0 } else { a/60.0 })
  lamp=if lit { 0.95+0.05*sin(time_*2.3) } else { 0.0 }
  camera { eye:vec3(slide-3.0,1.49+lift,10.5),look:vec3(0.1,2.05,-6.0),fov:42deg,range:110.0 }
  sun { dir:normalize(vec3(-0.55,0.71,-0.37)),color:#ccddef*0.47,ambient:0.62,shadow_range:44.0 }
  fog {color:#35506c,density:0.011,falloff:0.18,base:0.25,shafts:0.12}
  grade {exposure:1.11,bloom:0.153,vignette:0.68,saturation:1.09}
  if mirror { reflection {height:0.0} }
  if lit {
    for i in 0..4 { light {at:CENTER_HALL+vec3((f32(i)-1.5)*2.88,3.29,2.96),color:WARM*lamp*3.8,radius:4.8} }
    for i in 1..4 { light {at:transform_point(hanging(i*7+2),vec3(-0.01,-0.06,0.16)),color:WARM*lamp*2.3,radius:3.9} }
    light {at:vec3(-4.46,3.56,2.82),color:WARM*lamp*7.4,radius:6.3}
    light {at:vec3(1.6,1.94,-4.93),color:WARM*lamp*5.6,radius:4.5}
  }
  if guides {
    let origin=translate(vec3(0.0))
    space.grid(origin,1.0,6)
    space.axes(origin,2.0)
    space.axes(translate(CENTER_HALL),1.24)
    space.axes(hanging(9),0.85)
    text(vec2(38.0,46.0),14.0,vec4(1.0),LEFT,"1 m  /  WORLD     ·     HALL     ·     LANTERN")
  }
  if show {
    text(vec2(38.0,663.0),25.0,vec4(1.0,0.95,0.81,0.94),LEFT,"听 雨")
    text(vec2(38.0,690.0),11.0,vec4(0.96,0.94,0.91,0.8),LEFT,"L I S T E N I N G   T O   R A I N")
  }
}
