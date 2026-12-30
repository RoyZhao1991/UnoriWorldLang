// Continuous intersection of closed positive-volume boxes or spheres translating
// along straight segments over t in [0,1]. All coordinates are f32 data.
// The author chooses object identity, time units, visibility and response.
use geo from "std/spatial"

pub const OK:i32=0
pub const INVALID:i32=7
pub const UNRESOLVED:i32=13
pub struct Interval {
  status:i32=0,hit:bool=false,initial:i32=-1,instant:bool=false,
  enter:vec2=vec2(0.0),leave:vec2=vec2(0.0),
  entryAxes:vec3=vec3(0.0),exitAxes:vec3=vec3(0.0)
}

fn exponent(x:f32)->i32{return (bits(x)>>23)&255}
fn low(x:f32)->i32{return if (bits(x)&0x7fffffff)==0{255}else{exponent(x)}}
fn tiny(v:vec3)->i32{return min(low(v.x),min(low(v.y),low(v.z)))}
fn large(v:vec3)->i32{return max(exponent(v.x),max(exponent(v.y),exponent(v.z)))}
fn stretch(x:f32,d:i32)->f32{
  if x==0.0{return x}
  return from_bits((bits(x)&0x807fffff)|((exponent(x)+d)<<23))
}
fn lane(v:vec3,i:i32)->f32{
  if i==0{return v.x}
  if i==1{return v.y}
  return v.z
}
fn basis(i:i32)->vec3{
  if i==0{return vec3(1.0,0.0,0.0)}
  if i==1{return vec3(0.0,1.0,0.0)}
  return vec3(0.0,0.0,1.0)
}

// A root r uses the original data (r.x-r.y)/(r.z-r.w), positive
// denominator. Compare by cross multiplication before returning time.
// For a normal x, |x| = mantissa * 2^(exponent-150). Reconstruct the
// requested signed base-2^24 digit of x*y in units of 2^-300.
// Each 12x12 product and each intermediate sum fits a signed i32.
fn digit(x:f32,y:f32,k:i32)->i32{
  let a=bits(x)
  let b=bits(y)
  let offset=k-exponent(x)-exponent(y)
  if offset<= -24||offset>=48||(a&0x7fffffff)==0||(b&0x7fffffff)==0{return 0}
  let p=a&4095
  let q=b&4095
  let u=((a>>12)&2047)|2048
  let v=((b>>12)&2047)|2048
  let middle=p*v+q*u
  let bottom=p*q+((middle&4095)<<12)
  let top=u*v+(middle>>12)+(bottom>>24)
  let word=bottom&0xffffff
  var d=0
  if offset<0 {d=(word<<(-offset))&0xffffff}
  else if offset<24 {d=((word>>offset)|(top<<(24-offset)))&0xffffff}
  else {d=top>>(offset-24)}
  return if (a^b)<0{ -d}else{d}
}
fn terms(a:vec4,b:vec4,k:i32)->i32{
  return digit(a.x,b.z,k)-digit(a.x,b.w,k)-digit(a.y,b.z,k)+digit(a.y,b.w,k)
}
fn first(x:vec4)->i32{return min(min(low(x.x),low(x.y)),min(low(x.z),low(x.w)))}
fn last(x:vec4)->i32{return max(max(exponent(x.x),exponent(x.y)),max(exponent(x.z),exponent(x.w)))}
fn exact(a:vec4,b:vec4)->i32{
  let start=first(a)+first(b)
  let stop=last(a)+last(b)+48
  var carry=0
  var nonzero=false
  for i in 0..24{
    let k=start+i*24
    if k>=stop{break}
    let total=carry+terms(a,b,k)-terms(b,a,k)
    nonzero=nonzero||(total&0xffffff)!=0
    carry=total>>24
  }
  if carry<0{return -1}
  if carry>0||nonzero{return 1}
  return 0
}
fn order(x:f32,y:f32)->i32{return if x<y{ -1}else{if x>y{1}else{0}}}
fn compare(a:vec4,b:vec4)->i32{
  if b.x==b.y{return order(a.x,a.y)}
  if a.x==a.y{return order(b.y,b.x)}
  if a.z==b.z&&a.w==b.w&&a.y==b.y{return order(a.x,b.x)}
  // Both cross products are normal. A tie or a close comparison
  // always reaches the integer test, with no tolerance for coincidence.
  let x=(a.x-a.y)*(b.z-b.w)
  let y=(b.x-b.y)*(a.z-a.w)
  if abs(x-y)>0.0000019073486328125*max(1.0e-30,max(abs(x),abs(y))){return order(x,y)}
  return exact(a,b)
}

