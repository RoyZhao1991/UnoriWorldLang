// Minimum-jerk trajectory with independent endpoint derivatives. Coordinates in SI.
pub struct Jet {pos:vec3,velocity:vec3=vec3(0.0),accel:vec3=vec3(0.0)}
pub struct Finish {rgba:vec4,rough:f32=0.5,metal:f32=0.0,glow:vec3=vec3(0.0)}
pub struct Layers {model:f32,points:f32,wire:f32}
pub fn ease(u:f32)->f32{
  let t=saturate(u)
  return t*t*t*(10.0+t*(6.0*t-15.0))
}
/// Quintic Hermite. Exact boundary position, velocity and acceleration in physical time.
pub fn track(a:Jet,b:Jet,time:f32,duration:f32)->Jet{
  if duration<=0.0 || time>=duration{return b}
  if time<=0.0{return a}
  let t=time/duration
  let c1=a.velocity*duration
  let c2=a.accel*(duration*duration*0.5)
  let dp=b.pos-a.pos-c1-c2
  let dv=b.velocity*duration-c1-2.0*c2
  let da=b.accel*(duration*duration)-2.0*c2
  let c3=10.0*dp-4.0*dv+0.5*da
  let c4= -15.0*dp+7.0*dv-da
  let c5=6.0*dp-3.0*dv+0.5*da
  return Jet{pos:a.pos+t*(c1+t*(c2+t*(c3+t*(c4+t*c5)))),
     velocity:(c1+t*(2.0*c2+t*(3.0*c3+t*(4.0*c4+t*5.0*c5))))/duration,
     accel:(2.0*c2+t*(6.0*c3+t*(12.0*c4+t*20.0*c5)))/(duration*duration)}
}
/// For reverse playback the velocity signs, but not the acceleration signs, reverse.
pub fn reverse(j:Jet)->Jet{return Jet{pos:j.pos,velocity: -j.velocity,accel:j.accel}}
pub fn finish(a:Finish,b:Finish,u:f32)->Finish{
  let k=ease(u)
  return Finish{rgba:mix(a.rgba,b.rgba,k),rough:mix(a.rough,b.rough,k),metal:mix(a.metal,b.metal,k),glow:mix(a.glow,b.glow,k)}
}
/// A staggered transition can run either direction. Set mask to zero to anchor a fragment.
pub fn local(u:f32,delay:f32,mask:f32)->f32{
  let d=clamp(delay,0.0,0.9999)
  return saturate(mask)*ease((u-d)/(1.0-d))
}
/// Blend a surface into a weighted mix of its wire/outline and particle representations.
pub fn layers(progress:f32,wireWeight:f32)->Layers{
  let t=saturate(progress)
  let f=saturate(wireWeight)
  return Layers{model:1.0-t,points:t*(1.0-f),wire:t*f}
}
/// Carry each fragment about its own pivot. Reversing progress precisely reassembles the parts.
pub fn piece(p:vec3,pivot:vec3,travel:vec3,spin:quat,progress:f32)->vec3{
  let t=saturate(progress)
  return pivot+travel*t+slerp(NO_ROTATION,spin,t)*(p-pivot)
}
/// Drive both channels of a wlrig from src/reform.mjs. x is shape, y is a normal correction.
pub fn rig(u:f32)->vec2{
  let t=ease(u)
  return vec2(t,4.0*t*(1.0-t))
}
