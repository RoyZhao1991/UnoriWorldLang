// The last active lamp lies behind a GPU-controlled scattering panel.
// Space places an absorbing filter in the light path. P switches to
// ordinary diffuse shading. Arrow keys adjust forward/backward scattering.
use s from "std/stock"
program "07.03 · Scattering light table" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,reflectionLayers:2,
  contact:1.0,lights:"table",lightCount:"used",rayTriangles:8,curve:"linear"}
input count:i32=4096
input bias:f32=0.4
input power:f32=1.0
state offset:f32=0.0
state filterOn:bool=false
state dusty:bool=true
state used:i32=0
state table:[vec4;8192]=[vec4(0.0);8192]
state controls:vec4=vec4(0.0)
storage inputData:[vec4;1] from controls
storage scatter:[vec4;1]
compute properties(i) tick -> scatter {
  let c=inputData[i]
  return vec4(clamp(c.x+c.y,-0.95,0.95),c.z,0.0,0.0)
}
on key "Space" down {filterOn=!filterOn}
on key "KeyP" down {dusty=!dusty}
on key "ArrowLeft" down {offset-=0.15}
on key "ArrowRight" down {offset+=0.15}
on start {
  for i in 0..4096{
    table[2*i]=vec4(-8.0+f32(i%32)*0.5,8.0,4.0,0.2)
    table[2*i+1]=vec4(1.0)
  }
}
on tick(_dt){
  controls=vec4(bias,offset,if dusty {1.0} else {0.0},0.0)
  let n=clamp(count,0,4096)
  if used>0&&used!=n {table[2*used-2]=vec4(0.0,8.0,4.0,0.2)}
  used=n
  if used>0{
    table[2*used-2]=vec4(1.5,0.0,5.5,5.0)
    table[2*used-1]=vec4(vec3(12.0,8.0,4.0)*power,0.0)
  }
}
material Mirror {
  surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0,rough:0.04}}
}
material Filter medium {
  surface(f){
    return Medium{normal:f.normal,ior:1.0,absorption:vec3(0.1,1.0,2.5),rough:0.0,thickness:0.35}
  }
}
fn suspended(n:vec3)->Surface {
  let v=scatter[0]
  var s=Surface{normal:n,albedo:vec3(0.85,0.65,0.95),rough:1.0}
  s.particle=v.y>0.5
  s.phase=v.x
  return s
}
material Mist blend two_sided {
  surface(f){return suspended(f.normal)}
}
sky(_d){return vec3(0.0)}
world {
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(3.6,2.1,1.0))
  place s.Panel with Mist at transform(vec3(0.0,0.0,4.0),NO_ROTATION,vec3(12.0,6.5,1.0))
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.927295218}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  if filterOn {
    draw s.Panel with Filter at transform(vec3(0.6,0.0,4.6),yaw(180deg),vec3(0.6,1.2,1.0))
  }
}
