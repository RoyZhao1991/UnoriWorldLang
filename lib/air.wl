// Linear radiance along one ray. Distances are metres. Distinct from
// drawing fog, these functions also work in simulation and materials.
pub struct Segment {
  through:vec3=vec3(1.0),
  inscatter:vec3=vec3(0.0)
}
/// Optical column of an exponential atmosphere with unit sea-level density.
/// Integrate from the denser endpoint so the exponential cannot overflow.
/// The small-slope series keeps the horizontal and short-ray limits stable.
pub fn column(height:f32,rise:f32,metres:f32,scaleHeight:f32)->f32{
  let h=max(0.001,scaleHeight)
  let d=max(0.0,metres)
  let dy=clamp(rise,-1.0,1.0)*d
  let nearDensity=exp(clamp(-(height+min(0.0,dy))/h,-80.0,40.0))
  let slope=abs(dy)/h
  if slope<0.04{
    return d*nearDensity*(1.0-slope*(0.5-slope*(1.0/6.0-slope/24.0)))
  }
  return d*nearDensity*((1.0-exp(-slope))/slope)
}
/// Henyey-Greenstein phase with unit spherical mean.
pub fn phase(cosine:f32,asymmetry:f32)->f32{
  let g=clamp(asymmetry,-0.98,0.98)
  let a=1.0-abs(g)
  let b=a*a+2.0*(abs(g)-g*clamp(cosine,-1.0,1.0))
  return (1.0-g*g)/(b*sqrt(b))
}
/// Constant source per unit optical depth. Use a series in thin media
/// where subtraction would erase the scattered signal in f32.
fn absorbed(depth:f32)->f32{
  if depth<0.04{return depth*(1.0-depth*(0.5-depth*(1.0/6.0-depth/24.0)))}
  return 1.0-exp(-depth)
}
pub fn slab(extinction:vec3,path:f32,source:vec3)->Segment{
  let t=max(extinction,vec3(0.0))*max(path,0.0)
  return Segment{through:exp(-t),inscatter:source*vec3(absorbed(t.x),absorbed(t.y),absorbed(t.z))}
}
/// Compose along the ray from eye to background. Order affects the source.
pub fn combine(front:Segment,back:Segment)->Segment{
  return Segment{through:front.through*back.through,inscatter:front.inscatter+back.inscatter*front.through}
}
pub fn resolve(segment:Segment,background:vec3)->vec3{
  return segment.inscatter+background*segment.through
}
