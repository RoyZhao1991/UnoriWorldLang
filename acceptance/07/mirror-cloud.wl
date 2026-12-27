// A grid and two extra slots expose projection and depth errors.
// Slots 127 and 256 coincide in projection, with the farther one drawn last.
// Arrows move the points, C changes the pigment, Space changes radii,
// B inserts an opaque plane between depths, D unfolds the camera, R resets.
use s from "std/stock"
program "07.03 · Cloud depth" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayCloud:true,rayTriangles:4,curve:"linear"}
cloud {count:257,baseId:1001,positions:"centres",colors:"pigments",radii:"sizes",additive:false}

state controls:vec4=vec4(0.0)
state direct:bool=false
state screen:bool=false
storage options:[vec4;1] from controls
storage centres:[vec4;257]
storage pigments:[vec4;257]
storage sizes:[f32;257]
on key "ArrowRight" down {controls.x=min(controls.x+1.0,3.0)}
on key "ArrowLeft" down {controls.x=max(controls.x-1.0,-3.0)}
on key "KeyC" down {controls.y=1.0-controls.y}
on key "Space" down {controls.z=1.0-controls.z}
on key "KeyB" down {screen=!screen}
on key "KeyD" down {direct=!direct}
on key "KeyR" down {controls=vec4(0.0);screen=false;direct=false}

fn centre(i:i32)->vec4 {
  let dx=0.25*options[0].x
  if i==256{return vec4(-dx,0.0,6.004,1.0)}
  let z=3.004+f32(i%3)
  let scale=(z+1.996)/6.0
  return vec4(0.5*f32(i%17-8)*scale+dx,f32(i/17-7)*scale/3.0,z,1.0)
}
fn pigment(i:i32)->vec4 {
  if i==255{return vec4(1.0,1.0,1.0,0.0)}
  var c=vec4(0.0625+f32(i%17)/32.0,0.375,0.625-f32(i/17)/32.0,0.5)
  if i==127{c=vec4(0.0625,0.4375,0.875,0.5)}
  if i==256{c=vec4(0.8125,0.1875,0.03125,0.625)}
  return if options[0].y>0.0 {vec4(c.zxy,c.w)} else {c}
}
fn size(i:i32)->f32 {
  if i==0{return 0.0}
  let extra=2.0*options[0].z
  if i==127{return 19.0+extra}
  if i==256{return 13.0+3.0*extra}
  return 3.0+f32(i%3)+extra
}
compute initCentre(i) start -> centres {return centre(i)}
compute initPigment(i) start -> pigments {return pigment(i)}
compute initSize(i) start -> sizes {return size(i)}
compute move(i) tick -> centres {return centre(i)}
compute paint(i) tick -> pigments {return pigment(i)}
compute resize(i) tick -> sizes {return size(i)}
material Mirror {
  surface(f){return Surface{normal:f.normal,metal:1.0,albedo:vec3(1.0),rough:0.04}}
}
material Back {
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),glow:vec3(0.0625,0.03125,0.015625),unlit:true}}
}
sky(_d){return vec3(0.0)}
on view(_a){
  if direct {
    camera{eye:vec3(0.0,0.0,-1.996),look:vec3(0.0,0.0,5.0),fov:0.927295218}
  }else{
    camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.927295218}
    draw s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(3.6,2.1,1.0))
  }
  if screen {
    draw s.Panel with Back at transform(vec3(0.0,0.0,4.504),yaw(180deg),vec3(12.0,7.0,1.0))
  }
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
}
