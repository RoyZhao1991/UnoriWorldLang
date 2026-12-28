// A suspended field of 12,288 polished scales. Each two-axis mount has
// hardening springs and an elastic coupling between the two directions.
program "回声环   /   ECHO FIELD" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
const COLUMNS:i32=256
const ROWS:i32=48
const COUNT:i32=COLUMNS*ROWS
const EYE:vec3=vec3(0.0,-3.6,8.4)
const FOCUS:vec3=vec3(0.0,-0.31,0.0)
const FOV:f32=0.716
state live:bool=true
state hud:bool=true
state frame:i32=0
state zoom:f32=1.0
state wind:vec2=vec2(0.0,1.0)
state pole:vec4=vec4(0.0)
storage drive:[vec2;1] from wind
storage magnet:[vec4;1] from pole
storage scales:[vec4;COUNT*2]
uniform time:f32=0.0
uniform copper:f32=0.0

// q is the radial and tangential slope of the mirror normal in its
// moving frame. The restoring torque is the gradient of the stored energy.
@equation fn balance(q:vec2,load:vec2)->vec2{
  let link=0.18*(q.x-q.y)
  return vec2(q.x*(1.0+0.4*q.x*q.x)+link-load.x,
              q.y*(1.0+0.28*q.y*q.y)-link-load.y)
}
fn energy(q:vec2)->f32{
  let r=q*q
  let d=q.x-q.y
  return 0.5*(r.x+r.y)+0.1*r.x*r.x+0.07*r.y*r.y+0.09*d*d
}

struct Mount {hinge:vec4,mirror:vec4}
fn mount(i:i32,flow:vec2,hand:vec4)->Mount{
  let t=flow.x
  let row=i/COLUMNS
  let s=(f32(row)+0.5)/f32(ROWS)
  let u=(f32(i%COLUMNS)+0.5*f32(row%2))*(TAU/f32(COLUMNS))
  let a=u+0.45*s+0.12*sin(4.0*s+0.35*t)
  let radial=vec2(cos(a),sin(a))
  let tangent=vec2(-radial.y,radial.x)
  let wave=sin(3.0*a-4.3*s-1.7*t)
  let turn=cos(5.0*a+8.0*s+0.95*t)
  let radius=(0.79+2.35*s)*(1.0+0.039*wave)
  let base=radial*vec2(1.36,0.96)*radius
  let delta=base-hand.xy
  let pull=hand.z/(1.0+2.3*dot(delta,delta))
  let torque=vec2(0.91*wave+0.28*turn,
     0.68*cos(2.0*a-12.0*s+1.1*t)+0.23*sin(6.0*a-2.0*s-0.7*t))
  let load=torque*flow.y+pull*vec2(1.85,-1.04)
  let spring=balance_solve(load*0.7,0.000002,load)
  let q=spring.point
  let n=normalize(vec3(radial*q.x+tangent*q.y,1.0))
  let height=0.39*wave+0.16*turn+0.28*q.x-0.12*q.y+0.22*pull
  let angle=a+0.38*q.y
  let strain=if spring.status==0 {energy(q)} else {-1.0}
  return Mount{hinge:vec4(base,height,angle),mirror:vec4(n,strain)}
}
fn record(m:Mount,j:i32)->vec4{
  if j==0{return m.hinge}
  return m.mirror
}
compute bend(i) frame -> scales{
  let plate=mount(i/2,drive[0],magnet[0])
  return record(plate,i%2)
}

fn move(p:vec2){
  // Intersect the pointer ray with the plane of the suspension.
  let forward=normalize(FOCUS-EYE)
  let up=vec3(0.0,-forward.z,forward.y)
  let ray=forward+(vec3(p.x,0.0,0.0)+p.y*up)*tan(FOV*zoom*0.5)
  let worldPoint=EYE-ray*(EYE.z/ray.z)
  pole=vec4(worldPoint.xy,1.0,pole.w)
}
on pointer down(p,b){if b==0{move(p)}}
on pointer move(p,_d){if pole.z>0.0{move(p)}}
on pointer up(_p,_b){pole.z=0.0}
on pointer wheel(d){zoom=clamp(zoom*exp(-0.08*d),0.38,1.24)}
on key "Space" down{live=!live}
on key "KeyH" down{hud=!hud}
on key "KeyC" down{pole.w=1.0-pole.w}
on key "KeyW" down{wind.y=2.64-wind.y}
on key "KeyR" down{
  frame= -1
  zoom=1.0
  wind=vec2(0.0,1.0)
  pole=vec4(0.0)
  live=true
  hud=true
}
on tick(_dt){
  if live{frame+=1}
  wind.x=f32(frame)/60.0
}

