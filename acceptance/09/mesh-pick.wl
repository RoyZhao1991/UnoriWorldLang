// A single original OBJ is shared by the renderer and GPU ray queries.
use p from "std/pickmesh"
use s from "std/selection"
use m from "std/mechanics"
program "Indexed instance query" {tick_rate:60hz,triangles:5200000,lod_px:0.0001}
universe {adaptive:false}
mesh Finial from "../../examples/orrery/finial.obj"
const vertices:[vec4;1800]=mesh_triangles(Finial)
const cam:Camera=Camera{eye:vec3(0.0,0.0,80.0),look:vec3(0.0),fov:90deg,range:256.0}
input cursor:vec2=vec2(0.0004625,0.0014625)
input free:bool=false
input rayOrigin:vec3=vec3(0.0,0.0,80.0)
input rayVector:vec3=vec3(0.0,0.0,-1.0)
input clip:vec2=vec2(0.001,256.0)
input active:bool=true
output hit:vec4=vec4(-1.0,0.0,0.0,0.0)
state mouse:vec2=vec2(0.0)
state manual:bool=false
state bounds:[vec4;2]=[vec4(0.0);2]
state rayData:[vec4;2]=[vec4(0.0);2]
storage limits:[vec4;2] from bounds
storage query:[vec4;2] from rayData
storage corners:[vec4;1800] from vertices
storage candidates:[vec4;8192]
storage blocks:[vec4;128]
storage winner:[vec4;1]
uniform chosen:f32=-1.0

fn pose(id:i32)->Transform{
  let k=id%4096
  let pos=vec3(f32(k%64-32)*1.75,f32(k/64-32)*2.0-0.74,if id<4096 {0.0} else {-3.0})
  var q=NO_ROTATION
  if id%4==1 {q=quat(0.0,0.6,0.0,0.8)}
  if id%4==2 {q=quat(0.28,0.0,0.0,0.96)}
  if id%4==3 {q=quat(-0.28,0.0,0.0,0.96)}
  let scale=vec3(0.75+0.125*f32(id/4%3),0.5+0.0625*f32(id%3),0.85+0.03125*f32(id%5))
  return Transform{pos:pos,rot:q,scale:scale}
}
on start{
  var lo=vertices[0].xyz
  var hi=lo
  for i in 1..len(vertices){
    lo=min(lo,vertices[i].xyz)
    hi=max(hi,vertices[i].xyz)
  }
  let pad=0.00001*max(vec3(1.0),max(abs(lo),abs(hi)))
  bounds[0]=vec4(lo-pad,0.0)
  bounds[1]=vec4(hi+pad,0.0)
}
on pointer down(xy,_button){manual=true;mouse=xy}
on tick(_dt){
  var origin=cam.eye
  var d=m.ray(cam,if manual{mouse}else{cursor})
  if free {
    manual=false
    origin=rayOrigin
    d=if dot(rayVector,rayVector)>0.0 {normalize(rayVector)} else {vec3(0.0)}
  }
  rayData[0]=vec4(origin,clip.x)
  rayData[1]=vec4(d,if active{clip.y}else{-1.0})
}
compute intersect(i) tick -> candidates {
  var best=s.miss()
  let a=query[0]
  let b=query[1]
  if b.w<0.0{return best}
  let local=p.local(pose(i),a.xyz,b.xyz,a.w,b.w)
  if !p.overlaps(local,limits[0].xyz,limits[1].xyz){return best}
  for j in 0..len(corners)/3{
    let k=3*j
    let h=p.face(local,i,j,corners[k].xyz,corners[k+1].xyz,corners[k+2].xyz)
    best=p.closer(best,h)
  }
  return best
}
compute group(i) tick -> blocks{
  var best=s.miss()
  for j in 0..64{best=p.closer(best,candidates[64*i+j])}
  return best
}
compute nearest(i) tick -> winner{
  var best=s.miss()
  for j in 0..128{best=p.closer(best,blocks[j])}
  return best
}
readback tick -> hit = winner[0] when active
material Paint display two_sided {
  surface(f){
    let base=if chosen==f.tint.x {vec3(1.0,0.45,0.1)} else {vec3(0.18,0.42,0.78)}
    return Surface{normal:f.normal,albedo:base*(0.3+0.7*abs(f.normal.z))}
  }
}
world {
  for i in 0..8192{place Finial with Paint at pose(i) tint vec4(f32(i),0.0,0.0,1.0)}
}
on view(_a){
  chosen=hit.x
  camera{eye:cam.eye,look:cam.look,fov:cam.fov,range:cam.range}
  if active && hit.x>=0.0 {
    let obj=i32(hit.x)
    let tri=i32(hit.z)
    let point=rayData[0].xyz+hit.y*rayData[1].xyz
    let xy=hud_project(point)
    if xy.z>0.0{
      circle(xy.xy,3.0,vec4(1.0,0.6,0.13,1.0))
      text(xy.xy+vec2(8.0,-10.0),14.0,vec4(1.0),LEFT,"{obj} / {tri}")
    }
  }
}
