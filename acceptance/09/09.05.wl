// Pick a point once, then track its ID and generation as its position moves.
use s from "std/selection"
universe {adaptive:false}
input slot:i32=36
input epoch:i32=1
input reselect:bool=false
input animate:bool=true
state clock:f32=0.0
state mouse:vec2=vec2(0.0)
state click:bool=false
state request:vec4=vec4(0.0)
state lookup:vec4=vec4(0.0)
output tracked:vec4=vec4(-1.0)
output anchor:vec4=vec4(0.0)
storage command:[vec4;1] from request
storage pointer0:[vec4;1] from lookup
storage dots:[vec4;64]
storage lock:[vec4;1]
storage target:[vec4;1]
storage colors:[vec4;64]
on pointer down(p,_b){mouse=p;click=true}
on tick(dt){
  if animate{clock+=dt}
  request=vec4(clock,f32(slot),f32(epoch),if reselect{1.0}else{0.0})
  lookup=vec4(mouse,if click{1.0}else{0.0},0.0)
  click=false
}
compute move(i) tick -> dots{
  let t=command[0].x
  let x=f32(i%8)-4.0
  let y=f32(i/8)-4.0
  return vec4(x+0.35*sin(t),y,0.0,command[0].z)
}
compute follow(i,tick) tick -> lock{
  let m=pointer0[0]
  let q=command[0]
  if m.z>0.0{
    var best=s.miss()
    for j in 0..64{
      let p=dots[j]
      let d=distance(p.xy/5.0,m.xy)
      if d<0.06{best=s.nearest(best,vec4(f32(j),d,p.w,1.0))}
    }
    return best
  }
  var record=lock[0]
  if tick==0 || q.w>0.0{record=vec4(q.y,0.0,q.z,1.0)}
  let id=i32(record.x)
  if id<0 || id>=64{return s.miss()}
  if !s.current(id,i32(dots[id].w),record){return s.miss()}
  return record
}
compute find(i) tick -> target{
  let id=i32(lock[0].x)
  if id<0{return vec4(0.0)}
  return dots[id]
}
compute paint(i) tick -> colors{
  return if lock[0].x==f32(i){vec4(1.0,0.55,0.06,1.0)}else{vec4(0.08,0.48,0.78,0.9)}
}
readback tick -> tracked = lock[0]
readback tick -> anchor = target[0]
cloud {count:64,positions:"dots",colors:"colors",life:0,radius:5.0}
sky(_d){return vec3(0.0)}
on view(_a){
  camera{eye:vec3(0.0,0.0,5.0),look:vec3(0.0),fov:90deg}
  let id=i32(tracked.x)
  if id>=0{
    let p=hud_project(anchor.xyz)
    let size=hud_size()
    if p.z>0.0 && p.x>0.0 && p.x<size.x && p.y>0.0 && p.y<size.y{
      let end=p.xy+vec2(48.0,-40.0)
      let ink=vec4(1.0,0.63,0.16,1.0)
      line(p.xy,end,1.5,ink)
      circle(end,3.0,ink)
      text(end+vec2(6.0,-12.0),18.0,ink,LEFT,"{id}")
    }
  }
}
