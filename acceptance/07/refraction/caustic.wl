// N and W select near/wide. Space runs a continuous sweep. H/D/V/Q rotate.
// For a still tighter triplet use Q then T or F. 0 clears the aperture,
// 1, 2 and 3 suppress the left, middle and right branch independently.
use s from "std/stock"
use form from "std/form"
program "Asymmetric caustic" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:"scene",rayTriangles:18,reflectionLayers:2,rayMediumDepth:1,raySunPaths:9,curve:"linear"}

state radius:f32=0.04
state angle:f32=0.0
state cut:f32=0.0
state live:bool=false
state phase:f32=0.0
uniform axis:vec2=vec2(1.0,0.0)
uniform span:f32=0.04

on key "KeyN" down {radius=0.04;live=false}
on key "KeyW" down {radius=0.64;live=false}
on key "KeyT" down {radius=0.012;live=false}
on key "KeyF" down {radius=0.004;live=false}
on key "Space" down {live=!live}
on tick(dt){if live {phase+=dt;radius=0.04+0.30*(1.0-cos(phase))}}
on key "KeyH" down {angle=0.0}
on key "KeyD" down {angle=30deg}
on key "KeyV" down {angle=90deg}
on key "KeyQ" down {angle=-45deg}
on key "Digit0" down {cut=0.0}
on key "Digit1" down {cut=-1.0}
on key "Digit2" down {cut=0.2}
on key "Digit3" down {cut=0.8}

mesh Pane {crease(45deg);form.box(vec3(0.0),vec3(1.0),NO_ROTATION)}
material Silver {
  surface(f){return Surface{normal:f.normal,metal:1.0,rough:0.0,albedo:vec3(1.0)}}
}
material Screen {
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.5,0.6,0.7),rough:0.8,ior:1.0}}
}
material Lens medium two_sided {
  surface(f){
    var n=f.normal
    if n.z>0.5 {
      let u=dot(f.world.xy,axis)-3.0
      let a2=span*span
      let w=u*u+0.48*a2
      let outgoing=normalize(vec3(axis*(-3.0*w+a2*(0.16*span-1.32*u)),4.0*w))
      n=normalize(vec3(-0.6*axis,1.374772708486752)-outgoing)
    }
    return Medium{normal:n,ior:1.5,rough:0.0,boundary:true,caustics:1.0,
      absorption:vec3(0.04,0.08,0.16)}
  }
}
sky(_d){return vec3(0.0)}
world {
  place s.Panel with Silver at transform(vec3(0.0),NO_ROTATION,vec3(2.0,1.2,1.0)) radiance vec3(0.0)
  place s.Panel with Screen at transform(vec3(0.0,0.0,12.0),quat(0.0,1.0,0.0,0.0),vec3(10.0,6.0,1.0))
}
on view(_a){
  span=radius
  axis=vec2(cos(angle),sin(angle))
  let pose=axis_angle(vec3(0.0,0.0,1.0),angle)
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.10}
  sun{dir:vec3(0.6*axis,-0.8),color:vec3(0.45),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  draw Pane with Lens at transform(vec3(3.6*axis,7.0),pose,vec3(1.9,2.0,1.0))
  if cut!=0.0 {
    let stop=3.0+2.0*0.6/1.374772708486752+0.375+span*cut
    draw s.Panel with Silver at transform(vec3(stop*axis,5.5),pose,vec3(0.4*span,4.0,1.0)) radiance vec3(0.0)
  }
}
