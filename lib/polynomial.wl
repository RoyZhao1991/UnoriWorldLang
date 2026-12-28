// Distinct real roots of a polynomial of degree at most three.
// Coefficients are ordered by increasing powers of x.
use fold from "std/fold"
pub const OK:i32=0
pub const REPEATED:i32=1
pub const ALL:i32=2
pub const UNRESOLVED:i32=3
pub struct Roots {points:vec3=vec3(0.0),count:i32=0,status:i32=UNRESOLVED}

fn usable(x:f32)->bool{
  let m=bits(x)&0x7fffffff
  return m==0 || (m>=0x00800000 && m<0x7f800000)
}
fn single(x:f32,status:i32)->Roots{
  if !usable(x){return Roots{}}
  return Roots{points:vec3(x,0.0,0.0),count:1,status:status}
}
fn pair(x:f32,y:f32,status:i32)->Roots{
  if !usable(x) || !usable(y) || x==y{return Roots{}}
  return Roots{points:vec3(min(x,y),max(x,y),0.0),count:2,status:status}
}
fn triple(x:f32,y:f32,z:f32)->Roots{
  let p=min(x,y)
  let q=max(x,y)
  let a=min(p,z)
  let b=max(p,min(z,q))
  let d=max(q,z)
  if !usable(a) || !usable(b) || !usable(d) || a>=b || b>=d{return Roots{}}
  return Roots{points:vec3(a,b,d),count:3,status:OK}
}

// Make the rounding points in error-free transforms observable. The
// integer exponent check also makes flushing subnormals explicit on both
// targets. An algebraic simplification of (x+y)-x loses the error term.
fn rounded(x:f32)->f32{
  let b=bits(x)
  let e=(b>>23)&255
  return from_bits(b&((-e)>>31))
}
// A 12+12 significand split recovers the low part of a rounded product.
// Near ties require a separate range check before relying on exactness.
fn tail(x:f32,y:f32)->f32{
  let a=from_bits(bits(x)&0xfffff000)
  let b=from_bits(bits(y)&0xfffff000)
  let u=rounded(x-a)
  let v=rounded(y-b)
  let d=rounded(rounded(x*y)-a*b)
  return rounded(u*v)-rounded(rounded(d-u*b)-a*v)
}
fn exact(x:f32,y:f32)->bool{
  return x==0.0 || y==0.0 || (abs(x*y)>1.0e-22 && tail(x,y)==0.0)
}
fn clean(x:f32,y:f32)->bool{
  let d=rounded(x-y)
  if abs(x)>=abs(y){return d-x== -y}
  return d+y==x
}

fn quadratic(c:f32,b:f32,a:f32)->Roots{
  if a==0.0{
    if b==0.0{return Roots{status:if c==0.0{ALL}else{OK}}}
    let x= -c/b
    if x==0.0 && c!=0.0{return Roots{}}
    return single(x,OK)
  }
  if c==0.0{
    if b==0.0{return single(0.0,REPEATED)}
    return pair(0.0,-b/a,OK)
  }
  let u=b*b
  let v=4.0*a*c
  var d=u-v
  if abs(d)<=0.000001*(u+abs(v)){
    if max(u,abs(v))<1.0e-22{return Roots{}}
    d+=(tail(b,b)-tail(4.0*a,c))
  }
  if d<0.0{return Roots{status:OK}}
  if d==0.0{return single(-0.5*b/a,REPEATED)}
  if !usable(d){return Roots{}}
  let sign=if b<0.0{-1.0}else{1.0}
  let q= -0.5*(b+sign*sqrt(d))
  if q==0.0{return Roots{}}
  return pair(q/a,c/q,OK)
}
fn value(c:vec4,x:f32)->f32{return ((c.w*x+c.z)*x+c.y)*x+c.x}
fn slope(c:vec4,x:f32)->f32{return (3.0*c.w*x+2.0*c.z)*x+c.y}

// Normalized coefficients have magnitude <2, and |t|<=1 here. Raise
// the scale by an exact binary factor to keep tiny residuals normal
// even when cancellations erase the first 24 bits of the smallest term.
fn lifted(c:vec4)->vec4{return c*18446744073709551616.0}

