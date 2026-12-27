// Linear spring and viscous damper, no external drive. SI units.
// For a state (x,v), propagate exp(A*t) analytically rather than accumulating
// frame steps. Valid for m,k > 0, damping ratio >= 0 and t >= 0.
pub fn natural(m:f32,k:f32)->f32 {return sqrt(k/m)}
pub fn viscous(m:f32,k:f32,zeta:f32)->f32 {return 2.0*zeta*sqrt(m*k)}
pub fn energy(s:vec2,m:f32,k:f32)->f32 {return 0.5*(k*s.x*s.x+m*s.y*s.y)}
pub fn evolve(s:vec2,w:f32,zeta:f32,t:f32)->vec2 {
  if t<=0.0 {return s}
  let a=zeta*w
  let q=(1.0-zeta)*(1.0+zeta)
  let h=q*(w*t)*(w*t)
  var c=0.0
  var b=0.0
  if abs(h)<0.01 {
    // The degree-six expansions also give the repeated root at zeta=1.
    let weight=exp(-a*t)
    c=weight*(1.0-h*(0.5-h*(1.0/24.0-h/720.0)))
    b=weight*t*(1.0-h*(1.0/6.0-h*(1.0/120.0-h/5040.0)))
  } else {
    if q>0.0 {
      let wd=w*sqrt(q)
      let weight=exp(-a*t)
      c=weight*cos(wd*t)
      b=weight*sin(wd*t)/wd
    } else {
      // Evaluate the two real modes separately. Forming cosh and multiplying
      // by an exponential afterwards can overflow for large damping.
      let d=sqrt(-q)
      let r=zeta+d
      let slow=exp(-w*t/r)
      let fast=exp(-w*t*r)
      c=(slow+fast)*0.5
      b=(slow-fast)/(2.0*w*d)
    }
  }
  return vec2(c*s.x+b*(s.y+a*s.x),c*s.y-b*(w*w*s.x+a*s.y))
}
// One change in damping. Position and velocity are continuous at the switch.
// switchAt=0 is a new prediction from the initial condition.
pub fn switched(s:vec2,w:f32,before:f32,after:f32,switchAt:f32,t:f32)->vec2 {
  if switchAt<=0.0 {return evolve(s,w,after,t)}
  if t<=switchAt {return evolve(s,w,before,t)}
  return evolve(evolve(s,w,before,switchAt),w,after,t-switchAt)
}
