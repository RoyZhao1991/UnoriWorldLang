// A rule owns one quantity, never an object's unrelated properties.
// Compositions explicitly include the next lower priority result.
pub const DEFAULT:i32=0
pub const INFERRED:i32=1
pub const CUSTOM:i32=2
pub const EXPLICIT:i32=3
pub const INHERIT:i32=0
pub const SET:i32=1
pub const ADD:i32=2
pub const SCALE:i32=3
pub struct Choice {mode:i32=0,value:f32=0.0}
pub struct Decision {value:f32,source:i32,mode:i32=0}
pub fn inherit()->Choice{return Choice{}}
pub fn disable()->Choice{return Choice{mode:SET}}
pub fn replace(v:f32)->Choice{return Choice{mode:SET,value:v}}
pub fn add(v:f32)->Choice{return Choice{mode:ADD,value:v}}
pub fn multiply(v:f32)->Choice{return Choice{mode:SCALE,value:v}}
pub fn priority(explicit:bool,custom:bool,inferred:bool)->i32{
  if explicit{return EXPLICIT}
  if custom{return CUSTOM}
  if inferred{return INFERRED}
  return DEFAULT
}
fn apply(prev:Decision,next:Choice,level:i32)->Decision{
  if next.mode==INHERIT{return prev}
  var value=next.value
  if next.mode==ADD{value=prev.value+next.value}
  if next.mode==SCALE{value=prev.value*next.value}
  return Decision{value:value,source:level,mode:next.mode}
}
/// A replacement is independent of the lower level. Addition and scaling intentionally compose.
pub fn resolve(fallback:f32,inferred:Choice,custom:Choice,explicit:Choice)->Decision{
  let base=apply(Decision{value:fallback,source:DEFAULT},inferred,INFERRED)
  return apply(apply(base,custom,CUSTOM),explicit,EXPLICIT)
}
pub struct Vector {value:vec3=vec3(0.0),active:bool=true}
pub struct VectorDecision {value:vec3,source:i32}
pub fn release()->Vector{return Vector{active:false}}
/// Set one vector property such as acceleration or a trajectory, independently of appearance.
pub fn resolve3(fallback:vec3,inferred:Vector,custom:Vector,explicit:Vector)->VectorDecision{
  let s=priority(explicit.active,custom.active,inferred.active)
  if s==EXPLICIT{return VectorDecision{value:explicit.value,source:s}}
  if s==CUSTOM{return VectorDecision{value:custom.value,source:s}}
  if s==INFERRED{return VectorDecision{value:inferred.value,source:s}}
  return VectorDecision{value:fallback,source:s}
}