// The quotient supplies only an initial guess. The exact comparisons
// certify identical endpoints or two adjacent f32 numbers containing t.
// If a backend delivers a poor estimate, never invent a certified time.
fn bracket(a:vec4)->vec2{
  if a.x==a.y{return vec2(0.0)}
  if a.x==a.z&&a.y==a.w{return vec2(1.0)}
  var x=min(0x3f800000,bits((a.x-a.y)/(a.z-a.w)))
  var dir=0
  for i in 0..9{
    if x<0x00800000||x>0x3f800000{break}
    let t=from_bits(x)
    let side=exact(a,vec4(t,0.0,1.0,0.0))
    if side==0{return vec2(t)}
    if side!=dir&&i>0{
      let other=from_bits(x-dir)
      return vec2(min(t,other),max(t,other))
    }
    dir=side
    x+=dir
  }
  return vec2(-1.0)
}

fn largest(b:geo.Box,d:vec3)->i32{return max(large(d),max(large(b.lo),large(b.hi)))}
fn smallest(b:geo.Box,d:vec3)->i32{return min(tiny(d),min(tiny(b.lo),tiny(b.hi)))}
fn shape(b:geo.Box)->bool{return b.hi.x>b.lo.x&&b.hi.y>b.lo.y&&b.hi.z>b.lo.z}
fn scale(b:geo.Box,d:vec3)->geo.Box{
  return geo.Box{
    lo:vec3(stretch(b.lo.x,i32(d.x)),stretch(b.lo.y,i32(d.y)),stretch(b.lo.z,i32(d.z))),
    hi:vec3(stretch(b.hi.x,i32(d.x)),stretch(b.hi.y,i32(d.y)),stretch(b.hi.z,i32(d.z)))}
}

/// Closed boxes at the beginning of one step; da and db are total
/// displacements. Read hit only on OK. initial uses std/spatial kinds.
/// On a hit, enter and leave enclose the mathematical times, entryAxes
/// and exitAxes list every contact axis, signed from A toward B. They
/// describe constraints, not a unit response normal. instant distinguishes
/// an exact single instant from a duration shorter than one f32 spacing.
pub fn boxes(a:geo.Box,da:vec3,b:geo.Box,db:vec3)->Interval{
  if max(largest(a,da),largest(b,db))==255{return Interval{status:INVALID}}
  if min(smallest(a,da),smallest(b,db))==0{return Interval{status:UNRESOLVED}}
  if !shape(a)||!shape(b){return Interval{status:INVALID}}
  var left=vec4(0.0,0.0,1.0,0.0)
  var right=vec4(1.0,0.0,1.0,0.0)
  var start=vec3(0.0)
  var end=vec3(0.0)
  var fixed=vec3(0.0)
  var powers=vec3(0.0)
  var apart=false
  for i in 0..3{
    let axis=basis(i)
    let x=vec3(lane(a.lo,i),lane(a.hi,i),lane(da,i))
    let y=vec3(lane(b.lo,i),lane(b.hi,i),lane(db,i))
    // A common power of two per axis is exact and preserves times and signs.
    // Exponents -36..60 imply nonzero differences in [2^-59,2^62)
    // and cross products in [2^-118,2^124), all normal in binary32.
    let lower=91-min(tiny(x),tiny(y))
    let upper=187-max(large(x),large(y))
    if lower>upper{return Interval{status:UNRESOLVED}}
    let shift=clamp(0,lower,upper)
    powers+=axis*f32(shift)
    if x.z==y.z{
      if x.y<y.x||y.y<x.x{apart=true}
      if x.y==y.x{fixed+=axis}
      if y.y==x.x{fixed-=axis}
    }else{
      // Orient the faster-moving interval first. Only its high endpoint
      // can enter the slower one; the low endpoint determines departure.
      let forward=x.z>y.z
      let p=if forward{x}else{y}
      let q=if forward{y}else{x}
      let n=if forward{axis}else{ -axis}
      let u=stretch(p.z,shift)
      let v=stretch(q.z,shift)
      let firstTime=vec4(stretch(q.x,shift),stretch(p.y,shift),u,v)
      let lastTime=vec4(stretch(q.y,shift),stretch(p.x,shift),u,v)
      let nearSide=compare(firstTime,left)
      let farSide=compare(lastTime,right)
      if nearSide>0{left=firstTime;start=n}
      if nearSide==0{start+=n}
      if farSide<0{right=lastTime;end= -n}
      if farSide==0{end-=n}
    }
  }
  let sign=compare(left,right)
  if apart||sign>0{return Interval{initial:geo.APART}}
  let firstBound=bracket(left)
  let lastBound=if sign==0{firstBound}else{bracket(right)}
  if firstBound.x<0.0||lastBound.x<0.0{return Interval{status:UNRESOLVED}}
  var initial=geo.APART
  if left.x==left.y{initial=geo.relate(scale(a,powers),scale(b,powers)).kind}
  if sign==0{start+=end;end=start}
  return Interval{hit:true,initial:initial,instant:sign==0,enter:firstBound,leave:lastBound,
    entryAxes:start+fixed,exitAxes:end+fixed}
}

