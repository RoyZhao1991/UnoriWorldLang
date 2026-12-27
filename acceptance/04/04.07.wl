// Two independent paths share a jet at the join. Phase is in seconds.
use c from "std/change"
use stock from "std/stock"
input seconds:f32= -1.0
const startPose:c.Jet=c.Jet{pos:vec3(-2.0,-0.6,0.0)}
const joinPose:c.Jet=c.Jet{pos:vec3(0.0,0.75,0.0),velocity:vec3(2.4,0.0,0.0),accel:vec3(0.0,-2.0,0.0)}
const endPose:c.Jet=c.Jet{pos:vec3(2.0,-0.6,0.0)}
const a:c.Finish=c.Finish{rgba:vec4(0.08,0.5,0.96,1.0),rough:0.5}
const b:c.Finish=c.Finish{rgba:vec4(1.0,0.53,0.09,1.0),rough:0.12,metal:0.56,glow:vec3(0.12,0.03,0.0)}
const d:c.Finish=c.Finish{rgba:vec4(0.2,0.67,0.54,1.0),rough:0.42,metal:0.1}
state clock:f32=0.0
state pose:c.Jet=startPose
state finish:c.Finish=a
uniform coat:vec2=vec2(0.0)
uniform emissive:vec3=vec3(0.0)
on tick(dt){
  clock+=dt
  let t=if seconds<0.0 {1.0-cos(clock)} else {clamp(seconds,0.0,2.0)}
  if t<1.0{
    pose=c.track(startPose,joinPose,t,1.0)
    finish=c.finish(a,b,t)
  }else{
    pose=c.track(joinPose,endPose,t-1.0,1.0)
    finish=c.finish(b,d,t-1.0)
  }
}
material Skin {
  surface(f){return Surface{albedo:f.tint.xyz,normal:f.normal,rough:coat.x,metal:coat.y,glow:emissive}}
}
on view(_a){
  coat=vec2(finish.rough,finish.metal)
  emissive=finish.glow
  camera{eye:vec3(0.0,1.0,6.0),look:vec3(0.0)}
  draw stock.Pipe with Skin at transform(pose.pos,NO_ROTATION,vec3(0.35)) tint finish.rgba
}