// Evaluate at |x|<=1. For a large root, solve the reversed polynomial
// at 1/x. The bound is on backward error in the supplied coefficients.
fn valid(c:vec4,x:f32)->bool{
  if !usable(x) || x==0.0{return false}
  var p=lifted(c)
  var t=x
  if abs(x)>1.0{p=p.wzyx;t=1.0/x}
  let weight=value(abs(p),abs(t))
  return usable(t) && weight>0.0 && abs(value(p,t))<=0.00000035*weight
}
// Accumulate the low parts of the three Horner stages when cancellation
// would amplify the ordinary residual in a final Newton correction.
fn lost(a:f32,b:f32,total:f32)->f32{
  let t=rounded(total-a)
  return rounded(a-rounded(total-t))+rounded(b-t)
}
fn compensated(c:vec4,x:f32)->f32{
  let a=rounded(c.w*x)
  let b=rounded(a+c.z)
  let e=tail(c.w,x)+lost(a,c.z,b)
  let d=rounded(b*x)
  let f=rounded(d+c.y)
  let g=e*x+(tail(b,x)+lost(d,c.y,f))
  let h=rounded(f*x)
  let k=rounded(h+c.x)
  return k+(g*x+(tail(f,x)+lost(h,c.x,k)))
}
fn improve(c:vec4,x:f32)->f32{
  var p=lifted(c)
  var t=x
  if abs(x)>1.0{p=p.wzyx;t=1.0/x}
  let d=slope(p,t)
  if d==0.0{return x}
  var f=value(p,t)
  if abs(d*t)<0.25*value(abs(p),abs(t)){f=compensated(p,t)}
  let v=t-f/d
  if abs(x)>1.0 && v!=0.0{return 1.0/v}
  return v
}

// Float bit ranks order the negative and positive half-lines together.
// On a bracket containing a single real root, 32 halvings suffice even
// when the two stationary parameters lie many orders of magnitude apart.
fn rank(x:f32)->i32{
  if x<0.0{return -bits(-x)}
  return bits(abs(x))
}
fn bracket(c:vec4,lower:i32,upper:i32,rising:bool)->f32{
  let p=lifted(c)
  var lo=lower
  var hi=upper
  for i in 0..32{
    if lo+1>=hi{break}
    let m=(lo>>1)+(hi>>1)+(lo&hi&1)
    let x=if m<0{-from_bits(-m)}else{from_bits(m)}
    var f=0.0
    if abs(x)>1.0{
      f=value(p.wzyx,1.0/x)
      if x<0.0{f= -f}
    }else{f=value(p,x)}
    if f==0.0{return improve(c,x)}
    if (f<0.0)==rising{lo=m}else{hi=m}
  }
  let x=if hi<0{-from_bits(-hi)}else{from_bits(hi)}
  return improve(c,x)
}
fn isolated(c:vec4)->Roots{
  let negative=(c.x<0.0)==(c.w<0.0)
  let low=if negative{-0x7f7fffff}else{0}
  let high=if negative{0}else{0x7f7fffff}
  let x=bracket(c,low,high,c.w>0.0)
  if !valid(c,x){return Roots{}}
  return single(x,OK)
}

// On the discriminant boundary, certify exact low-degree identities.
// Rounding a small nonzero discriminant to zero cannot prove multiplicity.
fn boundary(p:vec4,D:f32,F:f32,G:f32)->Roots{
  let a=3.0*p.w
  let b=p.z
  let c=p.y
  let d=3.0*p.x
  if !exact(3.0,p.w) || !exact(3.0,p.x) || !exact(b,b) || !exact(a,c) ||
     !exact(b,c) || !exact(a,d) || !exact(c,c) || !exact(b,d){return Roots{}}
  if !clean(b*b,a*c) || !clean(b*c,a*d) || !clean(c*c,b*d){return Roots{}}
  if D==0.0 && F==0.0 && G==0.0{
    let x= -b/a
    if valid(p,x){return single(x,REPEATED)}
    return Roots{}
  }
  let left=4.0*D*G
  let right=F*F
  if max(abs(left),right)<1.0e-22{return Roots{}}
  let disc=(left-right)+(tail(4.0*D,G)-tail(F,F))
  if disc<0.0{return isolated(p)}
  if disc>0.0{return three(p,D,F)}
  if D<=0.0{return Roots{}}
  let x= -0.5*F/D
  if x==0.0{return Roots{}}
  let y= -(p.x/x)/(p.w*x)
  if !valid(p,x) || !valid(p,y){return Roots{}}
  return pair(x,y,REPEATED)
}

