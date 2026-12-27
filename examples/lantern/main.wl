// Lantern. Two combs in the light paths split the beams into fans.
// The eye faces a full mirror. The machinery is behind the viewer.
use s from "std/stock"
use form from "std/form"
use noise from "std/noise"
program "灯阙  /  LANTERN" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,rayMediumDepth:1,
  rayScatterSteps:12,reflectionLayers:2,rayTriangles:64,curve:"aces"}

state play:bool=true
state fogOn:bool=true
state shutters:bool=true
state hud:bool=true
state turn:f32=0.0
state time_:f32=0.0
state dragging:bool=false
on pointer down(_p,_b){dragging=true}
on pointer up(_p,_b){dragging=false}
on pointer move(_p,d){if dragging {turn=clamp(turn+d.x*2.0,-0.47,0.47)}}
on tick(dt){if play {time_+=dt}}
on key "Space" down {play=!play}
on key "KeyS" down {fogOn=!fogOn}
on key "KeyB" down {shutters=!shutters}
on key "KeyH" down {hud=!hud}
on key "ArrowLeft" down {turn=max(-0.47,turn-0.07)}
on key "ArrowRight" down {turn=min(0.47,turn+0.07)}
on key "KeyR" down {time_=0.0;turn=0.0;play=true;fogOn=true;shutters=true;hud=true;dragging=false}

uniform motion:vec2=vec2(0.0)
const GOLD:vec3=vec3(1.0,0.49,0.135)
const JADE:vec3=vec3(0.075,0.82,0.72)
mesh Air {crease(45deg);form.box(vec3(0.0),vec3(1.0),NO_ROTATION)}
material Dust medium two_sided {
  surface(f){
    let loss=vec3(0.33,0.38,0.41)
    let haze=f.tint.x*loss
    return Medium{normal:f.normal,ior:1.0,boundary:true,rough:0.0,
      scattering:haze,absorption:loss-haze,phase:0.06}
  }
}
material Mirror {surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0,rough:0.0}}}
fn stroke(x:f32,w:f32)->f32{return 1.0-smoothstep(w,w+0.009,abs(x))}

// Hammered metal, a fan of fluted ribs and inset strips of light.
material Screen {
  surface(f){
    let p=f.world.xy*0.76
    let x=abs(p.x)
    let v=vec2(x,p.y+1.55)
    let a=atan2(v.x,v.y)
    let r=length(v)
    let grain=noise.value2(vec2(85.0*x,4.0*p.y))
    let ribs=0.5+0.5*cos(a*112.0)
    let tone=mix(GOLD,JADE,smoothstep(-2.0,2.0,p.x))
    let wall=vec3(0.014,0.025,0.038)*(0.42+grain)*(0.38+ribs)
    let roof=abs(p.y+0.42)+0.72*x
    let contour=stroke(roof-1.58,0.004)+0.36*stroke(roof-1.65,0.003)
    let shell=stroke(r-2.72,0.007)+0.4*stroke(r-2.76,0.012)
    let scale=stroke(r-2.65,0.03)*smoothstep(0.7,1.0,cos(a*180.0+motion.x))
    let slat=stroke(fract(x*2.6)-0.5,0.013)*smoothstep(1.9,2.9,x)
    let cove=stroke(p.y+1.39,0.008)+0.3*stroke(p.y+1.47,0.005)
    let sparks=noise.value2(vec2(29.0*p.x,29.0*p.y-0.68*motion.x))
    let flecks=smoothstep(0.93,1.0,sparks)
    let sweep=0.46+0.23*sin(0.52*motion.x)+0.32*motion.y
    let bead=length(v-2.72*vec2(sin(sweep),cos(sweep)))
    let flare=2.5*exp(-13.0*bead)+stroke(bead-0.09,0.006)
    let trim=(0.28*shell+0.52*scale+0.18*contour+0.09*slat+0.44*cove)*(0.5+grain)
    let back=(wall+tone*(trim+flecks*0.8+flare)+GOLD*(0.27*exp(-3.5*length(p))))*smoothstep(-1.68,-1.47,p.y)
    return Surface{normal:f.normal,unlit:true,albedo:vec3(0.0),glow:back}
  }
}

