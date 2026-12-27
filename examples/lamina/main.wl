// The geometry, light rig and pigments do not move when the camera orbits.
use finish from "std/finish"
use profile from "std/profile"
use studio from "../shared/studio.wl"
use shapes from "../shared/shapes.wl"
program "Lamina   /   层与光" { frame_ms:16.6, lod_px:0.33 }
mesh Globe { shapes.ball(vec3(0.0),0.73,112,0.0,0.0) }
patch Plinth(u,v) {
  let n=profile.lathe(u,0.0,1.0)
  let p=profile.lathe(u,0.24*v-0.956,0.655)
  return p+finish.ridgeOffset(p,n,vec3(0.0,1.0,0.0),0.030,0.004)
}
patch Shoulder(u,v) {
  let angle=PI*0.5*v
  return profile.lathe(u,-0.716+0.046*sin(angle),0.609+0.046*cos(angle))
}
patch Cap(u,v) {return profile.lathe(u,-0.67,0.609*(1.0-v))}
material Machined {
  surface(f) {
    let alloy=Surface{normal:f.normal,albedo:vec3(0.87,0.58,0.27),metal:1.0,rough:0.29}
    return finish.ridges(alloy,f.local,vec3(0.0,1.0,0.0),0.0037,0.000093,f.pixelSpan)
  }
}
material Finish {
  surface(f) {
    let substrate=Surface{normal:f.normal,albedo:vec3(0.88,0.80,0.64),rough:0.32,metal:0.97,scene_reflection:1.0}
    if f.tint.x<0.5 {return substrate}
    let sealed=finish.glaze(substrate,1.0,0.18,vec3(0.16,0.64,0.76),1.0)
    if f.tint.x<1.5 {return sealed}
    var wet=finish.film(sealed,1.0,0.072,vec3(0.86,0.56,0.98),0.85)
    wet.film_normal=normalize(f.normal+vec3(0.012*cos(f.local.y*67.0),0.008*sin(f.local.x*81.0),0.0))
    return wet
  }
}
world {
  for j in 0..3 {
    let t=translate(vec3((f32(j)-1.0)*1.79,0.0,0.0))
    place Globe with Finish at t tint vec4(f32(j),0.0,0.0,1.0)
    place Plinth with Machined at t
    place Shoulder with Machined at t
    place Cap with Machined at t
  }
}
state az:f32=0.095
state el:f32=0.18
state zoom:f32=7.3
state drag:bool=false
state show:bool=true
state offset:f32=0.0
on pointer down(_p,_b){drag=true}
on pointer up(_p,_b){drag=false}
on pointer move(_p,d){if drag{az-=3.2*d.x;el=clamp(el+d.y*2.1,-0.04,1.32)}}
on pointer wheel(d){zoom=clamp(zoom*exp(d*0.13),2.0,13.0)}
on key "Space" down {show=!show}
on key "ArrowLeft" down {offset-=0.5}
on key "ArrowRight" down {offset+=0.5}
sky(d,lighting){return studio.backdrop(d,lighting)}
on view(_a){
  let s=hud_size()
  let eye=vec3(sin(az)*cos(el),sin(el),cos(az)*cos(el))
  camera{eye:eye*zoom*max(1.0,1120.0/s.x),look:vec3(0.0,-0.08,0.0),near:0.025,fov:32deg}
  sun{dir:vec3(-0.54,0.8,0.30),color:vec3(0.34),ambient:1.0,shadow_range:10.0}
  if show{
    reflection_box(vec3(-1.2+offset,0.75,9.5),vec3(0.49,2.8,0.035),vec3(11.0,6.5,3.4))
    reflection_sphere(vec3(4.7+offset,1.65,9.5),1.14,vec3(2.4,7.6,9.0))
  }
  grade{bloom:0.036,vignette:0.26}
  text(vec2(42.0,44.0),15.0,vec4(#75d6ca,1.0),LEFT,"W O R L D L A N G     /     M A T E R I A L    S T U D Y")
  text(vec2(42.0,78.0),30.0,vec4(#f8f1e4,1.0),LEFT,"层与光")
  text(vec2(42.0,576.0),20.0,vec4(#f8f1e4,1.0),LEFT,"金属基材    /    有色清漆    /    清漆与液膜")
  text(vec2(42.0,626.0),16.0,vec4(#c3cdda,1.0),LEFT,"拖动绕视    滚轮缩放    空格开关画外反射    ←  → 移动画外光板")
}
