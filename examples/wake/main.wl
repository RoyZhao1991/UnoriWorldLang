use jet from "jet.wl"
use bay from "coast.wl"
use craft from "bike.wl"
use path from "std/route"
use c from "course.wl"
use pool from "std/basin" with {NX:237,NZ:203,DX:1.38,DEPTH:1.65,DAMPING:1.36,SPRAY:32}
use waves from "std/waves"
use mist from "std/volume"
use n from "std/noise"
use kit from "std/stock"
program "逐浪    /    BREAKWATER" {tick_rate:60hz,frame_ms:16.6,triangles:1550000,lod_px:1.06}
const W:pool.Liquid=pool.Liquid{frequency:0.49,steepness:0.086,wind:vec2(0.92,0.4),current:vec2(0.126,0.031),
 roughness:0.068,turbidity:0.88,absorption:vec3(0.96,0.19,0.15),scattering:vec3(0.018,0.139,0.142)}
const UP:vec3=vec3(0.0,1.0,0.0)
const TOTAL:f32=c.LOOP*2.0
const SUIT:[vec3;5]=[#ff4310,#0966ce,#ffd312,#00ceb3,#e12d66]
struct Pilot{
  u:f32=0.0, x:f32=0.0, lateral:f32=0.0, speed:f32=0.0,
  roll:f32=0.0, pitch:f32=0.0, height:f32=0.04, rise:f32=0.0, tilt:f32=0.0,
  boost:f32=0.0, done:f32=0.0
}
state riders:[Pilot;5]=[Pilot{};5]
state seaTime:f32=0.0
state lastHit:f32=0.0
state ticks:i32=0
state cameraDir:vec2=vec2(0.0,-1.0)
state camHeight:f32=0.0
state held:bool=false
input throttle:f32=0.0
input steer:f32=0.0
input stop:bool=false
input nitro:bool=false
output mode:i32=0
output paused:bool=false
output cameraMode:i32=0
output elapsed:f32=0.0
output countdown:f32=0.0
output kmh:f32=0.0
output lane:f32=0.0
output dist:f32=0.0
output aim:f32=0.0
output pos:f32=0.0
output rivals:vec4=vec4(0.0)
output times:vec4=vec4(0.0)
output rank:i32=5
output tank:f32=0.34
output boosting:bool=false
output clean:i32=0
output streak:i32=0
output message:i32=0
output flash:f32=0.0
output lapOne:f32=0.0
output curve:f32=0.0
uniform phase:f32=0.0
const xs:[f32;5]=[0.0,-3.6,3.6,-7.6,7.6]
fn initRace(){
    for i in 0..5{riders[i]=Pilot{x:xs[i],u:if i==0{0.0}else if i<3{0.09}else{0.19}}}
  cameraDir=c.at(0.0).forward
  camHeight=0.0;lastHit=0.0;elapsed=0.0;kmh=0.0;flash=0.0;message=0
  clean=0;streak=0;tank=0.34;boosting=false;lapOne=0.0;rank=5;paused=false
  held=false;pool.reset();jet.reset()
}
fn ready(){
  initRace();mode=1;countdown=3.0
}
on start{initRace()}
on key "Enter" down{if mode==0 || mode==3{ready()}else if paused{paused=false}}
on key "KeyP" down{if mode==1 || mode==2{paused=!paused}}
on key "KeyC" down{cameraMode=(cameraMode+1)%3}
on key "KeyR" down{ready()}
on key "Escape" down{if mode==2 || mode==1{paused=!paused}}
fn notice(kind:i32){message=kind;flash=1.13}
fn drive(dt:f32,i:i32,gas:f32,turn:f32,brake:bool,go:bool){
  var a=riders[i]
  if a.done>0.0{return}
  let f=c.at(a.u)
  let next=i32(floor(a.u))+1
  let k=f32(i)
  let player=i==0
  var cmd=turn
  var power=gas
  let hard=brake && player
  if !player{
    let prev=c.lane(next-1)
    let goal=c.lane(next)
    let line=mix(prev,goal,smoothstep(0.0,0.79,fract(a.u)))+(k-2.5)*1.74+1.12*sin(a.u*1.82+k*2.4)
    cmd=clamp((line-a.x)*0.62-0.08*a.lateral,-1.0,1.0)
    power=0.97-0.034*k+0.041*sin(a.u*1.3+3.3*k)
  }
  if player{
    if go && !held && tank>=0.25 && a.speed>2.0 && !hard{
      a.boost=0.47+2.72*tank;tank=0.0
    }
    held=go
    if hard{a.boost=0.0}
    if a.boost<=0.0{tank=min(1.0,tank+0.011*dt*saturate(a.speed/18.0))}
    boosting=a.boost>0.0
  }else if next%6==i && fract(a.u)<0.01 && a.u>1.0 && a.boost<=0.0{a.boost=1.12}
  let accel=if a.boost>0.0{1.0}else{power}
  let target=if hard{0.0}else{accel*(if a.boost>0.0{32.4}else{22.5})}
  let thrust=if hard{21.0}else if a.boost>0.0{14.6}else if target<a.speed{7.3}else{8.6}
  a.speed+=clamp(target-a.speed,-thrust*dt,thrust*dt)
  a.boost=max(0.0,a.boost-dt)
  let grip=saturate(a.speed*0.24)
  let drift=clamp(f.curvature*a.speed*a.speed,-16.0,16.0)
  let sideways=cmd*(7.0+0.265*a.speed)*grip-drift*0.22
  a.lateral=mix(a.lateral,sideways,dt*5.35)
  a.x+=dt*a.lateral
  if abs(a.x)>11.35{
    a.x=sign(a.x)*11.3
    a.lateral*= -0.29
    a.speed*=0.85
    if player && lastHit<=0.0{notice(4);lastHit=0.68}
  }
  let run=max(0.0,a.speed-abs(a.lateral)*0.10)
  a.u+=path.advance(f,a.x,run*dt)
  // The rubber pylons redirect a glancing bow before the midpoint crosses.
  let gap=(f32(next)-a.u)*f.metres
  let dx=a.x-c.lane(next)
  let edge=abs(dx)-c.width(next)
  if next%c.N!=0 && gap<1.25 && gap>=0.0 && abs(edge)<0.89 && run>0.1{
    let escape=if edge<=0.0{-1.0}else{1.0}
    a.x=c.lane(next)+sign(dx)*(c.width(next)+escape*0.91)
    a.lateral=sign(dx)*escape*2.1
    a.speed*=0.86
    if player{notice(7)}
  }
  if a.u>=f32(next){
    if abs(a.x-c.lane(next))>c.width(next){
      a.speed*=0.54;a.boost=0.0
      if player{streak=0;notice(2)}
    }else if player && next%c.N!=0{
      clean+=1;streak+=1
      let bull=abs(a.x-c.lane(next))<1.7
      tank=min(1.0,tank+if bull{0.26}else{0.14})
      if message!=7 || flash<0.75{notice(if bull{3}else{1})}
    }
    if player && next==c.N{lapOne=elapsed;notice(5)}
  }
  if a.u>=TOTAL{
    a.u=TOTAL;a.done=elapsed
    if player{mode=3;boosting=false;flash=0.0}
  }
  let lean=clamp(cmd*0.28+drift*0.021,-0.58,0.58)
  a.roll=mix(a.roll,-lean*grip,dt*5.6)
  a.tilt=mix(a.tilt,atan2(a.lateral,max(6.0,a.speed)),dt*6.2)
  riders[i]=a
}
fn interact(){
  for i in 0..4{for j in i+1..5{
    var a=riders[i]
    var b=riders[j]
    let z=(b.u-a.u)*49.0
    let x=b.x-a.x
    if abs(z)<2.84 && abs(x)<1.48 && b.done==0.0 && a.done==0.0{
      let s=if x<0.0{-1.0}else{1.0}
      let hit=0.5*(1.48-abs(x))
      a.x=clamp(a.x-s*hit,-11.3,11.3)
      b.x=clamp(b.x+s*hit,-11.3,11.3)
      a.lateral-=s*1.1;b.lateral+=s*1.1
      if z>0.0{a.speed=min(a.speed,b.speed*0.97)}else{b.speed=min(b.speed,a.speed*0.97)}
      if i==0 && lastHit<=0.0{lastHit=0.63;notice(6)}
      riders[i]=a;riders[j]=b
    }
  }}
}
fn ride(i:i32,dt:f32){
  var a=riders[i]
  if mode==3{
    a.speed=max(0.0,a.speed-31.0*dt)
    a.tilt*=1.0-dt*8.0;a.roll*=1.0-dt*6.0
  }
  let f=c.at(a.u)
  let p=f.point+f.right*a.x
  let level=pool.waterline(p,seaTime,W)
  let bow=pool.waterline(p+f.forward*0.96,seaTime,W)
  let aft=pool.waterline(p-f.forward*0.87,seaTime,W)
  let lift=saturate(a.speed*0.06)
  let h=(level*2.0+bow+aft)*0.25+lift*0.064+0.041
  a.rise+=(h-a.height)*dt*181.0-a.rise*dt*17.5
  a.height+=dt*a.rise
  a.pitch=mix(a.pitch,clamp((bow-aft)*0.52+lift*0.064,-0.17,0.21),dt*12.0)
  if mode==2 && a.done<=0.0{jet.eject(p,f.forward,a.height,a.speed,a.roll,i,ticks)}
  if ticks%2==0 && lift>0.01 && a.done<=0.0 && mode==2{
    let wake=p-f.forward*1.4
    pool.push(wake,1.2,0.32*lift,f.forward*(-0.54*lift),0.23*lift)
  }
  riders[i]=a
}
on tick(dt){
  let gas=if key("KeyW") || key("ArrowUp"){1.0}else{throttle}
  if mode==0 && gas>0.0{ready()}
  if !paused{
    seaTime+=dt;ticks+=1;flash=max(0.0,flash-dt);lastHit=max(0.0,lastHit-dt)
    if mode==1{countdown=max(0.0,countdown-dt);if countdown<=0.0{mode=2}}
    if mode==2{
      elapsed+=dt
      let leftKey=if key("KeyA") || key("ArrowLeft"){1.0}else{0.0}
      let rightKey=if key("KeyD") || key("ArrowRight"){1.0}else{0.0}
      let curveCmd=clamp(rightKey-leftKey+steer,-1.0,1.0)
      for i in 0..5{drive(dt,i,gas,curveCmd,key("KeyS") || key("ArrowDown") || stop,key("Space") || nitro)}
      interact()
    }
    if ticks%2==0 && (mode==2 || mode==3){pool.advance(2.0*dt)}
    jet.evolve(dt)
    for i in 0..5{ride(i,dt)}
    let a=riders[0]
    let f=c.at(a.u)
    let target=c.at(a.u+0.064)
    cameraDir=normalize(mix(cameraDir,target.forward,dt*7.4))
    camHeight=mix(camHeight,a.height,dt*3.9)
    rank=1
    for j in 1..5{
      if riders[j].u>a.u || (riders[j].done>0.0 && (a.done<=0.0 || riders[j].done<a.done)){rank+=1}
    }
    kmh=3.6*a.speed;lane=a.x;pos=a.u
    let next=i32(floor(a.u))+1
    aim=c.lane(next)
    dist=distance(f.point,c.at(f32(next)).point)
    curve=f.curvature
    rivals=vec4(riders[1].u,riders[2].u,riders[3].u,riders[4].u)
    times=vec4(riders[1].done,riders[2].done,riders[3].done,riders[4].done)
  }
}
mesh Water{waves.patchXZ(pool.SIZE,pool.NX-1,pool.NZ-1,12,4.0,0.81)}
material Pond medium two_sided{
 displace(v){return pool.offset(v,phase,W)}
 surface(f){return pool.optics(f,phase,W)}
}
const SUN:vec3=vec3(-0.356,0.286,-0.897)
sky(d,lighting){
 let h=max(0.0,d.y)
 let sunDot=saturate(dot(d,normalize(SUN)))
 let warm=pow(sunDot,8.0)
 let blue=mix(#acc8d2,#22578d,smoothstep(0.0,0.68,pow(h,0.78)))
 let q=d.xz/(0.08+h)
 let cloud=n.fbm2(q*vec2(1.24,2.71)+vec2(0.28,17.13),5)
 let fine=n.fbm2(q*vec2(1.24,2.71)+vec2(0.3,17.23),3)
 let opacity=smoothstep(0.43,0.77,cloud)*smoothstep(0.01,0.24,h)
 var skyColor=mix(blue,#ffcf96,warm*0.72)
 let scatter=mix(#7f99ab,#fff6da,saturate(0.31+1.1*warm+4.8*(cloud-fine)))
 skyColor=mix(skyColor,scatter*mix(1.45,0.59,smoothstep(0.52,0.88,cloud)),opacity)
 skyColor+=vec3(1.0,0.67,0.31)*(0.43*warm+2.05*pow(sunDot,180.0)+38.0*smoothstep(0.99987,0.99996,sunDot))*(1.0-opacity*0.83)
 for j in 0..3{
   let k=f32(j)
   let p=d.xz+vec2(0.377*k,4.8*k)
   let crest=n.fbm2(p*vec2(4.9,4.3),6)
   let ridge=(0.4-0.102*k)*(0.24+0.78*crest)*crest+0.011
   let slope=n.fbm2(vec2(44.0*p.x+19.0*p.y+5.0*h,h*57.0),3)
   let cliff=mix(mix(#123242,#92b1c9,0.67-0.24*k),#ffcb90,warm*0.45)
   skyColor=mix(cliff*(0.77+0.45*slope),skyColor,smoothstep(ridge-0.002,ridge+0.002,h))
 }
 return mix(#153b46,skyColor,smoothstep(-0.1,0.01,d.y))
}
world{
  mount bay.Coast() at translate(vec3(0.0))
  place Water with Pond at translate(vec3(0.0))
}
on view(alpha){
 phase=seaTime
 let me=riders[0]
 let f=c.at(me.u)
 let aimAhead=c.at(me.u+0.29)
 let p=path.point(f,me.x,camHeight)
 let v=vec3(cameraDir.x,0.0,cameraDir.y)
 let right=vec3(-v.z,0.0,v.x)
 let k=saturate(me.speed/28.0)
 let portrait=1.0-smoothstep(0.48,1.14,hud_size().x/720.0)
 var eye=p-v*(6.25+0.62*k+3.0*portrait)+UP*(2.41+0.25*k)
 var look=mix(p+v*10.0,path.point(aimAhead,me.x,0.0),0.54)-UP*0.34
 var lens=51deg+0.094*k+0.286*portrait
 if mode==0 || mode==3{
   let az=0.97+0.16*sin(seaTime*0.19)
   eye=p-v*3.67+right*(az*3.69)+UP*1.17
   look=p-right*(1.29-1.14*portrait)+UP*(0.52+0.61*portrait)
   lens=32deg+portrait*0.87
 }else if cameraMode==1{
   let heading=yaw(c.heading(f.forward)-me.tilt)
   let cockpit=quat_mul(heading,axis_angle(vec3(0.0,0.0,1.0),me.roll))
   eye=path.point(f,me.x,mix(camHeight,me.height,0.74))+cockpit*vec3(0.0,1.31,0.261)
   look=eye+normalize(mix(v,heading*vec3(0.0,0.0,-1.0),0.63))-UP*0.068
   lens=66deg+portrait*0.32
 }else if cameraMode==2{
   eye=p-v*8.38+UP*4.49
   look=p+v*9.7
   lens=49deg+portrait*0.31
 }
 camera{eye:eye,look:look,up:normalize(UP+right*me.roll*(if cameraMode==1{ -0.45}else{0.083})),fov:lens,near:0.065,range:460.0}
 sun{dir:SUN,color:vec3(3.49,2.69,1.89),ambient:1.23,shadow_range:92.0,source_angle:0.87deg}
 grade{bloom:0.079,vignette:0.33,exposure:0.94,saturation:1.08}
 fog{color:#a0c7d2,density:0.0033,falloff:0.024,base:0.0}
 jet.plumes(eye)
 reflection{height:0.0}
 for j in 0..3{
   let bank=c.at(1.49+4.87*f32(j))
   mist.render(mist.Region{center:path.point(bank,-23.0,2.1),size:vec3(34.0,7.0,27.0),ellipsoid:true,scale:5.0,coverage:0.43,edge:2.4,density:0.085,ambient:0.36,sunlight:0.47,wind:vec3(0.6,0.0,0.26),steps:10},seaTime)
 }
 for i in 0..5{
   let a=riders[i]
   let b=c.at(a.u)
   let face=yaw(c.heading(b.forward)-a.tilt)
   let r=quat_mul(face,quat_mul(axis_angle(vec3(1.0,0.0,0.0),a.pitch),axis_angle(vec3(0.0,0.0,1.0),a.roll)))
   let pos3=path.point(b,a.x,a.height)
   if distance(eye,pos3)<115.0 && (i==0 || a.done==0.0){
      mount craft.Ski(SUIT[i],a.roll,saturate(a.speed/25.0),i==0,cameraMode==1 && i==0 && mode!=0 && mode!=3) at transform(pos3,r,vec3(1.0))
   }
 }
}
