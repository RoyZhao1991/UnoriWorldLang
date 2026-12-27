// Move a piece of satin glass across a luminous tidal study.
// The emitter, glass and its metal edge are all behind the camera.
use s from "std/stock"
use shape from "std/form"
program "雾帘   /   VEIL" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayMedia:true,rayMediumDepth:1,
  rayRoughSamples:12,reflectionLayers:2,reflectionBounces:1,rayTriangles:160,curve:"aces"}

const FROST:f32=0.27
const MAX_FROST:f32=0.55
const ICE:vec3=vec3(0.14,0.90,0.88)
const FIRE:vec3=vec3(1.0,0.38,0.12)
const HALF:vec2=vec2(0.49,0.775)
state elapsed:f32=0.0
state playing:bool=true
state labels:bool=true
state pane:bool=true
state slide:f32=0.28
state finish:f32=FROST
state drag:i32=0
uniform t:f32=0.0

fn adjust(v:f32){finish=clamp(v,0.0,MAX_FROST)}
fn slider(x:f32){adjust((x*360.0+552.0)*MAX_FROST/244.0)}
on pointer down(p,_button){
  let screen=vec2(640.0+p.x*360.0,360.0-p.y*360.0)
  if labels && abs(screen.y-450.0)<24.0 && abs(screen.x-210.0)<146.0{
    drag=1
    slider(p.x)
  }else{drag=2}
}
on pointer move(p,d){
  if drag==1{slider(p.x)}
  if drag==2{slide=clamp(slide+d.x,-0.45,1.35)}
}
on pointer up(_p,_button){drag=0}
on pointer wheel(d){adjust(finish-0.023*d)}
on key "ArrowLeft" down {adjust(finish-0.025)}
on key "ArrowRight" down {adjust(finish+0.025)}
on key "Digit1" down {pane=!pane}
on key "Digit2" down {finish=if finish>0.0 {0.0} else {FROST}}
on key "Space" down {playing=!playing}
on key "KeyH" down {labels=!labels}
on key "KeyR" down {elapsed=0.0;drag=0;slide=0.28;finish=FROST;pane=true}
on tick(dt){if playing && drag==0{elapsed+=dt}}

// A continuous, outward-wound solid and a separate hairline front rim.
mesh Plate {
  crease(25deg)
  let a=shape.section(translate(vec3(0.0,0.0,-0.048)),HALF,0.126,5)
  let b=shape.section(translate(vec3(0.0,0.0,0.048)),HALF,0.126,5)
  shape.cap(a,24,true)
  shape.bridge(a,b,24,true,false)
  shape.cap(b,24,false)
}
mesh Edge {
  let face=translate(vec3(0.0,0.0,-0.049))
  let a=shape.section(face,HALF,0.126,5)
  let b=shape.section(face,HALF-vec2(0.004),0.122,5)
  shape.bridge(a,b,24,true,true)
}
material Mirror {
  surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0,rough:0.0}}
}
material Satin medium two_sided {
  surface(f){
    // Only the front is ground. Leave the back optically polished.
    let roughness=if f.local.z<0.0 {f.tint.w} else {0.0}
    return Medium{normal:f.normal,boundary:true,rough:roughness,ior:1.51,
      absorption:vec3(1.32,0.38,0.24)}
  }
}
material Nickel {
  surface(f){
    let k=f.local.y-0.68*f.local.x
    let flash=pow(0.5+0.5*sin(6.0*k-0.5*t),6.0)
    let edge=vec3(0.07,0.19,0.21)+flash*vec3(0.85,1.0,0.96)
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:edge}
  }
}

