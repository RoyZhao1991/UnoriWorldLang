// The eye sees one card, looking down -Z. The source sits behind that
// card at z=-1 and the relay sits behind the eye at z=4. With black sky
// and no lights, only source -> relay -> card can light the visible side.
use s from "std/stock"
program "07.02 · Two hidden surfaces" {tick_rate:60hz}
cinema {gi:1.0,rayMaterials:true,rayTriangles:128,curve:"linear"}
input power:f32=4.0
input paint:vec3=vec3(0.75,0.1875,0.0625)
input shift:f32=0.0
input relay:bool=true
input blocker:i32=0
input cameraX:f32=0.0

material Matte {
  surface(f){return Surface{normal:f.normal,albedo:f.tint.xyz,rough:1.0}}
}
sky(_d){return vec3(0.0)}
world{
  place s.Panel with Matte at transform(vec3(0.0),NO_ROTATION,vec3(1.4,1.0,1.0)) tint vec4(0.8,0.8,0.8,1.0)
}

// Split wide rectangles into tiles so even their conservative per-draw
// bounding spheres stay outside the camera frustum at the tested poses.
fn tiles(corner:vec3,size:vec2,nx:i32,ny:i32,turn:quat,rgb:vec3,emitter:bool){
  for y in 0..ny{
    for x in 0..nx{
      let center=corner+vec3((vec2(f32(x),f32(y))+vec2(0.5))*size,0.0)
      let pose=transform(center,turn,vec3(size,1.0))
      if emitter{draw s.Panel with s.Lamp at pose tint vec4(rgb,1.0)}
      else{draw s.Panel with Matte at pose tint vec4(rgb,1.0)}
    }
  }
}
on view(_a){
  camera{eye:vec3(cameraX,0.0,2.0),look:vec3(0.0),fov:0.927295218}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  let back=quat(0.0,1.0,0.0,0.0)
  if relay{
    tiles(vec3(1.0,-5.0,4.0),vec2(5.0),2,2,back,paint,false)
  }
  tiles(vec3(7.0+shift,-12.0,-1.0),vec2(4.0,6.0),2,4,NO_ROTATION,vec3(power),true)
  // Each shutter cuts a different segment while leaving the other open.
  if blocker==1{
    tiles(vec3(0.5,-5.5,3.5),vec2(2.75),4,4,back,vec3(0.0),false)
  }
  if blocker==2{
    tiles(vec3(6.0,-12.0,-0.5),vec2(4.5,4.0),2,6,NO_ROTATION,vec3(0.0),false)
  }
}
