// Procedural timber joinery, rolled roof tiles and carved screens.
use s from "../shared/shapes.wl"
use noise from "std/noise"

pub fn beam(a: vec3, b: vec3, w: f32, d: f32) {
  s.box((a + b) * 0.5, vec3(w, distance(a,b) * 0.502, d), rotation_between(vec3(0.0,1.0,0.0), normalize(b-a)))
}
pub fn roof(u: f32, t: f32, side: f32) -> vec3 {
  let wing = pow(abs(u), 4.0)
  return vec3((2.7 + 2.3 * t) * u,
    1.82 * pow(1.0 - t, 2.3) - 0.37 * t + wing * (0.13 + t*t*0.63), side * t * 3.1)
}
// Tangent of the rolled tile rows is shared by the two halves.
pub fn rolls() {
  crease(63deg)
  for side in 0..2 {
    let k=f32(side*2-1)
    for i in 0..65 {
      let u=f32(i)/32.0-1.0
      var prev=0
      for j in 0..15 {
        let t=f32(j)/14.0
        let p=roof(u,t,k)
        let r=0.021+0.013*t
        var start=0
        for m in 0..5 {
          let theta=f32(m)*0.25*PI
          let id=vert(p+vec3(cos(theta)*r*k,sin(theta)*r+0.004,0.0))
          if m==0 {start=id}
        }
        if j>0 { for m in 0..4 {quad(prev+m,prev+m+1,start+m+1,start+m)} }
        prev=start
      }
    }
  }
}
pub fn crown() {
  let axis = vec3(0.0,0.08,0.0)
  for j in 0..24 {
    let u = f32(j) / 12.0 - 1.0
    beam(roof(u,0.0,1.0)+axis,roof(u+1.0/12.0,0.0,1.0)+axis,0.09,0.09)
  }
  for i in 0..4 {
    let x = f32((i%2)*2-1)
    let z = f32((i/2)*2-1)
    for j in 0..16 {
      let t = f32(j) / 16.0
      beam(roof(x,t,z)+axis,roof(x,t+0.0625,z)+axis,0.085,0.08)
    }
    let p = roof(x,1.0,z)
    for j in 0..9 {
      let a=f32(j)/9.0
      let b=f32(j+1)/9.0
      let v=0.082-0.067*a
      beam(p+vec3(x*a*0.32,a*a*0.46,z*a*0.32),p+vec3(x*b*0.32,b*b*0.46,z*b*0.32),v,v)
    }
    let q = roof(x,0.0,z)
    beam(q,q+vec3(x*0.24,0.42,0.0),0.084,0.07)
  }
}
// A repeated four-corner lattice divided into tall vertical lights.
pub fn lattice() {
  for i in 0..5 {
    let x = (f32(i)-2.0)*0.72
    s.box(vec3(x,1.24,0.0),vec3(0.038,1.28,0.08),NO_ROTATION)
  }
  for i in 0..4 {
    let x = (f32(i)-1.5)*0.72
    for j in 0..3 {
      let y = 0.42+f32(j)*0.82
      for d in 0..2 {
        let a = f32(d*2-1)
        s.box(vec3(x+a*0.239,y,0.0),vec3(0.013,0.4,0.04),NO_ROTATION)
        s.box(vec3(x,y+a*0.27,0.0),vec3(0.35,0.014,0.05),NO_ROTATION)
        beam(vec3(x+a*0.2,y,0.0),vec3(x,y+0.23,0.0),0.013,0.04)
        beam(vec3(x+a*0.2,y,0.0),vec3(x,y-0.23,0.0),0.013,0.04)
      }
    }
  }
  for i in 0..4 { s.box(vec3(0.0,f32(i)*0.82,0.0),vec3(1.44,0.03,0.07),NO_ROTATION) }
}

pub fn ridge(seed: i32) {
  var prev = 0
  for i in 0..541 {
    let x=f32(i)/3.0-90.0
    let y=11.0*noise.fbm2(vec2(x*0.075,f32(seed)*6.0),5)
    let k=vert(vec3(x,-12.0,0.0))
    vert(vec3(x,y,-0.4))
    if i>0 { quad(prev,k,k+1,prev+1) }
    prev=k
  }
}

pub fn path(t:f32)->vec3 {
  return vec3(6.68-0.88*sin(PI*t),0.48+0.57*sin(PI*t),-4.35+9.4*t)
}
pub fn hook() {
  s.cylinder(vec3(0.0,3.51,0.0),0.198,0.25,0.09,24)
  s.cylinder(vec3(0.0,3.6,0.0),0.279,0.065,0.21,24)
  s.ball(vec3(0.0,3.89,0.0),0.086,12,0.0,0.0)
  for i in 0..12 {
    let a=f32(i)/12.0
    let b=f32(i+1)/12.0
    beam(vec3(-0.86*a,2.42+0.64*sin(a*2.14),0.0),vec3(-0.86*b,2.42+0.64*sin(b*2.14),0.0),0.043,0.051)
  }
  s.cylinder(vec3(-0.57,2.43,0.0),0.009,0.009,0.57,8)
}
// Carved round opening framed by ten scallops.
pub fn flower() {
  for k in 0..2 {
    for j in 0..96 {
      let t=f32(j)/96.0*TAU
      let b=f32(j+1)/96.0*TAU
      let r=if k==0 { 0.862+0.024*cos(10.0*t) } else { 0.94 }
      let q=if k==0 { 0.862+0.024*cos(10.0*b) } else { 0.94 }
      beam(vec3(r*sin(t),r*cos(t),0.0),vec3(q*sin(b),q*cos(b),0.0),0.019,0.03)
    }
  }
  for i in 0..16 {
    let t=f32(i)*TAU/16.0
    let d=vec3(cos(t),sin(t),0.0)
    beam(d*1.03,d*min((1.42-0.32*sign(d.x))/max(0.0001,abs(d.x)),1.25/max(0.0001,abs(d.y))),0.027,0.045)
  }
}
