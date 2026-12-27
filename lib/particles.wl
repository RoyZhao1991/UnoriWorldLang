// Independent, tightly packed particle streams. A slot lives until removal.
// Iterate backwards when retiring: remove fills the hole with the last item.
@option(1)
pub const CAPACITY:i32=256
pub struct Particle {
  pos:vec3, velocity:vec3, radius:f32, tag:i32, age:f32
}
const ZERO:Particle=Particle{pos:vec3(0.0),velocity:vec3(0.0),radius:0.0,tag:0,age:0.0}
state live:i32=0
state items:[Particle;CAPACITY]=[ZERO;CAPACITY]
pub fn count()->i32{return live}
pub fn get(i:i32)->Particle{return items[i]}
@discard
pub fn spawn(pos:vec3,velocity:vec3,radius:f32,tag:i32)->bool{
  if live>=CAPACITY{return false}
  items[live]=Particle{pos:pos,velocity:velocity,radius:radius,tag:tag,age:0.0}
  live+=1
  return true
}
pub fn remove(i:i32){
  if i>=0 && i<live{
    live-=1
    if i!=live{items[i]=items[live]}
  }
}
pub fn clear(){live=0}
// Quadratic drag integrated against a constant background velocity,
// then an external acceleration and semi-implicit position update.
pub fn step(i:i32,dt:f32,accel:vec3,wind:vec3,drag:f32)->Particle{
  var p=items[i]
  let v=p.velocity-wind
  p.velocity=wind+v/(1.0+max(0.0,drag)*length(v)*dt)+accel*dt
  p.pos+=p.velocity*dt
  p.age+=dt
  items[i]=p
  return p
}