// Closed solid spheres. Unlike boxes, a boundary normal is not an axis.
// The caller decides whether to report, constrain or respond to a hit.
pub struct Sphere {center:vec3,radius:f32}
pub struct SphereInterval {
  status:i32=0,reason:i32=0,hit:bool=false,initial:i32=-1,instant:bool=false,
  enter:vec2=vec2(0.0),leave:vec2=vec2(0.0)
}
pub const NONFINITE:i32=1
pub const NO_VOLUME:i32=2
pub const SUBNORMAL_INPUT:i32=3
pub const SUBNORMAL_TIME:i32=4

// Store the two operands of every difference, never a rounded relative
// position or velocity. q(t) = A*t*t + 2*B*t + C, where A=v.v, B=p.v,
// C=p.p-(r1+r2)^2. Products below use digit() in the same units as boxes.
struct Delta {u:vec3,v:vec3}
struct Curve {p:Delta,v:Delta,r:vec2,start:i32,span:i32}
// Signed low bits. All bases are powers of two. Mask individual
// products before adding, so a carry cannot be lost at a slice boundary.
fn signedLow(d:i32,base:i32)->i32{
  return if d<0{ -((-d)&(base-1))}else{d&(base-1)}
}
fn part(x:f32,y:f32,k:i32,base:i32)->i32{return signedLow(digit(x,y,k),base)}
fn product(a:f32,b:f32,c:f32,d:f32,k:i32,base:i32)->i32{
  if a==b||c==d{return 0}
  return part(a,c,k,base)-part(a,d,k,base)-part(b,c,k,base)+part(b,d,k,base)
}
fn inner(a:Delta,b:Delta,k:i32,base:i32)->i32{
  return product(a.u.x,a.v.x,b.u.x,b.v.x,k,base)+
    product(a.u.y,a.v.y,b.u.y,b.v.y,k,base)+
    product(a.u.z,a.v.z,b.u.z,b.v.z,k,base)
}
fn constant(f:Curve,k:i32,base:i32)->i32{
  return inner(f.p,f.p,k,base)-product(f.r.x,-f.r.y,f.r.x,-f.r.y,k,base)
}
fn polarity(carry:i32,used:i32)->i32{
  if carry<0{return -1}
  return if carry>0||used!=0{1}else{0}
}
struct Limits {
  start:i32,end:i32,slope0:i32,slope1:i32,inside:i32,
  aa:i32,ab:i32,cc:i32,estimate:vec3
}
fn limits(f:Curve)->Limits{
  var left=0
  var right=0
  var ds=0
  var de=0
  var nested=0
  var l=0
  var r=0
  var s=0
  var e=0
  var n=0
  var aa=0
  var aLo=0
  var bLo=0
  var cLo=0
  // Align the last column with the top of the largest product. Keep
  // its leading 11 bits as a bound. All sign tests use every bit.
  let shift=f.span-24
  let lastCol=(shift+23)/24
  for i in 0..24{
    let k=f.start+shift-24*(lastCol-i)
    let a=inner(f.v,f.v,k,16777216)
    let b=inner(f.p,f.v,k,16777216)
    let p=inner(f.p,f.p,k,16777216)
    let c=p-product(f.r.x,-f.r.y,f.r.x,-f.r.y,k,16777216)
    nested+=p-product(f.r.x,f.r.y,f.r.x,f.r.y,k,16777216)
    left+=c
    right+=a+2*b+c
    ds+=b
    de+=a+b
    aa+=a
    if i==lastCol{break}
    if i+1==lastCol{
      aLo=aa&0xffffff
      bLo=ds&0xffffff
      cLo=left&0xffffff
    }
    aa=aa>>24
    l=l|(left&0xffffff)
    r=r|(right&0xffffff)
    s=s|(ds&0xffffff)
    e=e|(de&0xffffff)
    n=n|(nested&0xffffff)
    left=left>>24
    right=right>>24
    ds=ds>>24
    de=de>>24
    nested=nested>>24
  }
  let coeff=vec3(f32(aa),f32(ds),f32(left))*16777216.0+vec3(f32(aLo),f32(bLo),f32(cLo))
  return Limits{start:polarity(left,l),end:polarity(right,r),slope0:polarity(ds,s),
    slope1:polarity(de,e),inside:polarity(nested,n),aa:aa>>13,ab:ds>>13,cc:left>>13,estimate:coeff}
}

