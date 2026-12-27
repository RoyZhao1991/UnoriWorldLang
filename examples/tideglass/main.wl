// Tideglass. The sky and the pool are behind the eye. Only the
// front mirror can see them. No surface is painted over the picture.
use s from "std/stock"
use sea from "std/basin" with {NX:241,NZ:169,DX:0.08,DEPTH:0.7,DAMPING:0.84}
use noise from "std/noise"
program "潮镜   /   TIDEGLASS" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,reflectionBounces:2,rayTriangles:8,curve:"aces"}

const DEPTH:f32=2.65
const PITCH:f32=0.14
const MID:vec2=vec2(0.0,9.2)
const SAND:vec3=vec3(1.0,0.38,0.085)
const ICE:vec3=vec3(0.026,0.64,1.0)
state live:bool=true
state rain:bool=true
state hud:bool=true
state drag:bool=false
state frame:i32=0
state strikes:i32=0
state last:vec2=vec2(0.0)
uniform clock:f32=0.0

fn drop(point:vec2,r:f32,kick:f32){
  sea.push(point-MID,r,kick,vec2(0.0),0.4)
}
fn seed(){
  sea.reset()
  for j in 0..50 {
    if j==0 {drop(vec2(-1.65,5.95),0.60,1.28)}
    if j==12 {drop(vec2(2.41,9.2),0.55,1.26)}
    if j==30 {drop(vec2(1.41,4.89),0.48,1.08)}
    if j==39 {drop(vec2(-1.65,5.95),0.38,0.82)}
    sea.advance(1.0/60.0)
  }
  frame=0
  strikes=0
  live=true
  rain=true
  drag=false
  last=vec2(0.0)
}
on start {seed()}
on tick(dt){
  if live{
    frame+=1
    if rain && frame%28==0 {
      let k=(frame/28)%10000
      let p=vec2((noise.hash(k)-0.5)*6.8,3.8+6.3*noise.hash(k+47))
      drop(p,0.38+0.22*noise.hash(k+81),1.1)
    }
    sea.advance(dt)
  }
}
// Inverse perspective at the still water level. Drag spacing is in metres.
fn tap(p:vec2,first:bool){
  let uv=p*tan(0.36)
  let d=DEPTH/max(0.01,PITCH-uv.y)
  let point=vec2(uv.x*sqrt(1.0+PITCH*PITCH)*d,d*(1.0+PITCH*uv.y)-2.0)
  let span=abs(point-MID)
  if span.x>9.45 || span.y>6.62{return}
  if first || length(point-last)>0.15{
    drop(point,0.50,if first{1.65}else{0.45})
    strikes+=1
    last=point
    if !live {sea.advance(1.0/60.0)}
  }
}
on pointer down(p,_b){drag=true;tap(p,true)}
on pointer move(p,_d){if drag{tap(p,false)}}
on pointer up(_p,_b){drag=false}
on key "Space" down{live=!live}
on key "KeyA" down{rain=!rain}
on key "KeyC" down{sea.reset();rain=false;strikes=0}
on key "KeyR" down{seed();hud=true}
on key "KeyH" down{hud=!hud}

