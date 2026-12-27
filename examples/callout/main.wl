// 01-A4. One keyword moves from its title position to a moving gear.
use set_ from "../mechanism/assembly.wl"
use lab from "../shared/studio.wl"
use mech from "std/mechanics"
use gears from "std/gears"
program "主动轮  /  空间标注" {aspect:1.7777778}
input chapter:i32=0
input progress:f32=0.0
input yawAngle:f32=0.58
input slide:f32=-1.0
input zoom:f32=1.0
output gearAnchor:vec3=vec3(0.0)
output covered:bool=true
output separation:f32=0.0
output labelProgress:f32=0.0
output viewpoint:vec3=vec3(0.0)
state held:bool=false
state offset:f32=0.0
state target:vec3=vec3(0.0)
state scale:f32=1.0
state turning:f32=0.0
presentation {
  theme:"dark",autoplay:false,
  controls:{chapter:{bind:"index"},progress:{bind:"progress"},yawAngle:{min:-1.0,max:1.0},slide:{min:-1,max:1},zoom:{min:0.72,max:1.42}},
  objects:[{id:"primary",kind:"part",controls:["slide"]},{id:"word",kind:"label",parent:"primary",controls:["slide"]},{id:"lens",kind:"camera",controls:["zoom","yawAngle"]}],
  chapters:[{id:"open",title:"分离锁紧盖",duration:6,layout:"stage",focus:"primary"},
    {id:"observe",title:"旋转观察遮挡",duration:6,layout:"stage",focus:"word"},
    {id:"close",title:"合拢复位",duration:5,layout:"stage"}]
}
on pointer down(_p,_b){held=true}
on pointer up(_p,_b){held=false}
on pointer move(_p,d){if held{offset=clamp(offset-3.1*d.x,-1.55,0.6)}}
on pointer wheel(d){scale=clamp(scale*exp(d*0.09),0.75,1.34)}
on key "KeyR" down{scale=1.0;offset=0.0}
fn drive()->vec3{return set_.A+set_.Z*separation}
fn follower()->vec3{return set_.B+set_.Z*(0.58*separation)}
fn cover()->vec3{return set_.A+set_.Z*(0.36+2.21*separation)}
fn update(){
  let t=f32(chapter)+progress
  separation=if slide>=0.0{slide}else{smoothstep(0.02,0.89,t)*(1.0-smoothstep(2.05,2.91,t))}
  let approach=if chapter==1{sin(PI*progress)}else{0.0}
  turning=separation*0.31
  let az=clamp(yawAngle*(1.0-approach)+offset,-1.24,1.24)
  target=vec3(0.0,-0.13,1.22*separation)
  viewpoint=target+vec3(sin(az),0.105,cos(az))*((8.6+1.6*separation)*scale/zoom)
  gearAnchor=drive()+vec3(0.20,0.0,0.165)
  let ray=normalize(gearAnchor-viewpoint)
  let blocker=set_.hitCover(viewpoint-cover(),ray)
  let inv=axis_angle(set_.Z,-gears.driven(turning,set_.NA,set_.NB))
  let other=set_.hitWheel(false,inv*(viewpoint-follower()),inv*ray)
  let shaft=mech.sleeve(viewpoint-set_.A,ray,0.0,0.12,0.265)
  covered=min(shaft,min(blocker,other))<distance(viewpoint,gearAnchor)-0.001
  let sight=viewpoint-cover()
  let rim=sight+ray*(-sight.z/min(-0.0001,ray.z))
  let clearance=smoothstep(set_.RAD+0.12,set_.RAD+0.41,length(rim.xy))
  labelProgress=smoothstep(0.34,0.99,separation)*clearance
}
on start{update()}
on tick(_dt){update()}
sky(d,lighting){return lab.backdrop(d,lighting)}
world{mount set_.Housing() at Transform{}}
on view(_a){
  camera{eye:viewpoint,look:target,near:0.04,fov:34deg}
  sun{dir:normalize(vec3(-0.43,0.62,0.83)),color:vec3(1.25,1.1,0.9),ambient:0.91,shadow_range:9.0}
  light{at:vec3(1.88,2.13,2.61),color:vec3(2.6,3.67,6.2),size:0.82,radius:5.9}
  grade{exposure:1.06,vignette:0.41}
  mount set_.Wheel(true,#f6b25f,#ffe1ab) at transform(drive(),axis_angle(set_.Z,turning),vec3(1.0))
  mount set_.Wheel(false,#abc2cc,#6c8ba2) at transform(follower(),axis_angle(set_.Z,gears.driven(turning,set_.NA,set_.NB)),vec3(1.0))
  mount set_.Cover(#185565) at translate(cover())
  let size=hud_size()
  let tip=hud_project(gearAnchor)
  let paper=vec4(#f6f6ee,1.0)
  let brass=vec4(#ffc67e,1.0)
  text(vec2(51.0,35.0),13.0,brass,LEFT,"M E C H A N I S M     /     0 1")
  text(vec2(50.0,62.0),34.0,paper,LEFT,"传动系统")
  let home=vec2(209.0,62.0)
  let inFrame=tip.z>0.0 && tip.x>24.0 && tip.x<size.x-24.0 && tip.y>112.0 && tip.y<590.0
  let reveal=inFrame && !covered
  let u=if reveal{labelProgress}else{0.0}
  let dest=vec2(clamp(tip.x+87.0,52.0,size.x-175.0),clamp(tip.y-151.0,135.0,505.0))
  let p=mix(home,dest,u)-vec2(0.0,54.0*u*(1.0-u))
  if u>0.01{
    let ink=vec4(brass.xyz,u)
    line(tip.xy,p+vec2(0.0,16.0),1.5,ink)
    circle(tip.xy,6.4,ink)
    circle(tip.xy,3.6,vec4(#142534,u))
    rect(p-vec2(9.0,5.0),vec2(127.0,40.0),vec4(#132437,0.89*u),3.0)
  }
  text(p,mix(34.0,23.0,u),brass,LEFT,"主动轮")
  if covered && separation>0.6{text(vec2(52.0,552.0),17.0,brass,LEFT,"锁紧盖遮挡了锚点，拖动视角查看主动轮。")}
  text(vec2(52.0,598.0),15.0,paper,LEFT,"空格播放    拖动环视    滚轮缩放    R 复位")
}
