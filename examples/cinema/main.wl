// Real-time material and lens study. All geometry is generated locally.
use form from "std/form"
use layers from "std/layers"
use s from "std/stock"
use studio from "../shared/studio.wl"
use shapes from "../shared/shapes.wl"
program "光学台   /   WorldLang" {frame_ms:16.67,lod_px:0.4}
cinema {gi:0.48,reflection:0.58,contact:0.75,oit:true,scatter:0.000003,
  taa:0.78,shutter:0.46,aperture:3.8,focus:5.1,flare:0.075,exposure:-0.3,saturation:1.04}
mesh Orb {shapes.ball(vec3(0.0),1.0,56,0.0,0.0)}
mesh Halo {form.loopTube(vec3(0.0),vec3(1.0,0.0,0.0),vec3(0.0,1.0,0.0),0.019,0.0009)}
mesh Rim {form.loopTube(vec3(0.0),vec3(1.0,0.0,0.0),vec3(0.0,1.0,0.0),0.046,0.001)}
material Desk {
  surface(f){
    let d=abs(length(f.world.xz)-1.28)
    let mark=1.0-smoothstep(0.006,0.006+max(0.002,f.pixelSpan),d)
    return Surface{normal:f.normal,albedo:mix(#1e354b,#bc9875,mark),metal:0.63,rough:if f.normal.y>0.75{0.28}else{0.82}}
  }
}
material Gold {
  surface(f){
    let polished=Surface{normal:f.normal,albedo:#ffc486,rough:0.14,metal:0.96}
    let oxide=Surface{normal:f.normal,albedo:#18677c,rough:0.38,metal:0.72}
    let mask=smoothstep(-0.35,0.43,f.local.y+0.22*f.local.x)
    let base=layers.blend(polished,oxide,mask)
    return layers.coat(base,layers.Film{rough:0.15,transmission:vec3(0.92,0.97,1.0),thickness:0.85},
      layers.Film{coverage:0.41,rough:0.08})
  }
}
material Crystal medium {
  surface(f){return layers.glass(f.normal,1.49,0.07,vec3(0.37,0.88,0.98),0.72,0.54)}
}
material Veil blend two_sided {
  surface(f){return Surface{normal:f.normal,albedo:f.tint.xyz,opacity:0.62,metal:0.44,rough:0.26}}
}
world{
  place s.Block with Desk at Transform{pos:vec3(0.0,-1.03,0.0),scale:vec3(7.0,0.08,7.0)}
  place Orb with Gold at Transform{pos:vec3(-0.93,-0.37,-0.32),scale:vec3(0.58)}
  place Orb with Crystal at Transform{pos:vec3(1.16,-0.49,0.35),scale:vec3(0.46)}
  place Halo with s.Lamp at Transform{pos:vec3(0.13,0.35,-1.1),scale:vec3(1.22)} tint vec4(4.8,2.68,1.23,1.0)
  for i in 0..29{
    let angle=f32(i)*0.21
    let off=3.7*vec3(sin(angle),0.0,cos(angle))
    if off.z<0.0{
      let height=0.42+0.58*sin(angle*6.0)*sin(angle*6.0)
      place s.Block with Desk at Transform{pos:off+vec3(0.0,height-0.95,0.0),scale:vec3(0.24,height,0.24)}
      place Orb with s.Lamp at Transform{pos:off+vec3(0.0,height*2.0-0.89,0.0),scale:vec3(0.038)} tint vec4(0.28,2.8,4.2,1.0)
    }
  }
}
sky(d,lighting){
  if lighting{return studio.backdrop(d,true)*vec3(0.53,0.75,0.95)}
  return mix(#111827,#02050b,smoothstep(-0.08,0.3,d.y))
}
state elapsed:f32=0.0
state hold:bool=false
state drag:bool=false
state orbit:f32=0.0
state zoom:f32=1.0
on key "Space" down{hold=!hold}
on key "KeyR" down{elapsed=0.0;orbit=0.0;zoom=1.0;hold=false}
on pointer down(_p,_b){drag=true}
on pointer up(_p,_b){drag=false}
on pointer move(_p,d){if drag{orbit-=d.x*2.0}}
on pointer wheel(d){zoom=clamp(zoom*exp(d*0.058),0.67,1.7)}
on tick(dt){if !hold{elapsed+=dt}}
on view(_a){
  let t=elapsed
  let s0=hud_size()
  let angle=orbit+0.21*sin(0.55*t)
  let range_=zoom*max(1.0,940.0/s0.x)
  camera{eye:range_*(yaw(angle)*vec3(0.0,1.13,5.0)),look:vec3(0.0,0.07,0.0),fov:36deg}
  sun{dir:normalize(vec3(-0.51,0.62,0.58)),color:vec3(0.58,0.65,0.9),ambient:0.48}
  grade{exposure:0.91,bloom:0.18,vignette:0.26}
  let pivot=vec3(0.23,0.05,0.0)
  for k in 0..3 {
    let u=f32(k)
    let rotation=yaw(0.47*t+u*0.97)*axis_angle(vec3(1.0,0.0,0.0),0.15+t*0.33+u*0.56)
    draw Rim with Veil at transform(pivot,rotation,vec3(0.87-u*0.076)) tint vec4(mix(#54dfee,#ffc09b,u*0.5),1.0)
  }
  let bead=pivot+vec3(0.57*cos(t*1.41),0.28*sin(t*1.69),0.57*sin(t*1.41))
  draw Orb with s.Lamp at Transform{pos:bead,scale:vec3(0.093)} tint vec4(8.0,3.6,0.91,1.0)
  draw Orb with Gold at Transform{pos:pivot,scale:vec3(0.31)}
  light{at:bead,color:vec3(1.75,0.73,0.33),radius:2.52,size:0.093}
  light{at:vec3(1.8,1.5,-0.76),color:vec3(1.5,4.2,6.2),radius:4.7,size:0.28}
  text(vec2(34.0,35.0),14.0,vec4(#ffc58a,1.0),LEFT,"WORLDLANG    /    OPTICS")
  text(vec2(33.0,63.0),27.0,vec4(#fff3df,1.0),LEFT,"光学台")
  if hold{text(vec2(s0.x-34.0,35.0),15.0,vec4(#ffc58a,1.0),RIGHT,"已暂停")}
  if s0.x>720.0{text(vec2(34.0,672.0),15.0,vec4(#fff3df,1.0),LEFT,"拖动旋转    ·    滚轮缩放    ·    空格暂停    ·    R 复位")}
}
