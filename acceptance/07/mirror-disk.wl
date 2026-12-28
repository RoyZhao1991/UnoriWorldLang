// 0 clears the stop. 1, 2, 3 block the left, middle and right light paths.
// H, D and V turn the glass, stop and Sun together by 0, 30 and 90 degrees.
// P, S and F set the solar diameter to 0°, 0.53° and 2°.
use s from "std/stock"
use form from "std/form"
program "07.03 · Solar disk" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:"scene",rayTriangles:18,reflectionLayers:2,rayMediumDepth:1,raySunPaths:9,curve:"linear"}

state stopX:f32=0.0
state angle:f32=0.0
state diameter:f32=0.53deg
uniform axis:vec2=vec2(1.0,0.0)
on key "KeyP" down {diameter=0.0}
on key "KeyS" down {diameter=0.53deg}
on key "KeyF" down {diameter=2deg}
on key "KeyH" down {angle=0.0}
on key "KeyD" down {angle=30deg}
on key "KeyV" down {angle=90deg}
on key "Digit0" down {stopX=0.0}
on key "Digit1" down {stopX=3.648}
on key "Digit2" down {stopX=4.248}
on key "Digit3" down {stopX=4.848}

mesh Pane {crease(45deg);form.box(vec3(0.0),vec3(1.0),NO_ROTATION)}
material Silver {
  surface(f){return Surface{normal:f.normal,metal:1.0,rough:0.0,albedo:vec3(1.0)}}
}
material Screen {
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.5,0.6,0.7),rough:0.8,ior:1.0}}
}
material Wave medium two_sided {
  surface(f){
    var n=f.normal
    if n.z>0.5 {
      let u=dot(f.world.xy,axis)-3.0
      let w=u*u+0.36
      // Snell at exit. The internal direction times the index is
      // (-0.6, 0, sqrt(1.5^2 - 0.6^2)). The ray travels four more metres.
      let outgoing=normalize(vec3(axis*(-3.0*w-0.72*u),4.0*w))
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
  axis=vec2(cos(angle),sin(angle))
  let pose=axis_angle(vec3(0.0,0.0,1.0),angle)
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.39479112}
  sun{dir:vec3(0.6*axis,-0.8),color:vec3(0.45),ambient:0.0,source_angle:diameter}
  grade{bloom:0.0,vignette:0.0}
  draw Pane with Wave at transform(vec3(3.6*axis,7.0),pose,vec3(1.9,2.0,1.0))
  if stopX>0.0 {
    draw s.Panel with Silver at transform(vec3(stopX*axis,5.5),pose,vec3(0.36,4.0,1.0)) radiance vec3(0.0)
  }
}
