use s from "std/stock"
use form from "std/form"
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,rayMediumDepth:1,
  rayScatterSteps:32,reflectionLayers:4,rayTriangles:32,curve:"aces"}
input shift:vec3=vec3(0.0)
input lampPos:vec3=vec3(-2.8,0.64,5.1)
input lampDir:vec3=vec3(1.0,-0.2,-0.05)
input reach:f32=6.8
input aperture:f32=0.18
input span:f32=1.6
input paneY:f32=0.52
input side:f32=-1.0
input cut:i32=1
input indexOfGlass:f32=1.0
mesh Tank {crease(45deg);form.box(vec3(0.0),vec3(1.0),NO_ROTATION)}
material Mist medium two_sided {
  surface(f){return Medium{normal:f.normal,boundary:true,ior:f.tint.x,rough:0.0,
    absorption:vec3(0.025),scattering:vec3(0.18,0.24,0.32),phase:0.16}}
}
material Silver {
  surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0,rough:0.0}}
}
material Filter blend two_sided {
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),opacity:0.53}}
}
sky(_d){return vec3(0.0)}
on view(_a){
  camera{eye:shift+vec3(0.0,0.0,2.0),look:shift,fov:0.22}
  grade{bloom:0.0,vignette:0.0}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  draw s.Panel with Silver at transform(shift,NO_ROTATION,vec3(4.0)) radiance vec3(0.0)
  draw s.Panel with Silver at transform(shift+vec3(0.0,0.0,9.0),yaw(180deg),vec3(30.0)) radiance vec3(0.0)
  draw Tank with Mist at transform(shift+vec3(0.0,0.0,5.0),NO_ROTATION,vec3(6.0,4.0,span)) tint vec4(indexOfGlass,0.0,0.0,1.0)
  let pane=transform(shift+vec3(side*2.2,paneY,lampPos.z+0.6*lampDir.z),yaw(90deg),vec3(1.8,0.12,1.0))
  if cut==1 {draw s.Panel with Silver at pane radiance vec3(0.0)}
  if cut==2 {draw s.Panel with Filter at pane}
  light{at:shift+lampPos,color:vec3(95.0,18.0,6.0),radius:reach,axis:lampDir,cone:aperture}
}
