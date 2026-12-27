use mountings from "./assembly.wl"
use gears from "std/gears"
use mech from "std/mechanics"
use studio from "../shared/studio.wl"

program "轮系检修  /  34 · 22" {tick_rate:120hz,frame_ms:16.6,lod_px:0.44,aspect:1.7777778}
input chapter:i32=0
input progress:f32=0.0
input zoom:f32=1.0
input azimuth:f32=0.0
input explode:f32=0.0
input isolate:i32=0
input travel:f32=0.0
input finish:i32=0
input rpm:f32=18.0
presentation {
  brand:"UNORI",theme:"dark",accent:"#ffbf7d",
  autoplay:false,
  controls:{
    chapter:{bind:"index"},progress:{bind:"progress"},
    zoom:{min:0.5,max:3.0,unit:"x"},azimuth:{min:-1.2,max:1.2,unit:"rad"},
    explode:{min:0.0,max:1.0},isolate:{min:0,max:3,choices:[0,1,2,3]},
    travel:{min:0.0,max:1.0},finish:{min:0,max:2,choices:[0,1,2]},
    rpm:{min:0.0,max:60.0,unit:"rpm"}
  },
  objects:[
    {id:"assembly",kind:"group",controls:["explode","isolate","travel"]},
    {id:"cover",kind:"part",parent:"assembly",controls:["isolate","travel"]},
    {id:"gear",kind:"part",parent:"assembly",controls:["isolate","travel","finish","rpm"]},
    {id:"follower",kind:"part",parent:"assembly",controls:["isolate","travel","rpm"]},
    {id:"cameraRig",kind:"camera",controls:["zoom","azimuth"]}
  ],
  tracks:[{control:"explode",clock:"story",mode:"smooth",keys:[[0,0],[5,0],[12,1],[20,1],[26,0]]}],
  chapters:[
    {id:"drive",title:"齿轮传动",duration:5,layout:"stage",focus:"assembly"},
    {id:"open",title:"沿轴拆解",duration:7,layout:"stage",focus:"cover"},
    {id:"service",title:"单件检修",duration:8,layout:"stage",focus:"gear"},
    {id:"return",title:"复位与啮合",duration:8,layout:"stage",focus:"assembly"}
  ]
}

