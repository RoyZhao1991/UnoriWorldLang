// 左手调振幅，右手调频率。跨过中心不换手，取消时恢复该手的原值。
state aid:i32 = 0
state fid:i32 = 0
output amplitude:f32 = 0.6
output frequency:f32 = 2.0
state oldA:f32 = 0.0
state oldF:f32 = 0.0

fn adjust(id:i32,p:vec2) {
  let v = clamp(0.5 + p.y * 0.75,0.0,1.0)
  if id == aid { amplitude=v }
  if id == fid { frequency=1.0 + 4.0 * v }
}
fn begin(id:i32,p:vec2) {
  if p.x < 0.0 && aid == 0 { aid=id; oldA=amplitude }
  if p.x >= 0.0 && fid == 0 { fid=id; oldF=frequency }
  adjust(id,p)
}
fn finish(id:i32,cancelled:bool) {
  if id == aid { if cancelled { amplitude=oldA }; aid=0 }
  if id == fid { if cancelled { frequency=oldF }; fid=0 }
}
on touch down(id,p) { begin(id,p) }
on touch move(id,p,_delta) { adjust(id,p) }
on touch up(id,p) { adjust(id,p); finish(id,false) }
on touch cancel(id,_p) { finish(id,true) }
on pointer down(p,_button) { begin(-1,p) }
on pointer move(p,_delta) { adjust(-1,p) }
on pointer up(_p,button) { finish(-1,button<0) }

fn slider(x:f32,v:f32,held:bool,ink:vec4) {
  rect(vec2(x-3.0,120.0),vec2(6.0,480.0),vec4(0.15,0.21,0.28,1.0),3.0)
  let y=600.0-v*480.0
  rect(vec2(x-3.0,y),vec2(6.0,600.0-y),ink,3.0)
  if held { circle(vec2(x,y),23.0,vec4(1.0)) }
  circle(vec2(x,y),18.0,ink)
}
on view(_alpha) {
  let w=hud_size().x
  let a=vec4(0.19,0.92,0.81,1.0)
  let f=vec4(1.0,0.68,0.33,1.0)
  let dim=vec4(0.23,0.31,0.37,1.0)
  rect(vec2(0.0),hud_size(),vec4(0.035,0.065,0.10,1.0))
  text(vec2(w*0.5,42.0),28.0,vec4(1.0),CENTER,"双手示波台")
  text(vec2(w*0.5,85.0),15.0,vec4(0.7,0.76,0.82,1.0),CENTER,"左右两侧上下滑动  ·  时窗 1 秒")
  let edge=min(w*0.12,92.0)
  slider(edge,amplitude,aid!=0,a)
  slider(w-edge,(frequency-1.0)*0.25,fid!=0,f)
  line(vec2(edge*1.5,360.0),vec2(w-edge*1.5,360.0),1.0,dim)
  var q=vec2(edge*1.5,360.0)
  for i in 1..193 {
    let t=f32(i)/192.0
    let p=vec2(edge*1.5 + (w-3.0*edge)*t,360.0-226.0*amplitude*sin(TAU*frequency*t))
    line(q,p,3.5,a+(f-a)*t)
    q=p
  }
  text(vec2(w*0.25,636.0),22.0,a,CENTER,"振幅 {amplitude:.2}")
  text(vec2(w*0.75,636.0),22.0,f,CENTER,"频率 {frequency:.2} Hz")
}
