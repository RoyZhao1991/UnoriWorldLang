// Sparse 3D transfer for short-lived free-surface parcels. Four barycentric
// weights on the lattice tetrahedron reproduce affine motion without a dense
// volume. Signed integer keys are checked after hashing, including negatives.
/// 同一物理步内参与交换的粒子数上限。预留四倍节点，按实际占用量清空。
@option(1)
pub const CAPACITY:i32=256
const N:i32=4*CAPACITY
struct Node{
  key:vec3=vec3(0.0),link:i32=0,
  mass:f32=0.0,center:vec3=vec3(0.0),velocity:vec3=vec3(0.0),
  moment:f32=0.0,rate:f32=0.0
}
state bins:[i32;N]=[0;N]
state field:[Node;N]=[Node{};N]
state used:i32=0
state projected:bool=false
state blend:f32=0.0
fn bucket(k:vec3)->i32 {
  return ((i32(k.x)*73856093 ^ i32(k.y)*19349663 ^ i32(k.z)*83492791)&0x7fffffff)%N
}
/// 每步开始时清除上一步占用的节点。容量按最大同时参与的粒子数设置。
pub fn clear(){
  for i in 0..used{bins[bucket(field[i].key)]=0}
  used=0
  blend=0.0
  projected=false
}
fn node(k:vec3,add:bool)->i32{
  let b=bucket(k)
  var n=bins[b]
  while n>0{
    let d=field[n-1].key-k
    if dot(d,d)==0.0{return n-1}
    n=field[n-1].link
  }
  if !add || used>=N{return -1}
  field[used]=Node{key:k,link:bins[b]}
  used+=1
  bins[b]=used
  return used-1
}
// The fractional coordinates in descending order select one of the six
// tetrahedra of a cube. All contributions vanish continuously at a face.
fn transfer(p:vec3,v:vec3,mass:f32)->vec3{
  let lo=floor(p)
  let f=p-lo
  let x=vec3(1.0,0.0,0.0)
  let y=vec3(0.0,1.0,0.0)
  let z=vec3(0.0,0.0,1.0)
  let first=if f.x>=max(f.y,f.z){x}else{if f.y>=f.z{y}else{z}}
  let last=if f.z<=min(f.x,f.y){z}else{if f.y<=f.x{y}else{x}}
  var dv=vec3(0.0)
  var rest=1.0
  for j in 0..4{
    let k=if j==0{lo}else{if j==1{lo+first}else{if j==2{lo+vec3(1.0)-last}else{lo+vec3(1.0)}}}
    let after=if j==0{dot(f,first)}else{if j==1{dot(f,vec3(1.0)-first-last)}else{if j==2{dot(f,last)}else{0.0}}}
    let w=rest-after
    rest=after
    if w<=0.0{continue}
    let id=node(k,mass>0.0)
    if id<0{continue}
    let d=p-k
    if mass>0.0{
      let m=w*mass
      field[id].mass+=m
      field[id].center+=m*d
      field[id].velocity+=m*v
      field[id].moment+=m*dot(d,d)
      field[id].rate+=m*dot(d,v)
    }else{
      let a=field[id]
      dv+=w*((a.velocity-v)*blend+(d-a.center)*a.rate)
    }
  }
  return dv
}
/// 将三维位置（以格长为单位）、速度和正质量投到网格。所有粒子投完再求解。
pub fn scatter(p:vec3,v:vec3,mass:f32){
  if !projected && mass>0.0{let _unused=transfer(p,v,mass)}
}
/// 投影局部径向压缩速度。保留整体平移和膨胀，按秒设置速度混合率。
pub fn project(dt:f32,coupling:f32){
  if projected{return}
  projected=true
  let retain=exp(-max(0.0,dt)*max(0.0,coupling))
  blend=1.0-retain
  let pressure=retain*(1.0-pow(retain,7.0))
  for i in 0..used{
    let a=field[i]
    let mean=a.center/a.mass
    let velocity=a.velocity/a.mass
    let moment=a.moment-dot(mean,a.center)
    // Orthogonal projection of the compressive affine mode, regularised
    // for singleton nodes. Its mass-weighted impulse sums to zero.
    let compression=max(0.0,dot(mean,a.velocity)-a.rate)
    field[i].rate=pressure*compression/(max(0.0,moment)+0.006*a.mass)
    field[i].center=mean
    field[i].velocity=velocity
  }
}
/// 只回传网格修正的速度增量，沿用投影前的位置和速度。
pub fn delta(p:vec3,v:vec3)->vec3{
  if !projected{return vec3(0.0)}
  return transfer(p,v,0.0)
}
