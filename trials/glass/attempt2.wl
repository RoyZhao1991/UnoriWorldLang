use stock from "std/stock"
program "Glass in a mirror" { triangles:64, draws:8 }
cinema { reflection:1.0, rayMaterials:true, rayMedia:true, rayTriangles:64,
         reflectionLayers:1, curve:"linear" }

input depth:f32 = 1.0
input remove:bool = false
uniform thicknessM:f32 = 1.0

sky(d) { return vec3(0.0) }

material Silver {
  surface(f) {
    return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0,rough:0.0}
  }
}

material Filter medium {
  surface(f) {
    return Medium{normal:f.normal,ior:1.5,rough:0.0,thickness:thicknessM,
                  absorption:vec3(0.85,0.20,0.03)}
  }
}

// A single interface facing the mirror, normal -Z.
mesh FacingMirror {
  let n = vec3(0.0,0.0,-1.0)
  let a = vert_full(vec3( 0.5,-0.5,0.0),n,vec2(0.0,1.0))
  let b = vert_full(vec3(-0.5,-0.5,0.0),n,vec2(1.0,1.0))
  let c = vert_full(vec3(-0.5, 0.5,0.0),n,vec2(1.0,0.0))
  let d = vert_full(vec3( 0.5, 0.5,0.0),n,vec2(0.0,0.0))
  quad(a,b,c,d)
}

on view(t) {
  camera { eye:vec3(0.0,0.0,2.0), look:vec3(0.0), fov:28deg }
  sun { dir:vec3(0.0,1.0,0.0), color:vec3(0.0) }
  grade { bloom:0.0, vignette:0.0 }
  thicknessM = max(0.0001,depth)
  draw stock.Panel with Silver at transform(vec3(0.0),NO_ROTATION,vec3(16.0,16.0,1.0))
  draw FacingMirror with stock.Lamp at transform(vec3(0.0,0.0,12.0),NO_ROTATION,vec3(64.0,64.0,1.0)) tint vec4(1.0)
  if !remove {
    draw FacingMirror with Filter at transform(vec3(0.0,0.0,3.0),NO_ROTATION,vec3(32.0,32.0,1.0))
  }
}
