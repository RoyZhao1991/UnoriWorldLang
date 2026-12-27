// Three mirror segments. A camera looking down -Z sees only the front mirror.
// Every reticle sits on a different optical segment. All 3D vanes are beyond
// the last turn. The HUD can be hidden independently with H.
use s from "std/stock"
use form from "std/form"
use sphere from "std/sphere"
program "折光仪  /  APERTURE" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,reflectionBounces:3,reflectionLayers:1,rayTriangles:8400,curve:"aces"}
state running:bool=true
state hud:bool=true
state drag:bool=false
state dial:bool=true
state inner:bool=true
state outer:bool=true
state angle:f32=0.0
state bank:f32=0.0
state zoom:f32=1.0
state elapsed:f32=0.0
uniform pulse:f32=0.0
on key "Digit1" down {dial=!dial}
on key "Digit2" down {outer=!outer}
on key "Digit3" down {inner=!inner}
on key "Space" down {running=!running}
on key "KeyH" down {hud=!hud}
on key "KeyR" down {angle=0.0;bank=0.0;zoom=1.0;elapsed=0.0;dial=true;inner=true;outer=true}
on pointer down(_p,_b){drag=true}
on pointer up(_p,_b){drag=false}
on pointer move(_p,d){if drag{angle+=d.x*4.5;bank=clamp(bank+d.y*3.1,-1.0,1.0)}}
on pointer wheel(d){zoom=clamp(zoom*exp(-0.09*d),0.62,1.34)}
on tick(dt){if running && !drag{elapsed+=dt}}

