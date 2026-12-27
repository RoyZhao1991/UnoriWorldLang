// Two analytic solids, independent of the tetrahedral extractor.
use iso from "std/isosurface"
pub const SIDE:i32=4
pub const TILES:i32=8
pub const PITCH:f32=0.078125
pub const R:f32=0.765625
pub const TUBE:f32=0.3515625
pub const BALL:f32=1.03125
const A:f32=R*R-TUBE*TUBE
pub fn origin(i:i32)->vec3{
  let j=vec3(f32(i%TILES),f32((i/TILES)%TILES),f32(i/(TILES*TILES)))
  return (j-vec3(f32(TILES)*0.5))*(f32(SIDE)*PITCH)
}
// Normalize the fields to -1 and +1 at the origin. At exactly half
// progress the axis pinches; the extractor consistently takes the open side.
fn radial(r2:f32,z2:f32,phase:f32)->f32{
  let q=r2+z2
  let sphere=q/(BALL*BALL)-1.0
  let ring=((q+A)*(q+A)-4.0*R*R*r2)/(A*A)
  return mix(sphere,ring,phase)
}
pub fn field(p:vec3,phase:f32)->f32{
  return radial(dot(p.xy,p.xy),p.z*p.z,phase)
}
// The field is increasing in squared height and convex in squared
// radius. Bound the entire tile, including the interior radial minimum.
// Leave a guard band for f32 roundoff in this specific domain.
pub fn possible(origin0:vec3,phase:f32)->bool{
  let halfwidth=0.5*f32(SIDE)*PITCH
  let center=abs(origin0+vec3(halfwidth))
  let lo=max(center-vec3(halfwidth),vec3(0.0))
  let hi=center+vec3(halfwidth)
  let r0=dot(lo.xy,lo.xy)
  let r1=dot(hi.xy,hi.xy)
  let z0=lo.z*lo.z
  let z1=hi.z*hi.z
  let shift=(1.0-phase)*A*A/(2.0*max(phase,0.000001)*BALL*BALL)
  let rmin=clamp(R*R+TUBE*TUBE-z0-shift,r0,r1)
  if radial(rmin,z0,phase)>0.0001{return false}
  return max(radial(r0,z1,phase),radial(r1,z1,phase))>= -0.0001
}
pub fn gradient(p:vec3,phase:f32)->vec3{
  let ball=p*(2.0/(BALL*BALL))
  let ring=((dot(p,p)+A)*p-2.0*R*R*vec3(p.xy,0.0))*(4.0/(A*A))
  return mix(ball,ring,phase)
}
pub fn section(origin0:vec3,index:i32,phase:f32)->iso.Patch{
  let t=iso.lattice(index,SIDE,origin0,PITCH)
  return iso.cut(t,vec4(field(t.a,phase),field(t.b,phase),field(t.c,phase),field(t.d,phase)))
}
