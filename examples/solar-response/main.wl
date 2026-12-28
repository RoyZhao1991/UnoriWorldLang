// Collimated light through a planar absorbing filter over a diffuse card.
// Space toggles the sun. L toggles a nearby lamp behind the filter.
use s from "std/stock"
universe {adaptive:false}
cinema {curve:"linear"}
state day:bool=true
state fill:bool=false
on key "Space" down {day=!day}
on key "KeyL" down {fill=!fill}
const LIGHT:vec3=vec3(0.6,0.0,0.8)

fn underFilter(card:Surface,thickness:f32)->Surface{
  let cosine=dot(card.normal,LIGHT)
  if cosine<=0.0 {return with_solar(card,vec3(0.0))}
  let tint=exp(-vec3(0.25,1.0,2.0)*(thickness/cosine))
  return with_solar(card,card.albedo*cosine*tint)
}
material Paper {
  surface(f){
    let card=Surface{normal:f.normal,albedo:vec3(0.625),ior:1.0}
    if f.world.x>0.35 {return card}
    if f.world.x< -0.35 {return with_solar(card,vec3(0.0))}
    return underFilter(card,0.8)
  }
}
sky(_d){return vec3(0.0)}
world {place s.Panel with Paper at Transform{}}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.5}
  sun{dir:LIGHT,color:if day {vec3(1.0,0.75,0.5)} else {vec3(0.0)},ambient:0.0}
  if fill {light{at:vec3(0.0,0.1,0.5),color:vec3(0.15),radius:1.5}}
  grade{bloom:0.0,vignette:0.0}
}
