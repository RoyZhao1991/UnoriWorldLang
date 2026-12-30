use color from "std/color"
// A plane of ideal phase probes. Both sources have unit amplitude everywhere.
// No spreading loss, walls or source coupling. One period lasts 120 ticks.
program "双源干涉  /  PHASE LAB" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {curve:"reinhard"}

@range(36,96,6) @keys("ArrowUp","ArrowDown") @reset("Digit0") state wave=60
@range(120,240,10) @keys("ArrowRight","ArrowLeft") @reset("Digit0") state gap=180
@choices("同相","领先 90°","反相","落后 90°") @keys("KeyP","KeyO") @reset("Digit0") state shift=0
@choices("已暂停","运行中") @keys("Space") state live=true
state clockStep=0
uniform control=vec4(0.0)
on tick(dt){
  if live {clockStep=(clockStep+1)%120}
}

// Metres from the centre of the plane. Warm and cool mark opposite signs.
// Each source phase advances in time and decreases with travelled distance.
fn waveField(p:vec2,m:vec4)->vec3{
  let offset=vec2(m.w*0.005,0.0)
  let left=length(p+offset)
  let right=length(p-offset)
  let k=628.318530718/m.z
  let time=m.x*0.05235987756
  let phase=m.y*1.57079632679
  let signal=0.5*(cos(time-k*left)+cos(time+phase-k*right))
  let level=0.5+0.5*cos(k*(right-left)-phase)
  let crest=vec3(0.08,1.36,1.17)
  let trough=vec3(1.86,0.50,0.12)
  let tint=mix(trough,crest,smoothstep(-0.1,0.1,signal))
  let waveColor=tint*(signal*signal)*(0.38+0.62*level)
  let r=min(left,right)
  let pin=1.0-smoothstep(0.018,0.025,r)
  let halo=1.0-smoothstep(0.002,0.008,abs(r-0.058))
  let light=vec3(1.0,0.97,0.79)*(9.0*pin+2.0*halo+0.00046/(r*r+0.0001))
  let paper=vec3(0.004,0.009,0.021)+vec3(0.013,0.042,0.066)*level
  return paper+(waveColor+light)*(1.0-0.74*smoothstep(1.1,1.96,abs(p.y)))
}
sky(d){return waveField(d.xy*(-4.0/d.z),control)}

on view(a){
  control=vec4(f32(clockStep),f32(shift),f32(wave),f32(gap))
  camera{eye:vec3(0.0,0.0,1.0),look:vec3(0.0),fov:0.927295218}
  grade{exposure:1.0,vignette:0.0,bloom:0.0,saturation:1.0}

  let paper=color.rgba(#07131d,0.94)
  let white=color.rgba(#f3f7ff,1.0)
  let muted=color.rgba(#b1c9d6,1.0)
  let mint=color.rgba(#70efe2,1.0)
  rect((28,26),(1224,76),paper,12.0)
  text((52,43),28.0,white,LEFT,"双源干涉")
  text((208,52),15.0,mint,LEFT,"PHASE LAB")
  text((420,50),20.0,white,LEFT,"波长  {wave} cm")
  text((624,50),20.0,white,LEFT,"源距  {gap} cm")
  text((828,50),20.0,white,LEFT,"相位  {shift.label}")
  text((1228,50),20.0,mint,RIGHT,"{live.label}")

  rect((28,620),(1224,74),paper,12.0)
  text((52,644),18.0,muted,LEFT,"{wave.keys}  波长      {gap.keys}  源距      {shift.keys}  相位      空格  暂停或继续      {wave.reset}  复位")
  circle((992,656),6.0,mint)
  text((1010,644),18.0,white,LEFT,"波峰")
  circle((1120,656),6.0,color.rgba(#ff9861,1.0))
  text((1138,644),18.0,white,LEFT,"波谷")
}
