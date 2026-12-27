// Mutable multiscale sphere index. IDs are stable owner-provided array slots.
// Positions share a local origin. Rebase with std/planet before insertion.
@option(1)
pub const CAPACITY:i32=4096
@option(1)
pub const LAYERS:i32=12
@option(0.000001)
pub const CELL:f32=8.0
struct Item {
  layer:i32= -1, center:vec3=vec3(0.0), radius:f32=0.0, key:vec3=vec3(0.0),
  prev:i32= -1, next:i32= -1, prior:i32= -1, following:i32= -1
}
state items:[Item;CAPACITY]=[Item{};CAPACITY]
state buckets:[i32;CAPACITY]=[ -1;CAPACITY]
state first:[i32;LAYERS]=[ -1;LAYERS]
state counts:[i32;LAYERS]=[0;LAYERS]
state hits:[i32;CAPACITY]=[0;CAPACITY]
state found:i32=0
state evaluated:i32=0
state total:i32=0

fn slot(key:vec3,l:i32)->i32{
  let u=i32(key.x)*73856093 ^ i32(key.y)*19349663 ^ i32(key.z)*83492791 ^ l*689287499
  return (u&0x7fffffff)%CAPACITY
}
fn within(pos:vec3,r:f32)->bool{
  return r>=0.0 && r<1.0e15 && max(max(abs(pos.x),abs(pos.y)),abs(pos.z))<1.0e15
}
pub fn count()->i32{return total}
pub fn tested()->i32{return evaluated}
pub fn result(k:i32)->i32{
  if k<0 || k>=found{return -1}
  return hits[k]
}
pub fn has(i:i32)->bool{return i>=0 && i<CAPACITY && items[i].layer>=0}
pub fn bounds(i:i32)->vec4{return vec4(items[i].center,items[i].radius)}

@discard
pub fn erase(i:i32)->bool{
  if !has(i){return false}
  let a=items[i]
  if a.prev<0{buckets[slot(a.key,a.layer)]=a.next}else{items[a.prev].next=a.next}
  if a.next>=0{items[a.next].prev=a.prev}
  if a.prior<0{first[a.layer]=a.following}else{items[a.prior].following=a.following}
  if a.following>=0{items[a.following].prior=a.prior}
  counts[a.layer]-=1
  items[i].layer= -1
  total-=1
  found=0
  return true
}
@discard
pub fn put(i:i32,pos:vec3,r:f32)->bool{
  if i<0 || i>=CAPACITY || !within(pos,r){return false}
  var l=0
  var pitch=CELL
  while l+1<LAYERS && r>pitch{
    pitch*=2.0
    l+=1
  }
  let key=floor(pos/pitch)
  found=0
  let delta=key-items[i].key
  if items[i].layer==l && dot(delta,delta)==0.0{
    items[i].center=pos
    items[i].radius=r
    return true
  }
  erase(i)
  let bucket=slot(key,l)
  let h=buckets[bucket]
  let a=first[l]
  items[i]=Item{layer:l,center:pos,radius:r,key:key,next:h,following:a}
  if h>=0{items[h].prev=i}
  if a>=0{items[a].prior=i}
  first[l]=i
  buckets[bucket]=i
  counts[l]+=1
  total+=1
  return true
}
struct Query {
  eye:vec3,r:f32=0.0,view:bool=false,forward:vec3=vec3(0.0),
  right:vec3=vec3(0.0), up:vec3=vec3(0.0),near:f32=0.0,far:f32=0.0,
  slope:vec2=vec2(0.0), pad:vec2=vec2(0.0)
}
fn check(i:i32,q:Query){
  evaluated+=1
  let d=items[i].center-q.eye
  let rad=items[i].radius
  if q.view{
    let z=dot(d,q.forward)
    let lim=q.slope*z+q.pad*rad
    if z+rad<q.near || z-rad>q.far || abs(dot(d,q.right))>lim.x || abs(dot(d,q.up))>lim.y{return}
  }else{
    let reach=rad+q.r
    if dot(d,d)>reach*reach{return}
  }
  hits[found]=i
  found+=1
}
fn scan(q:Query)->i32{
  found=0
  evaluated=0
  var pitch=CELL
  for l in 0..LAYERS{
    let h=pitch
    pitch*=2.0
    if counts[l]==0{continue}
    // Full layer traversal is cheaper for sparse layers or very broad
    // queries. The top layer can hold arbitrarily large enclosing spheres.
    var lower=vec3(-q.r-h)
    var upper=vec3(q.r+h)
    if q.view{
      // The side planes admit centres within one sphere radius of each
      // face. Transform their expanded near and far rectangles to an AABB.
      let spread=abs(q.right)*q.slope.x+abs(q.up)*q.slope.y
      let margin=(abs(q.right)*q.pad.x+abs(q.up)*q.pad.y)*h
      let back=q.near-h
      let front=q.far+h
      let a=q.forward-spread
      let b=q.forward+spread
      lower=min(a*back,a*front)-margin
      upper=max(b*back,b*front)+margin
    }
    let sizes=(upper-lower)/h+vec3(3.0)
    let ext=abs(q.eye)+max(abs(lower),abs(upper))
    let extent=max(max(ext.x,ext.y),ext.z)
    if l+1==LAYERS || sizes.x*sizes.y*sizes.z>f32(counts[l]) || extent>h*1048576.0{
      var idx=first[l]
      while idx>=0{
        check(idx,q)
        idx=items[idx].following
      }
      continue
    }
    // One cell of slack protects boundaries against f32 coordinate rounding.
    let lo=floor((q.eye+lower)/h)-vec3(1.0)
    let hi=floor((q.eye+upper)/h)+vec3(1.0)
    for z in i32(lo.z)..i32(hi.z)+1{
      for y in i32(lo.y)..i32(hi.y)+1{
        for x in i32(lo.x)..i32(hi.x)+1{
          let key=vec3(f32(x),f32(y),f32(z))
          var k=buckets[slot(key,l)]
          while k>=0{
            let delta=items[k].key-key
            if items[k].layer==l && dot(delta,delta)==0.0{check(k,q)}
            k=items[k].next
          }
        }
      }
    }
  }
  return found
}
pub fn sphere(pos:vec3,radius:f32)->i32{
  if !within(pos,radius){found=0;evaluated=0;return -1}
  return scan(Query{eye:pos,r:radius})
}
pub fn frustum(cam:Camera,aspect:f32)->i32{
  found=0
  evaluated=0
  if !(aspect>0.0 && cam.fov>0.0 && cam.fov<PI && cam.near>0.0 && cam.range>cam.near){return -1}
  let d=cam.look-cam.eye
  if !(length(cross(d,cam.up))>0.0000001){return -1}
  let f=normalize(d)
  let r=normalize(cross(f,cam.up))
  let slope=tan(cam.fov*0.5)*vec2(aspect,1.0)
  return scan(Query{eye:cam.eye,view:true,forward:f,right:r,up:cross(r,f),
    near:cam.near,far:cam.range,slope:slope,pad:sqrt(vec2(1.0)+slope*slope)})
}
