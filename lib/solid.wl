// Cell-centred thermal state. World position in m, conductivity in W/(m K),
// total capacity in J/K. The temperature is represented by previous + carry.
use contact from "std/contact"
use geo from "std/spatial"
use thermal from "std/thermal"
use rules from "std/rules"

pub struct Cell {box:contact.Box,k:f32,capacity:f32,previous:f32,carry:f32=0.0}
/// Geometry and storage only. In a retained network the compiler owns the initial state.
pub fn mass(box:contact.Box,k:f32,capacity:f32)->Cell{
  return Cell{box:box,k:k,capacity:capacity,previous:0.0}
}
pub struct Bath {temperature:f32,film:f32,contact:f32= -1.0}
pub struct Exchange {
  kind:i32,area:f32,axis:i32,otherAxis:i32,normal:vec3,
  law:i32,gain:f32,status:i32,source:i32,mode:i32,automatic:f32
}
pub fn reference(air:Bath)->f32{return air.temperature}
pub fn jointProperties(air:Bath)->f32{return air.contact}
pub fn surfaceProperties(air:Bath)->f32{return air.film}
/// Project only the state used by local constitutive and contact laws.
pub fn properties(c:Cell)->Cell{
  return Cell{box:c.box,k:c.k,capacity:0.0,previous:0.0}
}
pub fn previous(c:Cell)->f32{return c.previous}
pub fn carry(c:Cell)->f32{return c.carry}
pub fn capacity(c:Cell)->f32{return c.capacity}
fn describe(e:thermal.Exchange,axisB:i32,normal:vec3)->Exchange{
  return Exchange{kind:e.kind,area:e.area,axis:e.axis,otherAxis:axisB,normal:normal,
    law:e.law,gain:e.gain,status:e.status,source:e.source,mode:e.mode,automatic:e.automatic}
}
/// Both cells may have different local axes normal to the shared polygon.
pub fn between(a:Cell,b:Cell,resistance:f32)->Exchange{
  let r=contact.relate(a.box,b.box)
  let face=geo.Relation{kind:r.kind,area:r.area,axis:r.axis,status:r.status}
  let flow=thermal.conduct(face,r.widthA,r.widthB,a.k,b.k,resistance)
  return describe(flow,r.otherAxis,r.normal)
}
pub fn exposed(a:Cell,film:f32,covered:f32)->Exchange{
  let flow=thermal.convection(contact.valid(a.box),contact.surface(a.box),a.k,film,covered)
  return describe(flow,0,vec3(0.0))
}
pub fn inherit()->rules.Choice{return rules.inherit()}
pub fn resolve(auto:Exchange,custom:rules.Choice,explicit:rules.Choice)->Exchange{
  let e=thermal.Exchange{kind:auto.kind,axis:auto.axis,area:auto.area,law:auto.law,
    gain:auto.gain,status:auto.status,automatic:auto.automatic}
  return describe(thermal.resolve(e,custom,explicit),auto.otherAxis,auto.normal)
}
pub fn reverse(info:Exchange)->Exchange{
  var v=info
  if v.kind==geo.CONTAINS{v.kind=geo.INSIDE}
  else if v.kind==geo.INSIDE{v.kind=geo.CONTAINS}
  v.axis=info.otherAxis
  v.otherAxis=info.axis
  v.normal= -info.normal
  return v
}
