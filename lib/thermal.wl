// Steady, cell-centred finite volumes in SI. Bare exposed surfaces
// exchange with one well-mixed bath. A face is in contact only at zero
// separation. There is no volumetric intersection or implicit gap law.
use geo from "std/spatial"
use transport from "std/transport"
use rules from "std/rules"

pub struct Cell {lo:vec3,hi:vec3,k:f32}
pub struct Bath {temperature:f32,film:f32,contact:f32=-1.0}
pub struct Exchange {
  kind:i32,area:f32=0.0,axis:i32=0,law:i32=0,gain:f32=0.0,status:i32=0,
  source:i32=1,mode:i32=0,automatic:f32=0.0
}
pub const NONE:i32=0
pub const CONDUCTION:i32=1
pub const INTERFACE:i32=2
pub const CONVECTION:i32=3
pub const AMBIENT:i32=8

fn box(c:Cell)->geo.Box{return geo.Box{lo:c.lo,hi:c.hi}}
pub fn reference(air:Bath)->f32{return air.temperature}
pub fn jointProperties(air:Bath)->f32{return air.contact}
pub fn surfaceProperties(air:Bath)->f32{return air.film}
fn nonnegative(x:f32)->bool{return x>=0.0&&x<=3.4028234663852886e38}
/// A pair determines its own overlap, normal direction, resistance and coupling.
pub fn between(a:Cell,b:Cell,contact:f32)->Exchange{
  let x=box(a)
  let y=box(b)
  let r=geo.relate(x,y)
  return conduct(r,geo.width(x,r.axis),geo.width(y,r.axis),a.k,b.k,contact)
}
/// The same series resistance applies in each local face frame.
pub fn conduct(r:geo.Relation,widthA:f32,widthB:f32,kA:f32,kB:f32,contact:f32)->Exchange{
  var result=Exchange{kind:r.kind,axis:r.axis,area:r.area,status:r.status}
  if r.status!=0{return result}
  if r.kind>geo.FACE {result.status=8;return result}
  if r.kind!=geo.FACE{return result}
  if !geo.positive(kA)||!geo.positive(kB){result.status=10;return result}
  if contact== -1.0{result.status=9;return result}
  if !nonnegative(contact){result.status=10;return result}
  // Two half-cell resistances in series, plus an optional joint resistance.
  let ra=(0.5*widthA)/kA
  let rb=(0.5*widthB)/kB
  let g=r.area/(ra+rb+contact)
  if !geo.positive(ra)||!geo.positive(rb)||!geo.positive(g){result.status=3;return result}
  result.law=if contact==0.0{CONDUCTION}else{INTERFACE}
  result.gain=g
  result.automatic=g
  return result
}
/// Contact removes the covered area before Newton exchange is applied.
pub fn exposed(a:Cell,film:f32,covered:f32)->Exchange{
  let x=box(a)
  return convection(geo.valid(x),geo.surface(x),a.k,film,covered)
}
/// Uncovered area contributes the same boundary term for any solid.
pub fn convection(valid:bool,total:f32,k:f32,film:f32,covered:f32)->Exchange{
  var result=Exchange{kind:AMBIENT}
  if !valid||!geo.positive(total){result.status=7;return result}
  if !geo.positive(k)||!nonnegative(film){result.status=10;return result}
  if !nonnegative(covered)||covered>total*(1.0+0.000001){result.status=7;return result}
  result.area=max(0.0,total-covered)
  if film==0.0||result.area==0.0{return result}
  let g=transport.film(film,result.area)
  if !geo.positive(g){result.status=3;return result}
  result.law=CONVECTION
  result.gain=g
  result.automatic=g
  return result
}
pub fn inherit()->rules.Choice{return rules.inherit()}
pub fn resolve(auto:Exchange,custom:rules.Choice,explicit:rules.Choice)->Exchange{
  var r=auto
  let d=rules.resolve(0.0,rules.replace(auto.gain),custom,explicit)
  r.source=d.source
  r.mode=d.mode
  if r.status==9&&(explicit.mode==rules.SET||custom.mode==rules.SET){r.status=0}
  if r.status!=0{return r}
  let usesCustom=explicit.mode!=rules.SET
  if d.mode<0||d.mode>rules.SCALE||(usesCustom&&(custom.mode<0||custom.mode>rules.SCALE))||!nonnegative(d.value){
    r.status=12
    return r
  }
  r.gain=d.value
  return r
}
/// Report a relation from the other endpoint without recomputing the interaction.
pub fn reverse(info:Exchange)->Exchange{
  var v=info
  if v.kind==geo.CONTAINS{v.kind=geo.INSIDE}
  else if v.kind==geo.INSIDE{v.kind=geo.CONTAINS}
  return v
}
