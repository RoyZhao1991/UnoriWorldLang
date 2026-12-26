// Procedural timber joinery, rolled roof tiles and carved screens.
use s from "../../../examples/shared/shapes.wl"
use noise from "std/noise"

pub fn beam(a: vec3, b: vec3, w: f32, d: f32) {
  s.box((a + b) * 0.5, vec3(w, distance(a,b) * 0.502, d), rotation_between(vec3(0.0,1.0,0.0), normalize(b-a)))
}
fn roof(u: f32, t: f32, side: f32) -> vec3 {
  let wing = pow(abs(u), 4.0)
  return vec3((2.7 + 2.3 * t) * u,
    1.74 * pow(1.0 - t, 2.15) - 0.18 * t + wing * (0.19 + t*t*0.59), side * t * 3.1)
}
// Each run of tiles follows a curved eave. Both faces meet at the ridge.
pub fn roof_tiles() {
  crease(33deg)
  for side in 0..2 {
    let k = f32(side * 2 - 1)
    for i in 0..60 {
      let u = f32(i) / 30.0 - 1.0
      for j in 0..10 {
        let t = f32(j) / 10.0
        let a = roof(u,t,k)
        let b = roof(u,t+0.1,k)
        let c = roof(u+1.0/30.0,t+0.1,k)
        let d = roof(u+1.0/30.0,t,k)
        let start = vert(a)
        vert(b); vert(c); vert(d)
        if side == 1 { quad(start,start+1,start+2,start+3) }
        else { quad(start+3,start+2,start+1,start) }
        beam(a,b,0.024,0.026)
        if j == 9 { beam(b,c,0.065,0.065) }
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
    beam(p,p+vec3(x*0.32,0.4,z*0.36),0.064,0.06)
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

pub fn bough() {
  beam(vec3(0.0),vec3(0.48,1.5,0.0),0.31,0.25)
  beam(vec3(0.48,1.5,0.0),vec3(-0.21,3.3,0.07),0.23,0.19)
  beam(vec3(-0.21,3.3,0.07),vec3(1.35,4.95,0.26),0.17,0.14)
  beam(vec3(1.35,4.95,0.26),vec3(3.55,5.28,-0.32),0.095,0.08)
  for i in 0..24 {
    let u = noise.hash(i+36)
    let p = vec3(1.35+u*2.2,4.95+u*0.33,0.26-u*0.58)
    let q = p+vec3(noise.hash(i+55)*1.55-0.65,noise.hash(i+76)*1.64-0.68,noise.hash(i)*2.0-1.0)
    beam(p,q,0.035,0.033)
  }
}
// Solid double-sided blades. No alpha sorting or image assets.
pub fn spray(seed: i32) {
  for i in 0..145 {
    let k = seed * 370 + i
    let a = noise.hash(k)*TAU
    let rad = sqrt(noise.hash(k+178))
    let p = vec3(cos(a)*rad,noise.hash(k+51)*0.52-rad*0.3,sin(a)*rad)
    let d = vec3(cos(a)*0.12,-noise.hash(k+650)*0.2,sin(a)*0.12)
    let n = vec3(-sin(a)*0.068,noise.hash(k+2)*0.09,cos(a)*0.068)
    let b = vert(p-d)
    vert(p+n); vert(p+d); vert(p-n)
    quad(b,b+1,b+2,b+3); quad(b+3,b+2,b+1,b)
  }
}
pub fn ridge(seed: i32) {
  var prev = 0
  for i in 0..181 {
    let x=f32(i)-90.0
    let y=16.0*noise.fbm2(vec2(x*0.075,f32(seed)*6.0),5)
    let k=vert(vec3(x,-12.0,0.0))
    vert(vec3(x,y,-0.4))
    if i>0 { quad(prev,k,k+1,prev+1) }
    prev=k
  }
}
