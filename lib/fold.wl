// A cubic with two distinct stationary points is affine-equivalent to
// h(x) = x*x*(3-2*x). The critical parameters and values are both 0,1.
pub const THREE:i32=0
pub const REPEATED:i32=1
pub const OUTSIDE:i32=2
pub const UNRESOLVED:i32=3

pub struct Roots {
  origin:f32=0.0, offset:vec3=vec3(0.0), status:i32=UNRESOLVED
}

/// Evaluate the polynomial on the full real line, including outer branches.
pub fn cubic(x:f32)->f32{return x*x*(3.0-2.0*x)}
pub fn derivative(x:f32)->f32{return 6.0*x*(1.0-x)}

fn uncertain(x:f32)->bool{
  let m=bits(x)&0x7fffffff
  return m>=0x7f800000 || (m>0 && m<0x00800000)
}

// Newton on the monotone small branch of 3s - 4s^3 = r.
// Here 0 <= r <= sqrt(1/2), so the derivative is always above 2.
fn improve(s:f32,r:f32)->f32{
  let q=4.0*s*s
  return s+(r-s*(3.0-q))/(3.0-3.0*q)
}

/// Directed distances to a target y between critical values a and b.
/// For a < b use inverse(y-a,b-y). For a > b use inverse(a-y,y-b).
/// Negative distances give OUTSIDE. Two zeros, a subnormal, a nonfinite
/// operand or an unresolvable local scale give UNRESOLVED.
/// Keep offsets local to the nearer endpoint. Adding origin immediately
/// can round two different roots to the same f32. Invalid results carry
/// zero placeholders. Zero at one endpoint gives a double root.
pub fn inverse(left:f32,right:f32)->Roots{
  if uncertain(left) || uncertain(right){return Roots{}}
  if left<0.0 || right<0.0{return Roots{status:OUTSIDE}}
  if left==0.0 && right==0.0{return Roots{}}
  if left==0.0{return Roots{offset:vec3(0.0,0.0,1.5),status:REPEATED}}
  if right==0.0{return Roots{origin:1.0,offset:vec3(-1.5,0.0,0.0),status:REPEATED}}

  // sqrt before division preserves tiny ratios. Scaling by the larger
  // distance avoids overflow of left+right, including two maximal f32s.
  let ratio=sqrt(min(left,right))/sqrt(max(left,right))
  let r=ratio/sqrt(1.0+ratio*ratio)
  // For s = sin(asin(r)/3), interpolate s/r at r² = 0 and 1/2.
  let guess=r*(0.3333333333+0.065384141*r*r)
  let s=improve(improve(guess,r),r)
  if s<1.17549435e-38{return Roots{}}
  // For h(z)=r² the near pair is s² ± sqrt(3)s cos(asin(r)/3).
  // Vieta gives the third root. Reflect and reverse at the far end.
  let a=s*s
  let b=s*sqrt(3.0*(1.0-a))
  let z=vec3(a-b,a+b,1.5-2.0*a)
  if left>right{return Roots{origin:1.0,offset: -z.zyx,status:THREE}}
  return Roots{offset:z,status:THREE}
}


/// Slopes of the normalized cubic, in the same order as the offsets.
/// Reflection preserves the derivative and keeps both near roots local.
pub fn slopes(roots:Roots)->vec3{
  let q=roots.offset*(1.0-2.0*roots.origin)
  return vec3(derivative(q.x),derivative(q.y),derivative(q.z))
}
