// Closed oriented boxes in one Cartesian frame. The stored f32 centre,
// half widths and quaternion components are the input data. The rotation
// is the direction q/|q| of a near-unit quaternion, not a scaled box.
// Only a certified common support plane can generate a positive patch.
// status 7: invalid size, nonfinite centre or |q.q - 1| > 1e-5.
// status 13: unsupported arithmetic range, uncertain separation or patch.
// FACE supplies local axes 1..3, world normal A -> B and full thicknesses.
use geo from "std/spatial"

pub const INVALID:i32=7
pub const UNRESOLVED:i32=13
pub struct Box {center:vec3,half:vec3,rot:quat=NO_ROTATION}
pub struct Relation {
  kind:i32=-1,status:i32=0,area:f32=0.0,
  axis:i32=0,otherAxis:i32=0,normal:vec3=vec3(0.0),
  widthA:f32=0.0,widthB:f32=0.0
}
fn largest(v:vec3)->f32{return max(abs(v.x),max(abs(v.y),abs(v.z)))}
fn value(v:vec3,i:i32)->f32{
  if i==0{return v.x}
  if i==1{return v.y}
  return v.z
}
fn basis(i:i32)->vec3{
  if i==0{return vec3(1.0,0.0,0.0)}
  if i==1{return vec3(0.0,1.0,0.0)}
  return vec3(0.0,0.0,1.0)
}
fn finite(v:f32)->bool{return (bits(v)&0x7fffffff)<0x7f800000}
fn magnitude(q:quat)->f32{return dot(q.xyz,q.xyz)+q.w*q.w}
pub fn valid(b:Box)->bool{
  let c=b.center
  let h=b.half
  return finite(c.x)&&finite(c.y)&&finite(c.z)&&geo.positive(h.x)&&geo.positive(h.y)&&geo.positive(h.z)&&
    abs(magnitude(b.rot)-1.0)<=0.00001
}
pub fn surface(b:Box)->f32{
  let h=b.half
  return 8.0*(h.x*h.y+h.y*h.z+h.z*h.x)
}

struct Frame {x:vec3,y:vec3,z:vec3,h:vec3,q:quat}
fn direction(q:quat,e:vec3)->vec3{
  let t=2.0*cross(q.xyz,e)
  return e+(q.w*t+cross(q.xyz,t))/magnitude(q)
}
fn frame(b:Box)->Frame{
  let q=b.rot
  return Frame{x:direction(q,basis(0)),y:direction(q,basis(1)),z:direction(q,basis(2)),h:b.half,q:q}
}
fn axis(f:Frame,i:i32)->vec3{
  if i==0{return f.x}
  if i==1{return f.y}
  return f.z
}
fn radius(f:Frame,n:vec3)->f32{
  return dot(f.h,abs(vec3(dot(n,f.x),dot(n,f.y),dot(n,f.z))))
}

