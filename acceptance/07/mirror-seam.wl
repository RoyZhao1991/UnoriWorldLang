use s from "std/stock"
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,reflectionBounces:1,rayTriangles:4,curve:"linear"}
material Mirror {
  surface(f){return Surface{normal:f.normal,metal:1.0,rough:0.0,albedo:vec3(1.0)}}
}
material Card {
  surface(f){
    let color=vec3(0.25,0.75,0.75)
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:color}
  }
}
sky(_d){return vec3(0.0)}
world {
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(3.0)) radiance vec3(0.0)
  place s.Panel with Card at transform(vec3(0.0,0.0,8.0),yaw(180deg),vec3(12.0))
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.39479112}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
}
