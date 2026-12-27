// Tides. Orbital dust and the planet are behind the camera.
// A ray travelling out of the mirror sees the nearest surface first.
// Each 512-slot run follows one orbit. No points are downloaded for drawing.
use s from "std/stock"
use ball from "std/sphere"
use n from "std/noise"
program "潮汐   /   TIDES" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayCloud:true,rayTriangles:4000,curve:"aces"}
cloud {count:4096,positions:"points",colors:"lights",radii:"sizes",life:0,radius:1.5,additive:true}

const CORE:vec3=vec3(0.52,0.12,6.65)
const EYE:vec3=vec3(0.0,0.0,-1.996)
const R:f32=1.84
const SUN:vec3=vec3(-0.49,0.73,0.72)
const HOME:vec4=vec4(0.0,0.345,0.21,0.0)
state axis:vec4=HOME
state frame:i32=0
state active:bool=true
state held:bool=false
state direct:bool=false
state planet:f32=1.0
state hud:bool=true
state expand:f32=1.0
storage live:[vec4;1] from axis
storage spin:[i32;1] from frame
storage occluder:[f32;1] from planet
storage stretch:[f32;1] from expand
storage points:[vec4;4096]
storage lights:[vec4;4096]
storage sizes:[f32;4096]
uniform time:f32=0.0
uniform roll:f32=0.345
uniform tilt:f32=0.21
uniform mode:f32=0.0

on key "Space" down {active=!active}
on key "KeyD" down {direct=!direct}
on key "KeyB" down {planet=1.0-planet}
on key "KeyP" down {axis.w=1.0-axis.w}
on key "KeyC" down {axis.x=1.0-axis.x}
on key "KeyH" down {hud=!hud}
on pointer down(_p,_b){held=true}
on pointer move(_p,d){
  if held {axis.y+=2.2*d.x;axis.z=clamp(axis.z+2.4*d.y,-1.18,1.18)}
}
on pointer up(_p,_b){held=false}
on pointer wheel(d){expand=clamp(expand*exp(-0.05*d),0.84,1.03)}
on key "KeyR" down {
  axis=HOME;expand=1.0;frame=0;active=true
  held=false;direct=false;planet=1.0;hud=true
}
on tick(_dt){if active && !held {frame+=1}}

fn wheel(p:vec2,a:f32)->vec2{return vec2(p.x*cos(a)-p.y*sin(a),p.x*sin(a)+p.y*cos(a))}
fn warmth(m:f32)->vec3{return mix(vec3(1.0,0.39,0.088),vec3(0.065,0.63,1.0),m)}
fn mineral(m:f32)->vec3{return mix(vec3(0.18,0.59,0.71),vec3(1.0,0.20,0.062),m)}
fn fold(t:f32)->f32{return 0.037*sin(t*0.29)}
compute orbit(i) frame -> points {
  let t=f32(spin[0])/60.0
  let row=i/512
  let k=f32(row)
  let loose=if row==3 || row==7 {1.0} else {0.0}
  let h=n.hash(i+73)-0.5
  let u=(f32(i%512)+h*0.72)*(TAU/512.0)
  let r=(2.38+k*0.188+0.26*smoothstep(2.0,4.0,k)+0.26*loose*h)*stretch[0]
  let a=u+t*1.59/(r*sqrt(r))+0.96*k
  let tide=sin(3.0*a-k*0.73-t*0.49)
  let b=live[0]
  let rise=(n.hash(i+944)-0.5)*(0.026+0.177*loose)
  let height=rise+(0.08+0.04*sin(k*1.42))*tide
  let yz=wheel(vec2(height,r*sin(a)),0.025*(k-3.5)-b.z-fold(t))
  return vec4(CORE+vec3(wheel(vec2(r*cos(a),yz.x),b.y),yz.y),a)
}
compute radii(i) frame -> sizes{
  let rare=smoothstep(0.955,1.0,n.hash(i+15))
  return 1.12+0.96*n.hash(i+349)+2.85*rare
}
compute radianceOf(i) frame -> lights {
  let t=f32(spin[0])/60.0
  let v=points[i]
  let row=i/512
  let b=live[0]
  let k=f32(row)
  let p=v.xyz-CORE
  let sun=normalize(SUN)
  let shadow=smoothstep(R-0.06,R+0.26,length(p-min(dot(p,sun),0.0)*sun))
  let spark=smoothstep(0.954,1.0,n.hash(i+15))
  let wave=pow(0.5+0.5*cos(v.w*3.0-t*1.18+k*0.74),11.0)
  let c=if row==0 || row==1 || row==5 {mineral(b.w)} else {warmth(b.w)}
  let bright=mix(c,vec3(1.0,0.91,0.74),0.42*spark+0.38*wave)
  let energy=(0.44+1.65*n.hash(i+3481)+2.9*spark)*(0.43+1.66*wave)
  return vec4(bright*energy*mix(1.0,0.34,(1.0-shadow)*occluder[0]),1.0-b.x)
}

