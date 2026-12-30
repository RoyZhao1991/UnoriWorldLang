use s from "std/stock"
program "Coverage and depth" {tick_rate:60hz}
input coverage:f32=1.0
input lightness:f32=0.70
uniform aperture:f32=1.0
uniform paper:f32=0.70

material Shutter two_sided {
  surface(f) {
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:vec3(0.20,0.05,0.03),opacity:aperture}
  }
}

material Screen {
  surface(f) {
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:vec3(paper)}
  }
}

world {
  place s.Panel with Screen at transform(vec3(0.0,0.0,-0.25),NO_ROTATION,vec3(15.0,9.0,1.0))
  place s.Panel with Shutter at transform(vec3(0.0),NO_ROTATION,vec3(1.75,1.28,1.0))
}
on view(_a) {
  aperture=coverage
  paper=lightness
  camera {eye:vec3(0.0,0.0,4.0),look:vec3(0.0)}
}
