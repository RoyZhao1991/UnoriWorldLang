use stock from "std/stock"
use form from "std/form"

universe {adaptive:false}
cinema {
  reflection:1.0, reflectionBounces:1, reflectionLayers:4,
  rayMaterials:true, rayMedia:true, rayMediumDepth:2, curve:"linear"
}

input shell:f32=1.4
input core:f32=1.8
input dye:vec3=vec3(0.16,0.04,0.08)
input ink:vec3=vec3(0.03,0.2,0.5)
input inside:bool=true
state hidden:bool=false
on key "Digit1" down { hidden = !hidden }
on key "KeyR" down { hidden = false }

sky(_d) { return vec3(0.0) }
material Mirror {
  surface(f) { return Surface{albedo:vec3(1.0),normal:f.normal,metal:1.0,rough:0.0} }
}
mesh Cube {
  crease(1deg)
  form.box(vec3(0.0),vec3(1.0),NO_ROTATION)
}
material Glass medium two_sided {
  surface(f) {
    return Medium{normal:f.normal,boundary:true,rough:0.0,ior:f.tint.w,absorption:f.tint.xyz}
  }
}

world {
  let rgb=vec3(0.8,0.5,0.3)
  place stock.Panel with Mirror at Transform{scale:vec3(4.0,4.0,1.0)}
  place stock.Panel with stock.Lamp at transform(vec3(0.0,0.0,18.0),quat(0.0,1.0,0.0,0.0),vec3(40.0,40.0,1.0)) tint vec4(rgb,1.0) radiance rgb
}
on view(_a) {
  camera {eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.199337305}
  sun {dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade {bloom:0.0,vignette:0.0}
  let center=vec3(0.0,0.0,10.0)
  draw Cube with Glass at transform(center,NO_ROTATION,vec3(3.0)) tint vec4(dye,shell)
  if inside && !hidden {
    draw Cube with Glass at translate(center) tint vec4(ink,core)
  }
}
