// A particle, a data point and a moving box share one selection output.
// Category and generation are part of the returned record.
use s from "std/selection"
use m from "std/mechanics"
use stock from "std/stock"
const cam:Camera=Camera{eye:vec3(0.0,0.0,4.0),look:vec3(0.0),fov:90deg}
input cursor:vec2=vec2(0.0)
input shift:f32=0.0
input epoch:i32=3
input autoMove:bool=true
state clock:f32=0.0
state mouse:vec2=vec2(0.0)
state manual:bool=false
state query:vec4=vec4(0.0)
state offset:f32=0.0
output selected:vec4=vec4(-1.0)
storage request:[vec4;1] from query
storage points:[vec4;2]
storage picked:[vec4;1]
on pointer down(p,_b){mouse=p;manual=true}
on tick(dt){
  clock+=dt
  offset=shift+if autoMove{0.48*sin(clock)}else{0.0}
  query=vec4(if manual{mouse}else{cursor},offset,f32(epoch))
}
compute position(i) tick -> points {
  return vec4(f32(i)*1.6-1.6,request[0].z,0.0,1.0)
}
compute pick(i) tick -> picked {
  let q=request[0]
  var best=s.miss()
  for j in 0..2{
    let p=s.project(vec3(0.0,0.0,4.0),vec3(0.0,0.0,-1.0),vec3(0.0,1.0,0.0),1.0,points[j].xyz)
    if p.z>0.0 && distance(q.xy,p.xy)<0.045{
      let key=if j==0{101.0}else{8231.0}
      best=s.nearest(best,vec4(key,p.z,q.w,f32(j)))
    }
  }
  let origin=vec3(-1.6,-q.z,4.0)
  let d=normalize(vec3(q.xy,-1.0))
  let t=m.cuboid(origin,d,vec3(0.28))
  if t<m.MISS{best=s.nearest(best,vec4(305.0,-t*d.z,q.w,2.0))}
  return best
}
readback tick -> selected = picked[0]
cloud {count:2,positions:"points",life:0,radius:5.0,color:[0.07,0.7,1.0,1.0]}
sky(_d){return vec3(0.0)}
on view(_a){
  camera{eye:cam.eye,look:cam.look,fov:cam.fov}
  let col=if selected.x==305.0{vec3(1.0,0.5,0.08)}else{vec3(0.1,0.6,0.8)}
  draw stock.Block with stock.Lamp at transform(vec3(1.6,offset,0.0),NO_ROTATION,vec3(0.28)) tint vec4(col,1.0)
  if selected.x>=0.0{
    let key=i32(selected.x)
    let p=hud_project(vec3(selected.w*1.6-1.6,offset,0.0))
    text(p.xy+vec2(0.0,-44.0),18.0,vec4(1.0),CENTER,"{key}")
  }
}
