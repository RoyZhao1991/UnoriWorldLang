// Ohmic transfer between equipotential electrodes. Units are mm, S and V.
// Density is specified per square millimetre. The common reference is an
// insulated return layer, contacted through a via and a distributed leakage.
use geo from "std/spatial"

pub struct Electrode {lo:vec3,hi:vec3,via:f32}
pub struct Return {potential:f32,contact:f32,leak:f32}
pub struct Exchange {area:f32=0.0,gain:f32=0.0,status:i32=0,normal:i32=0}
pub fn reference(r:Return)->f32{return r.potential}
pub fn jointProperties(r:Return)->f32{return r.contact}
pub fn surfaceProperties(r:Return)->f32{return r.leak}
fn bounds(e:Electrode)->geo.Box{return geo.Box{lo:e.lo,hi:e.hi}}
fn conductance(g:f32)->bool{return g==0.0 || geo.positive(g)}

pub fn between(a:Electrode,b:Electrode,density:f32)->Exchange{
  let patch=geo.relate(bounds(a),bounds(b))
  if patch.status!=0{return Exchange{status:patch.status}}
  if patch.kind>geo.FACE{return Exchange{status:8}}
  if patch.kind!=geo.FACE{return Exchange{}}
  if !conductance(density){return Exchange{status:10}}
  let g=patch.area*density
  if density!=0.0 && !geo.positive(g){return Exchange{status:3}}
  let positive=if patch.axis==1 {a.hi.x==b.lo.x} else {
    if patch.axis==2 {a.hi.y==b.lo.y} else {a.hi.z==b.lo.z}
  }
  return Exchange{area:patch.area,gain:g,normal:if positive {patch.axis} else {-patch.axis}}
}
pub fn exposed(e:Electrode,density:f32,masked:f32)->Exchange{
  let shape=bounds(e)
  if !geo.valid(shape){return Exchange{status:7}}
  if !conductance(density)||!conductance(e.via){return Exchange{status:10}}
  let free=geo.surface(shape)-masked
  if !conductance(free){return Exchange{status:7}}
  let leakage=free*density
  let g=e.via+leakage
  if !conductance(g)||(free>0.0&&density>0.0&&leakage==0.0){return Exchange{status:3}}
  return Exchange{area:free,gain:g}
}
pub fn reverse(e:Exchange)->Exchange{
  var result=e
  result.normal= -e.normal
  return result
}
