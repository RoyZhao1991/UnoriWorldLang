use path from "std/route"
pub const N:i32=15
pub const LOOP:f32=f32(N)
pub const P:[vec2;N]=[
  vec2(-112.0,38.0),vec2(-112.0,-12.0),vec2(-102.0,-62.0),
  vec2(-62.0,-94.0),vec2(-16.0,-84.0),vec2(26.0,-62.0),
  vec2(72.0,-74.0),vec2(115.0,-46.0),vec2(124.0,0.0),
  vec2(99.0,42.0),vec2(78.0,85.0),vec2(32.0,99.0),
  vec2(-10.0,76.0),vec2(-55.0,94.0),vec2(-96.0,81.0)]
pub fn at(u:f32)->path.Frame{
  let i=(i32(floor(u))%N+N)%N
  return path.segment(P[(i+N-1)%N],P[i],P[(i+1)%N],P[(i+2)%N],fract(u))
}
const seq:[f32;N]=[0.0,0.0,4.2,3.0,-4.3,-4.6,3.1,4.1,3.6,-4.6,3.1,4.1,-4.5,3.7,3.0]
pub fn lane(i:i32)->f32{
  return seq[i%N]
}
pub fn width(i:i32)->f32{return if i%N==0{12.5}else{5.4}}
pub fn heading(t:vec2)->f32{return atan2(-t.x,-t.y)}
