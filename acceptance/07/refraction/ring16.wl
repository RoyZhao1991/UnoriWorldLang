// Receiver (160,89) at 320x180. N toggles the central plate, F the off-axis plate.
// The other plate's contribution must survive either toggle. Both start with a clear centre.
use s from "std/stock"
use form from "std/form"
program "Off-axis transmission / 16" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:"scene",rayTriangles:30,reflectionLayers:2,rayMediumDepth:1,raySunPaths:16,curve:"linear"}

state centre:bool=false
state remote:bool=true
on key "KeyN" down {centre=!centre}
on key "KeyF" down {remote=!remote}
on key "KeyR" down {centre=false;remote=true}

mesh Cell {crease(45deg);form.box(vec3(0.0),vec3(1.0),NO_ROTATION)}
material Silver {
  surface(f){return Surface{normal:f.normal,metal:1.0,albedo:vec3(1.0),rough:0.0}}
}
material Screen {
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.5,0.6,0.7),rough:0.8,ior:1.0}}
}
material Prism medium two_sided {
  surface(f){
    var n=f.normal
    if n.z>0.5 {n=normalize(vec3(0.10192076181,0.13640860063,0.98539578444))}
    return Medium{normal:n,ior:1.5,rough:0.0,boundary:true,caustics:1.0,absorption:vec3(0.0)}
  }
}
material Plate medium two_sided {
  surface(f){return Medium{normal:f.normal,ior:1.5,rough:0.0,boundary:true,caustics:1.0,absorption:vec3(0.0)}}
}
sky(_d){return vec3(0.0)}
world {
  place s.Panel with Silver at transform(vec3(0.0),NO_ROTATION,vec3(2.0,1.2,1.0)) radiance vec3(0.0)
  place s.Panel with Screen at transform(vec3(0.0,0.0,12.0),quat(0.0,1.0,0.0,0.0),vec3(10.0,6.0,1.0))
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.10}
  sun{dir:vec3(0.6,0.0,-0.8),color:vec3(0.45),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  if remote {
    draw Cell with Prism at transform(vec3(3.61299673548,0.47720964757,7.96),NO_ROTATION,vec3(0.06,0.05,0.04))
  }
  if centre {
    draw Cell with Plate at transform(vec3(3.02134845205,0.00389102084,7.96),NO_ROTATION,vec3(0.06,0.05,0.04))
  }
}
