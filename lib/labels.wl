// One-dimensional label layout. Works on either axis, in the caller's units.
// use labels from "std/labels"
// let r=labels.row(vec4(30.0,34.0,90.0,0.0),vec4(20.0),3,0.0,100.0,4.0)
// if r.status==labels.SOLVED{ ... r.centers.xy ... }  // (20,44), third at 90
pub const SOLVED:i32=0
pub const NO_SPACE:i32=1
pub const INVALID:i32=2
pub const PRECISION:i32=3
pub const CAPACITY:i32=16

/// Slots 0..3 in a, 4..7 in b, 8..11 in c and 12..15 in d.
/// All scratch storage is local, so layouts can be computed directly in on view.
pub struct Values {a:vec4=vec4(0.0),b:vec4=vec4(0.0),c:vec4=vec4(0.0),d:vec4=vec4(0.0)}
pub struct Layout {centers:Values=Values{},status:i32,missing:f32=0.0}
pub struct Row {centers:vec4=vec4(0.0),status:i32,missing:f32=0.0}

fn lane(v:vec4,i:i32)->f32{
  if i==0{return v.x}
  if i==1{return v.y}
  if i==2{return v.z}
  return v.w
}
fn replace(v:vec4,i:i32,x:f32)->vec4{
  if i==0{return vec4(x,v.yzw)}
  if i==1{return vec4(v.x,x,v.zw)}
  if i==2{return vec4(v.xy,x,v.w)}
  return vec4(v.xyz,x)
}
/// Read one slot. Out-of-range reads return zero.
pub fn at(v:Values,i:i32)->f32{
  if i<0 || i>=CAPACITY{return 0.0}
  if i<4{return lane(v.a,i)}
  if i<8{return lane(v.b,i-4)}
  if i<12{return lane(v.c,i-8)}
  return lane(v.d,i-12)
}
/// Return a copy with one slot set. Out-of-range writes leave the copy intact.
pub fn put(v:Values,i:i32,x:f32)->Values{
  var u=v
  if i<0 || i>=CAPACITY{return u}
  if i<4{u.a=replace(v.a,i,x)}
  else if i<8{u.b=replace(v.b,i-4,x)}
  else if i<12{u.c=replace(v.c,i-8,x)}
  else{u.d=replace(v.d,i-12,x)}
  return u
}
fn usable(x:f32)->bool{
  let m=bits(x)&0x7fffffff
  return m==0 || (m>=0x00800000 && m<0x7f800000)
}

/// Place the first count labels inside [lo,hi], leaving at least gap between
/// adjacent edges. Sizes are full lengths. Preserve ascending anchor order,
/// breaking ties by input slot. Return centers in original slot order.
/// Minimize sum((center-anchor)^2) in that order. Unused slots stay zero.
/// NO_SPACE gives the extra span required. INVALID indicates a bad count,
/// reversed bounds, negative size/gap or a nonportable input number.
/// PRECISION indicates insufficient f32 range or resolution. Only SOLVED
/// returns positions. Use coordinates local to the container for precision.
pub fn layout(anchors:Values,sizes:Values,count:i32,lo:f32,hi:f32,gap:f32)->Layout{
  let bad=Layout{status:INVALID}
  let loss=Layout{status:PRECISION}
  if count<0 || count>CAPACITY || !usable(lo) || !usable(hi) || !usable(gap) || hi<lo || gap<0.0{return bad}
  if count==0{return Layout{status:SOLVED}}
  var order=Values{}
  for i in 0..count{
    let a=at(anchors,i)
    let s=at(sizes,i)
    if !usable(a) || !usable(s) || s<0.0{return bad}
    var j=i
    while j>0{
      let prev=at(order,j-1)
      if at(anchors,i32(prev))<=a{break}
      order=put(order,j,prev)
      j-=1
    }
    order=put(order,j,f32(i))
  }

  // At tight packing, base[i] is the center measured from lo. Subtracting
  // it yields lo <= shift[0] <= ... <= hi-packed. Keep shifts in absolute
  // coordinates so a distant left edge cannot erase nearby differences.
  var base=Values{}
  var packed=0.0
  for i in 0..count{
    let w=at(sizes,i32(at(order,i)))
    if i>0{packed+=gap}
    base=put(base,i,packed+w*0.5)
    packed+=w
  }
  let slack=(hi-lo)-packed
  if !usable(slack){return loss}
  if slack<0.0{return Layout{status:NO_SPACE,missing: -slack}}
  let top=max(lo,hi-packed)
  if !usable(top){return loss}

  // Pool adjacent violators. Each block shares one shift. A reversal of
  // neighboring means forces equality at the least-squares optimum. Merge
  // before applying the common bounds, so outside anchors keep their weight.
  var means=Values{}
  var counts=Values{}
  var blocks=0
  for i in 0..count{
    var mean=at(anchors,i32(at(order,i)))-at(base,i)
    var n=1.0
    while blocks>0{
      let prev=at(means,blocks-1)
      if prev<=mean{break}
      blocks-=1
      let m=at(counts,blocks)
      mean=prev+(mean-prev)*(n/(m+n))
      n+=m
    }
    if !usable(mean){return loss}
    means=put(means,blocks,mean)
    counts=put(counts,blocks,n)
    blocks+=1
  }

  var centers=Values{}
  var k=0
  var last=lo
  var tail=0.0
  for b in 0..blocks{
    let mean=at(means,b)
    let shift=clamp(mean,lo,top)
    let length=i32(at(counts,b))
    for j in 0..length{
      let slot=i32(at(order,k))
      let half=at(sizes,slot)*0.5
      let center=if length==1 && mean==shift{at(anchors,slot)}else{at(base,k)+shift}
      if !usable(center) || !usable(half){return loss}
      // Compare center differences to avoid rounding both edges to the
      // same coordinate. Limit f32 roundoff to 0.1% of the needed spacing.
      let required=if k>0{tail+half+gap}else{half}
      let roundoff=0.000001*max(abs(center),packed)
      if center-last<required-min(0.001*required,roundoff){return loss}
      if hi-center<half-min(0.001*half,roundoff){return loss}
      if half>0.0 && (center-half==center || center+half==center){return loss}
      if k>0 && gap>0.0 && center-half<=last+tail{return loss}
      centers=put(centers,slot,center)
      last=center
      tail=half
      k+=1
    }
  }
  return Layout{status:SOLVED,centers:centers}
}

/// Compact entry point for up to four labels on either axis.
pub fn row(anchors:vec4,sizes:vec4,count:i32,lo:f32,hi:f32,gap:f32)->Row{
  if count>4{return Row{status:INVALID}}
  let r=layout(Values{a:anchors},Values{a:sizes},count,lo,hi,gap)
  return Row{centers:r.centers.a,status:r.status,missing:r.missing}
}
