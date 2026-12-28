// The eye looks down -Z. The glowing dial at +Z can only appear in the mirror.
// C changes a uniform. Space moves the dial. R returns it to the left.
use s from "std/stock"
program "昼针 / Solar hand" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayHitCache:true,rayTriangles:4,curve:"linear"}

state right:bool=false
state cool:bool=false
state elapsed:f32=0.0
uniform angle:f32=0.0
uniform pigment:vec3=vec3(1.0)
on tick(dt){elapsed+=dt}
on key "KeyC" down {cool=!cool}
on key "Space" down {right=!right}
on key "KeyR" down {right=false;cool=false;elapsed=0.0}

material Mirror {
  surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0,rough:0.04}}
}
material Dial {
  surface(f){
    let p=f.local.xy
    let r=length(p)
    let hand=vec2(cos(angle),sin(angle))
    let needle=length(p-clamp(dot(p,hand),0.0,0.345)*hand)
    let rim=1.0-smoothstep(0.005,0.012,abs(r-0.36))
    let face=0.48*(1.0-smoothstep(0.12,0.35,r))
    let light=rim+face+exp(-27.0*abs(r-0.36))*0.43
    let ink=1.0-smoothstep(0.003,0.012,needle)
    return Surface{normal:f.normal,unlit:true,albedo:vec3(0.0),glow:light*pigment+vec3(ink)}
  }
}
sky(_d){return vec3(0.0)}
on view(_a){
  angle=elapsed*0.85
  pigment=if cool {vec3(0.02,0.66,1.0)} else {vec3(1.0,0.31,0.025)}
  let x=if right {1.85} else {-1.85}
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.75}
  draw s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(4.0,2.0,1.0))
  draw s.Panel with Dial at transform(vec3(x,0.0,5.0),yaw(180deg),vec3(4.7))
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
}
