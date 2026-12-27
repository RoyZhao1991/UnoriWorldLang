// Piecewise-linear reconstruction from signed scalar samples. Negative is
// solid. Each tetrahedron contributes an ordered polygon of 0, 3 or 4 points.
pub struct Tetra {a:vec3,b:vec3,c:vec3,d:vec3}
pub struct Patch {a:vec3,b:vec3,c:vec3,d:vec3,faces:i32}
/// Slots 0..5 per cube use all permutations of the three positive axis
/// steps. Adjacent cubes and adjacent tiles share the same face diagonal.
pub fn lattice(slot:i32,side:i32,origin:vec3,pitch:f32)->Tetra{
  let cell=slot/6
  let order=slot%6
  let i=vec3(f32(cell%side),f32((cell/side)%side),f32(cell/(side*side)))
  let x=vec3(1.0,0.0,0.0)
  let y=vec3(0.0,1.0,0.0)
  let z=vec3(0.0,0.0,1.0)
  let first=if order<2{x}else{if order<4{y}else{z}}
  let last=if order%2==0{if order<4{z}else{y}}else{if order<2{y}else{x}}
  let opposite=i+vec3(1.0)
  return Tetra{a:origin+pitch*i,b:origin+pitch*(i+first),
    c:origin+pitch*(opposite-last),d:origin+pitch*opposite}
}
// Always start at the negative endpoint. Canonical ordering avoids two
// different roundings at a shared edge. Zero belongs to the exterior.
// The open interval prevents exact vertex hits from producing zero-area
// active faces. Quantization is one part in 65536 of the edge length.
fn crossing(a:vec4,b:vec4)->vec3{
  let lo=if a.w<0.0{a}else{b}
  let hi=if a.w<0.0{b}else{a}
  let t=clamp(round((-lo.w/(hi.w-lo.w))*65536.0),1.0,65535.0)/65536.0
  return lo.xyz+(hi.xyz-lo.xyz)*t
}
fn positive(a:vec4,b:vec4,c:vec4,d:vec4)->bool{
  let orientation=dot(cross(b.xyz-a.xyz,c.xyz-a.xyz),d.xyz-a.xyz)
  return (orientation>0.0)==(a.w<0.0)
}
fn single(a:vec4,b:vec4,c:vec4,d:vec4)->Patch{
  let u=crossing(a,b)
  let v=crossing(a,c)
  let w=crossing(a,d)
  if positive(a,b,c,d){return Patch{a:u,b:v,c:w,d:u,faces:1}}
  return Patch{a:u,b:w,c:v,d:u,faces:1}
}
fn pair(a:vec4,b:vec4,c:vec4,d:vec4)->Patch{
  let u=crossing(a,c)
  let v=crossing(b,c)
  let w=crossing(b,d)
  let z=crossing(a,d)
  if positive(a,b,c,d){return Patch{a:u,b:z,c:w,d:v,faces:2}}
  return Patch{a:u,b:v,c:w,d:z,faces:2}
}
/// Inputs are the four relative values (field minus isovalue), in vertex
/// order. Supply a nondegenerate tetrahedron in either orientation.
/// Read faces as (a,b,c), then (a,c,d). Normals face increasing values.
pub fn cut(t:Tetra,values:vec4)->Patch{
  let a=vec4(t.a,values.x)
  let b=vec4(t.b,values.y)
  let c=vec4(t.c,values.z)
  let d=vec4(t.d,values.w)
  let ab=(a.w<0.0)==(b.w<0.0)
  let ac=(a.w<0.0)==(c.w<0.0)
  let ad=(a.w<0.0)==(d.w<0.0)
  if ab{
    if ac{
      if ad{return Patch{a:t.a,b:t.a,c:t.a,d:t.a,faces:0}}
      return single(d,a,b,c)
    }
    if ad{return single(c,a,b,d)}
    return pair(a,b,c,d)
  }
  if ac{
    if ad{return single(b,a,c,d)}
    return pair(a,c,b,d)
  }
  if ad{return pair(a,d,b,c)}
  return single(a,b,c,d)
}
/// Four slots per patch. The second triangle collapses for a triangle
/// section and both collapse for a uniform-sign tetrahedron.
pub fn corner(p:Patch,k:i32)->vec3{
  if k==0{return p.a}
  if k==1{return p.b}
  if k==2{return p.c}
  return p.d
}
/// Reusable mesh for material displacement. Place by translation only.
/// uv.x encodes the local tetrahedron, uv.y the corner. Keep all slots.
pub fn carrier(side:i32,pitch:f32){
  require(side>=1 && side<=22 && pitch>0.0,"invalid isosurface tile")
  let normal=vec3(0.0,0.0,1.0)
  for i in 0..6*side*side*side{
    let t=lattice(i,side,vec3(0.0),pitch)
    let a=vert_full(t.a,normal,vec2(f32(i),0.0))
    let b=vert_full(t.b,normal,vec2(f32(i),1.0))
    let c=vert_full(t.d,normal,vec2(f32(i),2.0))
    let d=vert_full(t.c,normal,vec2(f32(i),3.0))
    quad(a,b,c,d)
  }
  seal()
  displaced(1.733*pitch,1.733*pitch)
}