// Boundary predicates. Make each rounding point observable on both
// backends. A bounded expansion carries the exact sum or reports failure.
// Never treat a discarded low term as proof of equality.
fn rounded(x:f32)->f32{
  let b=bits(x)
  let e=(b>>23)&255
  return from_bits(b&((-e)>>31))
}
struct Sum {parts:vec4=vec4(0.0),ok:bool=true}
// FastTwoSum, ordered by magnitude. Match the existing rounding points.
fn leading(u:f32,v:f32)->vec3{
  let a=if abs(v)>abs(u){v}else{u}
  let b=if abs(v)>abs(u){u}else{v}
  let y=rounded(a+b)
  return vec3(a,b,y)
}
fn trailing(v:vec3)->f32{return rounded(v.y-rounded(v.z-v.x))}
fn merge(u:f32,v:f32)->vec2{
  let h=leading(u,v)
  return vec2(h.z,trailing(h))
}
fn add(s:Sum,x:f32)->Sum{
  var v=s.parts
  var t=x
  for k in 0..4{
    let p=leading(v.x,t)
    t=trailing(p)
    v=vec4(v.yzw,p.z)
  }
  return Sum{parts:v,ok:s.ok&&t==0.0}
}
// Exact two-term products in the guarded exponent range. Split the
// 24-bit significands into high and low 12-bit groups.
fn product(x:f32,y:f32)->vec2{
  let a=from_bits(bits(x)&0xfffff000)
  let b=from_bits(bits(y)&0xfffff000)
  let u=rounded(x-a)
  let v=rounded(y-b)
  let p=rounded(x*y)
  let r=rounded(p-rounded(a*b))
  let t=rounded(r-rounded(u*b))
  return vec2(p,rounded(rounded(u*v)-rounded(t-rounded(a*v))))
}
fn pair(s:Sum,x:f32,y:f32)->Sum{
  let p=product(x,y)
  return add(add(s,p.x),p.y)
}
fn triple(s:Sum,x:f32,y:f32,z:f32)->Sum{
  let p=product(x,y)
  return pair(pair(s,p.x,z),p.y,z)
}
// 2 means an unresolved sign. In particular, an approximate
// cancellation cannot certify a shared support plane.
fn signOf(s:Sum)->i32{
  if !s.ok{return 2}
  // Previously accumulated tails can become as large as the leading
  // limb after cancellation. Fold from low to high before testing zero.
  let p=s.parts
  let normalized=add(add(add(add(Sum{},p.w),p.z),p.y),p.x)
  if !normalized.ok{return 2}
  var v=normalized.parts
  for i in 0..4{
    if abs(v.x)>4.0*largest(v.yzw){
      return if v.x>0.0{1}else{-1}
    }
    v=v.yzwx
  }
  if v.x==0.0&&v.y==0.0&&v.z==0.0&&v.w==0.0{return 0}
  return 2
}
fn supported(x:f32)->bool{
  // Allow zero and [2^-30,2^50] in magnitude. At most two rotation
  // factors enter a lifted product: even 2^(-53*3+48) remains normal.
  let m=bits(x)&0x7fffffff
  return m==0||(m>=0x30800000&&m<=0x58800000)
}
fn supported3(x:vec3)->bool{return supported(x.x)&&supported(x.y)&&supported(x.z)}

// Identify an exactly Cartesian local axis by q e_i = +/- e_k q.
// Multiplication by a basis vector is a signed permutation.
fn cardinal(f:Frame,i:i32)->i32{
  let q=f.q
  let e=basis(i)
  let l=q.w*e+cross(q.xyz,e)
  for k in 0..3{
    let t=if value(axis(f,i),k)>0.0{1}else{-1}
    let d=basis(k)*f32(t)
    let r=q.w*d+cross(d,q.xyz)
    if l.x==r.x&&l.y==r.y&&l.z==r.z&&value(q.xyz,i)==dot(q.xyz,d){return t*(k+1)}
  }
  return 0
}
// Row of the linear map b -> conjugate(a)*b.
fn row(a:quat,i:i32)->vec4{
  if i==0{return vec4(a.w,a.z,-a.y,-a.x)}
  if i==1{return vec4(-a.z,a.w,a.x,-a.y)}
  if i==2{return vec4(a.y,-a.x,a.w,-a.z)}
  return vec4(a.xyz,a.w)
}
fn cancels(x:vec4,y:vec4,q:quat)->bool{
  var a=x
  var b=y
  var v=vec4(q.xyz,q.w)
  var s=Sum{}
  for k in 0..4{
    s=pair(pair(s,a.x,v.x),b.x,v.x)
    a=a.yzwx
    b=b.yzwx
    v=v.yzwx
  }
  return signOf(s)==0
}
// In A's basis, relative rotation R maps e_j to sign*e_i iff
// R e_j = sign*e_i R in quaternion algebra. Each component constraint
// reduces to one or two signed rows. No angular tolerance proves a tie.
fn parallel(a:Frame,b:Frame,i:i32,j:i32,sign:f32)->bool{
  let ca=cardinal(a,i)
  if ca!=0{return abs(ca)==abs(cardinal(b,j))}
  let x=row(a.q,i)
  let y=row(a.q,(i+1)%3)
  let z=row(a.q,(i+2)%3)
  let w=row(a.q,3)
  if i==j{
    if sign>0.0{return cancels(y,vec4(0.0),b.q)&&cancels(z,vec4(0.0),b.q)}
    return cancels(x,vec4(0.0),b.q)&&cancels(w,vec4(0.0),b.q)
  }
  if j==(i+1)%3{return cancels(x,-sign*y,b.q)&&cancels(z,sign*w,b.q)}
  return cancels(x,-sign*z,b.q)&&cancels(y,-sign*w,b.q)
}

