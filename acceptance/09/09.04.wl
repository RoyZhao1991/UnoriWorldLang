// Four unsorted layers. Recast after the first refractive interface.
// The visual preview is alpha blended. Only picking follows the refracted ray.
use s from "std/selection"
use stock from "std/stock"
input cursor:vec2=vec2(0.25,0.0)
input cutoff:f32=0.0
input through:bool=false
input ior:f32=1.5
input layers:i32=15
state mouse:vec2=vec2(0.0)
state manual:bool=false
state picked:[vec4;4]=[vec4(-1.0);4]
state params:[vec4;2]=[vec4(0.0);2]
output ids:vec4=vec4(-1.0)
storage controls:[vec4;2] from params
storage traces:[vec4;4]
storage order:[vec4;1]
// x, z, half width, opacity. ID 0 is the entrance to a denser medium.
fn panel(i:i32)->vec4{
  if i==0{return vec4(0.0,3.0,0.7,0.18)}
  if i==1{return vec4(0.0,0.0,2.0,0.91)}
  if i==2{return vec4(0.0,1.0,1.5,1.0)}
  return vec4(0.414,2.0,0.024,0.52)
}
fn encounter(i:i32,eye:vec3,d:vec3)->vec4{
  let a=panel(i)
  let t=(a.y-eye.z)/d.z
  if t<0.0001{return s.miss()}
  let p=eye+t*d
  if abs(p.x-a.x)>a.z || abs(p.y)>0.5{return s.miss()}
  return vec4(f32(i),t,a.w,p.x)
}
on pointer down(p,_b){mouse=p;manual=true}
on tick(_dt){
  params[0]=vec4(if manual{mouse}else{cursor},cutoff,max(1.0,ior))
  params[1]=vec4(f32(layers),if through{1.0}else{0.0},0.0,0.0)
}
compute trace(rank) tick -> traces{
  let q=controls[0]
  let flags=i32(controls[1].x)
  var o=vec3(0.0,0.0,4.0)
  var d=normalize(vec3(q.xy,-1.0))
  var count=0
  var traveled=0.0
  for j in 0..4{
    var best=s.miss()
    for k in 0..4{best=s.nearest(best,encounter(k,o,d))}
    if best.x<0.0{break}
    let id=i32(best.x)
    traveled+=best.y
    if best.z>=q.z && (flags & (1<<id))!=0{
      if count==rank{return vec4(best.x,traveled,best.z,best.w)}
      count+=1
    }
    if best.z>=1.0 && controls[1].y==0.0{break}
    o+=d*best.y
    if id==0{d=s.transmit(d,vec3(0.0,0.0,1.0),1.0/q.w)}
    if d.z>= -0.0000001{break}
  }
  return s.miss()
}
compute collect(i) tick -> order{return vec4(traces[0].x,traces[1].x,traces[2].x,traces[3].x)}
readback tick -> picked = traces[0]
readback tick -> ids = order[0]
material Layer blend{
  surface(f){return Surface{normal:f.normal,albedo:f.tint.xyz,opacity:f.tint.w}}
}
on view(_a){
  camera{eye:vec3(0.0,0.0,4.0),look:vec3(0.0),fov:90deg}
  for i in 0..4{
    let a=panel(i)
    let pos=vec3(a.x,0.0,a.y)
    let col=if ids.x==f32(i){#ff9a26}else{#2dbfea}
    draw stock.Panel with Layer at transform(pos,NO_ROTATION,vec3(2.0*a.z,1.0,1.0)) tint vec4(col,a.w)
    if picked[i].x>=0.0{
      let id=i32(picked[i].x)
      text(vec2(18.0,24.0+22.0*f32(i)),16.0,vec4(1.0),LEFT,"{id}")
    }
  }
}
