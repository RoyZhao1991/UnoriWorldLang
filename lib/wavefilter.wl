// Non-periodic moving wave packets. The gradient of a random complex
// envelope modulates a propagating carrier rather than tiling a normal map.
use noise from "std/noise"
fn rot(v:vec2,d:vec2)->vec2{return vec2(dot(v,d),d.x*v.y-d.y*v.x)}
fn unrot(v:vec2,d:vec2)->vec2{return vec2(d.x*v.x-d.y*v.y,d.y*v.x+d.x*v.y)}
fn envelope(p:vec2)->vec3{
  let i=floor(p)
  let f=p-i
  let u=f*f*(vec2(3.0)-2.0*f)
  let g=6.0*f*(vec2(1.0)-f)
  let x=i32(i.x)
  let y=i32(i.y)
  let a=noise.hash2(x,y)
  let b=noise.hash2(x+1,y)
  let c=noise.hash2(x,y+1)
  let d=noise.hash2(x+1,y+1)
  let v=mix(a,b,u.x)
  let w=mix(c,d,u.x)
  return vec3(mix(v,w,u.y)-0.5,mix(b-a,d-c,u.y)*g.x,(w-v)*g.y)
}
fn packet(p:vec2,t:f32,axis:vec2,k:f32,seed:vec2)->vec3{
  let cap=0.000073*k*k
  let angle=sqrt((9.81+cap)*k)*t
  let q=rot(p,axis)*k
  let w=q.x-angle
  let a=vec2(q.x-angle*(0.5+cap/(9.81+cap)),q.y)
  let spread=vec2(0.265,0.226)
  let e=envelope(a*spread+seed)
  let f=envelope(a*spread+seed+vec2(59.7,-73.3))
  let signal=e*sin(w)+f*cos(w)
  let slope=signal.yz*spread+vec2(e.x*cos(w)-f.x*sin(w),0.0)
  let crest=1.0+0.74*signal.x
  return vec3(unrot(slope,axis)*crest,signal.x)
}
// The projected width of a pixel changes with viewing angle. Filter the
// short axes too, allowing the wave packets to turn inside their envelope.
fn aperture(dx:vec2,dy:vec2,dir:vec2,k:f32)->f32 {
  let a=rot(dx,dir)
  let b=rot(dy,dir)
  let size=dot(a*a+b*b,vec2(1.0,0.28))*k*k
  return exp(-0.078*size)*(1.0-smoothstep(3.0,13.0,size))
}
fn small(p:vec2,t:f32,weight:vec3,tiling:f32)->vec2{
  var s=vec2(0.0)
  if weight.x>0.0001{s+=packet(p,t,vec2(0.643,-0.766),29.5*tiling,vec2(17.6,31.82)).xy*weight.x}
  if weight.y>0.0001{s+=packet(p,t,vec2(-0.258,0.966),54.0*tiling,vec2(58.9,5.1)).xy*weight.y}
  if weight.z>0.0001{s+=packet(p,t,vec2(0.953,0.303),102.6*tiling,vec2(1.65,-30.45)).xy*weight.z}
  return s
}
pub struct Pattern{gradient:vec2,lens:vec2,power:f32,variance:f32}
pub fn resolve(p:vec2,t:f32,dx:vec2,dy:vec2,carrier:vec2,bite:f32,ripple:f32,tiling:f32,multi:bool)->Pattern{
  let u=vec2(0.933,-0.36)
  let v=vec2(0.462,0.887)
  let r=vec2(0.968,0.251)
  let bulk=vec3(aperture(dx,dy,u,5.32),aperture(dx,dy,v,8.91),aperture(dx,dy,r,15.23))
  let q=p+carrier*0.11
  let a=packet(q,t,u,5.32,vec2(3.74,97.2))*bulk.x
  let b=packet(q+0.073*a.xy,t,v,8.91,vec2(-34.1,5.5))*bulk.y
  let c=packet(p+0.046*(a.xy+b.xy),t,r,15.23,vec2(18.4,3.47))*bulk.z
  let swell=(a.xy*0.254+b.xy*0.203+c.xy*0.16)*bite
  let peak=dot(vec3(a.z,b.z,c.z),vec3(1.49,1.13,0.72))
  let gain=1.0+clamp(peak*0.19,-0.33,0.33)
  let wind=vec3(0.198,0.137,0.091)*ripple*gain
  let w=wind*vec3(aperture(dx,dy,vec2(0.643,-0.766),29.5*tiling),aperture(dx,dy,vec2(-0.258,0.966),54.0*tiling),aperture(dx,dy,vec2(0.953,0.303),102.6*tiling))
  let st=p+0.042*swell+0.015*c.xy
  var micro=vec2(0.0)
  var moment=0.0
  if multi{
    // Rotated four-sample box with centroids at the same point. Integrate
    // slopes before normalization. Keep second moments for glint broadening.
    let h=dx*0.375+dy*0.125
    let j=dy*0.375-dx*0.125
    let s0=small(st+h,t,w,tiling)
    let s1=small(st-h,t,w,tiling)
    let s2=small(st+j,t,w,tiling)
    let s3=small(st-j,t,w,tiling)
    micro=(s0+s1+s2+s3)*0.25
    moment=max(0.0,0.25*(dot(s0,s0)+dot(s1,s1)+dot(s2,s2)+dot(s3,s3))-dot(micro,micro))
  }else{
    micro=small(st,t,w,tiling)
  }
  let lost=dot(wind-w,wind+w)*0.025+dot(vec3(1.0)-bulk*bulk,vec3(0.0015,0.00085,0.00062))*bite*bite
  return Pattern{gradient:swell+micro,lens:swell*0.72,power:lost,variance:moment}
}
