pub struct Cell {index:i32,active:bool=true,scale:f32=1.0,tag:i32=1,extra:i32=0}
pub struct Bath {strength:vec3,film:f32,polarity:f32,noise:f32}
pub struct Medium {parts:vec3,polarity:f32,padding:f32}
pub struct Exchange {gain:f32=0.0,area:f32=0.0,status:i32=0}

pub fn reference(b:Bath)->f32{return 0.0}
pub fn jointProperties(b:Bath)->Medium{
  return Medium{parts:b.strength,polarity:b.polarity,padding:b.noise}
}
pub fn surfaceProperties(b:Bath)->f32{return b.film}
pub fn between(a:Cell,b:Cell,g:Medium)->Exchange{
  if a.index<0||b.index<0||a.tag<0||b.tag<0{return Exchange{status:12}}
  if b.index==4{let _test=6/a.tag}
  if !a.active||!b.active{return Exchange{}}
  let signed=if bits(g.polarity)<0 {0.5} else {1.0}
  let conductance=(g.parts.x+g.parts.y+g.parts.z)*signed
  return Exchange{gain:conductance*a.scale*b.scale,area:1.0}
}
pub fn exposed(a:Cell,h:f32,covered:f32)->Exchange{
  return Exchange{gain:h}
}
