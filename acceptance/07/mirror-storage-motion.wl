// A stationary mesh behind the eye. Its vertices read a GPU cursor and
// a constant path table. Arrow keys pick a direction, Space holds the pose.
use s from "std/stock"
program "07.03 · GPU motion in a mirror" {tick_rate:6hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayTriangles:4,curve:"linear"}
state speed:i32=1
on key "ArrowRight" down {speed=1}
on key "ArrowLeft" down {speed=-1}
on key "Space" down {speed=if speed==0 {1} else {0}}
input bias:f32=0.0
input gain:f32=1.0
const route:[vec2;8]=[
  vec2(0.0,0.0),vec2(0.625,0.375),vec2(1.25,0.5),vec2(1.875,0.375),
  vec2(2.5,0.0),vec2(1.875,-0.375),vec2(1.25,-0.5),vec2(0.625,-0.375)]
storage pace:[i32;1] from speed
storage cursor:[i32;1]
storage path:[vec2;8] from route
storage tones:[f32;1] from bias
storage watts:[f32;1] from gain
compute seed(i) start -> cursor {return 0}
compute advance(i) tick -> cursor {return (cursor[i]+8+pace[0])%8}

mesh Card {
  displaced(3.0,3.0)
  let n=vec3(0.0,0.0,1.0)
  let a=vert_full(vec3(-0.5,-0.5,0.0),n,vec2(0.0,1.0))
  let b=vert_full(vec3( 0.5,-0.5,0.0),n,vec2(1.0,1.0))
  let c=vert_full(vec3( 0.5, 0.5,0.0),n,vec2(1.0,0.0))
  let d=vert_full(vec3(-0.5, 0.5,0.0),n,vec2(0.0))
  quad(a,b,c,d)
}
fn samplePath()->vec2{return path[cursor[0]]}
fn slide(p:vec3)->vec3{
  let pose=samplePath()
  return vec3(pose.x+pose.y*p.y,0.0,0.0)
}
fn reflectance(p:vec3)->f32{return 0.5+0.2*p.x+tones[0]}
material Mirror {
  surface(f){return Surface{normal:f.normal,metal:1.0,rough:0.05,albedo:vec3(1.0)}}
}
material Ink {
  displace(v){return slide(v.local)}
  varying(v){return vec4(v.uv,reflectance(v.world),1.0)}
  surface(f){
    let color=f.attr.xyz*watts[0]
    return Surface{normal:f.normal,albedo:vec3(0.0),glow:color,unlit:true}
  }
}
sky(_d){return vec3(0.0)}
world {
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(3.6,2.0,1.0))
  place Card with Ink at transform(vec3(-1.25,0.0,6.3),quat(0.0,1.0,0.0,0.0),vec3(0.76,1.36,1.0))
}
on view(_a){
  camera{eye:vec3(0.0,0.0,0.7),look:vec3(0.0),fov:0.927295218}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
}
