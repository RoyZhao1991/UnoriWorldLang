use systems from "systems.wl"
use city from "city.wl"
use studio from "../shared/studio.wl"
program "北京数据集团　/　从公共数据到产业应用" {tick_rate:60hz,frame_ms:16.6,lod_px:0.62,triangles:1600000}
input chapter:i32=0
input ratio:f32=1.77778
input zoom:f32=1.0
input density:i32=66
input route:i32=0
input level:i32=0
input spread:f32=0.76
input stepNo:i32=0
input provinces:i32=4
input cities:i32=19
input firms:i32=5
output azimuth:f32=0.0
state az:f32=0.0
state lift:f32=0.0
state drag:bool=false
state t:f32=0.0
state distanceScale:f32=1.0
state follow:f32=0.22
state spreadNow:f32=0.76
state elevation:f32=0.285
on pointer down(_p,_button){drag=true}
on pointer up(_p,_button){drag=false}
on pointer move(_p,d){
  if drag{
    az-=d.x*1.88
    lift=clamp(lift+d.y*0.82,-0.13,0.56)
  }
}
on pointer wheel(d){distanceScale=clamp(distanceScale*exp(d*0.05),0.62,1.5)}
on tick(dt){
  t+=dt
  spreadNow+=(spread-spreadNow)*(1.0-exp(-5.0*dt))
  let dir=if chapter==0{0.24}else{if chapter==1{-0.39}else{if chapter==2{0.21+f32(route)*0.65}else{if chapter==3{0.84}else{if chapter==4{0.17}else{if chapter==5{-0.19}else{1.44}}}}}}
  follow+=(dir-follow)*(1.0-exp(-dt*2.72))
  let tilt=if chapter==3{0.82}else{if chapter==4{0.47}else{0.245}}
  elevation+=(tilt-elevation)*(1.0-exp(-dt*2.0))
  azimuth=follow+az+sin(t*0.13)*0.15
}
sky(d,lighting){
  if lighting{return studio.backdrop(d,true)*vec3(0.54,0.77,0.93)}
  let y=1.0-smoothstep(0.0,0.58,abs(d.y+0.05))
  return mix(#020b1b,#0b3955,y*y*y)
}

on view(_a){
  let tiny=ratio<1.05
  let a=azimuth
  let pitch=clamp(elevation+lift,0.095,1.2)
  let front=yaw(a)*vec3(0.0,0.0,1.0)
  let right=yaw(a)*vec3(1.0,0.0,0.0)
  let distance=if tiny{if chapter==7{23.5/ratio}else{15.2/ratio}}else{if chapter==3{18.8}else{16.4}}
  let v=distance*distanceScale/zoom
  let focus=vec3(0.0,if tiny{2.2+v*if chapter==7{0.173}else{0.127}}else{2.05},0.0)-right*(if tiny{0.0}else{v*0.137*ratio})
  camera{eye:focus+v*(front*cos(pitch)+vec3(0.0,sin(pitch),0.0)),look:focus,fov:33deg,near:0.05,range:100.0}
  sun{dir:normalize(vec3(0.31,0.8,0.49)),color:vec3(1.29,1.31,1.56),ambient:0.45,shadow_range:16.0}
  grade{bloom:0.21,vignette:0.32,exposure:1.0,saturation:1.07}
  light{at:vec3(0.0,2.82,4.0),color:vec3(9.0,5.45,2.6),radius:5.2,size:0.32}
  light{at:vec3(-3.5,3.81,2.3),color:vec3(1.5,5.3,10.6),radius:6.0,size:0.36}
  light{at:vec3(1.5,3.65,-2.7),color:vec3(4.8,7.2,11.4),radius:4.0,size:0.56}
  let scene=if chapter==2{route+3}else{chapter}
  if scene==3{
    systems.computer(t,spreadNow)
  }else{if scene==4{
    systems.network(t,provinces,cities,firms,level)
  }else{if scene==5{
    systems.sandbox(t,stepNo)
  }else{
    mount city.Capital()
    city.trains(t,density)
  }}}

}
presentation from "story.json"