fn order(a:f32,b:f32)->i32{return if a>b{1}else{if a<b{-1}else{0}}}
// Four supported scalars. Each addition grows the occupied prefix by
// at most one word. A two-term sum has the sign of a single comparison.
fn planeSign(y:f32,x:f32,p:f32,r:f32)->i32{
  let d=merge(y,-x)
  let h=merge(d.x,-p)
  if d.y==0.0&&h.y==0.0{return order(h.x,r)}
  let e=merge(d.y,h.y)
  let z=merge(h.x,-r)
  if z.y==0.0&&e.y==0.0{return order(z.x,-e.x)}
  let c=merge(e.x,z.y)
  let f=merge(e.y,c.y)
  return signOf(Sum{parts:vec4(z.x,c.x,f.x,f.y)})
}

// Evaluate (b.center-a.center).n - (p+r) after clearing |q|^2.
// A power-of-two lift keeps even the low parts of triple products normal.
fn plane(a:Box,b:Box,f:Frame,i:i32,p:f32,r:f32)->i32{
  let k=cardinal(f,i)
  if k!=0{
    let t=if k>0{1.0}else{-1.0}
    let x=value(a.center,abs(k)-1)*t
    let y=value(b.center,abs(k)-1)*t
    return planeSign(y,x,p,r)
  }
  let j=(i+1)%3
  let l=(i+2)%3
  let x=value(f.q.xyz,i)
  let y=value(f.q.xyz,j)
  let z=value(f.q.xyz,l)
  let w=f.q.w
  var s=Sum{}
  let lift=281474976710656.0
  for t in 0..4{
    var u=if t==0{b.center}else{-a.center}
    if t>1{u=vec3(0.0)}
    let c=if t==2{-p}else{if t==3{-r}else{value(u,i)}}
    let d=if t>1{c}else{-c}
    s=triple(s,x,x,c*lift)
    s=triple(s,w,w,c*lift)
    s=triple(s,y,y,d*lift)
    s=triple(s,z,z,d*lift)
    if t<2{
      let v=value(u,j)*(2.0*lift)
      let h=value(u,l)*(2.0*lift)
      s=triple(s,x,y,v)
      s=triple(s,w,z,v)
      s=triple(s,x,z,h)
      s=triple(s,w,y,-h)
    }
  }
  return signOf(s)
}
fn compare(a:Box,b:Box,f:Frame,i:i32,p:f32,r:f32)->i32{
  let delta=b.center-a.center
  let d=dot(delta,axis(f,i))
  // A nearly tangent translation can round to the opposite sign.
  // The absolute projection is the larger of the two signed ones.
  var x=a
  var y=b
  if d<0.0{x=b;y=a}
  let result=plane(x,y,f,i,p,r)
  if abs(d)>0.000008*largest(delta)||largest(delta)==0.0{return result}
  return max(result,plane(y,x,f,i,p,r))
}

// Green's theorem on the boundary of B in A's local plane. Integrate
// clamp(x,-hx,hx) dy only inside the horizontal strip |y|<=hy. Its
// derivative with respect to x is the indicator of A. Each edge has a
// closed form, including parallel, nearly parallel and coincident edges.
fn perp(u:vec2)->vec2{return vec2(-u.y,u.x)}
fn edge(p:vec2,q:vec2,h:vec2)->f32{
  let low=clamp(p.y,-h.y,h.y)
  let high=clamp(q.y,-h.y,h.y)
  if low==high{return 0.0}
  let a=p.x+(q.x-p.x)*((low-p.y)/(q.y-p.y))
  let b=p.x+(q.x-p.x)*((high-p.y)/(q.y-p.y))
  let l=min(a,b)
  let r=max(a,b)
  let u=clamp(l,-h.x,h.x)
  let v=clamp(r,-h.x,h.x)
  var mean=0.5*(u+v)
  if v>u{
    // Exact trapezoid plus the two constant tails clipped off it.
    let imbalance=(max(0.0,r-h.x)-max(0.0,-h.x-l))/(r-l)
    mean+=0.5*(v-u)*imbalance
  }
  return (high-low)*mean
}
fn patch(a:Frame,b:Frame,i:i32,j:i32,d:vec3,aligned:bool,guard:f32)->f32{
  let u=axis(a,(i+1)%3)
  let v=axis(a,(i+2)%3)
  let w=axis(b,(j+1)%3)
  let offset=vec2(dot(d,u),dot(d,v))
  let h=vec2(value(a.h,(i+1)%3),value(a.h,(i+2)%3))
  let k=vec2(value(b.h,(j+1)%3),value(b.h,(j+2)%3))
  let t=normalize(vec2(dot(w,u),dot(w,v)))
  if aligned{
    let e=if abs(t.x)>abs(t.y){k}else{k.yx}
    let span=min(2.0*min(h,e),h+e-abs(offset))
    if min(span.x,span.y)<=guard{return 0.0}
    return span.x*span.y
  }
  let x=k.x*t
  let y=k.y*perp(t)
  let p=offset-x-y
  let q=offset+x-y
  let r=offset+x+y
  let s=offset-x+y
  return (edge(p,q,h)+edge(r,s,h))+(edge(q,r,h)+edge(s,p,h))
}

