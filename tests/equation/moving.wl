// Both fields use the same moving light and the same moving interface.
// The upper grid is the original 1920 × 201 receiver in world coordinates.
use law from "./law.wl"
program "折光时序   /   CAUSTICS" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {curve:"reinhard"}
const N:i32=1920*201
const M:i32=1280*336
const STRIDE:i32=7
const PITCH:f32=0.0012970069452297056
fn beamAt(t:f32)->vec2{
  let angle=0.033*sin(0.52*t)
  return -0.6*vec2(cos(angle),sin(angle))
}
@equation fn project(q:vec2,t:f32)->vec2{
  let light=beamAt(t)
  return law.refract(q,vec2(0.0),light,t)+5.0*light+vec2(3.6,0.6)
}
state scan:vec4=vec4(0.12,0.539,4.5,0.0)
state live:bool=true
state held:bool=false
state phase:f32=0.0
state marked:bool=false
storage timeValue:[f32;1] from phase
storage lens:[vec4;1] from scan
storage points:[vec4;N]
storage paths:[vec4;N*STRIDE]
storage light:[vec4;N]
storage pixels:[vec2;M]
storage branches:[vec4;M*STRIDE]
storage field:[vec4;M]
uniform region:vec4=vec4(0.0)

compute plane(i) start -> points {
  let q=vec2(f32(2*(i%1920)-1919),f32(1017-2*(i/1920)))
  // Split pitch. The leading products fit in 24 bits.
  let hi=q*0.00064849853515625
  let lo=q*4.937458602779013e-9
  return vec4(hi,lo)
}
compute glass frame -> paths = inverse(project,points,
  [-1.92,0.72,-0.29,0.29],[330,73],phase)
compute window(i) frame -> pixels {
  let l=lens[0]
  let d=vec2(f32(i%1280)-639.5,167.5-f32(i/1280))
  return l.xy+(PITCH/l.z)*d
}
compute focus frame -> branches = inverse(project,pixels,
  [-1.92,0.72,-0.29,0.29],[330,73],phase)

