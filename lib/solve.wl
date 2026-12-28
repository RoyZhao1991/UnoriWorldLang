// One pure Newton step. Limits, equation evaluation and the next iteration
// belong to the caller. A vector derivative stores one column per input.
pub const SOLVED:i32=0
pub const CONTINUE:i32=1
pub const SINGULAR:i32=2
pub const INVALID:i32=3
pub const LIMIT:i32=4
pub const STALLED:i32=5

pub struct Jet1 {value:f32,dx:f32}
// Fused network evaluation. Existing public Jet1 programs keep their ABI.
pub struct Response1 {value:f32,dx:f32,valid:bool}
pub struct Response2 {value:vec2,dx:vec2,dy:vec2,valid:bool}
pub struct Jet2 {value:vec2,dx:vec2,dy:vec2}
pub struct Root1 {point:f32,residual:f32,det:f32,status:i32,iterations:i32}
pub struct Root2 {point:vec2,residual:vec2,det:f32,status:i32,iterations:i32,dx:vec2=vec2(0.0),dy:vec2=vec2(0.0)}

// Reject nonfinite data and subnormals, which some targets flush to zero.
fn usable(x:f32)->bool{
  let m=bits(x)&0x7fffffff
  return m==0 || (m>=0x00800000 && m<0x7f800000)
}
fn usable2(x:vec2)->bool{return usable(x.x) && usable(x.y)}
fn norm(x:vec2)->f32{return max(abs(x.x),abs(x.y))}
fn exponent(x:f32)->i32{return (bits(x)>>23)&255}

// Exact power-of-two rescaling. Do not form a potentially infinite ratio
// of scales or round a tiny nonzero determinant to a singular zero.
fn fits(x:f32,shift:i32)->bool{
  let e=exponent(x)
  return x==0.0 || (e>0 && e<255 && e+shift>0 && e+shift<255)
}
fn rescale(x:f32,shift:i32)->f32{
  if x==0.0{return 0.0}
  return from_bits((bits(x)&0x807fffff)|((exponent(x)+shift)<<23))
}

/// Evaluate both absolute tests at point. CONTINUE alone carries the next
/// point. The residual, derivative and iteration always refer to this step.
pub fn step1(point:f32,j:Jet1,tolerance:f32,iteration:i32)->Root1{
  var r=Root1{point:point,residual:j.value,det:j.dx,status:INVALID,iterations:iteration}
  if !usable(point) || !usable(j.value) || !usable(j.dx) ||
     !usable(tolerance) || tolerance<0.0 || iteration<0{return r}
  if j.dx==0.0{r.status=SINGULAR;return r}
  let correction=j.value/j.dx
  if !usable(correction) || (correction==0.0 && j.value!=0.0){return r}
  if abs(j.value)<=tolerance && abs(correction)<=tolerance{r.status=SOLVED;return r}
  let next=point-correction
  if !usable(next){return r}
  if next==point{r.status=STALLED;return r}
  r.status=CONTINUE
  r.point=next
  return r
}

