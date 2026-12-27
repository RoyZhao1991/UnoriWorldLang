use fx from "effects.wl"
use mat from "../matter/surface.wl"
use cmp from "compare.wl"
// Timber, galvanized sheet, rusted fittings and a turned fire bowl.
use kit from "std/stock"
use form from "std/form"
use finish from "std/finish"
use n from "std/noise"
use maps from "../shared/surfaces.wl"
use shapes from "../../../shared/shapes.wl"
pub const PIT:vec3=vec3(1.63,0.46,2.75)
const UP:vec3=vec3(0.0,1.0,0.0)
const IRON:vec3=#545e64
const WALNUT:vec3=#84604c
const PINE:vec3=#956743
const RED:vec3=#7c301d
// The integer tag carries the orientation of the chart. The fractional
// portion is the original per-instance offset used in the reference finish.
material Timber {
  surface(f){
    let a=abs(f.normal)
    let p=f.world
    let uv=if a.y>0.73{p.xz}else{vec2(p.x*0.951-p.z*0.309,p.y)}
    let seed=fract(f.tint.w)
    let chart=i32(floor(f.tint.w))
    var m=maps.wood(f,uv*vec2(0.48,0.75)+vec2(seed),f.tint.xyz)
    let wet=(1.0-smoothstep(0.42,0.76,p.y))*(0.35+0.63*smoothstep(0.14,0.78,n.fbm2(uv*1.9,3)))
    m.albedo*=1.0-0.49*wet
    m.clearcoat=wet
    m.coat_rough=0.19
    m.rough*=1.0-0.37*wet
    let q=f.local
    // Metric UVs on each axis, including the very thin edge of a cut strip.
    var st=vec2(q.z*0.126+q.y*0.069,q.x*2.14)
    if chart==1{st=vec2(q.x*0.075+q.z*0.044,q.y*1.33)}
    if chart==2{st=vec2(q.x*0.108+q.y*0.113,q.z*4.95)}
    if chart==3{st=vec2(p.z+p.y,p.x+0.77*p.y)}
    if chart==4{st=vec2(q.y*0.055+q.z*0.048,q.x*0.77)}
    if chart==5{st=vec2(atan2(q.z,q.x)*0.094,q.y*0.89)}
    let coord=st+vec2(seed*2.79,seed*4.31)
    let grain=n.value2(coord*vec2(39.0,2.69))
    let stain=n.fbm2(vec2(p.x*1.83,p.z*3.08)+vec2(p.y*2.4),3)
    let fringe=1.0-smoothstep(0.008,0.105,p.y+0.039*(stain-0.5))
    let below=1.0-smoothstep(0.0,0.23,p.y)
    let outdoor=saturate(f.normal.y+0.08)
    let rain=cmp.rain*outdoor
    let moisture=saturate(below+cmp.absorbed*outdoor*(0.64+0.42*grain)+0.15*stain)
    let film=saturate(fringe*0.69+rain*rain*smoothstep(0.46,0.76,stain+0.16*grain)*0.63)
    let age=if chart==0||chart==3{0.89}else{0.49}
    let tint=f.tint.xyz*(1.05+0.11*grain)
    var modern=mat.fiber(f,coord,tint,age,moisture,film)
    if chart==0 {
      let bevel=smoothstep(0.947,0.992,abs(q.z))
      let edge=smoothstep(0.9,1.0,abs(q.z))
      modern.albedo*=1.0+0.2*bevel-0.49*edge
      modern.height-=0.00165*bevel
      modern.ao*=1.0-0.48*edge
    }
    if chart==0 && a.x>0.78{
      modern=mat.section(f,q.zy*vec2(0.126,0.069)+vec2(seed*0.09,0.076),tint,moisture,film)
    }
    if chart==6{modern=mat.cork(f,q*vec3(0.086,0.273,0.082),mix(#472c1c,tint,0.35),moisture,film)}
    if chart==7||(chart==5 && a.y>0.78){
      modern=mat.section(f,q.xz*0.081+vec2(seed*0.021,seed*0.012),mix(#bb844e,tint,0.49),moisture,film)
    }
    if cmp.old(f){return m}
    if fx.tune.w!=0.0 && chart<=5{return fx.probe(modern)}
    return fx.dusting(f,modern,f.normal.y)
  }
}
material Steel {
  surface(f){
    let q=vec2(f.world.x+0.82*f.world.z,f.world.y+0.35*f.world.x)
    let old=cmp.old(f)
    var s=maps.patina(f,q*0.69,f.tint.xyz,f.tint.w,old)
    if old{
    s.metal=max(s.metal,0.79-0.39*f.tint.w)
    s.clearcoat=0.22
    s.rough=max(0.15,s.rough*0.87)
    }
    return fx.dusting(f,fx.etched(f,s,fx.rust,old),f.normal.y)
  }
}
material Light {
  surface(f){
    return Surface{normal:f.normal,albedo:f.tint.xyz,glow:f.tint.xyz*f.tint.w,rough:0.23}
  }
}
material Pane {
  surface(f){
    // Recessed walls and curtains occupy different depths behind the pane.
    let uv=f.local.xy+vec2(0.5)
    let vx=dot(cross(UP,f.normal),f.view)
    let dir=vec2(vx,f.view.y)/max(0.16,dot(f.view,f.normal))
    let back=uv-dir*0.48
    let eye=uv-dir*0.073
    let side=min(back,vec2(1.0)-back)
    let wall=smoothstep(-0.04,0.015,min(side.x,side.y))
    let weave=n.value2(eye*vec2(46.0,3.0))
    let fold=0.57+0.31*sin(114.2*eye.x+1.52*weave)+0.12*weave
    let curtain=smoothstep(0.26,0.28,abs(eye.x-0.5)-0.095*eye.y)
    let lamp=1.0/(1.0+52.0*dot(back-vec2(0.53,0.68),back-vec2(0.53,0.68)))
    let furniture=smoothstep(0.0,0.021,back.y-0.115-0.255*n.value2(vec2(back.x*8.0,2.5)))
    let interior=mix(0.39+0.32*back.y,0.54+2.6*lamp,wall)*(0.084+0.916*furniture)
    let light=mix(clamp(interior,0.05,2.79),fold*0.69,curtain)
    let rim=pow(1.0-saturate(dot(f.normal,f.view)),4.0)
    return Surface{normal:f.normal,albedo:#19191d,glow:f.tint.xyz*light*(1.0-rim),clearcoat:1.0,coat_rough:0.111,rough:0.17}
  }
}
mesh Head {shapes.ball(vec3(0.0),1.0,9,0.0,0.0)}
mesh Pipe {form.rod(vec3(0.0,-1.0,0.0),UP,1.0,1.0,24)}
mesh Line {form.rod(vec3(0.0,-1.0,0.0),UP,1.0,1.0,8)}
part Beam(p:vec3,h:vec3,q:quat,pigment:vec3){
  var chart=4.0
  if h.y>h.x && h.y>h.z{chart=1.0}
  if h.z>h.x && h.z>h.y{chart=2.0}
  if h.x>2.0 && h.z<0.13 && h.z>0.12{chart=0.0}
  if h.z>1.0 && h.x>1.0{chart=3.0}
  place kit.Block with Timber at transform(p,q,h) tint vec4(pigment,chart+fract(p.x*8.7+p.z*0.37))
}
part Plate(p:vec3,h:vec3,q:quat,pigment:vec3){
  place kit.Block with Steel at transform(p,q,h) tint vec4(pigment,0.46)
}
part Bar(a:vec3,b:vec3,r:f32,c:vec3){
  place Line with Steel at transform((a+b)*0.5,rotation_between(UP,normalize(b-a)),vec3(r,0.5*length(a-b),r)) tint vec4(c,0.48)
}
part Drum(p:vec3,r:f32,half:f32,c:vec3,wear:f32){
  place Pipe with Steel at transform(p,NO_ROTATION,vec3(r,half,r)) tint vec4(c,wear)
}
part Pile(p:vec3,h:f32){
  place Pipe with Timber at transform(p+UP*(h-0.89),NO_ROTATION,vec3(0.094,0.89,0.094)) tint vec4(#60483a,5.26)
  mount Drum(p+UP*h,0.099,0.024,IRON,0.78)
  mount Drum(p+UP*(h-0.17),0.102,0.036,#303038,0.45)
  mount Drum(p+UP*0.20,0.102,0.048,#5e3928,0.96)
}
part Window(p:vec3,w:f32,h:f32){
  place kit.Panel with Pane at transform(p,NO_ROTATION,vec3(w,h,1.0)) tint vec4(2.27,0.69,0.129,1.0)
  for i in 0..5{
    let r=if i==0 || i==4{0.039}else{0.015}
    mount Beam(p+vec3((f32(i)*0.25-0.5)*w,0.0,0.037),vec3(r,h*0.5,0.037),NO_ROTATION,#342119)
  }
  for i in 0..4{
    let r=if i==0 || i==3{0.045}else{0.014}
    mount Beam(p+vec3(0.0,(f32(i)/3.0-0.5)*h,0.041),vec3(0.5*w+0.07,r,0.046),NO_ROTATION,#35261c)
  }
  mount Beam(p+vec3(0.0,-h*0.5-0.047,0.05),vec3(0.5*w+0.14,0.042,0.112),NO_ROTATION,#846146)
}
mesh Collar {
  form.loopTube(vec3(0.0),vec3(0.295,0.0,0.0),vec3(0.0,0.295,0.0),0.069,0.001)
  form.loopTube(vec3(0.0),vec3(0.396,0.0,0.0),vec3(0.0,0.396,0.0),0.012,0.0012)
}
material Rescue {
  surface(f){
    let p=f.local.xy
    let band=1.0-smoothstep(0.092,0.105,abs(abs(p.x)-abs(p.y)))
    let cord=smoothstep(0.362,0.375,length(p))
    return Surface{normal:f.normal,albedo:mix(mix(#b92c0a,#ede8d6,band),#846546,cord),rough:0.54}
  }
}
part Store(p:vec3){
  for i in 0..6{for j in 0..4{
    let a=n.hash(i+17*j)
    let q=p+vec3(f32(i)*0.176+0.071*f32(j%2),0.09+0.151*f32(j),0.081*a)
    place Pipe with Timber at transform(q,axis_angle(vec3(1.0,0.0,0.0),1.57+0.045*a),vec3(0.081+0.009*a,0.273,0.082)) tint vec4(WALNUT*a,6.0+0.8*a)
    place Pipe with Timber at transform(q+vec3(0.0,0.0,0.275),axis_angle(vec3(1.0,0.0,0.0),1.57),vec3(0.074,0.004,0.073)) tint vec4(PINE*(0.54+0.74*a),7.0+0.9*a)
  }}
  mount Beam(p+vec3(0.49,0.669,-0.007),vec3(0.672,0.032,0.46),NO_ROTATION,WALNUT)
  for i in 0..2{mount Beam(p+vec3(1.14*f32(i)-0.088,0.331,0.225),vec3(0.033,0.327,0.044),NO_ROTATION,WALNUT)}
}
part Shed(){
  mount Store(vec3(-1.96,0.0,0.389))
  mount Store(vec3(0.91,0.0,0.389))
  place Collar with Rescue at transform(vec3(1.38,0.56,0.866),NO_ROTATION,vec3(0.94))
  mount Plate(vec3(-0.433,0.93,0.182),vec3(0.035,0.121,0.023),NO_ROTATION,IRON)
  mount Bar(vec3(-0.437,0.95,0.234),vec3(-0.291,0.95,0.234),0.016,IRON)
  for j in 0..2{
    let side=f32(j)*2.0-1.0
    mount Bar(vec3(side*0.732,2.31,0.62),vec3(side*0.732,1.84,0.057),0.024,IRON)
    mount Bar(vec3(side*2.234,2.258,0.103),vec3(side*2.234,0.0,0.103),0.059,#293a46)
    mount Beam(vec3(side*1.026,2.672,0.081),vec3(0.583,0.044,0.048),axis_angle(vec3(0.0,0.0,1.0),-side*0.56),WALNUT)
  }
  mount Beam(vec3(0.0,1.22,-2.0),vec3(2.3,1.22,1.985),NO_ROTATION,#422218)
  for i in 0..32{
    let x=-2.248+f32(i)*0.145
    let h=2.41+(2.33-abs(x))*0.65
    mount Beam(vec3(x,h*0.5,0.012),vec3(0.07,h*0.5,0.037),NO_ROTATION,RED*(0.55+0.78*n.hash(i)))
  }
  for i in 0..2{
    let s=f32(i)*2.0-1.0
    let x=2.32*s
    let q=axis_angle(vec3(0.0,0.0,1.0),-s*0.576)
    for j in 0..25{
      mount Beam(vec3(x,1.21,-0.08-0.16*f32(j)),vec3(0.04,1.2,0.077),NO_ROTATION,RED*(0.59+0.56*n.hash(j)))
    }
    mount Plate(vec3(1.33*s,3.08,-1.86),vec3(1.6,0.073,2.48),q,#33434d)
    for j in 0..21{
      mount Plate(vec3(1.34*s,3.171,0.59-0.245*f32(j)),vec3(1.61,0.026,0.014),q,IRON)
    }
    mount Beam(vec3(1.324*s,3.015,0.62),vec3(1.61,0.102,0.079),q,#694833)
    mount Beam(vec3(x,1.17,0.073),vec3(0.082,1.29,0.104),NO_ROTATION,WALNUT)
    mount Window(vec3(s*1.454,1.29,0.071),1.26,1.24)
    mount Window(vec3(0.0),1.89,1.23) at Transform{pos:vec3(x+0.06*s,1.24,-1.52),rot:yaw(s*90deg)}
    mount Bar(vec3(2.64*s,2.17,0.48),vec3(2.64*s,2.17,-4.36),0.069,IRON)
  }
  mount Beam(vec3(0.0,1.06,0.09),vec3(0.545,1.06,0.068),NO_ROTATION,#2e221d)
  mount Window(vec3(0.0,1.52,0.18),0.78,0.84)
  mount Beam(vec3(0.0,2.31,0.108),vec3(2.35,0.065,0.137),NO_ROTATION,#4e3829)
  mount Window(vec3(0.0,2.92,0.078),0.89,0.58)
  for j in 0..3{
    mount Beam(vec3(0.0,0.08-0.034*f32(j),0.27+0.166*f32(j)),vec3(0.794,0.082,0.094),NO_ROTATION,PINE)
  }
  mount Plate(vec3(0.0,2.305,0.41),vec3(0.91,0.061,0.445),axis_angle(vec3(1.0,0.0,0.0),0.16),IRON)
  mount Bar(vec3(0.0,2.81,0.71),vec3(0.0,2.23,0.71),0.012,IRON)
  place Head with Light at transform(vec3(0.0,2.12,0.688),NO_ROTATION,vec3(0.061,0.103,0.061)) tint vec4(1.0,0.51,0.16,8.3)
  mount Drum(vec3(1.42,3.62,-1.5),0.145,0.98,IRON,0.61)
  for j in 0..3{mount Drum(vec3(1.42,3.51+f32(j)*0.49,-1.5),0.166,0.046,IRON,0.95)}
  mount Drum(vec3(1.42,4.67,-1.5),0.234,0.039,IRON,0.86)
}
mesh Brazier{
  let nseg=72
  for i in 0..18{
    let u=f32(i)/17.0
    let r=0.213+0.268*sin(u*1.45)
    let y=0.14+0.257*u*u
    let start=form.ellipse(transform(UP*y,axis_angle(vec3(1.0,0.0,0.0),-90deg),vec3(1.0)),vec2(r),nseg)
    if i>0{form.bridge(start-nseg,start,nseg,true,false)}
    if i==0{form.cap(start,nseg,true)}
  }
}
mesh Rim {form.loopTube(vec3(0.0),vec3(0.477,0.0,0.0),vec3(0.0,0.0,0.477),0.018,0.0012)}
mesh Wood {form.rod(vec3(0.0,0.0,-0.32),vec3(0.0,0.0,0.32),0.062,0.047,10)}
material Coal {
  surface(f){
    let p=f.local
    let salt=n.fbm3(p*vec3(47.0,42.0,7.0)+vec3(f.world.y),4)
    let temp=smoothstep(0.51,0.745,salt)
    let burnt=mix(#744124,#191818,saturate(fx.burn.z*2.2+salt*0.46))
    let ash=mix(burnt,#908b81,saturate((fx.burn.z-0.33)*1.92)*salt)
    return Surface{normal:f.normal,albedo:ash,glow:vec3(3.2,0.326,0.013)*temp*fx.burn.y*fx.burn.y,rough:0.91,height:0.0013*salt}
  }
}
part Hearth(){
  mount Drum(UP*0.031,0.281,0.021,IRON,0.89)
  mount Drum(UP*0.095,0.172,0.064,IRON,0.78)
  place Brazier with Steel at translate(vec3(0.0)) tint vec4(#403e3e,0.83)
  place Rim with Steel at translate(UP*0.397) tint vec4(#97948c,0.52)
  place Pipe with Coal at transform(UP*0.302,NO_ROTATION,vec3(0.428,0.031,0.428))
  for j in 0..34{
    let u=f32(j)*2.39996
    let p=vec3(cos(u),0.0,sin(u))*(0.27+0.09*n.hash(j*81))
    place Head with Coal at transform(p+UP*0.343,yaw(u),vec3(0.067,0.044,0.052))
  }
  for i in 0..14{
    let a=f32(i)*2.39996
    let side=vec3(cos(a),0.0,sin(a))
    place Head with Steel at transform(side*0.465+UP*0.31,NO_ROTATION,vec3(0.016)) tint vec4(#908779,0.57)
    let p=UP*(0.35+0.091*n.hash(i+52))+side*(0.157*n.hash(i+16))
    let q=yaw(a)*axis_angle(vec3(1.0,0.0,0.0),n.hash(i+133)-0.5)
    place Wood with Coal at transform(p,q,vec3(0.91,0.89,0.61+0.32*n.hash(i)))
  }
}
mesh Link {form.loopTube(vec3(0.0),vec3(0.044,0.0,0.0),vec3(0.0,0.024,0.0),0.0083,0.0018)}
part Cable(a:vec3,b:vec3){
  for j in 0..29{
    let u=(f32(j)+0.5)/29.0
    let p=mix(a,b,u)-UP*(0.68*u*(1.0-u))
    let tangent=normalize(b-a-UP*(0.68-1.36*u))
    let q=rotation_between(vec3(1.0,0.0,0.0),tangent)*axis_angle(vec3(1.0,0.0,0.0),if j%2==0{0.23}else{1.7})
    place Link with Steel at transform(p,q,vec3(1.0)) tint vec4(#85837b,0.68)
  }
}
part Lamp(p:vec3){
  mount Drum(p+UP*0.028,0.081,0.034,IRON,0.49)
  mount Drum(p+UP*0.284,0.104,0.025,IRON,0.42)
  mount Drum(p+UP*0.336,0.061,0.034,IRON,0.63)
  place Pipe with Light at transform(p+UP*0.16,NO_ROTATION,vec3(0.062,0.106,0.062)) tint vec4(1.0,0.38,0.054,5.8)
  for j in 0..6{
    let a=f32(j)*1.0472
    let off=vec3(0.074*cos(a),0.0,0.074*sin(a))
    mount Bar(p+off,p+off+UP*0.274,0.006,IRON)
  }
}
pub part Landing(){
  for i in 0..40{
    let z=6.97-f32(i)*0.259
    let w=2.13+n.hash(i)*0.029
    mount Beam(vec3(2.864,0.39,z),vec3(w,0.069,0.126),NO_ROTATION,PINE*(0.47+n.hash(i+429)*0.53))
    for j in 0..2{
      place Head with Steel at transform(vec3(0.83,0.459,z-0.068+f32(j)*0.139),NO_ROTATION,vec3(0.013,0.003,0.013)) tint vec4(IRON,0.72)
    }
  }
  mount Beam(vec3(0.87,0.24,2.01),vec3(0.113,0.113,5.08),NO_ROTATION,#462c1c)
  mount Beam(vec3(3.16,0.309,-5.943),vec3(3.02,0.15,3.57),NO_ROTATION,PINE)
  for i in 0..5{
    mount Pile(vec3(0.68,0.0,4.56-f32(i)*1.83),if i==0||i==1{0.34}else{0.96})
    mount Pile(vec3(0.20+1.28*f32(i),0.0,-2.32),0.84)
  }
  mount Cable(vec3(0.68,0.847,0.9),vec3(0.68,0.847,-0.93))
  mount Cable(vec3(0.68,0.847,-0.93),vec3(0.68,0.847,-2.76))
  // Mooring bitt and galvanized mounting plate.
  let cleat=vec3(1.04,0.477,4.58)
  mount Plate(cleat,vec3(0.238,0.019,0.172),NO_ROTATION,#727478)
  for j in 0..2{
    let side=2.0*f32(j)-1.0
    let p=cleat+vec3(side*0.098,0.0,0.0)
    mount Drum(p+UP*0.101,0.064,0.092,#898581,0.21)
    mount Drum(p+UP*0.195,0.083,0.016,#a7a9a6,0.17)
    for k in 0..2{
      mount Drum(cleat+vec3(side*0.189,0.032,(2.0*f32(k)-1.0)*0.128),0.017,0.018,IRON,0.46)
    }
  }
  mount Lamp(vec3(0.68,0.979,0.9))
  mount Lamp(vec3(0.2,0.86,-2.32))
  mount Lamp(vec3(2.76,0.86,-2.32))
  mount Plate(vec3(0.731,0.312,2.34),vec3(0.113,0.073,0.22),NO_ROTATION,IRON)
  place kit.Block with Light at transform(vec3(0.607,0.31,2.34),NO_ROTATION,vec3(0.018,0.052,0.182)) tint vec4(0.38,0.78,1.0,1.63)
  mount Hearth() at translate(PIT)
  mount Shed() at Transform{pos:vec3(4.16,0.465,-5.15),rot:yaw(-0.52)}
}

// Hand winch. The hub, flanges, feet, fasteners and wrapped cable
// have independent surface finishes and physical thickness.
mesh Wire {
  for i in 0..20{
    let a=vec3(0.0,0.0,0.0142*f32(i)-0.136)
    form.loopTube(a,vec3(0.123,0.0,0.0),vec3(0.0,0.123,0.0),0.007,0.0016)
  }
}
mesh Flange {
  form.rod(vec3(0.0,0.0,-0.011),vec3(0.0,0.0,0.011),0.179,0.179,48)
  form.loopTube(vec3(0.0),vec3(0.177,0.0,0.0),vec3(0.0,0.177,0.0),0.012,0.0014)
  form.loopTube(vec3(0.0,0.0,0.011),vec3(0.115,0.0,0.0),vec3(0.0,0.115,0.0),0.006,0.0013)
}
pub part Winch(){
  mount Plate(UP*0.016,vec3(0.173,0.016,0.271),NO_ROTATION,#61666a)
  for i in 0..2{
    let d=2.0*f32(i)-1.0
    let z=d*0.207
    let o=vec3(0.0,0.246,d*0.16)
    place Flange with Steel at translate(o) tint vec4(#6f8087,0.70)
    mount Plate(vec3(0.0,0.137,z),vec3(0.063,0.132,0.018),NO_ROTATION,#464d50)
    for k in 0..2{
      let x=2.0*f32(k)-1.0
      mount Drum(vec3(0.129*x,0.039,z),0.021,0.021,#a3afb5,0.42)
      mount Bar(vec3(0.141*x,0.028,z),vec3(0.036*x,0.228,z),0.018,#525b63)
    }
    for j in 0..8{
      let a=f32(j)*PI/4.0
      let p=o+vec3(0.142*cos(a),0.142*sin(a),0.019*d)
      mount Bar(p,p+vec3(0.0,0.0,0.012*d),0.009,#bcc0bf)
    }
  }
  mount Bar(vec3(0.0,0.246,-0.265),vec3(0.0,0.246,0.274),0.049,#9fa7ad)
  place Wire with Steel at translate(UP*0.246) tint vec4(#ae9982,0.30)
  mount Bar(vec3(0.0,0.246,0.272),vec3(-0.179,0.29,0.272),0.019,IRON)
  mount Bar(vec3(-0.179,0.29,0.272),vec3(-0.179,0.29,0.428),0.023,#412d20)
}
