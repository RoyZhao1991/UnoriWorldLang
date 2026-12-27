// Fluted glass, a sunset and a strip light. Only the first mirror is
// inside the primary camera frustum. Nothing here samples a baked image.
use s from "std/stock"
program "日晷  /  SOLSTICE" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,reflectionBounces:2,reflectionLayers:1,rayTriangles:940,curve:"aces"}
state t:f32=0.0
state drag:bool=false
state play:bool=true
state hud:bool=true
state glass:bool=true
state studio:bool=true
state amber:bool=false
state angle:f32=0.0
state tilt:f32=0.0
state depth:f32=0.91
uniform phase:f32=0.0
on key "Digit1" down {glass=!glass}
on key "Digit2" down {studio=!studio}
on key "Digit3" down {amber=!amber}
on key "Space" down {play=!play}
on key "KeyH" down {hud=!hud}
on key "KeyR" down {angle=0.0;tilt=0.0;depth=0.91;t=0.0;glass=true;studio=true;amber=false}
on pointer down(_p,_b){drag=true}
on pointer up(_p,_b){drag=false}
on pointer move(_p,d){if drag{angle+=d.x*6.0;tilt=clamp(tilt+2.0*d.y,-0.38,0.66)}}
on pointer wheel(d){depth=clamp(depth*exp(-0.085*d),0.08,2.3)}
on tick(dt){if play && !drag{t+=dt}}

// A round pane cut into 24 ridges. Duplicated endpoints keep the
// slope discontinuities at the seams. Geometry faces local -Z.
const RIDGES:i32=24
const N:i32=8
mesh Lens{
  for i in 0..RIDGES{
    for j in 0..N+1{
      let v=f32(j)/f32(N)-0.5
      let u=(f32(i)+v+0.5)/f32(RIDGES)
      let x=2.0*u-1.0
      let y=sqrt(max(0.0,1.0-x*x))
      let z=(v*v-0.25)*0.84/f32(RIDGES)
      let n=normalize(vec3(0.84*v,0.0,-1.0))
      let a=vert_full(vec3(x,-y,z),n,vec2(u,0.0))
      let b=vert_full(vec3(x,y,z),n,vec2(u,1.0))
      if j>0 {quad(a-2,b-2,b,a)}
    }
  }
}
mesh Bezel{
  for i in 0..241{
    let a=TAU*f32(i)/240.0
    let p=vec3(cos(a),sin(a),0.0)
    let n=vec3(0.0,0.0,-1.0)
    let b=vert_full(p*0.994+n*0.022,n,vec2(a,0.0))
    let c=vert_full(p*1.012+n*0.022,n,vec2(a,1.0))
    if i>0 {quad(b-2,b,c,c-2)}
  }
}
material Mirror{
  surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0,rough:0.04}}
}
material Flint medium{
  surface(f){return Medium{normal:f.normal,ior:1.61,rough:0.0,thickness:f.tint.w,absorption:f.tint.xyz}}
}
material Gilt{
  surface(f){
    let a=f.uv.x
    let v=f.uv.y
    let glint=pow(0.5+0.5*sin(4.0*a+phase*0.6),5.0)
    let edge=smoothstep(0.32,0.44,abs(v-0.5))
    let c=mix(vec3(0.013,0.019,0.025),vec3(1.12,0.54,0.18),0.23+0.74*glint)
    return Surface{normal:f.normal,albedo:vec3(0.0),glow:c*(edge+0.34+0.83*v),unlit:true}
  }
}
material Studio{
  surface(f){
    let u=f.uv.x+0.08*sin(phase*0.34)
    let strip=exp(-450.0*(u-0.43)*(u-0.43))
    let y=f.uv.y
    let watt=(0.13+strip*4.0)*smoothstep(0.19,0.61,y)
    return Surface{normal:f.normal,albedo:vec3(0.0),glow:vec3(1.0,0.92,0.8)*watt,unlit:true}
  }
}
fn sunset(p:vec2,time_:f32)->vec3{
  let x=p.x
  let y=p.y
  let q=p-vec2(0.99+0.13*sin(time_*0.21),0.18+0.11*cos(time_*0.26))
  let r=length(q)
  let halo=exp(-2.1*r*r)
  let disc=1.0-smoothstep(0.484,0.492,r)
  let sky_=mix(vec3(0.005,0.013,0.03),vec3(0.038,0.13,0.21),halo)
  let sun_=mix(vec3(2.2,0.105,0.018),vec3(3.3,1.5,0.55),saturate(0.38+q.y))
  var c=sky_+vec3(0.32,0.084,0.016)*halo*halo+sun_*disc
  let a=0.29*time_
  for j in 0..6{
    let i=f32(j)
    let h=0.17*sin(x*2.1+0.68*i+a)+0.07*cos(4.3*x-0.5*i-a)-0.138*i-0.074+0.085*x
    let d=h-y
    let cold=vec3(0.023,0.325,0.408)*exp(-5.2*d)
    let rim=vec3(1.5,0.51,0.21)*exp(-122.0*d*d)*exp(-1.8*q.x*q.x)
    let line=pow(0.5+0.5*cos(261.0*d+3.1*x+2.1*a),6.0)
    let sea=vec3(0.002,0.009,0.023)+cold*(0.48+0.58*line)+rim*(0.07+0.41*line)
    c=mix(c,sea,smoothstep(-0.003,0.003,d))
  }
  return mix(vec3(0.003,0.009,0.02),c,smoothstep(-1.61,-0.07,x))
}
material Screen{
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),glow:sunset(f.world.xy*0.625,phase),unlit:true}}
}
sky(_d){return vec3(0.0)}
world{
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(1.28,0.84,1.0))
  place s.Panel with Screen at transform(vec3(0.0,0.0,14.0),yaw(180deg),vec3(11.8,6.8,1.0))
}
on view(_a){
  phase=t
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.30}
  grade{bloom:0.064,vignette:0.21}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  let rot=yaw(-0.36+tilt+0.09*sin(t*0.4))*axis_angle(vec3(0.0,0.0,1.0),angle+0.22*sin(0.41*t)-0.17)
  let pose=transform(vec3(0.80,0.0,8.0),rot,vec3(1.145))
  if glass{
    let loss=if amber {vec3(0.02,0.49,1.4)} else {vec3(0.16,0.07,0.02)}
    draw Lens with Flint at pose tint vec4(loss,depth)
    draw Bezel with Gilt at pose
  }
  if studio{
    draw s.Panel with Studio at transform(vec3(3.4,0.0,4.3),yaw(-90deg),vec3(6.3,6.0,1.0))
  }
  if hud{
    let size=hud_size()
    let x=size.x*0.068
    let paper=vec4(#fff4de,1.0)
    let muted=vec4(#b3cbd3,1.0)
    let gold=vec4(#ffc38a,1.0)
    text(vec2(x,0.091*size.y),14.0,muted,LEFT,"U N O R I     /     W O R L D L A N G")
    line(vec2(x,0.345*size.y),vec2(x+40.0,0.345*size.y),2.0,gold)
    text(vec2(x,0.394*size.y),66.0,paper,LEFT,"日 晷")
    text(vec2(x,0.522*size.y),18.0,gold,LEFT,"S O L S T I C E")
    text(vec2(x,0.625*size.y),15.0,muted,LEFT,"二十四道棱纹    /    光学玻璃")
    text(vec2(x,0.89*size.y),14.0,muted,LEFT,"拖动旋转     滚轮调厚度     1 玻璃     2 侧光     3 琥珀     空格暂停     H 隐藏")
  }
}