// Contour spacing narrows towards the crest. Three independently
// travelling bands cross each other beneath the disk.
fn swell(x:f32,y:f32,phase:f32)->f32{
  let crest=y-0.12*sin(3.2*x+phase)-0.054*cos(6.3*x-0.6*phase)
  let u=clamp(-crest*2.8,0.0,1.0)
  let line=pow(0.5+0.5*cos(83.0*sqrt(u+0.066)),6.0)
  let tail=1.0-smoothstep(0.0,1.0,u)
  return 0.54*exp(-42000.0*crest*crest)+tail*line*(1.0-smoothstep(-0.024,0.0,crest))
}
material Tides {
  surface(f){
    let p=f.world.xy/1.8
    let x=p.x-0.79
    let y=p.y-0.14-0.055*sin(0.37*t)
    let r=length(vec2(x,y))
    let skyLight=vec3(0.008,0.17,0.168)*exp(-2.05*r*r)
    let light=exp(-6.5*abs(r-0.495))
    let corona=exp(-83000.0*(r-0.561)*(r-0.561))
    let halo=0.109*light+0.59*corona
    let grad=smoothstep(-0.35,0.49,y)
    let glow=mix(vec3(1.6,0.072,0.021),vec3(1.65,1.24,0.58),grad)
    let lines=0.5+0.5*cos(129.0*y+1.1*sin(4.0*x+0.4*t))
    let cut=smoothstep(0.1,0.18,lines+grad*0.33)
    let sun=glow*cut*(1.0-smoothstep(0.493,0.497,r))
    let horizon=-0.235+0.063*sin(3.4*x+0.39*t)
    let h=p.y-horizon
    let reflected=exp(-4.0*abs(h)-12.0*x*x)
    let ripple=0.5+0.5*cos(187.0*h+1.7*sin(15.0*x+1.2*t)+0.81*sin(111.0*h-1.17*t))
    let water=vec3(0.004,0.035,0.056)+FIRE*reflected*(0.12+0.8*pow(ripple,5.0))
    let field=mix(water,skyLight+FIRE*halo+sun,smoothstep(-0.006,0.0,h))
    let far=swell(x,p.y+0.17,0.64*t)
    let mid=swell(x+0.46,p.y+0.32,0.27*t+1.28)
    let near=swell(x-0.13,p.y+0.48,-0.38*t-0.4)
    let tide=ICE*(0.55*mid+0.33*near)+mix(ICE,FIRE,exp(-4.0*x*x))*0.74*far
    let surround=vec3(0.004,0.012,0.022)
    let fade=smoothstep(-0.97,0.03,p.x)*smoothstep(-0.96,-0.62,p.y)
    let rgb=surround+fade*(field+tide)
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:rgb}
  }
}
sky(_d){return vec3(0.0)}
world{
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(0.85,0.55,1.0)) radiance vec3(0.0)
  place s.Panel with Tides at transform(vec3(0.0,0.0,16.0),yaw(180deg),vec3(14.0,8.0,1.0))
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.199337305}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.072,vignette:0.24}
  t=elapsed
  if pane{
    let x=slide+0.17*sin(0.41*elapsed)
    let mount=transform(vec3(1.4*x,0.04,12.0),yaw(0.092+0.033*sin(elapsed*0.61)),vec3(1.4))
    draw Plate with Satin at mount tint vec4(1.0,1.0,1.0,finish)
    draw Edge with Nickel at mount
  }
  if labels{
    let paper=vec4(#e8f6ef,1.0)
    let dim=vec4(#9bbbbb,1.0)
    let gold=vec4(#ffb47b,1.0)
    line(vec2(88.0,70.0),vec2(132.0,70.0),2.0,gold)
    text(vec2(150.0,60.0),14.0,dim,LEFT,"U N O R I     /     O P T I C S")
    text(vec2(84.0,214.0),78.0,paper,LEFT,"雾 帘")
    text(vec2(89.0,321.0),19.0,gold,LEFT,"V E I L      /      0 5")
    text(vec2(88.0,408.0),15.0,dim,LEFT,"玻璃粗糙度")
    text(vec2(332.0,404.0),19.0,paper,RIGHT,"{finish:.3}")
    let v=88.0+244.0*finish/MAX_FROST
    line(vec2(88.0,450.0),vec2(332.0,450.0),2.0,vec4(#416266,1.0))
    line(vec2(88.0,450.0),vec2(v,450.0),2.0,gold)
    circle(vec2(v,450.0),6.0,gold)
    text(vec2(88.0,471.0),13.0,dim,LEFT,"透明")
    text(vec2(332.0,471.0),13.0,dim,RIGHT,"磨砂")
    text(vec2(88.0,657.0),14.0,dim,LEFT,"横拖移窗     滚轮调节     1 玻璃     2 透明切换     空格暂停     R 复位     H 隐藏")
  }
}
