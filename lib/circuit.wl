// Equipotential cells. Capacitance in F, potential in V, shunt in S.
// density and leakage are conductance per square unit of the chosen length.
// The shunt connects to the bath independently of the unmasked surface.
use geo from "std/spatial"
use rules from "std/rules"

pub struct Cell {box:geo.Box,farads:f32,shunt:f32=0.0}
pub struct Bath {potential:f32,density:f32= -1.0,leakage:f32=0.0}
pub struct Exchange {
  kind:i32,area:f32=0.0,normal:i32=0,gain:f32=0.0,automatic:f32=0.0,
  status:i32=0,source:i32=1,mode:i32=1
}
pub fn capacity(c:Cell)->f32{return c.farads}
pub fn properties(c:Cell)->Cell{return Cell{box:c.box,farads:0.0,shunt:c.shunt}}
pub fn reference(r:Bath)->f32{return r.potential}
pub fn jointProperties(r:Bath)->f32{return r.density}
pub fn surfaceProperties(r:Bath)->f32{return r.leakage}
pub fn inherit()->rules.Choice{return rules.inherit()}
fn valid(g:f32)->bool{return g==0.0||geo.positive(g)}
fn conduct(info:Exchange,density:f32,via:f32)->Exchange{
  var r=info
  if !valid(density)||!valid(via){r.status=10;return r}
  let sheet=info.area*density
  let gain=sheet+via
  if !valid(gain)||(density>0.0&&info.area>0.0&&sheet==0.0){r.status=3;return r}
  r.gain=gain
  r.automatic=gain
  return r
}
/// Only two coplanar faces with a positive common area conduct automatically.
pub fn between(a:Cell,b:Cell,density:f32)->Exchange{
  let f=geo.relate(a.box,b.box)
  if f.status!=0{return Exchange{kind:f.kind,status:f.status}}
  if f.kind>geo.FACE{return Exchange{kind:f.kind,status:8}}
  if f.kind!=geo.FACE{return Exchange{kind:f.kind}}
  let positive=if f.axis==1 {a.box.hi.x==b.box.lo.x} else {
    if f.axis==2 {a.box.hi.y==b.box.lo.y} else {a.box.hi.z==b.box.lo.z}
  }
  var contact=Exchange{kind:f.kind,area:f.area,normal:if positive {f.axis} else {-f.axis}}
  if density== -1.0{contact.status=9;return contact}
  return conduct(contact,density,0.0)
}
pub fn exposed(a:Cell,leakage:f32,masked:f32)->Exchange{
  let free=geo.surface(a.box)-masked
  if !geo.valid(a.box)||!valid(free)||!valid(masked){return Exchange{kind:8,status:7}}
  return conduct(Exchange{kind:8,area:free},leakage,a.shunt)
}
pub fn reverse(info:Exchange)->Exchange{
  var r=info
  if r.kind==geo.CONTAINS{r.kind=geo.INSIDE}
  else if r.kind==geo.INSIDE{r.kind=geo.CONTAINS}
  r.normal= -info.normal
  return r
}
pub fn resolve(auto:Exchange,custom:rules.Choice,explicit:rules.Choice)->Exchange{
  let d=rules.resolve(0.0,rules.replace(auto.gain),custom,explicit)
  var r=auto
  r.source=d.source
  r.mode=d.mode
  if r.status==9&&(explicit.mode==rules.SET||custom.mode==rules.SET){r.status=0}
  if r.status!=0{return r}
  if d.mode<0||d.mode>rules.SCALE||(explicit.mode!=rules.SET&&(custom.mode<0||custom.mode>rules.SCALE))||!valid(d.value){
    r.status=12
    return r
  }
  r.gain=d.value
  return r
}
