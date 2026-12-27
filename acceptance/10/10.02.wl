// Three independently budgeted systems sharing one optional-work pool.
// Unit costs are author estimates, never inferred GPU pass timings.
use b from "std/budget" with {SYSTEMS:3}
use s from "std/stock"
program "10.02 · Work quotas" {tick_rate:60hz,frame_ms:16.667}
universe {adaptive:false}
observe perf
input pool:i32=3200
input agents:i32=96
input columns:i32=80
input lamps:i32=24
input priority:vec3=vec3(4.0,3.0,1.0)
output available:i32=0
output charges:vec3=vec3(0.0)
output unspent:i32=0
output refreshed:i32=0
output built:i32=0
output lit:i32=0
output cursor:i32=0
state time:f32=0.0
state positions:[vec3;96]=[vec3(0.0);96]
fn orbit(i:i32,t:f32)->vec3{
  let a=f32(i)*(2.0*PI/96.0)+t
  return vec3(1.66*cos(a),0.86*sin(a),0.15+0.17*cos(5.0*a))
}
fn plan(){
  available=b.allowance(perf,16.667,pool)
  b.begin(available)
  let w=clamp(priority,vec3(1.0),vec3(256.0))
  b.request(0,clamp(agents,0,96),26,i32(w.x))
  b.request(1,clamp(columns,0,80),32,i32(w.y))
  b.request(2,clamp(lamps,0,24),56,i32(w.z))
  b.settle()
  refreshed=b.granted(0)
  built=b.granted(1)
  lit=b.granted(2)
  charges=vec3(f32(b.charged(0)),f32(b.charged(1)),f32(b.charged(2)))
  unspent=b.unused()
}
on start{
  for i in 0..96{positions[i]=orbit(i,0.0)}
  plan()
}
on tick(dt){
  time+=dt
  plan()
  // A delayed refresh picks up current time instead of slowing the orbit.
  for k in 0..refreshed{
    positions[cursor]=orbit(cursor,time)
    cursor=(cursor+1)%96
  }
}
material Enamel {surface(f){
  return Surface{normal:f.normal,albedo:vec3(0.32,0.48,0.62),rough:0.31,metal:0.17}
}}
sky(d){return vec3(0.025,0.035,0.06)*(1.2+d.y)}
on view(_a){
  camera{eye:vec3(0.0,0.0,4.0),look:vec3(0.0)}
  sun{dir:vec3(0.1,0.5,1.0),ambient:0.5,color:vec3(0.48)}
  grade{bloom:0.0}
  // Existing particles remain visible even when the refresh queue stalls.
  for i in 0..96{
    draw s.Block with s.Lamp at transform(positions[i],NO_ROTATION,vec3(0.014)) tint vec4(0.2,0.8,1.5,1.0)
  }
  for k in 0..built{
    let x=(f32(k)+0.5)/f32(built)*2.5-1.25
    let h=0.26+0.16*sin(5.0*x+time)
    draw s.Block with Enamel at transform(vec3(x,0.0,0.0),NO_ROTATION,vec3(1.12/f32(built),h,0.08))
  }
  for k in 0..lit{
    let x=(f32(k)+0.5)/f32(lit)*2.5-1.25
    light{at:vec3(x,0.24*cos(x*6.0+time),0.35),radius:0.68,color:vec3(1.0,0.38,0.11)*0.09}
  }
}