// One shallow octagonal facet, instanced along each turn of the spiral.
mesh Scale{
  displaced(7.0,1.0)
  let n=vec3(0.0,0.0,1.0)
  let center=vert_full(vec3(0.0,0.0,0.085),n,vec2(0.0))
  for j in 0..8{
    let a=TAU*(f32(j)+0.5)/8.0
    let v=clamp(vec2(cos(a),sin(a))*1.42,vec2(-1.0),vec2(1.0))
    vert_full(vec3(v,0.0),n,v)
  }
  for j in 0..8{tri(center,center+1+j,center+1+(j+1)%8)}
}
material Foil two_sided{
  displace(v){
    let i=i32(v.tint.x)*2
    let h=scales[i]
    let n=scales[i+1].xyz
    let across=normalize(cross(n,vec3(cos(h.w),sin(h.w),0.0)))
    let along=cross(across,n)
    let shape=across*(v.local.x*v.tint.y)+along*(0.033*v.local.y)+n*(v.local.z*0.03)
    return h.xyz+shape-v.world
  }
  varying(v){return scales[i32(v.tint.x)*2+1]}
  surface(f){
    let n=normalize(f.attr.xyz)
    let stress=f.attr.w
    let row=f.tint.z
    let p=abs(f.uv)
    let border=max(max(p.x,p.y),0.648*(p.x+p.y))
    let trim=smoothstep(0.79,1.0,border)
    let gold=vec3(1.0,0.43,0.105)
    let ice=vec3(0.07,0.69,0.86)
    let phase=0.5+0.5*cos(10.4*row+f.tint.w*2.0-1.33*time)
    let enamel=mix(vec3(0.025,0.10,0.18),vec3(0.026,0.48,0.58),phase)
    let inlay=smoothstep(0.72,0.93,phase)*0.77+0.23*trim
    let paint=mix(enamel,gold,mix(inlay,1.0-inlay,copper))
    let band=pow(0.5+0.5*cos(22.0*row-2.9*time+3.0*f.tint.w),9.0)
    let rim=smoothstep(0.935,0.99,row)+1.0-smoothstep(0.01,0.048,row)
    let heated=smoothstep(0.24,0.92,stress)
    let filament=mix(ice,gold,mix(phase,1.0-phase,copper))
    let light=filament*(0.08+heated*0.72+band*trim*3.4+rim*(1.1+band*2.3))
    let glow=if stress<0.0 {vec3(9.0,0.0,9.0)} else {light}
    return Surface{normal:n,albedo:paint,metal:0.78,rough:0.18+0.19*trim,
      glow:glow,clearcoat:0.46,coat_rough:0.15}
  }
}
world{
  for i in 0..COUNT{
    let s=(f32(i/COLUMNS)+0.5)/f32(ROWS)
    let halfWidth=(0.79+2.35*s)*0.014
    let azimuth=f32(i%COLUMNS)*(TAU/f32(COLUMNS))
    place Scale with Foil at Transform{} tint vec4(f32(i),halfWidth,s,azimuth)
  }
}
sky(d,lighting){
  if lighting{
    let cool=pow(saturate(dot(d,normalize(vec3(-0.9,0.34,0.53)))),22.0)
    let ember=pow(saturate(dot(d,normalize(vec3(0.88,0.13,0.44)))),31.0)
    let arc=pow(saturate(1.0-abs(d.y-0.63+0.17*d.x)),38.0)
    return vec3(0.034,0.069,0.12)+vec3(1.7,5.8,8.7)*cool+vec3(8.5,3.3,0.92)*ember+vec3(3.8,4.9,5.1)*arc
  }
  let q=d.xy-vec2(0.0,0.35)
  let halo=exp(-5.5*dot(q,q))
  return vec3(0.0015,0.004,0.011)+vec3(0.012,0.039,0.063)*halo
}
on view(_a){
  time=wind.x
  copper=pole.w
  camera{eye:EYE,look:FOCUS,fov:FOV*zoom}
  sun{dir:normalize(vec3(0.84*sin(0.83*time),0.38,0.84)),color:vec3(2.3,2.0,1.75),ambient:0.58}
  grade{exposure:1.0,bloom:0.18,vignette:0.32,saturation:1.06}
  if hud{
    let white=vec4(0.93,0.95,0.93,1.0)
    let brass=vec4(1.0,0.72,0.41,1.0)
    let right=hud_size().x-52.0
    text(vec2(50.0,42.0),34.0,white,LEFT,"回 声 环")
    text(vec2(52.0,99.0),13.0,brass,LEFT,"E C H O    F I E L D")
    text(vec2(right,50.0),15.0,white,RIGHT,"12,288   双轴镜片")
    text(vec2(52.0,656.0),15.0,white,LEFT,"拖动施力    滚轮缩放    W 风力    C 换色")
    text(vec2(right,656.0),15.0,white,RIGHT,"空格暂停    R 复位    H 隐藏")
    if !live{text(vec2(right,85.0),15.0,brass,RIGHT,"已暂停")}
  }
}
