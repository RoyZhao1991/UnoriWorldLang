// Each import owns an independent work queue. Time is in whole estimated
// microseconds. A grant never splits an indivisible unit of work.
@option(1)
pub const SYSTEMS:i32=8
struct Queue {
  wanted:i32=0, cost:i32=0, weight:i32=1, granted:i32=0,
  service:i32=0
}
state queues:[Queue;SYSTEMS]=[Queue{};SYSTEMS]
state remaining:i32=0
state next:i32=0
state planning:bool=false

/// A new plan clears requests but keeps service history for fair rotation.
pub fn begin(micros:i32){
  remaining=clamp(micros,0,100000)
  planning=true
  for i in 0..SYSTEMS{queues[i]=Queue{service:queues[i].service}}
}
/// Register each lane once per plan. A disabled lane has zero demand.
@discard
pub fn request(lane:i32,units:i32,unitMicros:i32,weight:i32)->bool{
  if !planning || lane<0 || lane>=SYSTEMS{return false}
  if units<0 || unitMicros<1 || unitMicros>100000{return false}
  if weight<1 || weight>256 || queues[lane].cost!=0{return false}
  queues[lane]=Queue{wanted:units,cost:unitMicros,weight:weight,service:queues[lane].service}
  return true
}
/// Smallest prior service per weight goes first. Carry the difference into
/// the next plan, so a costly job passed over for lack of room gets a turn.
/// Idle, exhausted and oversized queues never block usable capacity.
pub fn settle(){
  if !planning{return}
  planning=false
  let total=remaining
  for i in 0..SYSTEMS{
    if queues[i].wanted==0 || queues[i].cost>total{queues[i].service=0}
  }
  while remaining>0{
    var k= -1
    for j in 0..SYSTEMS{
      let i=(next+j)%SYSTEMS
      let q=queues[i]
      if q.granted<q.wanted && q.cost<=remaining{
        if k<0 || q.service*queues[k].weight<queues[k].service*q.weight{k=i}
      }
    }
    if k<0{break}
    let unit=queues[k].cost
    remaining-=unit
    queues[k].granted+=1
    queues[k].service+=unit
    next=(k+1)%SYSTEMS
  }
  // Only backlogged lanes set the common service time. A nearly idle
  // lane must not pin history until every other lane reaches the cap.
  var base=300000
  for i in 0..SYSTEMS{
    let q=queues[i]
    if q.wanted>q.granted && q.cost<=total{base=min(base,q.service/q.weight)}
  }
  for i in 0..SYSTEMS{
    queues[i].service=clamp(queues[i].service-base*queues[i].weight,0,200000)
  }
}
pub fn granted(lane:i32)->i32{
  if lane<0 || lane>=SYSTEMS{return 0}
  return queues[lane].granted
}
pub fn charged(lane:i32)->i32{
  if lane<0 || lane>=SYSTEMS{return 0}
  return queues[lane].cost*queues[lane].granted
}
pub fn unused()->i32{return remaining}
pub fn reset(){
  for i in 0..SYSTEMS{queues[i]=Queue{}}
  next=0
  planning=false
  remaining=0
}

/// FrameStats contains overlapping measurements. CPU stages are already
/// in cpu_ms, while GPU time may be absent. Do not sum them together.
pub fn pressure(frame:FrameStats)->f32{
  return max(frame.frame_ms*0.81,max(frame.cpu_ms+max(0.0,frame.wait_ms),frame.render_gpu_ms))
}
/// Scale the optional-work pool, leaving fixed work to the application.
pub fn allowance(frame:FrameStats,targetMs:f32,ceiling:i32)->i32{
  let cap=clamp(ceiling,0,100000)
  if targetMs<=0.0{return 0}
  if frame.frame_ms<=0.0 || frame.frame_ms>250.0{return cap}
  return i32(f32(cap)*min(1.0,targetMs/max(0.001,pressure(frame))))
}

pub struct Policy {
  targetMs:f32=16.667, limitMiB:f32=512.0, lastLevel:i32=5,
  downMs:f32=300.0, upMs:f32=2100.0, settleMs:f32=500.0
}
pub struct Control {
  level:i32=0, hotMs:f32=0.0, coolMs:f32=0.0, holdMs:f32=0.0
}
/// Advance using simulation time. Multiple catch-up ticks can read the
/// same observation. Never charge an entire render interval to each tick.
pub fn advance(current:Control,p:Policy,frame:FrameStats,dt:f32)->Control{
  var c=current
  c.level=clamp(c.level,0,max(0,p.lastLevel))
  if frame.frame_ms<=0.0 || frame.frame_ms>250.0 || dt<=0.0 || p.targetMs<=0.0{return c}
  let elapsed=min(dt*1000.0,100.0)
  if c.holdMs>0.0{
    c.holdMs=max(0.0,c.holdMs-elapsed)
    return c
  }
  let cost=pressure(frame)
  let over=cost>1.05*p.targetMs || (p.limitMiB>0.0 && frame.gpu_known_mib>p.limitMiB)
  let spare=cost<0.87*p.targetMs && (p.limitMiB<=0.0 || frame.gpu_known_mib<0.90*p.limitMiB)
  c.hotMs=if over{min(p.downMs,c.hotMs+elapsed)}else{0.0}
  c.coolMs=if spare{min(p.upMs,c.coolMs+elapsed)}else{0.0}
  if over && c.hotMs>=p.downMs && c.level<p.lastLevel{
    return Control{level:c.level+1,holdMs:p.settleMs}
  }
  if spare && c.coolMs>=p.upMs && c.level>0{
    return Control{level:c.level-1,holdMs:p.settleMs}
  }
  return c
}
