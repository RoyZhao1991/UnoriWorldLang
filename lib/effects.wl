// Bounded, seekable particle effects. Angles in radians, lengths in world units.
use n from "std/noise"
use m from "std/morph"
use motion from "std/motion"
use s from "std/stock"
pub const RAIN:i32=0
pub const SNOW:i32=1
pub const DUST:i32=2
pub const SHARD:i32=3

// 0 point, 1 segment, 2 triangle, 3 sphere volume, 4 sphere surface.
// For a mesh, select a triangle by area before calling kind 2.
pub fn source(kind:i32,a:vec3,b:vec3,c:vec3,seed:i32)->vec3 {
  let u=n.hash(seed+192)
  let v=n.hash(seed+517)
  if kind==1{return mix(a,b,u)}
  if kind==2{return mix(a,mix(b,c,v),sqrt(u))}
  if kind==3 || kind==4{
    let r=if kind==4{1.0}else{pow(u,1.0/3.0)}
    return a+m.direction(seed)*(distance(a,b)*r)
  }
  return a
}
pub fn count(request:i32)->i32{return clamp(request,0,512)}
pub fn fade(age:f32)->f32{return saturate(min(age,1.0-age)*9.0)}
pub part Dot(p:vec3,size:f32,color:vec3,alpha:f32){
  if alpha>0.001 && size>0.0{
    place s.Panel with m.Spark at Transform{pos:p,scale:vec3(size)} tint vec4(color,alpha)
  }
}
// Constant-size streams wrap only after fading, without accumulating objects.
pub part Weather(kind:i32,total:i32,time:f32,wind:vec3){
  for i in 0..count(total){
    let seed=19*i+1
    let speed=if kind==RAIN{1.24}else{if kind==SNOW{0.19}else{0.39}}
    let t=fract(time*speed*(0.73+0.47*n.hash(seed+1))+n.hash(seed+2))
    let origin=vec3((n.hash(seed+3)-0.5)*9.7,2.65,(n.hash(seed+4)-0.5)*2.1)
    let gust=sin(1.9*time+13.0*origin.z)*0.31
    let size=0.038+0.081*n.hash(seed+5)
    let alpha=fade(t)
    let p=origin+vec3(0.0,-5.3*t,0.0)+wind*(t*1.6)
    if kind==RAIN{
      mount m.Streak(p,p+vec3(-wind.x*0.039,0.17+size,0.0),0.004,vec3(0.44,0.82,1.35)*alpha)
    }else{
      if kind==SNOW{mount Dot(p+vec3(gust,0.0,0.0),size,vec3(2.2),alpha)}
      if kind==DUST{
        let q=vec3((t-0.5)*9.4,origin.x*0.34+gust,origin.z)
        mount Dot(q,size*2.0,#ffc683*(1.4+0.55*gust),alpha*0.68)
      }
      if kind==SHARD{
        let q=vec3((t-0.5)*8.7,origin.x*0.41+1.8*t*(1.0-t),origin.z)
        let spin=axis_angle(vec3(0.7,0.4,0.6),time*4.7+f32(i))
        place s.Block with s.Brushed at transform(q,spin,vec3(0.68,0.32,0.13)*(size*alpha+0.0001)) tint vec4(#ffb361,1.0)
      }
    }
  }
}
pub part Burst(total:i32,time:f32,origin:vec3,speed:f32){
  let age=fract(time*0.48)
  for i in 0..count(total){
    let v=m.direction(i+5)*(speed*(0.38+0.62*n.hash(i)))
    let p=motion.Point{pos:origin,velocity:v}
    let a=m.flight(p,vec3(0.0,-1.3,0.0),0.57,age)
    let b=m.flight(p,vec3(0.0,-1.3,0.0),0.57,max(age-0.065,0.0))
    let color=mix(#ff6336,#ffebaf,n.hash(i*47+3))*3.6
    mount m.Streak(b.pos,a.pos,0.007,color*fade(age))
    mount Dot(a.pos,0.11,color,fade(age))
  }
}
pub part Fire(total:i32,time:f32,origin:vec3){
  for i in 0..count(total) {
    let u=n.hash(i+15)
    let age=fract(time*(0.35+0.32*u)+n.hash(i*23))
    let jitter=vec3(sin(6.9*age+u*19.0),0.0,cos(7.26*age+u*11.7))
    let p=origin+vec3(0.0,3.9*age,0.0)+jitter*(0.51-0.32*sin(age*PI))+vec3(age*age*0.91,0.0,0.0)
    let hot=mix(#ff4815,#ffcc62,u)*3.2
    let smoke=smoothstep(0.38,0.68,age)
    let tint=mix(hot,vec3(0.36,0.41,0.49),smoke)
    mount Dot(p,0.24+0.54*u+0.37*age,tint,fade(age)*(0.77-0.65*smoke))
  }
}
// Sample the same analytic path at earlier times so trail positions are
// stable across frame rates. Every group is capped at 32 trail segments.
fn tail(a:vec3,b:vec3,bend:vec3,t:f32)->vec3{return m.arc(a,b,bend,clamp(t,0.0,1.0))}
pub part Pulse(a:vec3,b:vec3,bend:vec3,phase:f32,energy:vec3){
  let u=fract(phase)
  for j in 0..32{
    let k=f32(j)/32.0
    let time=u-0.25*k
    let p=tail(a,b,bend,time)
    let q=tail(a,b,bend,time-0.25/32.0)
    mount m.Streak(p,q,0.017*(1.0-k),energy*((1.0-k)*fade(u)))
  }
  mount Dot(tail(a,b,bend,u),0.32,energy,fade(u))
}
pub part Network(total:i32,time:f32){
  let hub=vec3(0.0)
  for i in 0..9{
    let angle=TAU*f32(i)/9.0+0.16
    let p=vec3(cos(angle)*3.4,sin(angle)*1.62,sin(angle*3.0)*0.75)
    let tint=mix(#53e5ff,#ffb563,n.hash(i*7+3))
    mount m.Streak(hub,p,0.006,tint*0.41)
    mount Dot(p,0.32,tint*2.2,1.0)
    for k in 0..min(12,count(total)/9){
      let u=time*0.38+f32(k)/12.0+0.22*f32(i)
      mount m.Signal(hub,p,vec3(0.0),u,0.094,tint*2.3,NO_ROTATION)
    }
  }
  mount Dot(hub,0.8,#abfff3*2.7,1.0)
}
// Break a ring into free strands and re-form it. The same index is used
// for the source and reconstructed target, including a budget change.
pub part Reform(total:i32,time:f32){
  let dissolve=0.5-0.5*cos(time*TAU)
  for i in 0..count(total){
    let angle=f32(i)*TAU/f32(max(1,count(total)))
    let r=1.35+0.21*cos(7.0*angle)
    let p=vec3(r*cos(angle),r*sin(angle),0.22*cos(3.0*angle))
    let dir=m.direction(i+1109)
    let fraction=smoothstep(0.0,1.0,dissolve)
    let q=m.arc(p,p+dir*2.29,cross(dir,p)*0.57,fraction)
    let color=mix(#67faff,#ffbc76,n.hash(i))
    mount Dot(q,0.12,color*2.5,1.0-0.68*fraction)
  }
}