// Separate on the six face normals and nine edge cross-products. Once a
// common axis is proven, every remaining edge cross-product is parallel
// to an existing face normal. Equalities then count independent contacts.
fn ready(b:Box)->bool{
  return supported3(b.center)&&supported3(b.half)&&supported3(b.rot.xyz)&&supported(b.rot.w)
}
pub fn relate(a:Box,b:Box)->Relation{
  if !valid(a)||!valid(b){return Relation{status:INVALID}}
  let unknown=Relation{status:UNRESOLVED}
  if !ready(a)||!ready(b){return unknown}
  let fa=frame(a)
  let fb=frame(b)
  let delta=b.center-a.center
  let scale=max(largest(delta),max(largest(a.half),largest(b.half)))
  // This band only requests additional predicates. It never closes a gap.
  let guard=0.000008*scale
  var shared=0
  var touching=0
  var ia=0
  var ib=0
  var doubt=false
  var contains=0
  var uncertain=false
  for side in 0..2{
    var f=fa
    var g=fb
    if side==1{f=fb;g=fa}
    var encloses=true
    var borderline=false
    for i in 0..3{
      let n=axis(f,i)
      let distance=abs(dot(delta,n))
      let h=value(f.h,i)
      let support=radius(g,n)
      let gap=distance-(h+support)
      if gap>guard{return Relation{kind:geo.APART}}
      var mate= -1
      for j in 0..3{
        let m=axis(g,j)
        if largest(cross(n,m))>0.000004{continue}
        let sign=if dot(n,m)>0.0{1.0}else{-1.0}
        if parallel(f,g,i,j,sign){mate=j;break}
      }
      if side==0&&mate>=0{shared+=1}
      if gap>= -guard{
        if mate<0{doubt=true}
        else{
          let test=compare(a,b,f,i,h,value(g.h,mate))
          if test==1{return Relation{kind:geo.APART}}
          if test==2{doubt=true}
          if test==0&&side==0{touching+=1;ia=i;ib=mate}
        }
      }
      let outside=distance+support-h
      if outside>guard{encloses=false}
      else if outside>= -guard{
        if mate<0{borderline=true}
        else{
          let test=compare(a,b,f,i,h,-value(g.h,mate))
          if test==1{encloses=false}
          if test==2{borderline=true}
        }
      }
    }
    if encloses{
      if borderline{uncertain=true}
      else{contains+=side+1}
    }
  }
  if shared==0{
    for i in 0..3{
      for j in 0..3{
        let n=cross(axis(fa,i),axis(fb,j))
        let gap=abs(dot(delta,n))-radius(fa,n)-radius(fb,n)
        if gap>guard{return Relation{kind:geo.APART}}
        if gap>= -guard{doubt=true}
      }
    }
  }
  if doubt{return unknown}
  if touching==3{return Relation{kind:geo.POINT}}
  if touching==2{return Relation{kind:geo.EDGE}}
  if touching==1{
    let n=axis(fa,ia)
    if abs(dot(n,delta))<=0.000008*largest(delta){return unknown}
    let area=patch(fa,fb,ia,ib,delta,shared==3,guard)
    if !geo.positive(area)||area<=guard*scale{return unknown}
    return Relation{kind:geo.FACE,axis:ia+1,otherAxis:ib+1,area:area,
      normal:if dot(n,delta)>0.0{n}else{-n},widthA:2.0*value(fa.h,ia),widthB:2.0*value(fb.h,ib)}
  }
  if uncertain{return unknown}
  if contains==3{return Relation{kind:geo.COINCIDENT}}
  if contains==2{return Relation{kind:geo.INSIDE}}
  if contains==1{return Relation{kind:geo.CONTAINS}}
  return Relation{kind:geo.OVERLAP}
}
