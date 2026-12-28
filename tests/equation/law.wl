@equation pub fn refract(q:vec2,base:vec2,light:vec2,phase:f32)->vec2{
  let x=q.x+base.x
  let y=q.y+base.y
  let t=1.4*phase
  let u=2.1*x+6.2*y+0.41*t
  let v=5.7*y-3.4*x-0.64*t
  let w=7.8*x-1.5*y-0.25*t
  let z=7.9*x+3.25*y+0.37*t
  let a=16.0*x+2.0*y+0.81*t+1.25*sin(u)+0.72*sin(v)
  let b=23.0*y-2.8*x-0.79*t+1.2*cos(w)+0.59*sin(z)
  let sx=0.01184*sin(a)
  let sy=0.01312*sin(b)

  // In glass the optical momentum is (light.x,light.y,inside).
  // Across the second interface it changes by beta*(sx,sy,1).
  let transverse=light.x*light.x+light.y*light.y
  let inside=sqrt(2.25-transverse)
  let flat=sqrt(1.0-transverse)
  let tilt=light.x*sx+light.y*sy
  let slope2=sx*sx+sy*sy
  let d=inside+tilt
  let n=1.0+slope2
  let beta= -1.25/(d+sqrt(d*d-1.25*n))
  let beta0= -1.25/(inside+flat)
  // Difference the two quadratic equations before rounding. This gives
  // beta-beta0 without subtracting nearly equal world-space positions.
  let delta= -beta0*(beta0*slope2+2.0*tilt)/(2.0*d+n*(beta+beta0))
  let reach=4.0/(flat+delta)
  let rx=q.x+reach*(beta*sx-light.x/flat*delta)
  let ry=q.y+reach*(beta*sy-light.y/flat*delta)
  return vec2(rx,ry)
}
