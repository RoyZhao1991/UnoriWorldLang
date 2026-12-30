// 512 x 512 pressure array, refreshed in contiguous scan packets.
use s from "std/stock"
program "波场  /  压力阵列" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
const N:i32=262144
state signal:[f32;N]=[0.0;N]
state refresh:bool=false
state reverse:bool=false
output packet:i32=0
output first:i32=0
output samples:i32=0
storage input_:[f32;N] from signal
storage pressure:[f32;N]
storage readout:[vec2;N]
fn sweep(){
  samples=9001+((packet*733)%3800)
  first=(packet*17389+1201)%(N-samples+1)
  if packet==1 {first=0}
  if packet==15 {first=N-samples}
  if packet==0 || refresh {first=0;samples=N;refresh=false}
  var phase=f32(packet)*0.31
  if reverse {phase= -phase}
  for j in 0..samples {
    let k=first+j
    let x=f32(k%512)*0.015625-4.0
    let y=f32(k/512)*0.015625-4.0
    signal[k]=0.86*sin(3.2*sqrt(x*x+y*y)-phase)+0.4*cos(3.0*x+2.0*y+phase)
  }
}
on start {sweep()}
on key "KeyF" down {refresh=true}
on key "KeyD" down {reverse=!reverse}
on key "KeyR" down {packet= -1;reverse=false}
on tick(dt){packet=(packet+1)%16;sweep()}

@equation fn convert(q:f32,observed:f32)->f32{
  return q*(1.0+0.30*q*q)+0.18*sin(2.0*q)-observed
}
compute recover(i) frame -> pressure{
  return convert_solve(0.0,0.000002,input_[i]).point
}
compute response(i) frame -> readout{
  let q=pressure[i]
  return vec2(q,1.0/(1.0+0.9*q*q+0.36*cos(2.0*q)))
}
material Map{
  surface(f){
    let k=clamp(i32(f.uv.x*512.0),0,511)+512*clamp(i32(f.uv.y*512.0),0,511)
    let p=readout[k]
    let hue=mix(vec3(0.03,0.42,0.79),vec3(1.45,0.48,0.13),smoothstep(-0.55,0.65,p.x))
    let ring=1.0-smoothstep(0.0,0.065,abs(p.x))
    return Surface{normal:f.normal,unlit:true,albedo:vec3(0.0),glow:hue*(0.12+1.6*abs(p.x)*p.y)+ring*vec3(0.33,0.57,0.57)}
  }
}
world{
  place s.Panel with Map at transform(vec3(-0.78,0.0,0.0),NO_ROTATION,vec3(2.17,2.17,1.0))
}
sky(d){return vec3(0.003,0.008,0.017)}
on view(_a){
  camera{eye:vec3(0.0,0.0,3.0),look:vec3(0.0),fov:0.82}
  grade{bloom:0.1}
  let size=hud_size()
  let x=size.x*0.635
  let h=size.y
  let accent=vec4(#8ddad5,1.0)
  let dim=vec4(#a5b9c3,1.0)
  text(vec2(x,h*0.12),14.0,accent,LEFT,"S I G N A L    /    512 × 512")
  text(vec2(x,h*0.19),40.0,vec4(1.0),LEFT,"波场重建")
  text(vec2(x,h*0.31),16.0,dim,LEFT,"蓝色为负压，橙色为正压，白线为零压。")
  text(vec2(x,h*0.45),15.0,accent,LEFT,"本批采样通道")
  text(vec2(x,h*0.50),33.0,vec4(1.0),LEFT,"{samples}  /  262144")
  text(vec2(x,h*0.61),16.0,dim,LEFT,"序号  {packet}       起点  {first}")
  text(vec2(x,h*0.85),14.0,dim,LEFT,"D 反向    F 全阵列采样    R 复位")
}
