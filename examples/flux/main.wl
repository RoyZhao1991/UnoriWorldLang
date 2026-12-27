// Each sample keeps its index as the geometry changes. All positions and light
// values travel from compute to the renderer on the GPU, with no CPU readback.
use noise from "std/noise"
use cam from "std/rigcam"
use transition from "std/change"
use form from "std/form"
use shade from "std/shading"
program "流形  /  WorldLang" { tick_rate:60hz, frame_ms:16.67 }
universe {adaptive:false,pauseKey:"Space",inspect:true,pointSource:"参数曲线采样"}
cinema {flare:0.035,taa:0.28,contrast:1.025,exposure:-0.1}
cloud {count:131072,positions:"points",colors:"colors",radius:1.25,additive:true}
state seconds:f32=0.0
state angle:f32=0.0
state lift:f32=0.0
state zoom:f32=1.0
state pressed:bool=false
state ui:bool=true
storage clock:[f32;1] from seconds
storage seeds:[vec4;131072]
storage points:[vec4;131072]
storage colors:[vec4;131072]
compute seed(i) start -> seeds {
  return vec4(noise.hash2(i,11),noise.hash2(i,5),noise.hash2(i,7),noise.hash2(i,31))
}
fn loopPoint(s:vec4,t:f32)->vec4{
  let twopi=2.0*PI
  let strand=floor(s.y*32.0)
  let phase=twopi*(s.x+0.022*t)
  let v=twopi*strand/32.0
  let a=phase*2.0
  let b=phase*3.0+t*0.19
  let dust=pow(s.w,12.0)
  let w=0.24+0.04*sin(v*7.0)+0.025*s.z+0.76*dust
  let k=v+4.0*phase+t*0.30
  let r=1.53+0.63*cos(b)+w*cos(k)
  let pt=vec3(r*cos(a),r*sin(a),0.9*sin(b)+w*sin(k))
  let p=1.2*twopi*s.x+v*0.08+0.25*t
  let rb=1.55+0.4*cos(5.0*p+v)+w*(s.z-0.5)
  let ring=vec3(rb*cos(p)*1.4,0.72*cos(2.0*p+v*0.5+0.38*t)+w*sin(3.0*p),rb*sin(p))
  let morph=transition.ease(saturate(1.58*(0.5-0.5*cos(0.32*t))-0.29+s.z*0.06))
  let q=mix(pt,ring,morph)
  let spin=0.27+0.24*sin(t*0.37)
  let pos=vec3(q.x*1.27,q.y*cos(spin)-q.z*sin(spin),q.y*sin(spin)+q.z*cos(spin))
  return vec4(pos,phase)
}
compute placeFirst(i) start -> points { return loopPoint(seeds[i],0.0) }
compute move(i) tick -> points { return loopPoint(seeds[i],clock[0]) }
fn palette(i:i32)->vec4{
  let seed=seeds[i]
  let p=points[i]
  let a=floor(seed.y*32.0)
  let hot=0.5+0.5*cos(3.0*p.w+clock[0]*0.19+0.60)
  let bright=pow(saturate(hot),7.0)
  let ice=mix(#235dc4,#66fff8,0.5+0.5*sin(4.0*p.w+a*0.12))
  let color=if a<6.0{mix(#ff5e24,#ffdc94,hot)}else{mix(ice,#d3f6ff,bright)}
  let spark=if seed.z>0.993{6.0}else{0.0}
  let alpha=(0.06+0.18*seed.z+0.09*bright)*(1.0-pow(seed.w,12.0)*0.64)
  return vec4(color*(1.0+2.2*bright+spark),alpha)
}
compute shadeFirst(i) start -> colors {return palette(i)}
compute relight(i) tick -> colors {return palette(i)}
sky(d,_environment){
  return mix(#010314,#0b1c36,0.68*pow(1.0-abs(d.y),3.0))
}
mesh Floor { form.box(vec3(0.0),vec3(24.0,0.02,24.0),NO_ROTATION) }
material Map {
  surface(q){
    let h=length(q.world.xz)
    let dr=max(0.00001,q.pixelSpan)
    let line=shade.stripe(h*1.35,0.012,dr*1.35)
    let a=i32(floor(128.0*fract(h*0.08)))
    let light=colors[a].xyz
    let falloff=1.0-smoothstep(2.0,8.0,h)
    return Surface{normal:q.normal,albedo:#040817,rough:0.57,metal:0.82,
      glow:(#032849+line*#286a8e+0.021*light)*falloff}
  }
}
on tick(dt){seconds+=dt}
on pointer down(_p,_b){pressed=true}
on pointer move(_p,d){if pressed{angle-=d.x*1.4;lift=clamp(lift+d.y,-1.15,1.15)}}
on pointer up(_p,_b){pressed=false}
on pointer wheel(d){zoom=clamp(zoom*exp(d*0.07),0.25,2.4)}
on key "KeyH" down{ui=!ui}
on key "KeyR" down{zoom=1.0;lift=0.0;angle=0.0}
on view(_alpha){
  let s=hud_size()
  let aspect=s.x/s.y
  let orientation=yaw(angle+0.14*sin(seconds*0.24))*axis_angle(vec3(1.0,0.0,0.0),lift-0.10)
  let c=cam.frame(vec3(0.0),orientation,34deg,aspect,vec2(0.5,0.51),5.0*zoom,0.83*min(1.0,aspect/1.40))
  camera{eye:c.eye,look:c.look,up:c.up,fov:c.fov,near:c.near,range:c.range}
  grade{bloom:0.29,exposure:1.04,vignette:0.36,saturation:1.06}
  sun{dir:normalize(vec3(0.3,1.0,-0.4)),color:vec3(0.42,0.61,0.88),ambient:0.12}
  draw Floor with Map at transform(vec3(0.0,-2.92,0.0),NO_ROTATION,vec3(1.0))
  if ui{
    let accent=vec4(#74dfe6,1.0)
    let ink=vec4(#deedff,1.0)
    text(vec2(32.0,32.0),14.0,accent,LEFT,"WORLDLANG    /    01")
    text(vec2(31.0,61.0),27.0,ink,LEFT,"流形   FLUX")
    if s.x>630.0{
      text(vec2(s.x-32.0,32.0),15.0,ink,RIGHT,"131,072    PARTICLES")
      text(vec2(s.x-32.0,670.0),15.0,ink,RIGHT,"空格暂停    R 复位    H 隐藏")
    }
    text(vec2(32.0,670.0),15.0,ink,LEFT,"点击追踪    拖动旋转    滚轮缩放")
  }
}
