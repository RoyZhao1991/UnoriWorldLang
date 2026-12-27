// Deterministic streamed level selection. The author owns the asset behind
// a slot. A cancellation or eviction reserves its cost until acknowledged.
use p from "std/planet"
@option(1)
pub const TILES:i32=256
@option(1)
pub const LEVELS:i32=3
const N:i32=TILES*LEVELS

pub struct Cost { cpu:i32=0, gpu:i32=0, particles:i32=0, lights:i32=0 }
pub struct Settings { limit:Cost, parallel:i32=8, fade:f32=0.25 }
pub struct View {
  eye:p.Address, forward:vec3=vec3(0.0,0.0,-1.0), up:vec3=vec3(0.0,1.0,0.0),
  fov:f32=60deg, height:f32=1080.0, aspect:f32=1.7777778, near:f32=0.1, far:f32=600.0
}
pub struct Page { phase:i32=0, ticket:i32=0, weight:f32=0.0 }
pub const EMPTY:i32=0
pub const REQUEST:i32=1
pub const READY:i32=2
pub const CANCEL:i32=3
pub const DROP:i32=4

struct Tile { center:p.Address=p.Address{}, radius:f32=0.0, levels:i32=0 }
struct Choice { visible:bool=false, pixels:f32=0.0, target:i32= -1 }
struct Level { threshold:f32=0.0, cost:Cost=Cost{} }
state tiles:[Tile;TILES]=[Tile{};TILES]
state choices:[Choice;TILES]=[Choice{};TILES]
state levels:[Level;N]=[Level{};N]
state pages:[Page;N]=[Page{};N]
state total:Cost=Cost{}
state flight:i32=0
state order:[i32;TILES]=[0;TILES]
state active:i32=0
state endTile:i32=0

fn valid(c:Cost)->bool{return c.cpu>=0 && c.gpu>=0 && c.particles>=0 && c.lights>=0}
fn minus(a:Cost,b:Cost)->Cost{
  return Cost{cpu:a.cpu-b.cpu,gpu:a.gpu-b.gpu,particles:a.particles-b.particles,lights:a.lights-b.lights}
}
fn plus(a:Cost,b:Cost)->Cost{
  return Cost{cpu:a.cpu+b.cpu,gpu:a.gpu+b.gpu,particles:a.particles+b.particles,lights:a.lights+b.lights}
}
pub fn usage()->Cost{return total}
pub fn pending()->i32{return flight}
pub fn visible(i:i32)->bool{return choices[i].visible}
pub fn target(i:i32)->i32{return choices[i].target}
pub fn pixels(i:i32)->f32{return choices[i].pixels}
pub fn count()->i32{return active}
pub fn candidate(k:i32)->i32{return order[k]}

@discard
pub fn bounds(i:i32,center:p.Address,radius:f32)->bool{
  if i<0 || i>=TILES || !(radius>0.0 && radius<3.4e38){return false}
  tiles[i].center=center
  tiles[i].radius=radius
  endTile=max(endTile,i+1)
  return true
}
@discard
pub fn level(i:i32,threshold:f32,cost:Cost)->bool{
  if i<0 || i>=TILES || !valid(cost) || !(threshold>=0.0 && threshold<3.4e38){return false}
  let n=tiles[i].levels
  if n>=LEVELS || (n==0 && threshold!=0.0){return false}
  let j=i*LEVELS+n
  if n>0 && threshold<=levels[j-1].threshold{return false}
  levels[j]=Level{threshold:threshold,cost:cost}
  tiles[i].levels+=1
  return true
}
pub fn page(i:i32,l:i32)->Page{
  if i<0 || i>=TILES || l<0 || l>=tiles[i].levels{return Page{}}
  return pages[i*LEVELS+l]
}
fn retire(j:i32){
  if pages[j].phase==REQUEST{pages[j].phase=CANCEL}
  if pages[j].phase==READY{pages[j].phase=DROP}
  pages[j].weight=0.0
}
pub fn disable(i:i32){
  tiles[i].radius=0.0
  choices[i]=Choice{}
  for l in 0..tiles[i].levels{retire(i*LEVELS+l)}
}
// 'complete' is valid only while the ticket is still wanted. The next
// update publishes its weight. Reject a late response after cancellation.
@discard
pub fn complete(i:i32,l:i32,ticket:i32)->bool{
  let a=page(i,l)
  if a.phase!=REQUEST || a.ticket!=ticket{return false}
  pages[i*LEVELS+l].phase=READY
  flight-=1
  return true
}
// Call only after a failed request or after the resource has been returned.
@discard
pub fn release(i:i32,l:i32,ticket:i32)->bool{
  let a=page(i,l)
  if a.ticket!=ticket || (a.phase!=CANCEL && a.phase!=DROP && a.phase!=REQUEST){return false}
  let j=i*LEVELS+l
  if a.phase!=DROP{flight-=1}
  total=minus(total,levels[j].cost)
  pages[j].phase=EMPTY
  return true
}