mesh Sphere {ball.unit(64,32)}
material Horizon {
  surface(f){
    let p=normalize(f.world-CORE)
    let q=wheel(p.xy,-roll)
    let y=wheel(vec2(q.y,p.z),tilt).x
    let longitude=atan2(p.z,q.x)+0.045*time
    let v=vec2(longitude*1.8,y*12.0)
    let cloud=n.fbm2(v+vec2(0.0,1.18*sin(v.y+sin(v.x))),5)
    let w=y+0.075*cloud+0.02*n.value2(v*3.0)
    let bands=0.5+0.5*sin(46.0*w+0.83*sin(155.0*w))
    let land=0.35+0.28*bands+0.5*cloud
    let facing=saturate(dot(p,f.view))
    let rim=1.0-facing
    let angle=dot(p,normalize(SUN))
    let day=smoothstep(-0.09,0.42,angle)
    let ice=mineral(mode)
    let red=warmth(mode)
    let lit=red*day*(0.26+2.8*pow(rim,2.5))
    let night=ice*(0.03+0.29*pow(rim,3.4))*(0.30+0.70*saturate(-p.y))
    let air=mix(ice,red,smoothstep(-0.4,0.02,angle))*pow(rim,12.0)
    let threads=0.059*pow(saturate(bands),26.0)*cloud
    return Surface{normal:p,unlit:true,albedo:vec3(0.0),
      glow:(lit+night+threads*ice)*land+air+vec3(0.002,0.003,0.009)}
  }
}
fn stars(p:vec2)->vec3 {
  let cell=floor(p)
  let x=i32(cell.x)
  let y=i32(cell.y)
  let rare=n.hash2(x,y)
  let offset=vec2(n.hash2(x+383,y),n.hash2(x,y+25))*0.8+vec2(0.1)
  let q=p-cell-offset
  let intensity=exp(-1450.0*dot(q,q))*pow(rare,12.0)
  return mix(vec3(0.33,0.71,0.90),vec3(1.0,0.74,0.40),n.hash2(x,y-37))*intensity
}
material DeepSky{
  surface(f){
    let d=normalize(f.world-EYE)
    let p=d.xy/d.z
    let r=length(cross(CORE-EYE,d))-R
    let glint=normalize(vec2(-0.51,0.79))
    let v=normalize(p-CORE.xy/(CORE.z-EYE.z)+vec2(0.00001))
    let phase=saturate(dot(v,glint))
    let grain=n.fbm2(p*7.0,4)
    let haze=exp(-13.0*abs(p.y-p.x*0.31+0.11*grain))
    let red=warmth(mode)
    let cold=mineral(mode)
    let sunrise=pow(phase,8.0)
    let glow=(1.5+7.0*sunrise)*exp(-17.0*abs(r))
      +(0.08+0.37*sunrise)*exp(-2.1*abs(r))
    let nebula=(0.003+0.125*grain*grain*haze)*cold
    let dust_=stars(p*42.0)+0.35*stars(p*67.0)
    let sky=vec3(0.001,0.002,0.006)+nebula+dust_
    let halo=mix(cold*0.2,red,phase)*glow
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:sky+halo*f.tint.x}
  }
}
material Mirror {
  surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0,rough:0.04}}
}
sky(_d){return vec3(0.0)}
on view(_a){
  time=f32(frame)/60.0
  roll=axis.y
  tilt=axis.z+fold(time)
  mode=axis.w
  // Keep the outer ring framed as its apparent vertical span grows.
  let openness=length(vec2(sin(roll),cos(roll)*sin(tilt)))
  let lens=0.76+0.53*smoothstep(0.40,0.96,openness)
  if direct {
    camera{eye:EYE,look:vec3(0.0,0.0,5.0),fov:lens}
  }else{
    camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:lens}
    draw s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(6.4,3.6,1.0))
  }
  draw s.Panel with DeepSky at transform(vec3(0.0,0.0,13.0),yaw(180deg),vec3(48.0,26.0,1.0)) tint vec4(planet)
  if planet>0.0 {draw Sphere with Horizon at transform(CORE,NO_ROTATION,vec3(R))}
  grade{bloom:0.17,vignette:0.32}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  if hud {
    let size=hud_size()
    let x=0.052*size.x
    let y=0.078*size.y
    let white=vec4(#eef5f5,1.0)
    let ink=vec4(#c4d8dd,1.0)
    let gold=if mode<0.5 {vec4(#ffbf79,1.0)} else {vec4(#84e0fd,1.0)}
    line(vec2(x,y),vec2(x+39.0,y),2.0,gold)
    text(vec2(x,y+17.0),39.0,white,LEFT,"潮 汐")
    text(vec2(x,y+77.0),13.0,gold,LEFT,"T I D E S")
    text(vec2(size.x-x,y),14.0,ink,RIGHT,"4,096  粒子    /    8  轨道")
    if direct {text(vec2(size.x-x,y+25.0),13.0,gold,RIGHT,"直 视")}
    text(vec2(x,size.y-y-14.0),14.0,ink,LEFT,"拖动倾斜    滚轮变轨    P 换色    B 星体    C 星环")
    text(vec2(size.x-x,size.y-y-14.0),14.0,ink,RIGHT,"D 视角    空格 暂停    R 复位    H 隐藏")
  }
}
