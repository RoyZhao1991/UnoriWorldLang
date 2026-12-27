program "Two-stage beam splitter" { aspect:1.7777778 }
use stock from "std/stock"

universe { adaptive:false }
cinema {
  curve:"linear",
  reflection:1.0, rayTriangles:16, rayMaterials:true, rayMedia:true,
  reflectionBranches:2, reflectionBounces:3, reflectionLayers:1
}

input n1:f32=1.5
input n2:f32=2.0
input mute:bool=false

material Mirror {
  surface(f) {
    return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0,rough:0.0}
  }
}

// Each instance carries its refractive index in tint.x.
material Splitter medium {
  surface(f) {
    return Medium{normal:f.normal,ior:f.tint.x,thickness:0.1,rough:0.0,
                  absorption:vec3(0.0),scattering:vec3(0.0)}
  }
}

sky(_d) { return vec3(0.0) }

on view(_alpha) {
  camera {eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.1}
  sun {dir:vec3(0.0,1.0,0.0),color:vec3(0.0),ambient:0.0}
  grade {exposure:1.0,bloom:0.0,vignette:0.0}

  let size=vec3(3.0,3.0,1.0)
  let front=vec3(0.0,0.0,1.0)
  let side=vec3(1.0,0.0,0.0)
  let fold=normalize(side-front)
  let turn=rotation_between(front,-side)
  let back=turn*turn

  draw stock.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,size)

  // +Z through the first pane reaches red. Its reflection runs along +X.
  draw stock.Panel with Splitter at transform(vec3(0.0,0.0,6.0),rotation_between(front,fold),size) tint vec4(n1,0.0,0.0,1.0)
  draw stock.Panel with stock.Lamp at transform(vec3(0.0,0.0,10.0),back,size) tint vec4(1.0,0.0,0.0,1.0)

  // +X through the second pane reaches green. Its reflection turns to +Z.
  draw stock.Panel with Splitter at transform(vec3(5.0,0.0,6.0),rotation_between(front,-fold),size) tint vec4(n2,0.0,0.0,1.0)
  draw stock.Panel with stock.Lamp at transform(vec3(9.0,0.0,6.0),turn,size) tint vec4(0.0,1.0,0.0,1.0)
  if !mute {
    draw stock.Panel with stock.Lamp at transform(vec3(5.0,0.0,10.0),back,size) tint vec4(0.0,0.0,1.0,1.0)
  }
}
