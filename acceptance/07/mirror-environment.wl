// A mirrored studio. D unfolds the camera behind the first mirror.
// P switches between a plane and five samples. Drag the distant lights,
// turn off the entire environment with L, or pause its rotation with Space.
use stock from "std/stock"
use ball from "std/sphere"
program "07.03 · Reflected studio" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayEnvironment:true,reflectionLayers:1,
        rayTriangles:12500,curve:"linear"}
input direct:bool=false
input chart:bool=false
input finish:i32=0
input gain:f32=1.0
input azimuth:f32=0.0
input animate:bool=true
input ambient:f32=1.0
input flat:bool=false
input occlusion:f32=1.0
state time_:f32=0.0
state running:bool=true
state inspect:bool=false
state unfolded:bool=false
state dark:bool=false
state drag:bool=false
state rotation:f32=0.0
state selection:i32=0
uniform angle:f32=0.0
uniform watts:f32=1.0
uniform neutral:bool=false
uniform cavity:f32=1.0
on key "Space" down {running=!running}
on key "KeyD" down {unfolded=!unfolded}
on key "KeyP" down {inspect=!inspect}
on key "KeyL" down {dark=!dark}
on key "ArrowRight" down {selection=(selection+1)%6}
on key "KeyR" down {time_=0.0;rotation=0.0;inspect=false;unfolded=false;dark=false;selection=0}
on pointer down(_p,_b){drag=true}
on pointer up(_p,_b){drag=false}
on pointer move(_p,d){if drag {rotation+=6.0*d.x}}
on tick(dt){if running && animate && !drag{time_+=dt}}

mesh Orb {ball.unit(48,24)}
material Silver{
  surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0,rough:0.04}}
}
material Sample{
  surface(f){
    let k=f.tint.w
    var m=Surface{normal:f.normal,albedo:f.tint.xyz,rough:0.62,ao:cavity}
    if k>0.5 {m.metal=1.0;m.rough=0.095}
    if k>1.5 {m.rough=0.56}
    if k>2.5 {m.metal=0.12;m.clearcoat=0.88;m.coat_rough=0.11;m.coat_depth=vec3(0.12,0.02,0.01)}
    if k>3.5 {m.metal=0.79;m.rough=0.36;m.tangent=vec3(1.0,0.33,0.0);m.anisotropy=0.86}
    if k>4.5 {
      m.metal=0.08
      m.film_weight=0.87
      m.film_rough=0.17
      m.film_depth=vec3(0.11,0.012,0.026)
      m.scatter=vec3(0.5,0.1,0.2)
      m.sheen=0.42
    }
    return m
  }
}
sky(d,lighting){
  if !lighting {return vec3(0.004,0.009,0.018)}
  if neutral {return vec3(0.48,0.27,0.11)*watts}
  let x=cos(angle)*d.x+sin(angle)*d.z
  let z=cos(angle)*d.z-sin(angle)*d.x
  let a=exp(-42.0*(1.0-dot(vec3(x,d.y,z),normalize(vec3(-0.4,0.54,-1.0)))))
  let b=exp(-115.0*(x-0.53)*(x-0.53))*smoothstep(-0.33,0.33,d.y)
  let rim=exp(-47.0*(d.y+0.43)*(d.y+0.43))
  return (vec3(0.042,0.09,0.158)+vec3(3.4,2.34,1.37)*a+vec3(0.37,1.81,2.45)*b+vec3(1.46,0.48,0.21)*rim)*watts
}
on view(_a){
  watts=if dark {0.0} else {gain}
  neutral=flat
  angle=azimuth+rotation+0.45*time_
  cavity=occlusion
  if direct!=unfolded{
    camera{eye:vec3(0.0,0.0,-1.996),look:vec3(0.0,0.0,8.0),fov:0.5}
  }else{
    camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.5}
    draw stock.Panel with Silver at transform(vec3(0.0),NO_ROTATION,vec3(2.2,1.28,1.0))
  }
  sun{dir:vec3(0.0,0.0,-1.0),color:vec3(0.0),ambient:ambient}
  grade{bloom:0.0,vignette:0.0}
  if chart!=inspect{
    draw stock.Panel with Sample at transform(vec3(0.0,0.0,8.0),yaw(180deg),vec3(11.0,6.0,1.0)) tint vec4(0.61,0.42,0.28,f32((finish+selection)%6))
  }else{
    for i in 0..5{
      let u=f32(i)-2.0
      let rgb=if i%2==0 {vec3(0.65,0.37,0.18)} else {vec3(0.26,0.59,0.66)}
      let p=vec3(u*1.68,0.39*cos(1.4*u),8.0)
      draw Orb with Sample at transform(p,NO_ROTATION,vec3(0.81)) tint vec4(rgb,f32((i+selection)%6))
    }
  }
}