// Position of each part is the distance along its journal. The second
// component holds velocity. A positive minimum gap keeps the cover ahead.
const GAP:f32=0.31
const HOME:f32=0.36
const STOP:f32=3.10
const METALS:[vec3;3]=[#b3c8db,#f3ad6c,#f0f1ed]
const DENSITY:[f32;3]=[7850.0,8960.0,2700.0]
const E:[f32;3]=[0.19,0.11,0.32]
state cap:vec2=vec2(0.36,0.0)
state drive:vec2=vec2(0.0)
state driven:vec2=vec2(0.0)
state spin:f32=0.0
state framing:vec2=vec2(0.0)
state yawOffset:f32=0.0
state incline:f32=0.225
state dolly:f32=1.0
state paused:bool=false
state manual:i32=0
state held:bool=false
state origin:vec2=vec2(0.0)
state contact:f32=0.0
state initial:f32=0.0
state dragTo:f32=0.0
state moved:bool=false
state prevClick:i32=0
state prevTime:f32= -2.0
state highlight:i32=0
state keyboardSplit:bool=false
state show:bool=true

output captured:i32=0
output behind:i32=0
output activePart:i32=0
output hover:i32=0
output picked:i32=0
output positions:vec3=vec3(0.36,0.0,0.0)
output velocities:vec3=vec3(0.0)
output angles:vec2=vec2(0.0)
output speeds:vec2=vec2(0.0)
output clearance:f32=0.0
output massKg:f32=0.0
output coverPoint:vec2=vec2(0.0)
output gearPoint:vec2=vec2(0.0)
output followerPoint:vec2=vec2(0.0)
output cameraEye:vec3=vec3(0.0)
output cameraSettled:bool=false
output actions:i32=0

fn center(id:i32)->vec3 {
  if id==1 {return mountings.A+mountings.Z*cap.x}
  if id==2 {return mountings.A+mountings.Z*drive.x}
  return mountings.B+mountings.Z*driven.x
}
fn focusPart()->i32 {return if manual>0 {manual} else {isolate}}
fn cameraNow()->Camera {
  let s=framing.x
  let a=clamp(0.411+azimuth+yawOffset+0.21*s,-1.33,1.33)
  let q=vec3(sin(a)*cos(incline),sin(incline),cos(a)*cos(incline))
  let target=vec3(0.0,-0.22,0.91*s)
  let scale=clamp(zoom*dolly,0.5,3.0)
  let focus=focusPart()
  let aim=if focus>0 {mix(target,center(focus),0.19+0.74*smoothstep(1.12,2.5,scale))} else {target}
  return Camera{eye:aim+q*((8.31+1.61*s)/scale),look:aim,fov:34deg,near:0.038}
}
fn projected(cam:Camera,p:vec3)->vec2 {
  let f=normalize(cam.look-cam.eye)
  let r=normalize(cross(f,cam.up))
  let q=p-cam.eye
  return vec2(dot(q,r),dot(q,cross(r,f)))/(max(0.0001,dot(q,f))*tan(cam.fov*0.5))
}
fn pick(p:vec2)->i32 {
  let cam=cameraNow()
  let ray=mech.ray(cam,p)
  var best=mech.MISS
  var found=0
  // Deliberately visit the two rear components first. Depth wins.
  for id in 2..4 {
    let inv=axis_angle(mountings.Z,if id==2 {-angles.x} else {-angles.y})
    let t=mountings.hitWheel(id==2,inv*(cam.eye-center(id)),inv*ray)
    if t<best {best=t;found=id}
  }
  let front=mountings.hitCover(cam.eye-center(1),ray)
  behind=if front<best {found} else {0}
  if front<best {best=front;found=1}
  // Both fixed spindles can occlude a moving part but are not draggable.
  for i in 0..2 {
    let base=if i==0 {mountings.A} else {mountings.B}
    if mech.sleeve(cam.eye-base,ray,0.0,0.120,0.25)<best {return 0}
  }
  return found
}
fn railPoint(p:vec2)->f32 {
  let cam=cameraNow()
  let base=if captured==3 {mountings.B} else {mountings.A}
  return mech.coordinate(cam.eye,mech.ray(cam,p),base,mountings.Z,initial)
}
on pointer down(p,b){
  if b!=0 || held {return}
  captured=pick(p)
  held=true
  origin=p
  moved=false
  if captured>0 {
    initial=center(captured).z
    dragTo=initial
    contact=railPoint(p)
  }
}
on pointer move(p,d){
  if !held {hover=pick(p);return}
  if length(p-origin)>0.012 {moved=true}
  if captured==0 {
    yawOffset=clamp(yawOffset-2.1*d.x,-1.7,1.0)
    incline=clamp(incline+d.y*1.77,-0.10,1.19)
  } else {
    dragTo=clamp(initial+railPoint(p)-contact,0.0,STOP)
  }
}
on pointer up(p,b){
  if !held {return}
  if b==0 && !moved && length(p-origin)<=0.012 && captured>0 && pick(p)==captured {
    picked=captured
    actions+=1
    if now()-prevTime<0.35 && prevClick==captured {
      manual=if manual==captured {0} else {captured}
      prevClick=0
    } else {prevClick=captured}
    prevTime=now()
  } else {prevClick=0}
  captured=0
  held=false
  hover=0
}
on pointer wheel(d){dolly=clamp(dolly*exp(-0.12*d),0.5,3.0)}
on key "KeyE" down {keyboardSplit=!keyboardSplit}
on key "KeyP" down {paused=!paused}
on key "Digit1" down {manual=1}
on key "Digit2" down {manual=2}
on key "Digit3" down {manual=3}
on key "KeyH" down {show=!show}
on key "KeyR" down {
  yawOffset=0.0;incline=0.225;dolly=1.0
  paused=false;manual=0;keyboardSplit=false
  captured=0;hover=0;picked=0;held=false;prevClick=0
}

on tick(dt) {
  let mode=clamp(finish,0,2)
  // Estimated metal volume 195 cm³. Radius, journal clearance and travel
  // are independent of the material. Mass and restitution change together.
  massKg=DENSITY[mode]*0.000195
  let focus=focusPart()
  let e=if keyboardSplit {1.0} else {saturate(explode)}
  activePart=focus
  let extra=saturate(travel)
  let frameGoal=if focus>0 {1.0} else {e}
  framing=mech.rail(framing,frameGoal,vec2(0.0,1.0),1.0,120.0,1.0,0.0,dt)
  cameraSettled=framing.y==0.0 && framing.x==frameGoal
  let a=if focus==2 {1.52+0.54*extra} else {1.0*e}
  let b=if focus==3 {1.44+0.62*extra} else {0.62*e}
  let c=if focus==1 {2.50+0.6*extra} else {max(HOME+1.99*e,a+0.70*smoothstep(0.0,1.0,a))}
  let guide=if captured==1 {dragTo} else {c}
  cap=mech.rail(cap,guide,vec2(max(HOME,drive.x+GAP),STOP),0.92,192.0,0.73,0.16,dt)
  drive=mech.rail(drive,if captured==2 {dragTo} else {a},vec2(0.0,min(2.2,cap.x-GAP)),massKg,223.0,0.80,E[mode],dt)
  driven=mech.rail(driven,if captured==3 {dragTo} else {b},vec2(0.0,2.2),0.85,185.0,0.82,0.22,dt)
  let engage=1.0-smoothstep(0.002,0.085,max(drive.x,driven.x))
  let speed=if paused {0.0} else {rpm*engage}
  spin=(spin+speed*(TAU/60.0)*dt)%(TAU*11.0)
  angles=vec2(spin,gears.driven(spin,mountings.NA,mountings.NB))
  speeds=vec2(speed,-speed*f32(mountings.NA)/f32(mountings.NB))
  positions=vec3(cap.x,drive.x,driven.x)
  velocities=vec3(cap.y,drive.y,driven.y)
  clearance=cap.x-drive.x-GAP
  highlight=if captured>0 {captured} else {if hover>0 {hover} else {focus}}
  let cam=cameraNow()
  cameraEye=cam.eye
  coverPoint=projected(cam,center(1))
  gearPoint=projected(cam,center(2)+axis_angle(mountings.Z,spin)*vec3(0.92,0.0,0.0))
  followerPoint=projected(cam,center(3)+axis_angle(mountings.Z,angles.y)*vec3(0.59,0.0,0.0))
}

sky(d,lighting){
  if !lighting {return mix(vec3(0.012,0.020,0.032),vec3(0.036,0.066,0.112),smoothstep(-0.2,0.42,d.y))}
  return studio.backdrop(d,lighting)
}
fn callout(p:vec3,x:f32,y:f32,k:i32){
  let tip=hud_project(p)
  let txt=vec4(#f1e9d9,1.0)
  let col=vec4(#f6bc70,1.0)
  if tip.z>0.0 && tip.x>140.0 && tip.x<1130.0 && tip.y>112.0 && tip.y<564.0 {
    let q=vec2(x,y)
    let right=x>600.0
    let start=q+vec2(if right {-114.0} else {114.0},0.0)
    line(start,tip.xy,1.1,vec4(#ffcf8c,0.78))
    circle(tip.xy,5.0,col)
    circle(tip.xy,2.5,vec4(#17252d,1.0))
    if k==1 {text(q-vec2(0.0,11.0),18.0,txt,LEFT,"01   锁紧盖")}
    if k==2 {text(q-vec2(0.0,11.0),18.0,txt,LEFT,"02   主动轮")}
    if k==3 {text(q-vec2(0.0,11.0),18.0,txt,RIGHT,"03   从动轮")}
  }
}
fn legend(){
  let soft=vec4(#d5dfe4,1.0)
  let ink=vec4(#f8f6ee,1.0)
  let brass=vec4(#ffc180,1.0)
  text(vec2(50.0,33.0),14.0,brass,LEFT,"U N O R I     /     T R A N S M I S S I O N")
  if chapter==0 {text(vec2(48.0,59.0),37.0,ink,LEFT,"双轴齿轮传动")}
  if chapter==1 {text(vec2(48.0,59.0),37.0,ink,LEFT,"沿轴拆解")}
  if chapter==2 {text(vec2(48.0,59.0),37.0,ink,LEFT,"单件检修")}
  if chapter==3 {text(vec2(48.0,59.0),37.0,ink,LEFT,"复位与啮合")}
  text(vec2(1230.0,36.0),14.0,soft,RIGHT,"主动轮   34 齿     /     从动轮   22 齿")
  text(vec2(1230.0,62.0),22.0,ink,RIGHT,"{speeds.x:.1}     →     {speeds.y:.1}   rpm")
  if chapter==2 || (chapter==1 && progress>0.8) {
    callout(center(1),48.0,345.0,1)
    callout(center(2)+vec3(0.0,-0.918,0.12),48.0,508.0,2)
    callout(center(3)+vec3(0.58,0.0,0.12),1230.0,369.0,3)
  }
  let a=if highlight>0 {highlight} else {picked}
  if a==1 {text(vec2(54.0,568.0),18.0,brass,LEFT,"锁紧盖    行程 {(cap.x-HOME)*100.0:.1} mm")}
  if a==2 {text(vec2(54.0,568.0),18.0,brass,LEFT,"主动轮    质量 {massKg:.2} kg")}
  if a==3 {text(vec2(54.0,568.0),18.0,brass,LEFT,"从动轮    行程 {driven.x*100.0:.1} mm")}
  rect(vec2(0.0,598.0),vec2(1280.0,122.0),vec4(#081723,0.92),0.0)
  line(vec2(50.0,643.0),vec2(1230.0,643.0),1.0,vec4(#658094,0.45))
  text(vec2(50.0,612.0),15.0,soft,LEFT,"拖动零件沿轴移动     双击取件     拖动空白处环视     滚轮缩放")
  text(vec2(1230.0,612.0),15.0,soft,RIGHT,"E  拆解      P  启停      1–3  取件      R  归位")
}
on view(_alpha){
  let cam=cameraNow()
  camera {eye:cam.eye,look:cam.look,fov:cam.fov,near:cam.near}
  sun {dir:normalize(vec3(-0.44,0.67,0.89)),color:vec3(1.12,1.06,0.96),ambient:0.94,shadow_range:9.0,source_angle:2.0deg}
  light {at:vec3(2.4,1.3,2.7),color:vec3(2.9,3.9,5.8),size:0.74,radius:5.0}
  light {at:vec3(-2.4,1.8,1.1),color:vec3(4.5,3.6,2.4),size:0.95,radius:4.0}
  reflection {height:-1.569}
  grade {bloom:0.072,vignette:0.47,exposure:1.15}
  let accent=#ffbe6c
  let shell=if highlight==1 {#33758b} else {#164151}
  let colorA=mix(METALS[clamp(finish,0,2)],accent,if highlight==2 {0.21} else {0.0})
  let colorB=if highlight==3 {#ffe4a4} else {#d18b49}
  mount mountings.Wheel(true,colorA,#67869c) at Transform{pos:center(2),rot:axis_angle(mountings.Z,angles.x)}
  mount mountings.Wheel(false,colorB,#ffe1a2) at Transform{pos:center(3),rot:axis_angle(mountings.Z,angles.y)}
  mount mountings.Cover(shell) at translate(center(1))
  if show {legend()}
}