fn streak(x:f32,spread:f32)->f32 {
  let a=x*spread
  return 1.0/(1.0+a*a)
}
fn firmament(uv:vec2)->vec3{
  let p=uv-vec2(0.14,0.106)
  let r=length(p)
  let dusk=exp(-8.5*abs(uv.y))
  let band=streak(p.y-0.24*p.x,32.0)
  let belt=streak(p.y-0.24*p.x,700.0)
  let mist=exp(-5.6*r)
  var c=vec3(0.005,0.012,0.045)+vec3(0.038,0.19,0.26)*dusk
  c+=vec3(0.37,0.12,0.28)*mist+vec3(1.0,0.24,0.06)*(1.28*mist*dusk)
  c+=vec3(0.38,0.33,0.83)*band*mist
  let radius=0.084
  if r<radius {
    let v=p/radius
    let n=vec3(v,sqrt(max(0.0,1.0-dot(v,v))))
    let l=saturate(dot(n,normalize(vec3(-0.61,0.21,0.49))))
    let lith=noise.fbm2(v*vec2(2.0,7.0)+vec2(0.0,2.0*v.x),4)
    let fill=mix(vec3(0.077,0.018,0.092),vec3(1.0,0.46,0.22),l)
    c=fill*(0.6+1.4*lith)+vec3(1.0,0.74,0.31)*l*l*l*1.8
  }
  c+=vec3(0.98,0.61,0.39)*(1.3*streak(r-radius,780.0)+0.24*streak(r-radius,86.0))
  let orbit=length(vec2(p.x,p.y-0.24*p.x)*vec2(1.0,5.6))
  let dust=streak(orbit-0.172,132.0)+0.4*streak(orbit-0.21,290.0)
  if r>=radius || p.y<0.24*p.x {
    c+=vec3(0.57,0.55,1.0)*(dust+1.4*streak(orbit-0.19,690.0))
  }
  return c+vec3(belt*mist*0.16)
}
material Sky {
  surface(f){
    let uv=f.view.xy/f.view.z
    let g=uv*240.0
    let stars=noise.hash2(i32(floor(g.x)),i32(floor(g.y)))
    let mote=fract(g)-vec2(0.5)
    let pin=exp(-19.0*dot(mote,mote))*smoothstep(0.987,1.0,stars)
    let mountain=noise.fbm2(vec2(uv.x*8.0,17.0),5)
    let coast=0.017+0.14*(mountain-0.4)+0.07*abs(uv.x)
    let surf=vec3(0.034,0.067,0.14)+vec3(0.27,0.074,0.084)*streak(uv.x-0.14,6.0)
    let farAway=smoothstep(0.088,0.12,length(uv-vec2(0.14,0.106)))
    let haze=noise.fbm2(uv*vec2(8.0,21.0)+vec2(clock*0.022,0.0),3)
    let veil=streak(uv.y+0.13*uv.x-0.14+0.053*haze,32.0)
    let sky=firmament(uv)+ICE*veil*haze*farAway*0.09+vec3(0.68,0.93,1.0)*pin*farAway
    let back=mix(surf,sky,smoothstep(coast-0.002,coast,uv.y))
    let ridge=noise.fbm2(vec2(uv.x*12.0,31.0),5)
    let front=0.09*(ridge-0.53)+0.065*abs(uv.x)
    let line=0.009*noise.value2(uv*vec2(88.0,10.0))
    let foot=surf*(0.06+0.76*smoothstep(0.0,0.078,front-uv.y))
    let ports=noise.value2(uv*vec2(280.0,865.0))
    let harbor=smoothstep(0.32,0.73,noise.value2(vec2(23.0*uv.x,2.1)))
    let coastLights=SAND*(0.1+1.4*harbor)*smoothstep(0.72,0.88,ports)*streak(uv.y+0.023+line,197.0)
    let c=mix(foot+coastLights,back,smoothstep(front-0.001,front,uv.y))
    let edge=0.99+0.09*noise.value2(vec2(uv.x*68.0,18.0))
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:c*edge}
  }
}
material Pool {
  surface(f){
    let p=f.world.xz
    let uv=(p-MID)/sea.SIZE+vec2(0.5)
    let cell=sea.read(uv)
    let edge=min(uv,vec2(1.0)-uv)
    let wave=cell*smoothstep(0.0,0.07,min(edge.x,edge.y))
    let v=vec2(p.x,p.y+clock*0.19)
    let silk=vec2(noise.value2(v*5.4),noise.value2(v*vec2(2.5,11.0)))-vec2(0.5)
    let wind=noise.value2(vec2(5.0*p.x-0.3*clock,24.0*p.y+1.6*clock))-0.5
    let slope=wave.yz+silk*0.052+vec2(0.0,wind*0.036)
    let n=normalize(vec3(-slope.x,1.0,-slope.y))
    let out=reflect(-f.view,n)
    let q=out.xy/max(0.03,out.z)
    let light=firmament(q)
    let fresnel=0.23+0.77*pow(1.0-saturate(dot(f.view,n)),3.0)
    let height=abs(wave.x)
    let ripple=length(wave.yz)
    let ridge=smoothstep(0.01,0.18,ripple)
    let froth=smoothstep(0.003,0.036,height)
    let ion=mix(ICE,SAND,smoothstep(-0.017,0.027,wave.x))
    let gleam=streak(q.x-0.14,18.0)
    let seaColor=vec3(0.003,0.025,0.059)+ICE*(0.032*silk.y+0.023*gleam)
    let lint=noise.value2(p*vec2(78.0,148.0))
    let fold=streak(height-0.010+0.003*wind,840.0)*smoothstep(0.015,0.13,ripple)
    let spark=smoothstep(0.79,0.96,lint)*(ridge+froth)
    let glint=ICE*(0.068*ridge+0.27*fold)+ion*(2.8*spark+0.52*fold+0.048*froth)
    let caustics=glint*(0.6+0.95*lint)+ICE*(0.25*wave.w)
    let shore=SAND*streak(q.y-0.026,194.0)*smoothstep(0.72,0.95,lint)
    let c=(seaColor+caustics+shore+light*fresnel*(0.43+0.41*gleam))*(0.13+0.87*smoothstep(2.91,3.88,p.y))
    return Surface{normal:n,albedo:vec3(0.0),unlit:true,glow:c}
  }
}
material Mirror {surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0,rough:0.0}}}
world {
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(5.0)) radiance vec3(0.0)
  place s.Panel with Sky at transform(vec3(0.0,0.0,54.0),yaw(180deg),vec3(100.0))
  place s.Panel with Pool at transform(vec3(0.0,-DEPTH,28.0),quat(-0.70710678,0.0,0.0,0.70710678),vec3(100.0,51.4,1.0))
}
sky(_d){return vec3(0.0)}
on view(_a) {
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0,-0.28,0.0),fov:0.72}
  sun{dir:vec3(0.0,1.0,0.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.21,vignette:0.55}
  clock=f32(frame)/60.0
  if hud {
    let ink=vec4(0.88,0.95,1.0,1.0)
    let dim=vec4(0.71,0.83,0.95,1.0)
    let right=hud_size().x-49.0
    text(vec2(49.0,36.0),36.0,ink,LEFT,"潮 镜")
    text(vec2(50.0,90.0),13.0,dim,LEFT,"T I D E G L A S S")
    if !live {text(vec2(right,42.0),15.0,ink,RIGHT,"已 暂 停")}
    text(vec2(49.0,664.0),17.0,ink,LEFT,"点击或拖动近处水面    /    空格   暂停    R   复位")
    if rain {text(vec2(right,664.0),17.0,dim,RIGHT,"A   停雨    C   清波    H   隐藏")}
    else {text(vec2(right,664.0),17.0,dim,RIGHT,"A   落雨    C   清波    H   隐藏")}
  }
}
