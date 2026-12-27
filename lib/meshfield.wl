// Stream closed triangle meshes into either channel of a centred signed
// distance lattice. Negative is inside. Cell counts exclude the last node.
@option(1)
pub const NX:i32=16
@option(1)
pub const NY:i32=16
@option(1)
pub const NZ:i32=16
@option(0.000001)
pub const PITCH:f32=0.125
@option(0)
pub const PAD_ROWS:i32=0
const W:i32=NX+1
const H:i32=NY+1
const ROWS:i32=H*(NZ+1)+PAD_ROWS
const N:i32=W*H*(NZ+1)
pub const LOW:vec3= -0.5*PITCH*vec3(f32(NX),f32(NY),f32(NZ))
// xy = two signed fields. zw = closest squared distance and ray parity
// while building one endpoint. Scratch channels clear on publication.
state data:[vec4;W*ROWS]=[vec4(0.0);W*ROWS]
state faces:i32= -1

fn length2(v:vec3)->f32{return dot(v,v)}
pub fn segment2(p:vec3,a:vec3,b:vec3)->f32{
  let edge=b-a
  let q=p-a
  let d=length2(edge)
  if d==0.0{return length2(q)}
  return length2(q-edge*saturate(dot(q,edge)/d))
}
fn distanceUnder(p:vec3,a:vec3,b:vec3,c:vec3,n:vec3,n2:f32)->f32{
  let q=p-a
  if n2>0.0 && dot(n,cross(b-a,q))>=0.0 &&
     dot(n,cross(c-b,p-b))>=0.0 && dot(n,cross(a-c,p-c))>=0.0{
    let h=dot(q,n)
    return h*h/n2
  }
  return min(segment2(p,a,b),min(segment2(p,b,c),segment2(p,c,a)))
}
/// Squared distance to a closed triangle, including its edges and vertices.
pub fn triangle2(p:vec3,a:vec3,b:vec3,c:vec3)->f32{
  let n=cross(b-a,c-a)
  return distanceUnder(p,a,b,c,n,length2(n))
}
fn det(a:vec2,b:vec2)->f32{return a.x*b.y-a.y*b.x}
fn owned(d:f32,a:vec2,b:vec2)->bool{
  if d!=0.0{return d>0.0}
  return b.y>a.y || (b.y==a.y && b.x<a.x)
}
// Start with counter-clockwise projection. Evaluate both incident faces
// at identical endpoints relative to q. Reversing the edge negates the
// determinant; the top-left tie rule assigns an exact edge to one side.
fn column(q:vec2,a:vec3,b:vec3,c:vec3)->vec2{
  let u=det(b.xy-q,c.xy-q)
  if !owned(u,b.xy,c.xy){return vec2(0.0)}
  let v=det(c.xy-q,a.xy-q)
  if !owned(v,c.xy,a.xy){return vec2(0.0)}
  let w=det(a.xy-q,b.xy-q)
  if !owned(w,a.xy,b.xy){return vec2(0.0)}
  let sum=u+v+w
  if sum==0.0{return vec2(0.0)}
  return vec2((u*a.z+v*b.z+w*c.z)/sum,1.0)
}
/// (z, hit). For +Z parity, toggle iff hit==1 and z is above the query.
pub fn crossing(q:vec2,a:vec3,b:vec3,c:vec3)->vec2{
  let area=det(b.xy-a.xy,c.xy-a.xy)
  if area==0.0{return vec2(0.0)}
  if area<0.0{return column(q,a,c,b)}
  return column(q,a,b,c)
}
pub fn begin(){
  faces=0
  for i in 0..N{data[i].z=1.0e30;data[i].w=0.0}
}
/// Pass one mesh triangle in common lattice coordinates. A zero-area
/// triangle contributes neither a boundary nor an intersection.
pub fn face(a:vec3,b:vec3,c:vec3){
  if faces<0{return}
  let n=cross(b-a,c-a)
  let n2=length2(n)
  if n2==0.0{return}
  faces+=1
  let lo=min(a,min(b,c))
  let hi=max(a,max(b,c))
  for y in 0..H{
    let py=LOW.y+PITCH*f32(y)
    for x in 0..W{
      let q=vec2(LOW.x+PITCH*f32(x),py)
      let offset=q-clamp(q,lo.xy,hi.xy)
      let lower=dot(offset,offset)
      let ray=if lower==0.0{crossing(q,a,b,c)}else{vec2(0.0)}
      for z in 0..NZ+1{
        let k=x+W*(y+H*z)
        let pz=LOW.z+PITCH*f32(z)
        if ray.y>0.0 && ray.x>pz{data[k].w=1.0-data[k].w}
        let dz=pz-clamp(pz,lo.z,hi.z)
        if lower+dz*dz<data[k].z {
          data[k].z=min(data[k].z,distanceUnder(vec3(q,pz),a,b,c,n,n2))
        }
      }
    }
  }
}
/// Publish as x (false) or y (true). Reject an empty stream. Begin a
/// fresh stream for each endpoint. Closedness is a caller precondition.
pub fn finish(target:bool)->bool{
  if faces<0{return false}
  if faces==0{
    for i in 0..N{data[i].z=0.0;data[i].w=0.0}
    faces= -1
    return false
  }
  for i in 0..N{
    let d=sqrt(data[i].z)*(1.0-2.0*data[i].w)
    if target{data[i].y=d}else{data[i].x=d}
    data[i].z=0.0
    data[i].w=0.0
  }
  faces= -1
  return true
}
fn nodeIndex(p:vec3)->vec2{
  let q=clamp(round((p-LOW)/PITCH),vec3(0.0),vec3(f32(NX),f32(NY),f32(NZ)))
  return vec2(q.x,q.y+f32(H)*q.z)
}
/// Nearest node, CPU. Use a lattice node position as the argument.
pub fn node(p:vec3)->vec2{
  let i=nodeIndex(p)
  return data[i32(i.x)+W*i32(i.y)].xy
}
/// Nearest node, material stage. For exact binary texel coordinates use
/// powers of two for NX and ROWS-1 (see PAD_ROWS).
pub fn read(p:vec3)->vec2{
  let uv=nodeIndex(p)/vec2(f32(NX),f32(ROWS-1))
  return sample_field(data,W,uv).xy
}
