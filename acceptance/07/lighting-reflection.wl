// Switch between the physical viewer and its virtual image across z=0.
// At the same field of view the reflected and raster images are horizontal flips.
use s from "std/stock"
program "07.03 · Direct illumination in a mirror" {tick_rate:60hz}
cinema {reflection:1.0,rayMaterials:true,rayTriangles:32,curve:"linear"}
input direct:bool=false
input sunlight:f32=0.0
input intensity:f32=1.0
input strength:f32=0.72
input finish:f32=0.43
input top:f32=0.18
input cone:bool=false
input obstruct:bool=false
input block:bool=false
input radius:f32=3.0
uniform roughness:f32=0.0
uniform conductor:f32=0.0
uniform coat:f32=0.0
material Mirror {
  surface(f){return Surface{normal:f.normal,metal:1.0,rough:0.05,albedo:vec3(1.0)}}
}
material Sheet {
  surface(f){
    let tone=vec3(0.4+0.2*f.uv.x,0.3,0.12)
    return Surface{normal:f.normal,albedo:tone,metal:conductor,rough:roughness,clearcoat:coat,coat_rough:0.36,
      tangent:vec3(1.0,0.0,0.0),anisotropy:0.44}
  }
}
sky(_d){return vec3(0.0)}
world{
  place s.Panel with Sheet at transform(vec3(0.0,0.0,5.0),quat(0.0,1.0,0.0,0.0),vec3(3.2,1.8,1.0))
}
on view(_a){
  roughness=finish
  conductor=strength
  coat=top
  if direct {
    camera{eye:vec3(0.0,0.0,-1.996),look:vec3(0.0,0.0,5.0),fov:0.927295218}
  }else{
    camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.927295218}
    draw s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(3.6,2.0,1.0))
  }
  sun{dir:vec3(0.70710678,0.0,-0.70710678),color:vec3(sunlight),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  let axis=if obstruct {vec3(1.0,0.0,0.0)} else {vec3(-1.0,0.0,1.0)}
  light{at:vec3(1.0,0.0,4.0),color:vec3(1.2,1.0,0.8)*intensity,size:0.15,radius:radius,
    axis:axis,cone:if cone {20deg} else {0.0}}
  if block {
    draw s.Block with s.Lamp at transform(vec3(0.5,0.0,4.5),NO_ROTATION,vec3(0.25)) tint vec4(0.0)
  }
}