fn transmission(n:f32,a:f32,b:f32)->f32{
  let s=(a-n*b)/(a+n*b)
  let p=(n*a-b)/(n*a+b)
  return 1.0-0.5*(s*s+p*p)
}
fn power(q:vec2,r:vec4)->vec3{
  let inside=vec3(beamAt(timeValue[0])/1.5,sqrt(0.84))
  let outgoing=normalize(vec3(q-r.xy-vec2(3.6,0.6),4.0))
  let n=normalize(1.5*inside-outgoing)
  let pass=transmission(1.5,0.8,inside.z)*transmission(1.0/1.5,dot(n,inside),dot(n,outgoing))
  let eye=normalize(vec3(q,13.996))
  let e=0.8*(1.0+dot(eye,outgoing))-0.5
  let diffuse=(1.0+e*pow(1.0-eye.z,5.0))*(1.0+e*pow(1.0-outgoing.z,5.0))
  let energy=0.82*1.65*0.8*diffuse*pass/abs(r.z)
  return energy*exp(-vec3(0.62,0.23,0.035)*(2.0/inside.z))
}
compute overview(i) frame -> light{
  let p=points[i]
  let head=paths[i*STRIDE]
  if head.y>0.0 || head.x<1.0{return vec4(6.0,0.0,4.0,-1.0)}
  var sum=vec3(0.0)
  for j in 0..i32(head.x){sum+=power(p.xy+p.zw,paths[i*STRIDE+1+j])}
  return vec4(sum,head.x)
}
compute closeup(i) frame -> field{
  let head=branches[i*STRIDE]
  if head.y>0.0 || head.x<1.0{return vec4(6.0,0.0,4.0,-1.0)}
  var sum=vec3(0.0)
  for j in 0..i32(head.x){sum+=power(pixels[i],branches[i*STRIDE+1+j])}
  return vec4(sum,head.x)
}
fn show(p:vec4)->vec3{
  if region.w>0.0 && p.w>1.5{return vec3(2.8,0.72,0.09)*p.z}
  return p.xyz
}
sky(d){
  let uv=vec2(640.0,360.0)+vec2(d.x,-d.y)*(720.0/abs(d.z))
  let x=clamp(i32(uv.x),0,1279)
  if uv.y>=100.0 && uv.y<234.0{
    let a=clamp(i32(uv.x*1.5),0,1919)
    let b=clamp(i32((uv.y-100.0)*1.5),0,200)
    return show(light[a+1920*b])
  }
  if uv.y>=289.0 && uv.y<625.0{
    let y=clamp(i32(uv.y-289.0),0,335)
    return show(field[x+y*1280])
  }
  return vec3(0.0023,0.006,0.014)
}
fn selectPoint(p:vec2){
  if p.y< -0.75{live=false;phase=clamp(3.0+p.x*1.815126,0.0,6.0);return}
  let x=p.x*360.0*1.5*PITCH
  let y=(540.0-31.0-clamp((260.0-p.y*360.0)*1.5,0.0,201.0))*PITCH
  scan=vec4(clamp(x,-0.86,0.86),clamp(y,0.495,0.565),scan.z,0.0)
}
on pointer down(p,b){if b==0{held=true;selectPoint(p)}}
on pointer move(p,_d){if held{selectPoint(p)}}
on pointer up(_p,_b){held=false}
on pointer wheel(d){scan.z=clamp(scan.z*exp(-d*0.095),3.8,26.0)}
on key "Space" down{live=!live}
on key "ArrowRight" down{live=false;phase=min(6.0,phase+1.0/60.0)}
on key "ArrowLeft" down{live=false;phase=max(0.0,phase-1.0/60.0)}
on key "KeyC" down{marked=!marked}
on key "KeyR" down{live=true;marked=false;phase=0.0;scan=vec4(0.12,0.539,4.5,0.0)}
on tick(dt){
  if live{phase+=dt;if phase>6.0{phase=0.0}}
}
on view(_a){
  region=vec4(scan.xyz,if marked {1.0} else {0.0})
  camera{eye:vec3(0.0,0.0,1.0),look:vec3(0.0),fov:0.927295218}
  grade{exposure:0.65,vignette:0.0,bloom:0.0,saturation:1.0}
  let cool=vec4(0.68,0.81,0.92,1.0)
  let white=vec4(0.96,0.98,1.0,1.0)
  let gold=vec4(1.0,0.72,0.28,1.0)
  text(vec2(45.0,30.0),33.0,white,LEFT,"折光时序")
  text(vec2(214.0,45.0),13.0,gold,LEFT,"C A U S T I C S     /     0 2")
  text(vec2(1235.0,41.0),16.0,cool,RIGHT,"三棱光     /     动态双界面折射")
  let c=vec2(640.0+scan.x/(1.5*PITCH),100.0+(509.0-scan.y/PITCH)/1.5)
  let s=vec2(640.0,168.0)/(1.5*scan.z)
  for i in 0..4{
    let a=if i%2==0 {1.0} else {-1.0}
    let b=if i<2 {1.0} else {-1.0}
    let o=c+s*vec2(a,b)
    line(o,o-vec2(10.0*a,0.0),2.0,gold)
    line(o,o-vec2(0.0,10.0*b),2.0,gold)
  }
  text(vec2(45.0,251.0),16.0,white,LEFT,"局部光场     × {scan.z:.1}")
  if marked{text(vec2(1235.0,251.0),15.0,gold,RIGHT,"金色标记多光路区域")}
  else{text(vec2(1235.0,251.0),15.0,cool,RIGHT,"线性光能")}
  let progress=45.0+1190.0*phase/6.0
  line(vec2(45.0,650.0),vec2(1235.0,650.0),2.0,vec4(0.13,0.21,0.28,1.0))
  line(vec2(45.0,650.0),vec2(progress,650.0),2.0,gold)
  line(vec2(progress,644.0),vec2(progress,656.0),4.0,gold)
  text(vec2(45.0,674.0),16.0,cool,LEFT,"拖动选区     滚轮缩放     C 标记多光路")
  text(vec2(640.0,674.0),16.0,gold,CENTER,"{phase:.2} s")
  text(vec2(1235.0,674.0),16.0,cool,RIGHT,"空格播放或暂停     ← → 步进     R 复位")
}
