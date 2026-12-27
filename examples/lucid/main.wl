// Two independently rotating, closed faceted stones behind a plane mirror.
use s from "std/stock"
use f from "std/form"
program "凝光   /   LUCID" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,reflectionBounces:5,reflectionLayers:5,reflectionBranches:4,
  rayMaterials:true,rayMedia:true,rayMediumDepth:2,rayEnvironment:true,rayTriangles:512,curve:"aces"}
const X:vec3=vec3(1.0,0.0,0.0)
const Z:vec3=vec3(0.0,0.0,1.0)
const EMBER:vec3=vec3(1.0,0.23,0.039)
const ROSE:vec3=vec3(1.0,0.034,0.148)
const LILAC:vec3=vec3(0.38,0.27,1.0)
state elapsed:f32=0.0
state spin:vec2=vec2(0.0)
state index:f32=1.56
state drag:bool=false
state play:bool=true
state shell:bool=true
state heart:bool=true
state tinted:bool=true
state studio:bool=true
state labels:bool=true
state size:f32=1.0
uniform time_:f32=0.0
on pointer down(_p,_b){drag=true}
on pointer up(_p,_b){drag=false}
on pointer move(_p,d){if drag{spin+=d*5.7}}
on pointer wheel(d){size=clamp(size*exp(-0.075*d),0.55,1.8)}
on key "Digit1" down {shell=!shell}
on key "Digit2" down {heart=!heart}
on key "Digit3" down {tinted=!tinted}
on key "KeyL" down {studio=!studio}
on key "KeyH" down {labels=!labels}
on key "Space" down {play=!play}
on key "ArrowLeft" down {index=max(1.0,index-0.06)}
on key "ArrowRight" down {index=min(2.5,index+0.06)}
on key "KeyR" down {
  shell=true
  heart=true
  tinted=true
  spin=vec2(0.0)
  index=1.56
  size=1.0
  elapsed=0.0
  studio=true
}
on tick(dt){if play{elapsed+=dt}}
fn tier(z:f32,w:f32,h:f32,b:f32)->i32{
  let a=vert(vec3(w,h-b,z))
  vert(vec3(w-b,h,z))
  vert(vec3(b-w,h,z))
  vert(vec3(-w,h-b,z))
  vert(vec3(-w,b-h,z))
  vert(vec3(b-w,-h,z))
  vert(vec3(w-b,-h,z))
  vert(vec3(w,b-h,z))
  return a
}
mesh StepCut {
  crease(1deg)
  let a=tier(-0.53,0.69,0.388,0.145)
  let b=tier(-0.432,0.83,0.516,0.191)
  let c=tier(-0.25,0.968,0.633,0.228)
  let d=tier(-0.082,1.05,0.705,0.249)
  let e=tier(0.018,1.05,0.705,0.249)
  let g=tier(0.219,0.935,0.581,0.234)
  let h=tier(0.419,0.697,0.383,0.15)
  let j=tier(0.628,0.397,0.068,0.038)
  f.cap(a,8,true)
  for k in 0..7{f.bridge(a+k*8,a+k*8+8,8,true,false)}
  f.cap(j,8,false)
}
mesh Heart {
  crease(1deg)
  let a=f.ring(-0.72,0.39,12)
  let b=f.ring(-0.198,0.97,12)
  let c=f.ring(0.11,1.0,12)
  let d=f.ring(0.79,0.14,12)
  f.cap(a,12,true)
  f.bridge(a,b,12,true,false)
  f.bridge(b,c,12,true,false)
  f.bridge(c,d,12,true,false)
  f.cap(d,12,false)
}
material Mirror {
  surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0,rough:0.02}}
}
material Gem medium two_sided {
  surface(f){return Medium{normal:f.normal,ior:f.tint.w,boundary:true,absorption:f.tint.xyz,rough:0.0}}
}
material Studio {
  surface(f){
    let p=f.world.xy
    let u=p.x-1.21
    let y=p.y-0.19*u+0.19*sin(1.67*u-0.17*time_)
    let g=exp(-0.31*u*u)
    let base=vec3(0.012,0.0031,0.018)+g*exp(-0.84*y*y)*vec3(0.225,0.006,0.036)
    let mist=0.23*g*exp(-3.2*(y+0.5)*(y+0.5))
    let silky=y+0.58+0.055*sin(2.4*u-0.42*time_)
    let fine=pow(0.5+0.5*cos(385.0*silky),8.0)
    let seam=exp(-25.0*silky*silky)*(0.06+0.062*fine)+exp(-2400.0*silky*silky)*0.76
    let edge=exp(-110.0*(silky-0.62)*(silky-0.62))*0.20
    let light=base+ROSE*mist+g*(EMBER*seam+LILAC*edge)
    return Surface{normal:f.normal,albedo:vec3(0.0),glow:light,unlit:true}
  }
}
sky(d,lighting){
  if !lighting {return vec3(0.0)}
  let t=time_*0.14
  let x=d.x*cos(t)-d.z*sin(t)
  let z=d.z*cos(t)+d.x*sin(t)
  let y=d.y
  let bar=exp(-200.0*(x+0.49)*(x+0.49))*smoothstep(-0.52,0.7,y)
  let line=exp(-460.0*(y-0.27)*(y-0.27))
  let strip=exp(-545.0*(y+0.62)*(y+0.62))
  let soft=smoothstep(0.5,0.94,y)
  let light=vec3(0.044,0.013,0.038)+ROSE*0.25*(1.0-z)
  return light+vec3(12.0,10.0,9.0)*bar+vec3(6.5,2.7,1.3)*line+EMBER*7.6*strip+vec3(1.45,1.1,1.7)*soft+LILAC*max(x,0.0)*1.87
}
world{
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(0.8,0.55,1.0)) radiance vec3(0.075,0.044,0.065)
  place s.Panel with Studio at transform(vec3(0.0,0.0,17.0),yaw(180deg),vec3(10.0,6.0,1.0))
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.199337305}
  sun{dir:vec3(0.0,1.0,-0.1),color:vec3(0.0),ambient:if studio {1.0} else {0.0}}
  grade{bloom:0.083,vignette:0.29}
  time_=elapsed
  let c=vec3(0.70,0.028,11.0)
  let outer=axis_angle(Z,0.455+0.051*elapsed)*axis_angle(X,0.29+spin.y+0.16*sin(0.6*elapsed))*yaw(-0.48+spin.x+0.23*elapsed)
  let inner=outer*yaw(0.33*elapsed)*axis_angle(X,0.41)
  let k=if tinted {1.0} else {0.0}
  if shell{draw StepCut with Gem at transform(c,outer,vec3(size)) tint vec4(vec3(0.039,0.852,0.388)*k,index)}
  if heart{draw Heart with Gem at transform(c,inner,vec3(size*0.355)) tint vec4(vec3(0.12,0.88,2.5)*k,2.38)}
  if labels{
    let s=hud_size()
    let p=0.065*s.x
    let warm=vec4(#ffc69c,1.0)
    let paper=vec4(#fff3e8,1.0)
    let low=vec4(#ce9faf,1.0)
    text(vec2(p,0.085*s.y),14.0,warm,LEFT,"U N O R I     /     O P T I C S")
    text(vec2(p,0.339*s.y),76.0,paper,LEFT,"凝 光")
    text(vec2(p,0.50*s.y),19.0,warm,LEFT,"L U C I D       •       0 4")
    text(vec2(p,0.622*s.y),15.0,low,LEFT,"双层晶体     /     全内反射")
    text(vec2(p,0.924*s.y),14.0,low,LEFT,"拖动旋转     滚轮缩放     1 外层     2 内核     3 染色     ← → 折射率     L 灯光     空格暂停     H 隐藏")
  }
}
