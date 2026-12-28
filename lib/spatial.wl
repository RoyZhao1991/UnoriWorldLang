// Closed, positive-volume, axis-aligned solids. Shared boundaries are
// exact in the declared f32 coordinate system. No proximity tolerance.
pub const APART:i32=0
pub const POINT:i32=1
pub const EDGE:i32=2
pub const FACE:i32=3
pub const OVERLAP:i32=4
pub const CONTAINS:i32=5
pub const INSIDE:i32=6
pub const COINCIDENT:i32=7

pub struct Box {lo:vec3,hi:vec3}
pub struct Relation {kind:i32,axis:i32=0,area:f32=0.0,status:i32=0}
pub fn positive(v:f32)->bool{return v>0.0 && v<=3.4028234663852886e38}
pub fn valid(b:Box)->bool{
  let s=b.hi-b.lo
  return positive(s.x)&&positive(s.y)&&positive(s.z)
}
pub fn surface(b:Box)->f32{
  let s=b.hi-b.lo
  return 2.0*(s.x*s.y+s.y*s.z+s.z*s.x)
}
pub fn width(b:Box,axis:i32)->f32{
  let s=b.hi-b.lo
  if axis==1{return s.x}
  if axis==2{return s.y}
  if axis==3{return s.z}
  return 0.0
}
fn encloses(a:Box,b:Box)->bool{
  return a.lo.x<=b.lo.x&&a.lo.y<=b.lo.y&&a.lo.z<=b.lo.z&&
    a.hi.x>=b.hi.x&&a.hi.y>=b.hi.y&&a.hi.z>=b.hi.z
}
fn face(axis:i32,area:f32)->Relation{
  return Relation{kind:FACE,axis:axis,area:area,status:if positive(area){0}else{7}}
}
/// Returns codimension and orientation of the common boundary, or a volume relation.
pub fn relate(a:Box,b:Box)->Relation{
  if !valid(a)||!valid(b){return Relation{kind:-1,status:7}}
  let d=min(a.hi,b.hi)-max(a.lo,b.lo)
  if d.x<0.0||d.y<0.0||d.z<0.0{return Relation{kind:APART}}
  if d.x==0.0&&d.y==0.0&&d.z==0.0{return Relation{kind:POINT}}
  if (d.x==0.0&&d.y==0.0)||(d.y==0.0&&d.z==0.0)||(d.z==0.0&&d.x==0.0){return Relation{kind:EDGE}}
  if d.x==0.0{return face(1,d.y*d.z)}
  if d.y==0.0{return face(2,d.x*d.z)}
  if d.z==0.0{return face(3,d.x*d.y)}
  if encloses(a,b){return Relation{kind:if encloses(b,a){COINCIDENT}else{CONTAINS}}}
  if encloses(b,a){return Relation{kind:INSIDE}}
  return Relation{kind:OVERLAP}
}