fn three(p:vec4,D:f32,F:f32)->Roots{
  if D<=0.0{return Roots{}}
  // Stable quadratic formula for the two stationary parameters.
  let k=if p.z<0.0{sqrt(D)-p.z}else{-sqrt(D)-p.z}
  if k==0.0{return Roots{}}
  let x=k/(3.0*p.w)
  let y=p.y/k
  let lo=min(x,y)
  let hi=max(x,y)
  // At a stationary point q, 9a P(q) = -2Dq - F. Both heights
  // have the same scale, which cancels in the normalized fold.
  let roots=fold.inverse(abs(2.0*D*lo+F),abs(2.0*D*hi+F))
  if !usable(lo) || !usable(hi) || lo>=hi{return Roots{}}
  var r=vec3(0.0)
  if roots.status==fold.THREE{
    let base=if roots.origin==0.0{lo}else{hi}
    r=vec3(base)+roots.offset*(hi-lo)
    // Recover the smallest magnitude through Vieta before translating
    // the other two roots back to a scale near the origin.
    let m=abs(r)
    if m.x<=min(m.y,m.z) && min(m.y,m.z)>0.0{r.x= -(p.x/r.y)/(p.w*r.z)}
    else if m.y<=min(m.x,m.z) && min(m.x,m.z)>0.0{r.y= -(p.x/r.x)/(p.w*r.z)}
    else if min(m.x,m.y)>0.0{r.z= -(p.x/r.x)/(p.w*r.y)}
  }
  var a=improve(p,r.x)
  var b=improve(p,r.y)
  var c=improve(p,r.z)
  // A widely separated branch can lose all significant bits in the
  // affine translation. Retry only the failed interval of monotonicity.
  let rising=p.w>0.0
  if a>=lo || !valid(p,a){a=bracket(p,-0x7f7fffff,rank(lo),rising)}
  if b<=lo || b>=hi || !valid(p,b){b=bracket(p,rank(lo),rank(hi),!rising)}
  if c<=hi || !valid(p,c){c=bracket(p,rank(hi),0x7f7fffff,rising)}
  if !(a<lo && lo<b && b<hi && hi<c){return Roots{}}
  if !valid(p,a) || !valid(p,b) || !valid(p,c){return Roots{}}
  return triple(a,b,c)
}

/// Coefficients in constant, linear, quadratic, cubic order. Only the first
/// count entries are roots. Invalid input or ambiguous multiplicity returns
/// UNRESOLVED with no points. The zero polynomial returns ALL.
pub fn real(c:vec4)->Roots{
  if !usable(c.x) || !usable(c.y) || !usable(c.z) || !usable(c.w){return Roots{}}
  let m=abs(c)
  let scale=max(max(m.x,m.y),max(m.z,m.w))
  if scale==0.0{return Roots{status:ALL}}
  let p=c/from_bits(bits(scale)&0x7f800000)
  if (c.x!=0.0 && p.x==0.0) || (c.y!=0.0 && p.y==0.0) ||
     (c.z!=0.0 && p.z==0.0) || (c.w!=0.0 && p.w==0.0) ||
     !usable(p.x) || !usable(p.y) || !usable(p.z) || !usable(p.w){return Roots{}}
  if p.w==0.0{return quadratic(p.x,p.y,p.z)}
  if p.x==0.0{
    let q=quadratic(p.y,p.z,p.w)
    if q.status==UNRESOLVED{return Roots{}}
    if q.count==0{return single(0.0,OK)}
    if q.count==1{
      if q.points.x==0.0{return single(0.0,REPEATED)}
      return pair(0.0,q.points.x,REPEATED)
    }
    if q.points.x==0.0 || q.points.y==0.0{return pair(q.points.x,q.points.y,REPEATED)}
    return triple(q.points.x,0.0,q.points.y)
  }
  // 3 times the discriminant equals 4DG - F^2.
  let a=3.0*p.w
  let b=p.z
  let d=3.0*p.x
  let D=b*b-a*p.y
  let F=b*p.y-a*d
  let G=p.y*p.y-b*d
  let disc=4.0*D*G-F*F
  let u=b*b+abs(a*p.y)
  let v=abs(b*p.y)+abs(a*d)
  let w=p.y*p.y+abs(b*d)
  // Bound first-order propagation separately when D, F and G nearly
  // cancel. A bound using only the sizes of the original terms can
  // discard a well-separated triple of roots far from the origin.
  let eps=0.0000019073486328125
  let error=eps*(4.0*(u*abs(G)+w*abs(D))+2.0*v*abs(F)+eps*(4.0*u*w+v*v))
  if (b==0.0 && p.y==0.0) || D< -0.000001*u || disc< -error{return isolated(p)}
  if disc>error{return three(p,D,F)}
  return boundary(p,D,F,G)
}

// Compiler checks on newly introduced coefficient arithmetic. Preserve
// parameter-only subexpressions as written, including their f32 rounding.
pub fn cleanSum(x:f32,y:f32)->bool{
  return usable(x) && usable(y) && usable(x+y) && clean(x,-y)
}
pub fn cleanProduct(x:f32,y:f32)->bool{
  if !usable(x) || !usable(y) || !usable(x*y){return false}
  if abs(x)==1.0 || abs(y)==1.0{return true}
  return exact(x,y)
}
pub fn cleanDivision(x:f32,y:f32)->bool{
  if y==0.0{return false}
  let q=x/y
  return cleanProduct(q,y) && q*y==x
}
/// Map the local variable back without collapsing distinct roots.
pub fn translate(localRoots:Roots,origin:f32)->Roots{
  if !usable(origin){return Roots{}}
  let n=localRoots.count
  if n==0{return localRoots}
  let p=localRoots.points+vec3(origin)
  if n==1{return single(p.x,localRoots.status)}
  if n==2{return pair(p.x,p.y,localRoots.status)}
  return triple(p.x,p.y,p.z)
}
