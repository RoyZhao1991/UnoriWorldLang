// Section lofts share a continuous body-space phase across fins and tail.
use form from "std/form"
use noise from "std/noise"
fn ring(c:vec3,h:f32,w:f32,n:i32)->i32{
  return form.ellipse(transform(c,yaw(90deg),vec3(1.0)),vec2(w,h),n)
}
pub mesh Salmon {
  for i in 0..37{
    let t=f32(i)/36.0
    let a=0.005+0.069*pow(saturate(sin(PI*t)),0.69)*(0.51+0.69*t)
    let k=ring(vec3(0.46*t-0.226,0.014*sin(PI*t),0.0),a,0.68*a,20)
    if i>0{form.bridge(k-20,k,20,true,false)}
    if i==0{form.cap(k,20,true)}
    if i==36{form.cap(k,20,false)}
  }
  displaced(0.092,0.06)
}
pub mesh Fins {
  for j in 0..2{
    let s=2.0*f32(j)-1.0
    for i in 0..13{
      let t=f32(i)/12.0
      let y=s*(0.005+t*0.083)
      let x= -0.229-t*t*0.092
      let k=form.ellipse(transform(vec3(x,y,0.0),axis_angle(vec3(1.0,0.0,0.0),-90deg),vec3(1.0)),vec2(0.039*(1.0-t*t)+0.001,0.002+0.009*(1.0-t)),10)
      if i>0{form.bridge(k-10,k,10,true,j==0)}
    }
    form.rod(vec3(0.10,0.0,s*0.034),vec3(0.025,-0.043,s*0.084),0.012,0.002,6)
  }
  let a=vert(vec3(-0.08,0.055,0.0))
  vert(vec3(0.049,0.071,0.0));vert(vec3(0.001,0.117,0.0));vert(vec3(-0.051,0.091,0.0))
  quad(a,a+1,a+2,a+3)
  displaced(0.092,0.06)
}
pub fn flex(x:f32,phase:f32)->f32{
  let t=saturate((0.15-x)*2.13)
  return t*t*sin(phase-t*2.06)*0.081
}
fn swim(v:Vertex)->vec3{
  return vec3(-v.tint.y,0.0,v.tint.x)*flex(v.local.x,v.tint.w)
}
pub material Flank {
  displace(v){return swim(v)}
  surface(f){
    let p=f.local
    let scale=noise.value2(p.xy*vec2(141.0,233.0))
    let stripe=smoothstep(0.0,0.061,p.y+0.008*sin(14.0*p.x))
    let back=mix(#a3c3be,#4e736b,stripe)
    let belly=mix(#f7e5c5,back,smoothstep(-0.025,0.016,p.y))
    let mid=(1.0-smoothstep(0.0,0.024,abs(p.y-0.01)))
    let hue=mix(belly,mix(#ed8648,#f5bf6b,f.tint.z),mid*0.66)
    let eye=1.0-smoothstep(0.006,0.009,length(p.xy-vec2(0.171,0.016)))
    let spots=smoothstep(0.73,0.9,noise.value2(p.xy*88.0))*stripe
    let color=mix(hue*(0.79+scale*0.38)*(1.0-0.83*spots),#070c0d,eye)
    return Surface{normal:f.normal,albedo:color,rough:0.39,clearcoat:0.42,metal:0.07,sheen:0.17}
  }
}
pub material Fin two_sided{
  displace(v){return swim(v)}
  surface(f){return Surface{normal:f.normal,albedo:#674832,rough:0.4,scatter:#bc8259}}
}
pub fn section(t:f32)->vec4 {
    let x=t*4.6-2.61
    let b=0.069+0.59*pow(saturate(sin(PI*pow(t,1.38))),0.72)
    let height=b*(1.0-0.36*smoothstep(0.8,1.0,t))
    let width=b*mix(0.64,1.18,smoothstep(0.1,0.88,t))
    let h=0.11*sin(PI*t)-0.098*smoothstep(0.77,1.0,t)
    return vec4(x,h,height,width)
}
pub fn bend(x:f32,t:f32)->vec3{
  let w=smoothstep(0.69,2.96,-x)
  return vec3(0.0,w*0.391*sin(2.34*t+x),0.054*w*cos(t))
}
pub fn fluke(u:f32,side:f32)->vec3{return vec3(-2.54-0.51*u*u,0.038+0.081*u,side*1.02*u)}
pub mesh Cetacean {
  for i in 0..77{
    let t=f32(i)/76.0
    let shape=section(t)
    let k=ring(vec3(shape.x,shape.y,0.0),shape.z,shape.w,40)
    if i>0{form.bridge(k-40,k,40,true,false)}
    if i==0{form.cap(k,40,true)}
    if i==76{form.cap(k,40,false)}
  }
  // Swept flukes with cambered roots and tapered tips.
  for j in 0..2{
    let side=2.0*f32(j)-1.0
    for i in 0..25{
      let t=f32(i)/24.0
      let p=fluke(t,side)
      let r=0.166+0.118*sin(PI*t)-0.159*t*t
      let k=form.ellipse(translate(p),vec2(r,0.008+0.052*(1.0-t)),12)
      if i>0{form.bridge(k-12,k,12,true,j==0)}
    }
    for i in 0..17{
      let t=f32(i)/16.0
      let p=vec3(0.51-0.77*t,-0.09-0.36*t+0.21*t*t,side*(0.56+1.05*t))
      let k=form.ellipse(translate(p),vec2(0.015+0.19*(1.0-t*t),0.004+0.084*(1.0-t)),12)
      if i>0{form.bridge(k-12,k,12,true,j==0)}
    }
  }
  for i in 0..20{
    let t=f32(i)/19.0
    let p=vec3(-1.01-0.29*t*t,0.45+0.47*t,0.0)
    let k=form.ellipse(transform(p,axis_angle(vec3(1.0,0.0,0.0),-90deg),vec3(1.0)),vec2(0.008+0.37*(1.0-sqrt(t)),0.008+0.092*(1.0-t)),16)
    if i>0{form.bridge(k-16,k,16,true,false)}
  }
  displaced(0.48,0.18)
}
pub material Hide {
  displace(v){
    return bend(v.local.x,v.tint.w)
  }
  surface(f){
    let p=f.local
    let a=noise.fbm3(p*vec3(3.9,12.0,12.0),3)
    let s=noise.value3(p*54.0)
    let belly=1.0-smoothstep(-0.23,-0.106,p.y+0.065*a)
    let pleat=sin(52.0*atan2(p.y,p.z)+2.0*p.x)
    let dark=mix(#061523,#526878,a*a+0.31*smoothstep(0.68,0.95,s))
    let mouth=abs(p.y-0.047+0.12*smoothstep(1.36,2.0,p.x))
    let jaw=smoothstep(1.01,1.15,p.x)*(1.0-smoothstep(0.004,0.021,mouth))
    let eye=smoothstep(0.023,0.036,length(p.xy-vec2(0.96,0.07)))
    let hole=smoothstep(0.031,0.052,length(vec2(p.x-0.91,abs(p.z)-0.048)))
    let marking=mix(dark,#b1bdbb*(0.89+pleat*0.11),belly)
    return Surface{albedo:marking*(1.0-0.86*jaw)*eye*hole,normal:f.normal,rough:0.25+0.15*s,clearcoat:0.71,coat_rough:0.18}
  }
}
