// Generated WorldLang. See manifest.json for source names and parent IDs.

program "WorldLang / Imported asset" {tick_rate:60hz,frame_ms:16.6}

const times0:[f32;5]=[0.0,1.0,2.0,3.0,4.0]
const data0:[vec4;5]=[vec4(0.0,0.0,-0.380188406,0.924909055),vec4(0.0,0.0,0.0,1.0),vec4(0.0,0.0,0.380188406,0.924909055),vec4(0.0,0.0,0.0,1.0),vec4(0.0,0.0,-0.380188406,0.924909055)]
fn sample0(t:f32)->quat{
  var lo=0
  var hi=5
  for _k in 0..4{
    let mid=(lo+hi)/2
    if t>=times0[mid]{lo=mid}else{hi=mid}
  }
  let next=min(lo+1,4)
  let dt=max(0.0000001,times0[next]-times0[lo])
  let u=clamp((t-times0[lo])/dt,0.0,1.0)
  return slerp(quat(data0[lo].xyz,data0[lo].w),quat(data0[next].xyz,data0[next].w),u)
}

const times1:[f32;5]=[0.0,1.0,2.0,3.0,4.0]
const data1:[f32;5]=[0.100000001,0.800000012,0.0,1.0,0.100000001]
fn sample1(t:f32)->f32{
  var lo=0
  var hi=5
  for _k in 0..4{
    let mid=(lo+hi)/2
    if t>=times1[mid]{lo=mid}else{hi=mid}
  }
  let next=min(lo+1,4)
  let dt=max(0.0000001,times1[next]-times1[lo])
  let u=clamp((t-times1[lo])/dt,0.0,1.0)
  return mix(data1[lo],data1[next],u)
}

const times2:[f32;5]=[0.0,1.0,2.0,3.0,4.0]
const data2:[vec3;5]=[vec3(0.0,0.0,0.0),vec3(0.0599999987,0.0,0.0),vec3(0.0,0.0,0.0),vec3(-0.0599999987,0.0,0.0),vec3(0.0,0.0,0.0)]
fn sample2(t:f32)->vec3{
  var lo=0
  var hi=5
  for _k in 0..4{
    let mid=(lo+hi)/2
    if t>=times2[mid]{lo=mid}else{hi=mid}
  }
  let next=min(lo+1,4)
  let dt=max(0.0000001,times2[next]-times2[lo])
  let u=clamp((t-times2[lo])/dt,0.0,1.0)
  return mix(data2[lo],data2[next],u)
}

input animation:i32=0
input speed:f32=1.0
input seek:f32=-1.0
input motion:bool=true
state elapsed:f32=0.0
state paused:bool=false
state cycle:i32=0
state dragging:bool=false
state heading:f32=0.26
state pitch:f32=0.16
state zoom:f32=1.0
on key "Space" down{paused=!paused}
on key "ArrowRight" down{cycle=(cycle+1)%1;elapsed=0.0}
on pointer down(_p,_b){dragging=true}
on pointer up(_p,_b){dragging=false}
on pointer move(_p,d){if dragging{heading-=d.x*3.5;pitch=clamp(pitch+d.y*2.9,-1.5,1.5)}}
on pointer wheel(d){zoom=clamp(zoom*exp(d*0.1),0.1,3.0)}
fn axisVector(r:quat)->vec3{
  let s=if r.w<0.0{-1.0}else{1.0}
  let n=length(r.xyz)
  return r.xyz*(2.0*s*m_atan2(n,abs(r.w))/max(n,0.0000001))
}
fn adjustment(a:vec3)->quat{
  if length(a)<0.0000001{return NO_ROTATION}
  return axis_angle(a,length(a))
}

texture Image0 from "image0.png" srgb mipmap repeat

input color0:vec4=vec4(0.07,0.15,0.23,1.0)
input finish0:vec2=vec2(0.27,0.7)
uniform rm0:vec2=vec2(0.0)
material Material0{
  surface(f){
    let base=f.tint
    let channels=rm0
    let n=f.normal
    let glow=vec3(0.0,0.0,0.0)
    let ao=1.0
    return Surface{normal:n,albedo:base.xyz,rough:channels.x,metal:channels.y,glow:glow,ao:ao,opacity:1.0}
  }
}

input color1:vec4=vec4(0.74,0.77,0.84,1.0)
input finish1:vec2=vec2(0.26,0.36)
uniform rm1:vec2=vec2(0.0)
material Material1{
  surface(f){
    let base=f.tint
    let channels=rm1
    let n=f.normal
    let glow=vec3(0.0,0.0,0.0)
    let ao=1.0
    return Surface{normal:n,albedo:base.xyz,rough:channels.x,metal:channels.y,glow:glow,ao:ao,opacity:1.0}
  }
}

input color2:vec4=vec4(1.0,1.0,1.0,1.0)
input finish2:vec2=vec2(0.28,0.47)
uniform rm2:vec2=vec2(0.0)
material Material2{
  surface(f){
    let base=f.tint*sample2d(Image0,f.uv)
    let channels=rm2
    let n=f.normal
    let glow=vec3(0.0,0.0,0.0)
    let ao=1.0
    return Surface{normal:n,albedo:base.xyz,rough:channels.x,metal:channels.y,glow:glow,ao:ao,opacity:1.0}
  }
}

mesh Asset0 from "mesh0.obj"

mesh Asset1 from "mesh1.obj"

state pose2:[vec3;2]=[vec3(0.0);2]

state shape2:[f32;1]=[0.0;1]

mesh Asset2 from "mesh2.wlrig" pose pose2 morph shape2

input rotate0:vec3=vec3(0.0)

input offset0:vec3=vec3(0.0)
input size0:f32=1.0

