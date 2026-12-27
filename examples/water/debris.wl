// Compact pool of submerged and floating rigid bodies. Metres, kg, seconds.
// 1 = buoy, 2 = timber, 3 = rock. Floats transfer momentum through contact()
// and floatBox(). Collisions use conservative bounding volumes.
use n from "std/noise"
use rb from "std/motion"
use hull from "std/flotation"
pub const N:i32=8
pub const BOX:vec3=vec3(0.51,0.28,0.41)
pub struct Object {rig:rb.Body=rb.REST,kind:i32=0,radius:f32=0.0,age:f32=0.0,entered:bool=false}
state things:[Object;N]=[Object{};N]
state cursor:i32=0
state last:i32=0
state count:i32=0
state impacts:i32=0
state crossings:i32=0
state lastImpact:f32=0.0
state contactCount:i32=0
pub fn total()->i32{return count}
pub fn item(i:i32)->Object{return things[i]}
pub fn newest()->Object{return things[last]}
pub fn stats()->vec4{return vec4(f32(impacts),f32(crossings),lastImpact,f32(contactCount))}
pub fn clear(){
  for i in 0..N{things[i]=Object{}}
  count=0;cursor=0;last=0;impacts=0;crossings=0;lastImpact=0.0;contactCount=0
}
pub fn drop(kind:i32,at:vec2,height:f32,waterY:f32,density:f32){
  let pos=vec3(at.x,waterY+height,at.y)
  let r=if kind==1{0.199}else{if kind==2{0.26}else{0.174}}
  var b=rb.sphere(pos,r,density)
  if kind==2{b=rb.box(pos,BOX,density)}
  b.rot=axis_angle(normalize(vec3(0.6,0.5,0.4)),0.21)
  b.velocity=vec3(-0.18,-0.13,0.09)
  b.spin=vec3(0.45,-0.31,0.24)
  things[cursor]=Object{rig:b,kind:kind,radius:r}
  last=cursor
  cursor=(cursor+1)%N;count=min(N,count+1)
}
// Buoyancy is a volume integral. This reflection helper is used only on
// solid boundaries and never creates a second water-surface impulse.
fn wall(obj:rb.Body,n:vec3,depth:f32)->rb.Body{
  var b=obj
  if depth>0.0{
    b.pos+=depth*n
    let rel=min(0.0,dot(b.velocity,n))
    b.velocity-=n*(1.24*rel)
  }
  return b
}
pub struct Response{hit:rb.Impulse,kick:f32}
pub fn advance(i:i32,floorY:f32,ship:rb.Body,visible:bool,next:rb.Body,water:f32,drag:f32,dt:f32)->Response{
  var obj=things[i]
  let old=obj.rig
  let r=obj.radius
  let base=if obj.kind==2{BOX.y*0.5}else{r}
  var b=next
  var kick=0.0
  let penetration=water-b.pos.y+base
  let depth=saturate(penetration/(base*2.0))
  if !obj.entered && penetration>0.0{
    obj.entered=true;impacts+=1
    let speed=clamp(-old.velocity.y,0.0,8.0)
    lastImpact=0.5*b.mass*speed*speed
    kick=min(1.36,speed*r*0.96)
  }
  if obj.entered && old.pos.y<water && b.pos.y>=water{crossings+=1}
  // Submerged spin damping, increasing with the immersed fraction.
  b.spin*=exp(-dt*(0.048+depth*1.69*drag))
  if b.pos.y<floorY+base{
    b=wall(b,vec3(0.0,1.0,0.0),floorY+base-b.pos.y)
    b.velocity*=exp(-dt*7.35);b.spin*=exp(-dt*9.8)
  }
  b=wall(b,vec3(-1.0,0.0,0.0),b.pos.x+r-0.54)
  b=wall(b,vec3(1.0,0.0,0.0),-7.18+r-b.pos.x)
  b=wall(b,vec3(0.0,0.0,-1.0),b.pos.z+r-5.3)
  b=wall(b,vec3(0.0,0.0,1.0),-4.8+r-b.pos.z)
  var result=rb.Impulse{}
  if visible{
    let local=conjugate(ship.rot)*(b.pos-ship.pos)
    let u=clamp(local.z/1.87,-1.0,1.0)
    let width=hull.beam(hull.Hull{},u)*0.92
    let pad=width+r-abs(local.x)
    let deck=0.207+0.185*u*u+0.105*u*u*u
    let roof=deck+base-local.y
    let bottom=local.y+0.22-0.16*u*u+base
    if pad>0.0 && abs(local.z)<1.87+r && bottom>0.0 && roof>0.0{
      let dir=if local.x>=0.0{1.0}else{-1.0}
      var axis=vec3(dir,0.0,0.0)
      var lengthOut=pad
      if 1.87+r-abs(local.z)<pad{
        axis=vec3(0.0,0.0,sign(local.z))
        lengthOut=1.87+r-abs(local.z)
      }
      // Keep objects arriving from above on the deck envelope. A submerged
      // impact from underneath goes to the keel instead of jumping sideways.
      var span=r
      if roof<lengthOut{
        lengthOut=roof;axis=vec3(0.0,1.0,0.0);span=base
      }
      if bottom<lengthOut{
        lengthOut=bottom;axis=vec3(0.0,-1.0,0.0);span=base
      }
      let n=ship.rot*axis
      b.pos+=n*lengthOut
      let arm=b.pos-ship.pos-n*span
      let speed=min(0.0,dot(b.velocity-rb.velocityAt(ship,arm),n))
      let rotation=conjugate(ship.rot)*cross(arm,n)
      let massInv=1.0/b.mass+1.0/ship.mass+dot(rotation,rotation/ship.inertia)
      let rebound=if speed< -0.55{0.17}else{0.0}
      let j=n*((-(1.0+rebound)*speed)/massInv)
      b.velocity+=j/b.mass
      result=rb.apply(result,arm,-j)
      if speed< -0.06{contactCount+=1}
    }
  }
  obj.rig=b;obj.age+=dt;things[i]=obj
  return Response{hit:result,kick:kick}
}
pub fn pairs(){
  for i in 0..count{
    for j in i+1..count{
      var a=things[i]
      var b=things[j]
      let delta=b.rig.pos-a.rig.pos
      let d=length(delta)
      let sep=a.radius+b.radius-d
      if sep<=0.0{continue}
      let n=if d>0.00001{delta/d}else{vec3(1.0,0.0,0.0)}
      let fa=b.rig.mass/(a.rig.mass+b.rig.mass)
      let fb=1.0-fa
      a.rig.pos-=n*(sep*fa);b.rig.pos+=n*(sep*fb)
      let closing=min(0.0,dot(b.rig.velocity-a.rig.velocity,n))
      a.rig.velocity+=n*(1.28*closing*fa)
      b.rig.velocity-=n*(1.28*closing*fb)
      things[i]=a;things[j]=b
      if closing< -0.06{contactCount+=1}
    }
  }
}

// Approximate the seabed using the rock placement from examples/inlet/sound.wl.

pub fn bedHeight(pos:vec3)->f32{
  var h= -2.77+0.1135*(pos.z-2.2)
  for i in 0..56{
    let p=vec2(n.hash(i+125)*8.3-6.7,1.74+n.hash(i+116)*6.6)
    let r=0.36+0.84*n.hash(i+245)
    let d=pos.xz-p
    let k=1.0-dot(d,d)/(r*r)
    if k>0.0{h=max(h,-1.65+0.78*r*sqrt(k))}
  }
  return h
}