// A coefficient column is the signed sum of up to 16 24-bit products.
// Keep its high part signed, including carries beyond the 24th bit.
// Accumulate the five base-256 columns of its product without wide ints.
struct Block {u:i32,v:i32,w:i32=0,p:i32=0,q:i32=0}
fn multiplyColumn(r:Block,x:i32,y:i32)->Block{
  let a=x&255
  let b=(x>>8)&255
  let c=x>>16
  let d=y&255
  let e=(y>>8)&255
  let f=y>>16
  return Block{u:r.u+a*d,v:r.v+a*e+b*d,w:r.w+a*f+b*e+c*d,
    p:r.p+b*f+c*e,q:r.q+c*f}
}

// Only needed for an interior minimum with both ends outside. Compute
// sign(B*B-A*C) exactly. At most 24 pairs per output column. Each high
// part has magnitude <= 12*256 (16*256 for C), so |q|<=24*336*256^2.
// Including the incoming q, lower products and carry, |v|<540 million.
fn crossing(f:Curve,d:Limits)->i32{
  // Here A,C>0 and B<0. In shared units, A and C lie in [x,x+1)
  // and -B in (y-1,y]. Upper bounds <= 12*2048+1 fit i32 products.
  let negB= -d.ab
  if negB*negB<d.aa*d.cc{return -1}
  if (negB-1)*(negB-1)>(d.aa+1)*(d.cc+1){return 1}
  let count=(f.span+23)/24
  var carry=0
  var next=0
  var used=0
  for i in 0..48{
    if i>=2*count{break}
    var r=Block{u:carry,v:next}
    for j in 0..24{
      let k=j+max(0,i-count+1)
      if k>=count||k>i{break}
      let x=f.start+k*24
      let y=f.start+(i-k)*24
      r=multiplyColumn(r,inner(f.p,f.v,x,16777216),inner(f.p,f.v,y,16777216))
      r=multiplyColumn(r,-inner(f.v,f.v,x,16777216),constant(f,y,16777216))
    }
    let v=r.v+(r.u>>8)
    let w=r.w+(v>>8)
    used=used|((r.u|v|w)&255)
    carry=r.p+(w>>8)
    next=r.q
  }
  return polarity(carry,used)
}

// Compare a positive normal t=m*2^-e with the lower or upper root.
// Stream signed base-4096 columns of A, B<<e and C<<(2e) through Horner.
// s=A*m+(B<<e) selects the branch. q=(s+(B<<e))*m+(C<<(2e)) gives
// the side. A time between two roots can be arbitrarily short, or absent.
// |A_i|,|B_i|<=12*4095. Both 12-bit products, addends and carry fit i32.
fn side(f:Curve,t:f32,upper:bool)->i32{
  let e=150-exponent(t)
  let lo=bits(t)&4095
  let hi=((bits(t)>>12)&2047)|2048
  var prevA=0
  var prevH=0
  var slope=0
  var slopeBits=0
  var h=0
  var q=0
  var nonzero=0
  // 554+2*149 bits, two extra limbs for m and four to drain signed carries.
  for i in 0..77{
    let k=12*i
    if k>=f.span+2*e+72{break}
    var a=0
    var b=0
    var c=0
    if k<f.span{a=inner(f.v,f.v,f.start+k,4096)}
    if k+12>e&&k<e+f.span{b=inner(f.p,f.v,f.start+k-e,4096)}
    if k+12>2*e&&k<2*e+f.span{c=constant(f,f.start+k-2*e,4096)}
    let d=a*lo+prevA*hi+b
    slope+=d
    slopeBits=slopeBits|(slope&4095)
    slope=slope>>12
    h+=d+b
    let u=signedLow(h,4096)
    h=(h-u)>>12
    q+=u*lo+prevH*hi+c
    nonzero=nonzero|(q&4095)
    q=q>>12
    prevA=a
    prevH=u
  }
  let value=polarity(q,nonzero)
  if upper{
    if slope<0||value<0{return -1}
    return value
  }
  if value<0{return 1}
  if value==0{return if polarity(slope,slopeBits)<=0{0}else{1}}
  return if slope<0{ -1}else{1}
}