const AXIS:vec3=vec3(0.0,0.0,1.0)
const BLADES:i32=32
const N:i32=23
const M:i32=4
// A swept, twisted ribbon. Interpolate its coordinates for cut and polished edges.
fn point(u:f32,v:f32)->vec3{
  let a=1.18*u+0.208*v+0.09*sin(PI*u)-0.037*v*sin(PI*u)
  let r=0.195+0.85*u+0.06*v*(0.45-u)
  return vec3(r*cos(a),r*sin(a),0.19*sin(PI*(1.35*u-0.18))+0.17*v*(0.55+u)-0.12*u)
}
mesh Wheel{
  for i in 0..N+1{
    let u=f32(i)/f32(N)
    var row=0
    for j in 0..M+1{
      let v=f32(j)/f32(M)
      let p=point(u,v)
      let du=point(u+0.001,v)-point(u-0.001,v)
      let dv=point(u,v+0.001)-point(u,v-0.001)
      let k=vert_full(p,normalize(cross(dv,du)),vec2(u,v))
      if j==0{row=k}
    }
    if i>0{form.bridge(row-M-1,row,M+1,false,false)}
  }
}
mesh Gem {sphere.unit(36,18)}
material Mirror{
  surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0,rough:0.04}}
}
material Steel two_sided{
  surface(f){
    let u=f.uv.x
    let v=f.uv.y
    let filament=pow(0.5+0.5*cos(36.0*PI*v),7.0)
    let bevel=smoothstep(0.91,1.0,v)+1.0-smoothstep(0.0,0.036,v)
    let edge=smoothstep(0.966,1.0,u)
    let heat=pow(0.5+0.5*cos(6.0*u-pulse*1.5+f.tint.x),8.0)
    let sweep=0.22+0.78*smoothstep(0.04,0.93,u)
    let alloy=mix(#12334d,#9cd7de,sweep*(0.15+0.77*v))
    let metal=mix(alloy,#fad698,clamp(bevel*0.95+edge,0.0,1.0))
    let warm=vec3(1.0,0.405,0.10)*(0.12+heat*1.6)
    return Surface{normal:f.normal,albedo:metal*(0.79+0.18*filament),rough:0.31,metal:0.68,clearcoat:0.32,coat_rough:0.18,
      glow:alloy*0.066+warm*(bevel+0.76*edge)+vec3(0.22,0.6,0.7)*heat*filament*0.1}
  }
}
material Core{
  surface(f){
    let rim=pow(1.0-abs(dot(f.normal,f.view)),2.0)
    let line=smoothstep(0.91,1.0,cos(95.0*f.local.y+5.0*f.local.x-pulse))
    return Surface{normal:f.normal,albedo:#173340,rough:0.235,metal:0.87,clearcoat:0.8,
      glow:vec3(1.4,0.55,0.175)*(rim*2.3+0.035*line)}
  }
}
fn hair(r:f32,w:f32)->f32{return 1.0-smoothstep(w*0.45,w,abs(r))}
// Express all three scales in the same angular coordinates. Unfold the
// second direction, the two parallel folds cancel on the third one.
material Scale blend{
  surface(f){
    let d=if f.tint.z==2.0 {reflect(-f.view,normalize(vec3(1.0,0.0,-1.0)))} else {-f.view}
    let q=d.xy/max(0.00001,d.z)-vec2(0.054,0.0)
    let p=q*15.0
    let a=atan2(p.y,p.x)
    let r=length(p)
    let az=a+0.063*pulse
    let mark=hair(r-1.208,0.004)+hair(r-1.005,0.003)
    let ticks=hair(r-1.155,0.032)*smoothstep(0.75,0.96,cos(120.0*az))
    let major=hair(r-1.13,0.056)*smoothstep(0.982,0.999,cos(24.0*az))
    let dialInk=0.48*mark+0.62*ticks+major
    let play=hair(r-1.085,0.008)*smoothstep(0.69,0.72,cos(3.0*a-pulse*0.5))
    let small=hair(r-0.278,0.006)+hair(r-0.302,0.004)*smoothstep(0.0,0.35,cos(22.0*a+pulse))
    let film=if f.tint.z<1.5 {dialInk} else {if f.tint.z<2.5 {play} else {small}}
    let ink=if f.tint.z<1.5 {vec3(0.51,0.84,0.99)} else {vec3(2.0,0.72,0.16)}
    return Surface{normal:f.normal,albedo:vec3(0.0),glow:ink,opacity:0.86*film,unlit:true}
  }
}
material Vault{
  surface(f){
    let p=f.world.xy-vec2(4.97,0.0)
    let q=p+vec2(0.4,-0.55)
    let r=length(p)
    let glow=exp(-0.58*dot(q,q))
    let soft=exp(-7.0*(r-1.06)*(r-1.06))
    let field=vec3(0.0028,0.006,0.012)+glow*vec3(0.015,0.069,0.102)+vec3(0.005,0.017,0.024)*soft
    return Surface{normal:f.normal,albedo:vec3(0.0),glow:field,unlit:true}
  }
}
sky(_d){return vec3(0.0)}
world{
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(1.2,1.0,1.0))
  place s.Panel with Mirror at transform(vec3(0.0,0.0,5.0),yaw(135deg),vec3(5.0,3.0,1.0))
  place s.Panel with Mirror at transform(vec3(4.0,0.0,5.0),yaw(-45deg),vec3(7.6,3.7,1.0))
  place s.Panel with Vault at transform(vec3(4.0,0.0,13.0),yaw(180deg),vec3(10.0,6.0,1.0))
}
on view(_a){
  pulse=elapsed
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.18}
  grade{bloom:0.078,vignette:0.21}
  sun{dir:vec3(-0.52,0.65,-0.66),color:vec3(1.4,1.6,1.7),ambient:0.0}
  light{at:vec3(3.8,1.55,8.12),color:vec3(12.0,18.0,28.0),size:0.5,radius:5.0}
  light{at:vec3(6.1,-1.35,8.21),color:vec3(28.0,13.0,4.0),size:0.35,radius:4.5}
  light{at:vec3(5.85,0.55,8.85),color:vec3(11.0,15.0,19.0),size:0.32,radius:3.5}
  let center=vec3(4.81,0.0,9.0)
  let pose=yaw(0.24+bank+0.15*sin(elapsed*0.37))*axis_angle(vec3(1.0,0.0,0.0),-0.16)
  for i in 0..BLADES{
    let a=f32(i)*TAU/f32(BLADES)
    let q=pose*axis_angle(AXIS,a+angle+0.097*elapsed)
    draw Wheel with Steel at transform(center,q,vec3(zoom)) tint vec4(a*3.0,0.0,0.0,1.0)
  }
  draw Gem with Core at transform(center,pose,vec3(0.181*zoom))
  if dial{draw s.Panel with Scale at transform(vec3(0.0,0.0,3.0),yaw(180deg),vec3(1.95,1.4,1.0)) tint vec4(0.0,0.0,1.0,1.0)}
  if outer{draw s.Panel with Scale at transform(vec3(2.0,0.0,5.0),yaw(-90deg),vec3(3.84,2.4,1.0)) tint vec4(0.0,0.0,2.0,1.0)}
  if inner{draw s.Panel with Scale at transform(vec3(4.0,0.0,7.4),yaw(180deg),vec3(5.5,3.2,1.0)) tint vec4(0.0,0.0,3.0,1.0)}
  if hud{
    let size=hud_size()
    let x=size.x*0.065
    let ivory=vec4(#eff5ef,1.0)
    let secondary=vec4(#b3cbd0,1.0)
    let accent=vec4(#f8b872,1.0)
    text(vec2(x,0.085*size.y),14.0,ivory,LEFT,"U N O R I    /    W O R L D L A N G")
    line(vec2(x,0.339*size.y),vec2(x+34.0,0.339*size.y),2.0,accent)
    text(vec2(x,0.383*size.y),58.0,ivory,LEFT,"折 光 仪")
    text(vec2(x,0.502*size.y),16.0,accent,LEFT,"A P E R T U R E    /    0 3")
    text(vec2(x,0.61*size.y),15.0,secondary,LEFT,"三次镜面反射    ·    三层独立刻度")
    text(vec2(x,0.889*size.y),14.0,secondary,LEFT,"拖动旋转      滚轮缩放      1 – 3 切换刻度      空格暂停      H 隐藏")
  }
}