// The central pendant is a separate opaque, rotating plate.
material Pendant {
  surface(f){
    let p=f.local.xy*2.0
    let e=max(abs(p.x),abs(p.y))
    let r=length(p)
    let a=atan2(p.y,p.x)
    let brass=0.48+0.38*sin(4.0*a+motion.x)+0.14*cos(17.0*a)
    let rim=stroke(e-0.961,0.018)+stroke(e-0.84,0.004)
    let dial=stroke(r-0.69,0.016)+0.68*stroke(r-0.53,0.008)
    let teeth=stroke(r-0.608,0.043)*smoothstep(0.1,0.72,cos(40.0*a+motion.x))
    let petal=stroke(r-0.34-0.13*cos(8.0*a-motion.x),0.012)
    let hub=2.8*exp(-9.5*r)+stroke(r-0.14,0.009)
    let c=GOLD*(brass*(rim+1.65*dial+0.95*teeth)+0.92*petal+hub)
    return Surface{normal:f.normal,unlit:true,albedo:vec3(0.0),glow:c+vec3(0.003,0.009,0.012)}
  }
}
world{
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(4.0)) radiance vec3(0.0)
  place s.Panel with Screen at transform(vec3(0.0,0.0,7.0),yaw(180deg),vec3(12.0))
}
sky(_d){return vec3(0.0)}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.54}
  grade{bloom:0.11,vignette:0.46}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  let t=time_
  motion=vec2(t,turn)
  let mist=if fogOn {0.93} else {0.0}
  draw Air with Dust at transform(vec3(0.0,0.0,4.8),NO_ROTATION,vec3(5.0,3.5,0.86)) tint vec4(mist,0.0,0.0,1.0)
  let theta=0.25*PI+turn+0.11*sin(t*0.52)
  let rot=quat(0.0,0.0,sin(theta*0.5),cos(theta*0.5))
  draw s.Panel with Pendant at transform(vec3(0.0,0.0,3.66),rot,vec3(0.84))
  for i in 0..2 {
    let side=if i==0 {-1.0} else {1.0}
    let col=if i==0 {GOLD} else {JADE}
    let lamp=vec3(side*1.87,-1.21,4.8)
    let tilt=0.91+turn+0.21*sin(0.84*t+side*0.45)
    light{at:lamp,color:col*56.0,radius:6.2,axis:vec3(-side*tilt,1.0,0.0),cone:16deg}
    if shutters {
      for j in 0..3 {
        let offset=0.21*(f32(j)-1.0)+0.055*sin(1.17*t)
        let pos=lamp+vec3(-side*(tilt*0.52+offset),0.52,0.0)
        draw s.Panel with s.Lamp at transform(pos,quat(0.70710678,0.0,0.0,0.70710678),vec3(0.067,0.87,1.0)) radiance vec3(0.008)
      }
    }
    for j in 0..3 {
      let band=f32(j)
      let pos=lamp+vec3(0.0,-0.052*band,-0.08)
      draw s.Panel with s.Lamp at transform(pos,NO_ROTATION,vec3(0.23+band*0.14,0.028,1.0)) radiance col*(2.4-0.97*band)
    }
  }
  if hud {
    let ink=vec4(0.94,0.86,0.69,1.0)
    let dim=vec4(0.67,0.79,0.79,1.0)
    let right=hud_size().x-44.0
    text(vec2(44.0,34.0),30.0,ink,LEFT,"灯 阙")
    text(vec2(45.0,80.0),12.0,ink,LEFT,"L A N T E R N")
    if play {text(vec2(right,41.0),14.0,dim,RIGHT,"光 影 装 置     /     01")}
    else {text(vec2(right,41.0),14.0,ink,RIGHT,"已 暂 停")}
    text(vec2(44.0,661.0),17.0,dim,LEFT,"拖动 / ← →   转向       空格   暂停       R   复位")
    text(vec2(right,661.0),17.0,dim,RIGHT,"S   散射       B   遮光片       H   隐藏")
  }
}
