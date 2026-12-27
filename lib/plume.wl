// A compact, open 2D gas domain. Coordinates run from (0,0) at the
// lower left to (1,1) at the upper right. Speed is domain widths/s.
// Density, heat and fuel are transported by the SAME velocity field.
@option(3)
pub const W:i32=96
@option(3)
pub const H:i32=128
const N:i32=W*H
const RES:vec2=vec2(f32(W),f32(H))
state field:[vec4;N]=[vec4(0.0);N]
state temp:[vec4;N]=[vec4(0.0);N]
state wind:[vec2;N]=[vec2(0.0);N]
state nextWind:[vec2;N]=[vec2(0.0);N]
state pressure:[f32;N]=[0.0;N]
state source:[f32;N]=[0.0;N]

pub fn read(uv:vec2)->vec4{return sample_field(field,W,uv)}
pub fn inject(center:vec2,radius:vec2,speed:vec2,mass:vec3){
  let c=center*(RES-vec2(1.0))
  let r=max(radius*RES,vec2(1.5))
  for y in max(1,i32(c.y-r.y))..min(H-1,i32(c.y+r.y)+1){
    for x in max(1,i32(c.x-r.x))..min(W-1,i32(c.x+r.x)+1){
      let q=(vec2(f32(x),f32(y))-c)/r
      let w=saturate(1.0-dot(q,q))
      let k=y*W+x
      field[k]=min(vec4(4.0),field[k]+vec4(mass,0.0)*w)
      wind[k]=mix(wind[k],speed,w)
    }
  }
}
// Semi-Lagrangian backtrace and a short pressure projection. Never
// sample the destination during advection. The boundary admits clean air.
pub fn advance(dt:f32,breeze:vec2,lift:f32,loss:f32,cooling:f32,burn:f32){
  let fade=exp(-loss*dt)
  let cool=exp(-cooling*dt)
  let resistance=1.0-exp(-1.6*dt)
  let reaction=1.0-exp(-burn*dt)
  for j in 1..H-1{
    for i in 1..W-1{
      let k=j*W+i
      let pos=clamp(vec2(f32(i),f32(j))-wind[k]*dt*RES,vec2(0.0),RES-vec2(1.0001))
      let a=i32(pos.x)+i32(pos.y)*W
      let d=fract(pos)
      let q=mix(mix(field[a],field[a+1],d.x),mix(field[a+W],field[a+W+1],d.x),d.y)
      let velocity=mix(mix(wind[a],wind[a+1],d.x),mix(wind[a+W],wind[a+W+1],d.x),d.y)
      let used=q.z*reaction*smoothstep(0.06,0.28,q.y)
      let heat=(q.y+used)*cool
      temp[k]=vec4((q.x+0.58*used)*fade,heat,q.z-used,used/max(dt,0.00001))
      nextWind[k]=mix(velocity,breeze,resistance)+vec2(0.0,lift*dt*heat)
    }
  }
  let coeff=RES*RES
  let inv=1.0/(2.0*(coeff.x+coeff.y))
  for j in 1..H-1{
    for i in 1..W-1{
      let k=j*W+i
      let dx=nextWind[k+1].x-nextWind[k-1].x
      let dy=nextWind[k+W].y-nextWind[k-W].y
      source[k]=0.5*(dx*RES.x+dy*RES.y)
    }
  }
  // Warm-started Gauss-Seidel pressure, bounded work per tick.
  for pass in 0..6{
    for j in 1..H-1{
      for i in 1..W-1{
        let k=j*W+i
        let p=vec2(pressure[k+1]+pressure[k-1],pressure[k+W]+pressure[k-W])
        pressure[k]=(dot(coeff,p)-source[k])*inv
      }
    }
  }
  for j in 1..H-1{
    for i in 1..W-1{
      let k=j*W+i
      let gradient=0.5*RES*vec2(pressure[k+1]-pressure[k-1],pressure[k+W]-pressure[k-W])
      wind[k]=nextWind[k]-gradient
      field[k]=temp[k]
    }
  }
}
// Optical thickness integrated through a sprite or a gas sheet.
pub fn opacity(density:f32,extinction:f32)->f32{
  return 1.0-exp(-max(0.0,density*extinction))
}
// Relative heat, 0 cold. A three-band incandescent ramp in linear colour.
pub fn radiance(heat:f32)->vec3{
  let v=max(vec3(0.0),vec3(heat)-vec3(0.09,0.32,0.68))
  return v*v*vec3(7.2,3.0,1.25)
}
// Query local gas values from simulation or lighting code without GPU
// readback. Arguments use the same bottom-left coordinates as read().
pub fn probe(uv:vec2)->vec4{
  let p=saturate(uv)*(RES-vec2(1.0))
  return field[i32(round(p.x))+W*i32(round(p.y))]
}