// Only a search hint. Both rounded values and hardware sqrt can disagree
// without changing the certified result. Coefficients are zero or normal
// integers of magnitude < 2^52, so no floating overflow is possible.
fn hints(c:vec3)->vec2{
  let h=abs(c.y)+sqrt(max(0.0,c.y*c.y-c.x*c.z))
  if h==0.0||c.x==0.0{return vec2(0.5)}
  return vec2(c.z/h,if c.y>=0.0{ -c.z/h}else{h/c.x})
}

// Probe near the hint then bisect. The lower sentinel is never interpreted
// as a float. At most 30 bisections cover all positive normal t through 1.
fn boundary(f:Curve,upper:bool,hint:f32)->vec2{
  var lo=0x007fffff
  var hi=0x3f800000
  var mid=clamp(bits(hint),lo+1,hi-1)
  for i in 0..34{
    let s=side(f,from_bits(mid),upper)
    if s==0{return vec2(from_bits(mid))}
    if s<0{lo=mid}else{hi=mid}
    if hi-lo<=1{break}
    if i<3&&hint>0.0{mid=clamp(mid-s*(1<<i),lo+1,hi-1)}
    else{mid=(lo+hi)>>1}
  }
  if lo<0x00800000{return vec2(-1.0)}
  return vec2(from_bits(lo),from_bits(hi))
}
fn kind(d:Limits,r:vec2)->i32{
  if d.start>0{return geo.APART}
  if d.start==0{return geo.POINT}
  if d.inside>0{return geo.OVERLAP}
  if r.x>r.y{return geo.CONTAINS}
  if r.x<r.y{return geo.INSIDE}
  return geo.COINCIDENT
}
/// Displacements over one shared, closed step [0,1]. On OK, read hit
/// and initial (std/spatial). Only hits have times, each exact or enclosed
/// by adjacent binary32 values. instant means one mathematical instant.
/// Non-OK is neither a miss nor a hit. Read reason before choosing policy.
pub fn spheres(a:Sphere,da:vec3,b:Sphere,db:vec3)->SphereInterval{
  let high=max(max(large(a.center),large(b.center)),max(large(da),large(db)))
  let lowEnd=min(min(tiny(a.center),tiny(b.center)),min(tiny(da),tiny(db)))
  let top=max(high,max(exponent(a.radius),exponent(b.radius)))
  let bottom=min(lowEnd,min(low(a.radius),low(b.radius)))
  if top==255{return SphereInterval{status:INVALID,reason:NONFINITE}}
  if bits(a.radius)<=0||bits(b.radius)<=0{return SphereInterval{status:INVALID,reason:NO_VOLUME}}
  if bottom==0{return SphereInterval{status:UNRESOLVED,reason:SUBNORMAL_INPUT}}
  let f=Curve{p:Delta{u:a.center,v:b.center},v:Delta{u:da,v:db},
    r:vec2(a.radius,b.radius),start:2*bottom,span:2*(top-bottom)+48}
  let d=limits(f)
  let initial=kind(d,f.r)
  if da.x==db.x&&da.y==db.y&&da.z==db.z{
    if d.start>0{return SphereInterval{initial:initial}}
    return SphereInterval{hit:true,initial:initial,leave:vec2(1.0)}
  }
  if d.slope0>=0&&d.start>=0{
    return SphereInterval{hit:d.start==0,initial:initial,instant:d.start==0}
  }
  if d.slope1<=0&&d.end>=0{
    if d.end>0{return SphereInterval{initial:initial}}
    return SphereInterval{hit:true,initial:initial,instant:true,enter:vec2(1.0),leave:vec2(1.0)}
  }
  var instant=false
  if d.start>0&&d.end>0{
    let sign=crossing(f,d)
    if sign<0{return SphereInterval{initial:initial}}
    instant=sign==0
  }
  var firstTime=vec2(0.0)
  var lastTime=vec2(1.0)
  var guess=vec2(0.5)
  if d.start>0||d.end>0{guess=hints(d.estimate)}
  // A truncated coefficient with no reliable magnitude cannot predict
  // a tiny root. Start at min_normal, then use the exact bisection.
  if (d.start!=0&&abs(d.estimate.z)<=1.0)||(d.start==0&&abs(d.estimate.y)<=1.0){
    guess=vec2(0.0)
  }
  if d.start>0{
    firstTime=boundary(f,false,guess.x)
    if firstTime.x<0.0{return SphereInterval{status:UNRESOLVED,reason:SUBNORMAL_TIME}}
  }
  if instant{lastTime=firstTime}
  else if d.end>0{lastTime=boundary(f,true,guess.y)}
  if lastTime.x<0.0{return SphereInterval{status:UNRESOLVED,reason:SUBNORMAL_TIME}}
  return SphereInterval{hit:true,initial:initial,instant:instant,enter:firstTime,leave:lastTime}
}
