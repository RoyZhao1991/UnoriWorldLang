// Capacitors with contact electrodes and shunts. Volts, amperes, farads, seconds.
// The electrode and the returned observations reuse the static electrical library.
use dc from "../spatial-library/dc.wl"
pub struct Site {plate:dc.Electrode,farads:f32,voltage:f32,low:f32=0.0}
pub struct Return {potential:f32,density:f32}
pub fn reference(v:Return)->f32{return v.potential}
pub fn jointProperties(v:Return)->f32{return v.density}
pub fn surfaceProperties(v:Return)->f32{return 0.0}
pub fn capacity(a:Site)->f32{return a.farads}
pub fn previous(a:Site)->f32{return a.voltage}
pub fn carry(a:Site)->f32{return a.low}
pub fn properties(a:Site)->dc.Electrode{return a.plate}
pub fn between(a:dc.Electrode,b:dc.Electrode,density:f32)->dc.Exchange{
  return dc.between(a,b,density)
}
pub fn exposed(a:dc.Electrode,density:f32,covered:f32)->dc.Exchange{
  return dc.exposed(a,density,covered)
}
pub fn reverse(x:dc.Exchange)->dc.Exchange{return dc.reverse(x)}
pub fn capacitor(p:vec3,c:f32,g:f32,v:f32,lo:f32)->Site{
  let e=dc.Electrode{lo:p,hi:p+vec3(1.0),via:g}
  return Site{plate:e,farads:c,voltage:v,low:lo}
}