/// Absolute infinity-norm tests on residual and Newton correction.
/// A singular or numerically rank-deficient Jacobian cannot certify a
/// solution, even at zero residual. INVALID also covers f32 range failure.
pub fn step2(point:vec2,j:Jet2,tolerance:f32,iteration:i32)->Root2{
  var r=Root2{point:point,residual:j.value,det:0.0,status:INVALID,iterations:iteration,dx:j.dx,dy:j.dy}
  if !usable2(j.dx) || !usable2(j.dy){return r}
  let magnitude=max(norm(j.dx),norm(j.dy))
  let e=exponent(magnitude)
  let unit=from_bits(max(e,1)<<23)
  let a=j.dx/unit
  let b=j.dy/unit
  let det=a.x*b.y-a.y*b.x
  let shift=2*(e-127)
  if !fits(det,shift){return r}
  r.det=rescale(det,shift)
  if !usable2(point) || !usable2(j.value) || !usable(tolerance) ||
     tolerance<0.0 || iteration<0{return r}

  // rcond_inf = |det A| / (||A||_inf ||adj A||_inf). Compare after
  // scaling so a change of units alone does not imply ill conditioning.
  let size=norm(abs(a)+abs(b))
  let adj=max(abs(b.y)+abs(b.x),abs(a.y)+abs(a.x))
  if abs(det)<=0.000003814697265625*size*adj{r.status=SINGULAR;return r}
  let residual=norm(j.value)
  if residual==0.0{r.status=SOLVED;return r}
  let k=exponent(residual)
  let v=j.value/from_bits(k<<23)
  let c=vec2(v.x*b.y-v.y*b.x,a.x*v.y-a.y*v.x)/det
  if !fits(c.x,k-e) || !fits(c.y,k-e){return r}
  let correction=vec2(rescale(c.x,k-e),rescale(c.y,k-e))
  if residual<=tolerance && norm(correction)<=tolerance{r.status=SOLVED;return r}
  let next=point-correction
  if !usable2(next){return r}
  if next.x==point.x && next.y==point.y{r.status=STALLED;return r}
  r.status=CONTINUE
  r.point=next
  return r
}
// Domain search is a list of numerical candidates, never a root count
// certificate. Store the signed determinant to preserve orientation.
pub const PARTIAL:i32=6
pub const TRUNCATED:i32=7
pub struct Candidates2 {
  a:vec3=vec3(0.0),b:vec3=vec3(0.0),c:vec3=vec3(0.0),d:vec3=vec3(0.0),
  count:i32=0,attempts:i32=0,failed:i32=0,outside:i32=0,merged:i32=0,
  overflow:i32=0,status:i32=PARTIAL,probe:i32=0,axis:vec2=vec2(0.0)
}
pub fn beginSearch(lo:vec2,hi:vec2,tolerance:f32,trials:i32)->Candidates2{
  if !usable2(lo) || !usable2(hi) || lo.x>=hi.x || lo.y>=hi.y ||
      !usable(tolerance) || tolerance<0.0 || trials<1 || trials>64{
    return Candidates2{status:INVALID}
  }
  return Candidates2{}
}
pub fn candidate(r:Candidates2,index:i32)->vec3{
  if index==0{return r.a}
  if index==1{return r.b}
  if index==2{return r.c}
  return r.d
}
fn inBox(p:vec2,lo:vec2,hi:vec2)->bool{
  return p.x>=lo.x && p.x<=hi.x && p.y>=lo.y && p.y<=hi.y
}
/// For three simple zeros on a cubic, the signed end slopes predict
/// the third zero. On a map this is only a proposal. Validate by solving
/// the original equations before admitting another branch.
pub fn proposal(r:Candidates2,lo:vec2,hi:vec2)->vec2{
  if r.probe==1{
    let m=max(abs(r.a.z),abs(r.b.z))
    let u=r.a.z/m
    let v=r.b.z/m
    if abs(u+v)>0.000001{
      let t=u/(u+v)
      let p=r.a.xy+(r.b.xy-r.a.xy)*t
      if usable2(p) && inBox(p,lo,hi){return p}
    }
  }
  // Centre, corners, edge centres, then a low-discrepancy sequence.
  let i=r.attempts
  let mid=0.5*lo+0.5*hi
  if i==0{return mid}
  if i==1{return lo}
  if i==2{return hi}
  if i==3{return vec2(lo.x,hi.y)}
  if i==4{return vec2(hi.x,lo.y)}
  if i==5{return vec2(lo.x,mid.y)}
  if i==6{return vec2(hi.x,mid.y)}
  if i==7{return vec2(mid.x,lo.y)}
  if i==8{return vec2(mid.x,hi.y)}
  let uv=fract(vec2(0.5)+vec2(0.754877666,0.569840291)*f32(i-8))
  return lo*(vec2(1.0)-uv)+hi*uv
}
// On the tangent to the stronger row, the remaining component is
// locally quadratic. Estimate its second zero from the change in signed
// area along that tangent. Both predictions are still tested by Newton.
fn weaker(r:Candidates2)->vec3{
  if abs(r.a.z)<abs(r.b.z){return r.a}
  return r.b
}
fn tangent(root:Root2)->vec2{
  let u=vec2(-root.dy.x,root.dx.x)
  let v=vec2(-root.dy.y,root.dx.y)
  let t=if norm(u)>norm(v){u}else{v}
  return t/norm(t)
}
pub fn offsetProbe(r:Candidates2,lo:vec2,hi:vec2)->vec2{
  let p=weaker(r).xy
  // Bound the offset on each axis, including very thin rectangles.
  let delta=r.axis*(0.00034526698/norm(r.axis/(hi-lo)))
  if inBox(p+delta,lo,hi){return p+delta}
  return clamp(p-delta,lo,hi)
}
pub fn partner(r:Candidates2,lo:vec2,hi:vec2,x:vec2,j:Jet2,fallback:vec2)->vec2{
  let w=weaker(r)
  let d=j.dx.x*j.dy.y-j.dx.y*j.dy.x
  let slope=d-w.z
  if !usable(slope) || slope==0.0{return fallback}
  let y=w.xy-(x-w.xy)*(2.0*(w.z/slope))
  if !usable2(y) || !inBox(y,lo,hi){return fallback}
  return y
}
// An already discovered, oppositely oriented zero on the intervening
// segment forbids a merge, even if the local inverse is poorly conditioned.
fn separated(list:Candidates2,q:vec3,p:vec2,tolerance:f32)->bool{
  let d=p-q.xy
  let scale=norm(d)
  if scale==0.0{return false}
  let axis=d/scale
  for i in 0..list.count{
    let r=candidate(list,i)
    if (q.z>0.0)!=(r.z>0.0){
      let diff=(r.xy-q.xy)/scale
      let t=dot(diff,axis)/dot(axis,axis)
      if t>0.0 && t<1.0 && norm(diff-t*axis)*scale<=tolerance{return true}
    }
  }
  return false
}
pub fn admit(list:Candidates2,root:Root2,lo:vec2,hi:vec2,tolerance:f32)->Candidates2{
  var r=list
  r.attempts+=1
  r.probe=if list.probe==1{2}else{0}
  if root.status!=SOLVED{r.failed+=1;return r}
  if !inBox(root.point,lo,hi){r.outside+=1;return r}
  for i in 0..list.count{
    let q=candidate(list,i)
    // Compare in residual units as well as input units. Near a fold the
    // weak axis can move by many ULPs without changing the f32 residual.
    // Cap the linear approximation at sqrt(f32 epsilon) of the box.
    let delta=q.xy-root.point
    let effect=root.dx*delta.x+root.dy*delta.y
    let extent=abs(hi-lo)
    let radius=max(vec2(2.0*tolerance),0.00034526698*extent)
    if (q.z>0.0)==(root.det>0.0) && abs(delta.x)<=radius.x && abs(delta.y)<=radius.y &&
        norm(effect)<=2.0*tolerance && !separated(list,q,root.point,tolerance){
      r.merged+=1
      return r
    }
  }
  let p=vec3(root.point,root.det)
  if r.count==0{r.a=p;r.axis=tangent(root)}
  else if r.count==1{
    r.b=p
    if abs(p.z)<=abs(r.a.z){r.axis=tangent(root)}
    r.probe=1
  }
  else if r.count==2{r.c=p;r.probe=0}
  else if r.count==3{r.d=p}
  else{r.overflow+=1;r.status=TRUNCATED;return r}
  r.count+=1
  return r
}