pub fn predict(v:View,velocity:vec3,seconds:f32)->View{
  var next=v
  next.eye=p.move(v.eye,velocity*max(0.0,seconds))
  return next
}
struct Lens {eye:p.Address,f:vec3,r:vec3,u:vec3,near:f32,far:f32,xy:vec2,pad:vec2,focal:f32}
fn validView(v:View)->bool{
  return v.height>0.0 && v.aspect>0.0 && v.near>0.0 && v.far>v.near &&
         v.fov>0.0 && v.fov<PI && length(cross(v.forward,v.up))>0.0000001
}
fn lens(v:View)->Lens{
  let f=normalize(v.forward)
  let r=normalize(cross(f,v.up))
  let t=tan(0.5*v.fov)
  let xy=vec2(t*v.aspect,t)
  return Lens{eye:v.eye,f:f,r:r,u:cross(r,f),near:v.near,far:v.far,xy:xy,
      pad:sqrt(vec2(1.0)+xy*xy),focal:v.height/t}
}
fn diameter(t:Tile,v:Lens)->f32{
  let d=p.offset(t.center,v.eye)
  let z=dot(d,v.f)
  let rad=t.radius
  if z+rad<v.near || z-rad>v.far{return 0.0}
  let lim=z*v.xy+rad*v.pad
  if abs(dot(d,v.r))>lim.x || abs(dot(d,v.u))>lim.y{return 0.0}
  return rad*v.focal/max(z-rad,v.near)
}
// Heap sort by current visibility, then decreasing pixel extent, then id.
// Pop the worst candidate to the end to leave highest priority first.
fn worse(a:i32,b:i32)->bool{
  if choices[a].visible!=choices[b].visible{return choices[b].visible}
  if choices[a].pixels!=choices[b].pixels{return choices[a].pixels<choices[b].pixels}
  return a>b
}
fn sift(root:i32,n:i32){
  var k=root
  let head=order[k]
  while 2*k+1<n {
    var child=2*k+1
    if child+1<n && worse(order[child+1],order[child]){child+=1}
    if !worse(order[child],head){break}
    order[k]=order[child]
    k=child
  }
  order[k]=head
}
fn rank(){
  for k in 0..active/2{sift(active/2-k-1,active)}
  for k in 1..active{
    let last=active-k
    let tmp=order[last]
    order[last]=order[0]
    order[0]=tmp
    sift(0,last)
  }
}
fn request(j:i32){
  var serial=pages[j].ticket+1
  if serial==0{serial=1}
  pages[j]=Page{phase:REQUEST,ticket:serial}
  total=plus(total,levels[j].cost)
  flight+=1
}
fn advance(i:i32,b:Settings,gain:f32){
  let at=i*LEVELS
  let goal=choices[i].target
  let show=choices[i].visible
  let n=tiles[i].levels
  var old=0.0
  // A prefetched coarse page may be ready but have zero prior weight
  // when a moving eye first enters the tile and requests finer geometry.
  if show && goal>=0 && pages[at+goal].phase!=READY{
    var fallback= -1
    var hasWeight=false
    for l in 0..n{
      let a=pages[at+l]
      if a.phase==READY{
        fallback=at+l
        if a.weight>0.0{hasWeight=true}
      }
    }
    if fallback>=0 && !hasWeight{pages[fallback].weight=1.0}
  }
  for l in 0..n {
    let j=at+l
    if l==goal{continue}
    let a=pages[j]
    if show && goal>=0 && a.phase==READY && a.weight>0.0 && valid(minus(b.limit,total)){
      old+=a.weight
    }else{retire(j)}
  }
  if goal<0{return}
  let j=at+goal
  let free=minus(b.limit,total)
  if pages[j].phase==EMPTY && flight<b.parallel && valid(free) && valid(minus(free,levels[j].cost)){
    request(j)
  }
  if !show{pages[j].weight=0.0;return}
  var take=0.0
  if pages[j].phase==READY{
    take=if old==0.0 {1.0} else {min(1.0,pages[j].weight+gain)}
    pages[j].weight=take
  }
  if old>0.0{
    for l in 0..n {
      if l==goal{continue}
      let k=at+l
      if pages[k].weight>0.0{
        pages[k].weight=(pages[k].weight/old)*(1.0-take)
        if pages[k].weight==0.0{retire(k)}
      }
    }
  }
}

@discard
pub fn update(v:View,future:View,b:Settings,dt:f32)->bool{
  if !validView(v) || !validView(future) || !valid(b.limit) || b.parallel<1 || !(b.fade>=0.0 && dt>=0.0){return false}
  let cur=lens(v)
  let next=lens(future)
  active=0
  for i in 0..endTile{
    if tiles[i].radius<=0.0{continue}
    let a=diameter(tiles[i],cur)
    let size=max(a,diameter(tiles[i],next))
    choices[i]=Choice{visible:a>0.0,pixels:size}
    if size>0.0{
      order[active]=i
      active+=1
    }else{
      for l in 0..tiles[i].levels{retire(i*LEVELS+l)}
    }
  }
  rank()
  var left=b.limit
  let gain=if b.fade==0.0 {1.0} else {min(1.0,dt/b.fade)}
  for k in 0..active{
    let i=order[k]
    let n=tiles[i].levels
    for t in 0..n{
      let l=n-1-t
      let spec=levels[i*LEVELS+l]
      if spec.threshold<=choices[i].pixels && valid(minus(left,spec.cost)){
        choices[i].target=l
        left=minus(left,spec.cost)
        break
      }
    }
    advance(i,b,gain)
  }
  return true
}
