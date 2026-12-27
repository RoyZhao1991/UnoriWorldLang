// Signal House. All three displays and the foreground share the same camera.
// Two receivers share one moving illustration. The tide gauge has a slower clock.
use mat from "../shared/surfaces.wl"
use form from "std/form"
use dial from "../gauge/dial.wl"
use s from "std/stock"
program "潮汐放映社  /  SIGNAL HOUSE" {aspect:1.7777778, tick_rate:60hz}
const INK:vec3=#122932
const OXIDE:vec3=#934c34
const BRASS:vec3=#bc8855
const CERAMIC:vec3=#17616a
const CYAN:vec3=#41f5e0
const MOON:vec4=vec4(1.0,0.91,0.70,1.0)
const AQUA:vec4=vec4(0.54,0.99,0.93,1.0)
state azimuth:f32=-0.22
state distanceTo:f32=5.6
state hold:bool=false
state paused:bool=false
state show:bool=true
state glass:bool=true
state elapsed:f32=0.0
input swell:f32=1.0
output tide:f32=0.0

texture Ocean[960,540] mipmap {
  let t=floor(elapsed*24.0)/24.0
  rect(vec2(0.0),vec2(960.0,540.0),vec4(0.028,0.137,0.17,1.0),0.0)
  radial(vec2(684.0,202.0),370.0,vec4(1.0,0.4,0.21,0.48),vec4(0.14,0.27,0.29,0.0))
  for i in 0..29 {
    let p=vec2(40.0+f32((i*173)%861),30.0+f32((i*137)%247))
    circle(p,if i%4==0 {1.9} else {1.0},MOON)
  }
  circle(vec2(686.0,226.0),141.0,vec4(1.0,0.43,0.245,1.0))
  for i in 0..8 {
    let d=f32(i)
    rect(vec2(545.0,219.0+d*12.0),vec2(282.0,1.0+0.9*d),vec4(0.09,0.19,0.21,0.67),0.0)
  }
  for k in 0..4 {
    let x=434.0+f32(k)*34.0+sin(t+f32(k))*9.0
    let y=128.0-f32(k)*14.0+6.0*sin(0.3*t+f32(k))
    curve(vec2(x-16.0,y-6.0),vec2(x,y-7.0),vec2(x,y+10.0),vec2(x+13.0,y-9.0),2.2,MOON)
  }
  text(vec2(60.0,61.0),23.0,AQUA,LEFT,"S I G N A L    /    0 7")
  text(vec2(49.0,89.0),114.0,MOON,LEFT,"潮  汐")
  text(vec2(60.0,231.0),22.0,MOON,LEFT,"S O U T H    P I E R    /    1 8 : 4 0")
  for i in 0..24 {
    let f=f32(i)
    let y=330.0+f*11.4
    let a=65.0*sin(0.13*f+1.65*t)*clamp(swell,0.0,1.8)
    let b=83.0*cos(0.21*f+t)
    let ink=if i%5==0 {AQUA} else {vec4(0.12,0.68,0.7,1.0)}
    curve(vec2(-30.0,y+17.0),vec2(244.0,y-59.0+a),vec2(552.0,y+53.0+b),vec2(990.0,y-46.0-a),11.6,vec4(0.02,0.18,0.21,1.0))
    curve(vec2(-30.0,y+17.0),vec2(244.0,y-59.0+a),vec2(552.0,y+53.0+b),vec2(990.0,y-46.0-a),2.6,ink)
  }
}
texture Gauge[480,270] mipmap {
  dial.face(floor(elapsed*2.0)/2.0)
}
// Optional external RGBA frames can replace the illustration at runtime.
texture Feed[960,540]
material Broadcast display {
  surface(f) {
    let frame=sample2d(Feed,f.uv)
    let c=mix(sample2d(Ocean,f.uv).xyz,frame.xyz,frame.w)
    return Surface{albedo:c,normal:f.normal}
  }
}
material Instrument display {
  surface(f) { return Surface{albedo:sample2d(Gauge,f.uv).xyz,normal:f.normal} }
}
material Glass blend {
  surface(f) {
    let b=smoothstep(0.91,1.0,cos(f.uv.x*18.0+f.uv.y*3.6+f.view.x*2.1))
    return Surface{albedo:#739393,normal:f.normal,metal:0.27,rough:0.16,opacity:0.055+b*0.11}
  }
}
material Lettering {
  surface(f) {
    let g=label_mask("S I G N A L    H O U S E",0,f.uv,0.0)
    return Surface{albedo:INK,normal:f.normal,rough:0.48,glow:#ffd490*g*3.2}
  }
}
material Wet {
  surface(f) {
    let p=f.world.xz
    let q=p*vec2(0.79,1.16)
    let tile=abs(q-floor(q)-vec2(0.5))
    var s=mat.mineral(f,p*0.58,0.23)
    let seam=smoothstep(0.487,0.501,max(tile.x,tile.y))
    s.albedo=mix(#32464e,INK,seam)*(0.34+6.1*s.albedo.x)
    s.rough=0.17+0.17*(1.0-s.ao)+0.20*seam
    s.mirror=0.61-0.45*seam
    return s
  }
}
material Veneer {
  surface(f){
    let q=f.world
    return mat.wood(f,vec2(q.y-q.z,q.x+q.z)*0.84,f.tint.xyz)
  }
}
material Enamel {
  surface(f){
    let p=f.world
    let q=vec2(p.x+p.z,p.y+p.z*0.61)
    let s=mat.patina(f,q*0.69,f.tint.xyz,0.49)
    return s
  }
}
part Board(p:vec3,h:vec3,c:vec3) {
  place s.Block with Veneer at Transform{pos:p,scale:h} tint vec4(c,1.0)
}
part Panel(p:vec3,h:vec3,c:vec3) {
  place s.Block with Enamel at Transform{pos:p,scale:h} tint vec4(c,1.0)
}
mesh Shell {form.bezel(translate(vec3(0.0)),vec3(1.52,0.905,0.18),0.095,0.032,10)}
mesh Trim {form.bezel(translate(vec3(0.0)),vec3(1.462,0.837,0.028),0.045,0.01,7)}
part Receiver(center:vec3,k:f32){
  place Shell with Enamel at transform(center,NO_ROTATION,vec3(k)) tint vec4(BRASS,1.0)
  place Trim with s.Brushed at transform(center+vec3(0.0,0.02,0.184)*k,NO_ROTATION,vec3(k)) tint vec4(INK,1.0)
  for i in 0..11 {
    mount s.Plate(center+vec3(0.06*f32(i-5),-0.849,0.183)*k,vec3(0.015,0.009,0.003)*k,INK)
  }
  mount s.Neon(center+vec3(1.32,-0.847,0.185)*k,vec3(0.021,0.009,0.003)*k,CYAN)
}
world {
  place s.Block with Wet at Transform{pos:vec3(0.0,-0.06,1.0),scale:vec3(60.0,0.06,40.0)}
  mount s.Plate(vec3(0.0,2.0,-1.82),vec3(14.0,2.1,0.08),INK)
  for i in 0..37 {
    let x=f32(i-18)*0.29
    mount s.Plate(vec3(x,1.88,-1.67),vec3(0.136,1.8,0.067),if i%2==0 {OXIDE} else {BRASS})
  }
  for i in 0..3 {
    let side=f32(i-1)
    let x=6.35*side
    for j in 0..7 {
      let y=0.14+f32(j)*0.113
      mount Panel(vec3(x,y,0.0),vec3(3.15,0.051,0.22),CERAMIC)
    }
    for j in 0..5 {
      mount Panel(vec3(x,3.6+f32(j)*0.2,0.0),vec3(3.15,0.096,0.26),CERAMIC)
    }
    mount s.Plate(vec3(x,2.19,-0.01),vec3(3.12,1.31,0.06),INK)
    mount Board(vec3(x,0.904,0.0),vec3(3.16,0.051,0.295),BRASS)
    for j in 0..2 {
      let a=x+f32(j*2-1)*3.05
      mount s.Plate(vec3(a,2.25,0.0),vec3(0.08,2.25,0.32),INK)
      mount s.Plate(vec3(a,2.25,0.33),vec3(0.022,2.25,0.013),BRASS)
    }
    mount Board(vec3(x,3.48,0.18),vec3(3.15,0.085,0.37),OXIDE)
    mount s.Neon(vec3(x,3.393,0.49),vec3(3.06,0.014,0.019),#ffba64*3.4)
  }
  mount s.Plate(vec3(0.0,2.16,-0.01),vec3(2.97,1.19,0.08),INK)
  for i in 0..2 {
    let x=f32(2*i-1)
    for j in 0..7 {
      let x0=x*(3.31+0.42*f32(j))
      mount s.Plate(vec3(x0,2.19,0.065),vec3(0.183,1.162,0.03),#14383c)
      for n in 0..4 {
        let y=1.31+0.581*f32(n)
        mount s.Plate(vec3(x0,y,0.114),vec3(0.181,0.011,0.04),BRASS)
        if (n+j)%3==0 {
          mount s.Neon(vec3(x0,y+0.145,0.105),vec3(0.046,0.122,0.02),#ff9961*1.9)
        }
      }
    }
  }
  place s.Panel with Lettering at Transform{pos:vec3(0.0,3.95,0.277),scale:vec3(4.64,0.51,1.0)}
  for i in 0..2 {
    let x=f32(i*2-1)*2.61
    for j in 0..17 {
      mount Board(vec3(x,1.09+0.137*f32(j),0.125),vec3(0.275,0.048,0.049),OXIDE)
    }
    mount s.Neon(vec3(x,2.19,0.187),vec3(0.012,1.06,0.014),CYAN*2.0)
    mount s.Post(vec3(x,0.446,1.23),0.446,0.06,INK)
    mount s.Post(vec3(x,0.679,1.23),0.054,0.064,BRASS)
  }
  mount Receiver(vec3(-0.79,2.15,0.19),1.0)
  place s.Panel with Broadcast at Transform{pos:vec3(-0.79,2.17,0.41),scale:vec3(2.832,1.593,1.0)}
  for i in 0..2 {mount Receiver(vec3(1.57,1.62+0.995*f32(i),0.225),0.498)}
  place s.Panel with Broadcast at Transform{pos:vec3(1.57,1.63,0.34),scale:vec3(1.41,0.793125,1.0)}
  place s.Panel with Instrument at Transform{pos:vec3(1.57,2.625,0.34),scale:vec3(1.41,0.793125,1.0)}
  mount s.Plate(vec3(0.745,2.125,0.55),vec3(0.026,1.27,0.03),BRASS)
  for i in 0..4 {
    mount s.Plate(vec3(0.0,0.02,2.1+f32(i)*0.86),vec3(9.3,0.024,0.016),BRASS)
  }
}
on pointer down(_p,_b){hold=true}
on pointer up(_p,_b){hold=false}
on pointer move(_p,d){if hold {azimuth=clamp(azimuth-d.x*1.6,-1.05,1.05)}}
on pointer wheel(d){distanceTo=clamp(distanceTo*exp(0.09*d),2.2,8.0)}
on key "Space" down {paused=!paused}
on key "KeyG" down {glass=!glass}
on key "KeyH" down {show=!show}
on key "KeyR" down {restart()}
on tick(dt) {
  if !paused {elapsed+=dt}
  tide=dial.height(floor(elapsed*2.0)/2.0)
}
on view(_a) {
  camera{eye:vec3(sin(azimuth)*distanceTo,2.26,cos(azimuth)*distanceTo),look:vec3(0.0,2.29,0.2),fov:49deg}
  sun{dir:normalize(vec3(-0.41,0.68,0.66)),color:#c7e4ff*0.72,ambient:1.0}
  reflection{height:0.0}
  light{at:vec3(-1.51,3.23,1.04),color:#ff994e*5.2,radius:4.2,size:0.74}
  light{at:vec3(2.46,2.65,0.85),color:#3ee0dc*3.8,radius:3.1,size:0.55}
  grade{exposure:1.18,bloom:0.19,vignette:0.33}
  if glass {draw s.Panel with Glass at Transform{pos:vec3(0.0,2.14,0.507),scale:vec3(5.76,2.37,1.0)}}
  if show {
    rect(vec2(351.0,643.0),vec2(578.0,43.0),vec4(0.02,0.069,0.081,0.85),21.5)
    text(vec2(640.0,655.0),15.0,MOON,CENTER,"拖动环视     滚轮缩放     空格暂停     G 玻璃     H 隐藏     R 复位")
    if paused { text(vec2(640.0,612.0),15.0,AQUA,CENTER,"已暂停") }
  }
}
