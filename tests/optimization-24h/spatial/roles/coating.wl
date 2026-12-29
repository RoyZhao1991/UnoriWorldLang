// Electrical units and geometry are defined by the external law, in mm, S and V.
// This module adds author-controlled coating choices without a second contact formula.
use metal from "../../../spatial-library/dc.wl"
use rules from "std/rules"

pub struct Foil {profile:metal.Electrode}
pub struct Base {path:metal.Return}
pub struct Driver {voltage:f32,conductance:f32}

pub fn plate(first:f32,last:f32,shift:f32,via:f32=0.0)->Foil{
  let a=vec3(first,shift,0.0)
  let b=vec3(last,shift+4.0,2.0)
  return Foil{profile:metal.Electrode{lo:a,hi:b,via:via}}
}
pub fn base(zero:f32,density:f32)->Base{
  return Base{path:metal.Return{potential:zero,contact:density,leak:0.0}}
}
pub fn reference(r:Base)->f32{return metal.reference(r.path)}
pub fn jointProperties(r:Base)->f32{return metal.jointProperties(r.path)}
pub fn surfaceProperties(r:Base)->f32{return metal.surfaceProperties(r.path)}

pub struct Contact {area:f32,gain:f32,status:i32,source:i32,raw:metal.Exchange}
fn observe(e:metal.Exchange)->Contact{
  return Contact{area:e.area,gain:e.gain,status:e.status,source:rules.INFERRED,raw:e}
}
pub fn between(a:Foil,b:Foil,density:f32)->Contact{
  return observe(metal.between(a.profile,b.profile,density))
}
pub fn exposed(a:Foil,density:f32,masked:f32)->Contact{
  return observe(metal.exposed(a.profile,density,masked))
}
pub fn reverse(info:Contact)->Contact{
  var result=info
  result.raw=metal.reverse(info.raw)
  return result
}
pub fn inherit()->rules.Choice{return rules.inherit()}
pub fn resolve(info:Contact,custom:rules.Choice,explicit:rules.Choice)->Contact{
  if info.status!=0{return info}
  let d=rules.resolve(0.0,rules.replace(info.gain),custom,explicit)
  var result=info
  result.source=d.source
  let valid=explicit.mode>=0&&explicit.mode<=rules.SCALE&&
    (explicit.mode==rules.SET||(custom.mode>=0&&custom.mode<=rules.SCALE))
  if !valid||!(d.value>=0.0&&d.value<=3.4028234663852886e38){
    result.status=12
    return result
  }
  result.gain=d.value
  return result
}
