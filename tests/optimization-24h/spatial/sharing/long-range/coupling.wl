pub struct Node {position:vec3,coupling:f32}
pub struct Bath {leak:f32,softness:f32}
pub struct Exchange {area:f32=0.0,gain:f32=0.0,status:i32=0}
pub fn reference(b:Bath)->f32{return 0.0}
pub fn jointProperties(b:Bath)->f32{return b.softness}
pub fn surfaceProperties(b:Bath)->f32{return b.leak}
pub fn exposed(a:Node,g:f32,covered:f32)->Exchange{return Exchange{gain:g}}
pub fn between(a:Node,b:Node,d:f32)->Exchange{
  let offset=b.position-a.position
  return Exchange{gain:(a.coupling*b.coupling)/(d+dot(offset,offset))}
}