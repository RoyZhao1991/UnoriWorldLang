// Surface design in local coordinates. The compiler owns both Snell steps.
pub fn slopeAt(q:vec2,phase:f32)->vec2{
  let x=q.x
  let y=q.y
  let t=1.4*phase
  let u=2.1*x+6.2*y+0.41*t
  let v=5.7*y-3.4*x-0.64*t
  let w=7.8*x-1.5*y-0.25*t
  let z=7.9*x+3.25*y+0.37*t
  let a=16.0*x+2.0*y+0.81*t+1.25*sin(u)+0.72*sin(v)
  let b=23.0*y-2.8*x-0.79*t+1.2*cos(w)+0.59*sin(z)
  return vec2(0.01184*sin(a),0.01312*sin(b))
}
fn beamAt(t:f32)->vec2{
  let angle=0.033*sin(0.52*t)
  return -0.6*vec2(cos(angle),sin(angle))
}
pub optics project exit_field {
  front:6.0, back:8.0, receiver:12.0, ior:1.5,
  center:vec2(3.6,0.6), half:vec2(2.3,0.29),
  slope:slopeAt, beam:beamAt, axial:0.8
}

// Preserve the existing receiver material and power convention verbatim.
fn transmission(n:f32,a:f32,b:f32)->f32{
  let s=(a-n*b)/(a+n*b)
  let p=(n*a-b)/(n*a+b)
  return 1.0-0.5*(s*s+p*p)
}
pub fn power(q:vec2,r:vec4,t:f32)->vec3{
  let inside=vec3(beamAt(t)/1.5,sqrt(0.84))
  let outgoing=normalize(vec3(q-r.xy-vec2(3.6,0.6),4.0))
  let n=normalize(1.5*inside-outgoing)
  let pass=transmission(1.5,0.8,inside.z)*transmission(1.0/1.5,dot(n,inside),dot(n,outgoing))
  let eye=normalize(vec3(q,13.996))
  let e=0.8*(1.0+dot(eye,outgoing))-0.5
  let diffuse=(1.0+e*pow(1.0-eye.z,5.0))*(1.0+e*pow(1.0-outgoing.z,5.0))
  let energy=0.82*1.65*0.8*diffuse*pass/abs(r.z)
  return energy*exp(-vec3(0.62,0.23,0.035)*(2.0/inside.z))
}
