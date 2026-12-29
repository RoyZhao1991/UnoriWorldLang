pub struct Cell {active:bool=true,index:i32,tag:i32=1}
pub struct Bath {k:vec3,width:vec3,film:f32,sign:f32,padding:f32,joint:i32,surface:i32}
pub struct Coeff {channels:vec3,sign:f32,unused:f32}
pub struct Exchange {gain:f32=0.0,area:f32=0.0,status:i32=0}

pub fn reference(b:Bath)->f32{return 0.0}
fn layer(k:f32,w:f32)->f32{return k/w}
pub fn jointProperties(b:Bath)->Coeff{
  let k=b.k
  let t=b.width
  let g=vec3(layer(k.x,t.x),layer(k.y,t.y),layer(k.z,t.z))
  return Coeff{channels:g,sign:b.sign,unused:b.padding}
}
pub fn surfaceProperties(b:Bath)->vec2{
  return vec2(b.film*0.25,b.film*0.75)
}
pub fn between(a:Cell,b:Cell,g:Coeff)->Exchange{
  let area=if bits(g.sign)<0 {0.5} else {1.0}
  if !a.active||!b.active{return Exchange{}}
  return Exchange{gain:area*(g.channels.x+g.channels.y+g.channels.z)}
}
pub fn exposed(a:Cell,g:vec2,covered:f32)->Exchange{
  if !a.active{return Exchange{}}
  return Exchange{gain:g.x+g.y}
}
