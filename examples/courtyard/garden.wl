// Tapered sweeps on cubic splines. A transported radial frame keeps the
// longitudinal grooves in the bark together through the elbows of the trunk.
use s from "../shared/shapes.wl"
use n from "std/noise"

pub fn at_(a:vec3,b:vec3,c:vec3,d:vec3,t:f32)->vec3 {
  let k=1.0-t
  return a*(k*k*k)+b*(3.0*t*k*k)+c*(3.0*t*t*k)+d*(t*t*t)
}
pub fn stem(a:vec3,b:vec3,c:vec3,d:vec3,r:f32,end:f32,steps:i32,sides:i32) {
  var old=0
  var radial=vec3(0.0,0.0,1.0)
  for i in 0..steps+1 {
    let t=f32(i)/f32(steps)
    let p=at_(a,b,c,d,t)
    let tangent=normalize(at_(a,b,c,d,t+0.001)-at_(a,b,c,d,t-0.001))
    let across=normalize(cross(radial,tangent))
    radial=normalize(cross(tangent,across))
    var first=0
    for j in 0..sides {
      let theta=f32(j)*TAU/f32(sides)+0.26*sin(t*7.0)
      let ridge=1.0+sin(theta*7.0)*0.068+cos(theta*3.0+t*7.0)*0.052
      let size=mix(r,end,sqrt(t)*0.29+t*0.71)*ridge
      let v=vert(p+size*(cos(theta)*across+sin(theta)*radial))
      if j==0 { first=v }
    }
    if i>0 { s.bridge(old,first,sides) }
    old=first
  }
}
// The same tips locate shoots, stalks and clusters of leaves.
pub fn shoot(i:i32)->vec3 {
  let seed=f32(i)
  let u=n.hash(i+151)
  let v=n.hash(i+281)
  if i<22 { return vec3(0.15+4.97*u,4.7+1.35*v,-1.6+n.hash(i)*3.15) }
  if i<39 { return vec3(-0.23+3.67*u,3.87+0.77*v,-2.95+n.hash(i)*1.5) }
  return vec3(-2.53+1.97*u,3.72+1.3*v,0.3+sin(seed*1.9))
}
pub fn tree() {
  crease(80deg)
  let h=vec3(0.19,2.64,0.11)
  let k=vec3(1.65,4.38,-0.23)
  let l=vec3(0.25,3.6,-1.62)
  let r=vec3(-1.29,3.8,0.3)
  stem(k,vec3(2.61,4.24,-0.26),vec3(3.61,5.05,0.18),vec3(4.66,5.16,0.23),0.152,0.021,24,14)
  stem(h,vec3(-0.11,3.61,-0.43),vec3(-0.3,3.74,-1.42),l,0.235,0.097,18,15)
  stem(vec3(0.035,2.23,-0.03),vec3(-0.01,2.82,0.74),vec3(-1.12,2.91,0.07),r,0.22,0.098,17,13)
  for i in 0..11 {
    let v=vec3(cos(f32(i)*2.4),0.0,sin(f32(i)*2.4))
    stem(vec3(0.39,0.94,0.0),vec3(0.2,0.08,0.0)+v*0.47,v*0.81+vec3(0.0,0.42,0.0),v*1.63-vec3(0.0,0.16,0.0),0.18,0.026,11,8)
  }
  for i in 0..54 {
    let tip=shoot(i)
    let node=at_(k,vec3(2.61,4.24,-0.26),vec3(3.61,5.05,0.18),vec3(4.66,5.16,0.23),clamp((tip.x-1.65)*0.26,0.0,0.88))
    let p=if i<22 { node } else { if i<39 { l } else { r } }
    let elbow=mix(p,tip,0.62)+vec3(n.hash(i+1)*0.45-0.2,-0.34,n.hash(i+56)*0.4)
    stem(p,mix(p,elbow,0.45)+vec3(0.0,0.22,0.0),elbow,tip,0.043,0.004,8,5)
    for j in 0..3 {
      let to=tip+vec3(n.hash(i+j)-0.5,n.hash(i+99+j)*0.26,n.hash(i+22+j)-0.5)
      stem(mix(elbow,tip,0.71),tip,mix(to,tip,0.64),to,0.013,0.002,4,4)
    }
  }
}
pub fn spray(seed:i32) {
  for i in 0..54 {
    let g=seed*257+i
    let a=n.hash(g+2)*TAU
    let b=n.hash(g+21)*TAU
    let rad=sqrt(n.hash(g+190))
    let p=vec3(cos(a)*rad*0.96,n.hash(g+30)*0.63-rad*0.48,sin(a)*rad*0.81)
    let q=yaw(b)*axis_angle(vec3(1.0,0.0,0.0),0.17+n.hash(g+60)*1.46)
    let w=0.042+0.075*n.hash(g+910)
    let ctr=vert(p)
    // Five tapered lobes with a raised midrib.
    for j in 0..5 {
      let angle=f32(j-2)*0.65
      let high=w*(1.57-0.35*abs(f32(j-2)))
      let m=vert(p+q*vec3(sin(angle-0.36)*w*0.48,0.0,cos(angle-0.36)*w*0.48))
      vert(p+q*vec3(sin(angle)*high,-w*0.37,cos(angle)*high))
      vert(p+q*vec3(sin(angle+0.36)*w*0.48,0.0,cos(angle+0.36)*w*0.48))
      tri(ctr,m,m+1);tri(ctr,m+1,m+2);tri(ctr,m+1,m);tri(ctr,m+2,m+1)
    }
  }
}

// Sickle blades in small tufts on the shore.
pub fn sedge() {
  for i in 0..92 {
    let a=TAU*n.hash(i+1)
    let d=vec3(cos(a),0.0,sin(a))
    let w=vec3(-d.z,0.0,d.x)*0.013
    let p=d*(n.hash(i+21)*0.28)
    let h=0.25+0.62*n.hash(i+11)
    let q=p+vec3(0.0,h*0.72,0.0)+d*h*0.19
    let k=vert(p-w)
    vert(p+w); vert(q+w); vert(q-w); vert(p+d*h*0.66+vec3(0.0,h,0.0))
    quad(k,k+1,k+2,k+3); tri(k+3,k+2,k+4)
    quad(k+3,k+2,k+1,k); tri(k+4,k+2,k+3)
  }
}
pub fn autumn() {
  for i in 0..43 {
    let t=n.hash(i)*TAU
    let p=vec3(-4.7+n.hash(i+713)*5.23,0.009,1.85+n.hash(i+418)*4.75)
    let a=vert(p)
    for j in 0..10 {
      let b=t+f32(j)*TAU*0.1
      let r=if j%2==0 { 0.074 } else { 0.028 }
      vert(p+vec3(r*cos(b),0.008*cos(2.0*b),r*sin(b)))
    }
    for j in 0..10 { tri(a,a+(1+j)%10+1,a+j+1) }
  }
}