input visible0:bool=true
input tint0:vec4=vec4(1.0)
state frame0:Transform=Transform{}

input rotate1:vec3=vec3(0.0)

input offset1:vec3=vec3(0.0)
input size1:f32=1.0

input visible1:bool=true
input tint1:vec4=vec4(1.0)
state frame1:Transform=Transform{}

input rotate2:vec3=vec3(0.0)

input visible2:bool=true
input tint2:vec4=vec4(1.0)
state frame2:Transform=Transform{}

input rotate4:vec3=vec3(0.0)

input offset4:vec3=vec3(0.0)
input size4:f32=1.0

input visible4:bool=true
input tint4:vec4=vec4(1.0)
state frame4:Transform=Transform{}

input rotate5:vec3=vec3(0.0)

input offset5:vec3=vec3(0.0)
input size5:f32=1.0

input visible5:bool=true
input tint5:vec4=vec4(1.0)
state frame5:Transform=Transform{}

input rotate3:vec3=vec3(0.0)

input offset3:vec3=vec3(0.0)
input size3:f32=1.0

input visible3:bool=true
input tint3:vec4=vec4(1.0)
state frame3:Transform=Transform{}

input rotate6:vec3=vec3(0.0)

input offset6:vec3=vec3(0.0)
input size6:f32=1.0

input visible6:bool=true
input tint6:vec4=vec4(1.0)
state frame6:Transform=Transform{}

input morph2_0:f32=0.0

input partOffset2:vec3=vec3(0.0)
input partRotate2:vec3=vec3(0.0)

fn updateScene(){
  let clipId=clamp((animation+cycle)%1,0,0)
  var duration=1.0
  if clipId==0{duration=4.0}
  let time=if seek>=0.0{seek}else{elapsed-duration*floor(elapsed/duration)}
  let localRot0=adjustment(rotate0)*(quat(0.0,0.0,0.0,1.0))
  frame0=transform((if clipId==0{sample2(time)}else{vec3(0.0,0.0,0.0)})+offset0,localRot0,(vec3(1.0,1.0,1.0))*max(0.0001,size0))
  let localRot1=adjustment(rotate1)*(quat(0.0,0.0,0.0,1.0))
  frame1=frame0*transform((vec3(0.0,0.0,0.0))+offset1,localRot1,(vec3(1.0,1.0,1.0))*max(0.0001,size1))
  let localRot2=adjustment(rotate2)*(if clipId==0{sample0(time)}else{quat(0.0,0.0,0.0,1.0)})
  frame2=frame1*transform((vec3(0.0,0.18,0.0)),localRot2,(vec3(1.0,1.0,1.0)))
  let localRot4=adjustment(rotate4)*(quat(0.0,0.0,0.0,1.0))
  frame4=frame1*transform((vec3(0.0,0.18,-0.205))+offset4,localRot4,(vec3(1.0,1.0,1.0))*max(0.0001,size4))
  let localRot5=adjustment(rotate5)*(quat(0.0,0.0,0.0,1.0))
  frame5=frame1*transform((vec3(0.0,0.18,0.205))+offset5,localRot5,(vec3(1.0,1.0,1.0))*max(0.0001,size5))
  let localRot3=adjustment(rotate3)*(quat(0.0,0.0,0.0,1.0))
  frame3=frame0*transform((vec3(0.0,-0.22,0.0))+offset3,localRot3,(vec3(1.0,1.0,1.0))*max(0.0001,size3))
  let localRot6=adjustment(rotate6)*(quat(0.0,0.0,0.0,1.0))
  frame6=frame0*transform((vec3(0.0,0.0,0.0))+offset6,localRot6,(vec3(1.0,1.0,1.0))*max(0.0001,size6))
  pose2[1]=axisVector(quat(0.0,0.0,0.0,1.0)*localRot2*quat(0.0,0.0,0.0,1.0)*quat(0.0,0.0,0.0,1.0))
  shape2[0]=morph2_0+(if clipId==0{sample1(time)}else{0.0})
}
on start{updateScene()}
on tick(dt){
  if motion&&!paused{elapsed+=dt*speed}
  updateScene()
}
sky(d){return mix(vec3(0.022,0.036,0.062),vec3(0.11,0.16,0.23),clamp(0.4+0.6*d.y,0.0,1.0))}
on view(_a){
  let aim=vec3(0.0,0.537500023,0.0)
  let dir=vec3(sin(heading)*cos(pitch),sin(pitch),cos(heading)*cos(pitch))
  camera{eye:aim+dir*(4.89597678*zoom),look:aim,near:0.00310855669,range:46.6283503,fov:42deg}
  sun{dir:normalize(vec3(-0.4,0.76,0.63)),color:vec3(1.38,1.22,1.12),ambient:0.54,shadow_range:4.66283503}
  grade{exposure:1.1,bloom:0.03,vignette:0.16}
  rm0=finish0
  rm1=finish1
  rm2=finish2
  let _show0=visible0
  let _show1=visible1&&_show0
  let _show2=visible2&&_show1
  let _show4=visible4&&_show1
  let _show5=visible5&&_show1
  let _show3=visible3&&_show0
  let _show6=visible6&&_show0
  if _show4{draw Asset0 with Material0 at frame4 tint color0*tint4}
  if _show5{draw Asset0 with Material0 at frame5 tint color0*tint5}
  if _show3{draw Asset1 with Material1 at frame3 tint color1*tint3}
  if _show6{draw Asset2 with Material2 at transform(partOffset2,adjustment(partRotate2),vec3(1.0))*frame1*transform(quat(0.0,0.0,0.0,1.0)*vec3(0.0,0.0,0.0)*vec3(1.0,1.0,1.0),quat(0.0,0.0,0.0,1.0),vec3(1.0,1.0,1.0)) tint color2*tint6}
}
