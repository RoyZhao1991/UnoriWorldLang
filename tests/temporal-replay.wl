use stock from "std/stock"
program "Temporal replay" {tick_rate:60hz}
cinema {taa:0.87,shutter:1.0}
universe {adaptive:false}
state capture:bool=false
state rewind:bool=false
state hasSave:bool=false
checkpoint when capture restore when rewind
on key "KeyS" down {capture=true;hasSave=true}
on key "KeyR" down {if hasSave {rewind=true}}
output stepNumber:i32=0
on tick(dt){stepNumber+=1}
sky(_d){return vec3(0.0)}
material Stripes {
  surface(f){
    let c=0.34+0.28*cos(2.0*PI*47.0*f.local.x)
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:vec3(c,0.3*c,0.7*c)}
  }
}
world {
  place stock.Block with Stripes at Transform{pos:vec3(0.0,-1.7,0.0),scale:vec3(5.0,0.85,0.02)}
}
on view(_a){
  let t=f32(stepNumber)
  let pan=1.2*sin(t*0.085)
  camera{eye:vec3(pan,0.0,5.4),look:vec3(pan,0.0,0.0),fov:90deg}
  let x=3.0*sin(t*0.133)
  draw stock.Block with Stripes at Transform{pos:vec3(x,1.4,0.1),scale:vec3(2.3,0.9,0.02)}
  draw stock.Block with stock.Lamp at Transform{pos:vec3(-x,0.0,0.25),scale:vec3(0.5,1.0,0.1)} tint vec4(1.0)
  grade{exposure:1.0,bloom:0.0,vignette:0.0}
}
