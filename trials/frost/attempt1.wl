use stock from "std/stock"
universe {adaptive:false}
cinema {curve:"linear",reflection:1.0,rayMaterials:true,rayMedia:true,
        reflectionBounces:2,reflectionLayers:1,rayRoughSamples:16}

input finish:f32=0.45
input ior:f32=1.5
state polished:bool=false
on key "Digit1" down {polished=true}
on key "KeyR" down {polished=false}
uniform glass:vec2=vec2(0.45,1.5)

material Mirror {
  surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0,rough:0.0}}
}
material Frost medium {
  surface(f){return Medium{normal:f.normal,rough:glass.x,ior:glass.y,thickness:0.0,absorption:vec3(0.0)}}
}
world {
  let back=quat(0.0,1.0,0.0,0.0)
  place stock.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(8000.0,8000.0,1.0)) radiance vec3(0.0,0.0,1.0)
  place stock.Panel with Frost at transform(vec3(0.0,0.0,5.0),back,vec3(20.0,20.0,1.0))
  place stock.Panel with Mirror at transform(vec3(0.0,0.0,8.0),back,vec3(20.0,20.0,1.0)) radiance vec3(1.0,0.0,0.0)
}
sky(_d){return vec3(0.0)}
on view(_a){
  glass=vec2(if polished {0.0} else {finish},ior)
  camera {eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.04}
  sun {dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade {bloom:0.0,vignette:0.0}
}
