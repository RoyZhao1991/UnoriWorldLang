// Each cloud instance is the same triangle used by the ray test.
// Four reductions select one exact hit out of 1,048,576 candidates.
use s from "std/selection"
use m from "std/mechanics"
universe {adaptive:false}
const cam:Camera=Camera{eye:vec3(0.0,0.0,512.0),look:vec3(0.0),fov:90deg,range:2048.0}
const a:vec3=vec3(-0.45,-0.45,0.0)
const b:vec3=vec3(0.45,-0.45,0.0)
const c:vec3=vec3(0.0,0.45,0.0)
input cursor:vec2=vec2(0.0)
input active:bool=true
state mouse:vec2=vec2(0.0)
state manual:bool=false
state ray:vec4=vec4(0.0)
output hit:vec4=vec4(-1.0)
storage query:[vec4;1] from ray
storage centers:[vec4;1048576]
storage leaves:[vec4;65536]
storage blocks:[vec4;1024]
storage batches:[vec4;32]
storage winner:[vec4;1]
on pointer down(p,_button){mouse=p;manual=true}
on tick(_dt){
  let d=m.ray(cam,if manual{mouse}else{cursor})
  ray=vec4(d,if active{1.0}else{0.0})
}
compute seed(i) start -> centers {
  return vec4(f32(i%1024)-512.0,f32(i/1024)-512.0,0.0,1.0)
}
compute intersect(i) tick -> leaves {
  let ray0=query[0]
  var h=s.miss()
  if ray0.w==0.0{return h}
  for j in 0..16{
    let id=i*16+j
    let o=cam.eye-centers[id].xyz
    h=s.nearest(h,s.triangle(id,o,ray0.xyz,a,b,c,0.1,2048.0))
  }
  return h
}
compute reduce1(i) tick -> blocks{
  var h=s.miss()
  for j in 0..64{h=s.nearest(h,leaves[i*64+j])}
  return h
}
compute reduce2(i) tick -> batches{
  var h=s.miss()
  for j in 0..32{h=s.nearest(h,blocks[i*32+j])}
  return h
}
compute reduce3(i) tick -> winner{
  var h=s.miss()
  for j in 0..32{h=s.nearest(h,batches[j])}
  return h
}
readback tick -> hit = winner[0] when active
cloud {count:1048576,positions:"centers",mesh:[-0.45,-0.45,0.0,0.45,-0.45,0.0,0.0,0.45,0.0],scale:1.0,life:0,color:[0.2,0.65,1.0,1.0]}
sky(_d){return vec3(0.0)}
on view(_a){
  camera{eye:cam.eye,look:cam.look,fov:cam.fov,range:cam.range}
  let id=i32(hit.x)
  if id>=0{
    let p=hud_project(vec3(f32(id%1024)-512.0,f32(id/1024)-512.0,0.0))
    circle(p.xy,5.0,vec4(1.0,0.6,0.13,1.0))
    text(p.xy+vec2(10.0,-10.0),16.0,vec4(1.0),LEFT,"{id}")
  }
}
