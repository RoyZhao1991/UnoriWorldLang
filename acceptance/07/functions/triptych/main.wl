// Space freezes the water and sun. R reverses the sweep.
use s from "std/stock"
use form from "std/form"
use wave from "../shared/wave.wl"
program "三棱光  /  TRIPTYCH" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:"scene",rayTriangles:40,reflectionLayers:2,rayMediumDepth:1,curve:"aces"}

state live:bool=true
state speed:f32=1.0
state seconds:f32=0.0
uniform phase:f32=0.0
on tick(dt){if live {seconds+=speed*dt}}
on key "Space" down {live=!live}
on key "KeyR" down {speed=-speed}

mesh Pane {crease(45deg);form.box(vec3(0.0),vec3(1.0),NO_ROTATION)}
material Mirror {
  surface(f){return Surface{normal:f.normal,metal:1.0,albedo:vec3(1.0),rough:0.0}}
}
material Plaster {
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.82),ior:1.0,rough:0.8}}
}
material Amber medium two_sided {
  surface(f){
    var n=f.normal
    if n.z>0.5 {
      n=wave.normal(f.world.x-3.0,f.world.y+0.6,phase,1.2)
    }
    return Medium{normal:n,ior:1.5,boundary:true,rough:0.0,caustics:1.0,absorption:vec3(0.025,0.15,0.65)}
  }
}
material Jade medium two_sided {
  surface(f){
    var n=f.normal
    if n.z>0.5 {
      n=wave.normal(f.world.x-2.5,f.world.y,-phase*0.75,0.9)
    }
    return Medium{normal:n,ior:1.5,boundary:true,rough:0.0,caustics:1.0,absorption:vec3(0.45,0.03,0.18)}
  }
}
material Cobalt medium two_sided {
  surface(f){
    var n=f.normal
    if n.z>0.5 {
      n=wave.normal(f.world.x-3.6,f.world.y-0.6,phase*1.4,1.6)
    }
    return Medium{normal:n,ior:1.5,boundary:true,rough:0.0,caustics:1.0,absorption:vec3(0.62,0.23,0.035)}
  }
}
sky(_d){return vec3(0.0)}
world {
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(1.0,0.6,1.0)) radiance vec3(0.0)
  place Pane with Amber at transform(vec3(3.6,-0.6,7.0),NO_ROTATION,vec3(2.3,0.29,1.0))
  place Pane with Jade at transform(vec3(3.6,0.0,7.0),NO_ROTATION,vec3(2.3,0.29,1.0))
  place Pane with Cobalt at transform(vec3(3.6,0.6,7.0),NO_ROTATION,vec3(2.3,0.29,1.0))
  place s.Panel with Plaster at transform(vec3(0.0,0.0,12.0),quat(0.0,1.0,0.0,0.0),vec3(3.6,2.2,1.0))
}
on view(a){
  phase=seconds+if live {speed*a/60.0} else {0.0}
  let angle=0.033*sin(0.52*phase)
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.10}
  sun{dir:vec3(0.6*cos(angle),0.6*sin(angle),-0.8),color:vec3(1.65),ambient:0.0}
  grade{bloom:0.052,vignette:0.15}
}
