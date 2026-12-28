use law from "./law.wl"

fn beamAt(t:f32)->vec2{
  let angle=0.033*sin(0.52*t)
  return -0.6*vec2(cos(angle),sin(angle))
}
@equation pub fn project(q:vec2,t:f32)->vec2{
  let light=beamAt(t)
  return law.refract(q,vec2(0.0),light,t)+5.0*light+vec2(3.6,0.6)
}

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
