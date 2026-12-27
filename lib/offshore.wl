// A continuous patch. The interaction domain retains its exact cell sizes.
// Continue into a dense offshore strip, then transition to a geometric skirt.
fn axis(i:i32,n:i32,rings:i32,ratio:f32)->f32{
  let d=max(-i,i-n)
  if d<=0{return f32(i)/f32(n)}
  return 0.5+sign(f32(i))*0.5*pow(ratio,f32(d)/f32(rings))
}
pub fn waterMesh(size:vec2,nx:i32,nz:i32) {
  let border=36
  let added=208
  let stride=nx+2*border+1
  for j in 0..nz+added+2*border+1{
    let v=j-border
    var a=axis(min(nz,v),nz,border,23.0)
    if v>nz{
       let r=v-nz
       a=1.0+f32(min(r,added))*0.155/size.y
       if r>added{a+=axis(nz+r-added,nz,border,19.0)-1.0}
    }
    for i in 0..stride{
      let side=max(border-i,i-border-nx)
      var u=axis(i-border,nx,border,23.0)
      if side>0{
        let reach=f32(side)/f32(border)
        let excess=0.17*f32(side)+186.0*pow(reach,5.4)
        u=0.5+sign(f32(i-border))*(0.5+excess/size.x)
      }
      let uv=vec2(u,a)
      let p=(uv-vec2(0.5))*size
      vert_full(vec3(p.x,0.0,p.y),vec3(0.0,1.0,0.0),uv)
      if i>0 && j>0{let k=i+j*stride;quad(k-stride-1,k-1,k,k-stride)}
    }
  }
  seal()
  displaced(1.65,1.65)
}

// Independent, crossing gravity waves in the unprotected reach. Parameterize
// the height Eulerianly so CPU immersion and GPU geometry sample the same field.
// The asymmetric profile is a zero-mean quadratic in sin(phase).
fn swell(p:vec2,t:f32,axis:vec2,k:f32,amp:f32,start:f32)->vec4{
  let phase=dot(p,axis)*k-sqrt(9.81*k)*t+start
  let h=sin(phase)
  let v=h+0.33*(h*h-0.5)
  // Compression is minus the divergence of the orbital displacement.
  // The bound second harmonic has twice the spatial frequency.
  let squeeze=k*(h+0.33*(2.0*h*h-1.0))
  return vec4(v,axis*(cos(phase)*(1.0+0.66*h)*k),squeeze)*amp
}
// Height, dx, dz and horizontal compression, all from the same geometric waves.
pub fn waveState(p:vec2,t:f32,intensity:f32)->vec4{
  if p.y<=10.0 || intensity<=0.0{return vec4(0.0)}
  let a=clamp((p.y-10.0)*0.125,0.0,1.0)
  let scale=sqrt(clamp(intensity,0.0,0.15)/0.051)
  let env=a*a*(3.0-2.0*a)
  let d=6.0*a*(1.0-a)*0.125
  let q=swell(p,t,vec2(0.53,-0.848),0.81,0.21,0.9)
       +swell(p,t,vec2(-0.22,-0.9755),1.141,0.107,2.3)
       +swell(p,t,vec2(0.911,-0.412),1.58,0.075,4.2)
       +swell(p,t,vec2(-0.648,-0.762),2.19,0.041,0.6)
       +swell(p,t,vec2(0.36,-0.933),3.45,0.026,3.3)
  return (q*env+vec4(0.0,0.0,q.x*d,0.0))*scale
}
pub fn field(p:vec2,t:f32,intensity:f32)->vec3{return waveState(p,t,intensity).xyz}
pub fn align(m:Medium,waves:vec4)->Medium{
  if waves.y==0.0 && waves.z==0.0{return m}
  let slope=vec3(waves.y,0.0,waves.z)
  var result=m
  result.normal=normalize(m.normal-slope)
  result.focus_normal=normalize(m.focus_normal-slope)
  return result
}

// Only compressed, elevated fronts can entrain air. Estimate the surviving
// coverage along a drifting parcel using the recent analytical wave history.
// This stays continuous when paused and does not need a screen-space history.
fn source(w:vec4)->f32{
  return smoothstep(0.37,0.70,w.w)*smoothstep(0.105,0.29,w.x)
}
pub fn foam(p:vec2,t:f32,strength:f32,w:vec4,current:vec2)->f32{
  if strength<0.009 || p.y<=10.0{return 0.0}
  let velocity=current+vec2(0.22,-0.36)
  let a=source(w)
  let b=source(waveState(p-velocity*0.14,t-0.14,strength))
  let c=source(waveState(p-velocity*0.32,t-0.32,strength))
  let d=source(waveState(p-velocity*0.55,t-0.55,strength))
  return saturate(0.51*a+0.36*b+0.22*c+0.10*d)
}

// Integrate submerged length toward the sun inside the upper part of the
// wave. Smooth coverage handles grazing rays that cross the surface twice.
pub fn sunPath(p:vec2,t:f32,strength:f32,w:vec4,light:vec3,view:vec3)->f32{
  if w.x<=0.0 || light.y<=0.0 || view.y<=0.0 || dot(-view,light)<=0.56{return 0.0}
  let start=w.x-min(w.x*0.67,0.28)
  var lengthWet=0.0
  for i in 0..5{
    let at=0.46*(f32(i)+0.5)
    let level=field(p+light.xz*at,t,strength).x
    let gap=level-(start+light.y*at)
    lengthWet+=0.46*smoothstep(-0.09,0.09,gap)
  }
  return lengthWet*smoothstep(0.0,0.25,w.x)*smoothstep(0.0,0.065,view.y)
}
