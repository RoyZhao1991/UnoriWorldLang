// A rotating bench, a right-angle holder and a probe inside a rotated root.
use p from "std/planet" with {BLOCK:1.0}
use s from "std/stock"
program "Nested coordinate frames" {tick_rate:120hz}
const anchor:p.Address=p.Address{x:210000000,y:-612000000,z:74000000,local:vec3(0.4999,-0.34,0.25)}
const samplePoint:vec3=vec3(0.5,-0.25,0.75)
state frameNumber:i32=0
state tip:p.Frame=p.Frame{anchor:anchor}
state pose:Transform=Transform{}
state stand:Transform=Transform{}
output sampleInRoot:vec3=vec3(0.0)
output roundTrip:vec3=vec3(0.0)
output unitRatio:f32=0.0
output ok:bool=false
fn measure(){
  let root=p.Frame{anchor:anchor,orientation:yaw(90deg),unit:2.0}
  let a=TAU*f32(frameNumber)/720.0
  let bench=p.nested(root,vec3(-0.5,0.125,0.0),yaw(a),0.5)
  let holder=p.nested(bench,vec3(2.0,0.0,0.0),axis_angle(vec3(0.0,0.0,1.0),90deg),0.25)
  tip=p.nested(holder,vec3(0.0,-2.0,0.0),NO_ROTATION,0.5)
  pose=p.resolve(root,tip)
  stand=p.resolve(root,holder)
  let worldPoint=p.placeAt(tip,samplePoint)
  roundTrip=p.local(tip,worldPoint)
  sampleInRoot=p.local(root,worldPoint)
  unitRatio=pose.scale.x
  ok=distance(roundTrip,samplePoint)<0.00002 && unitRatio==0.0625 &&
     distance(sampleInRoot,transform_point(pose,samplePoint))<0.00001
}
on start{measure()}
on tick(_dt){frameNumber=(frameNumber+1)%720;measure()}
material Ink display {surface(f){return Surface{albedo:f.tint.xyz,normal:f.normal}}}
on view(_a){
  camera{eye:vec3(0.0,0.0,5.0),look:vec3(0.0),fov:60deg,near:0.01,range:100.0}
  draw s.Block with Ink at stand tint vec4(0.18,0.42,0.82,1.0)
  draw s.Block with Ink at pose tint vec4(0.18,0.8,0.56,1.0)
  draw s.Panel with Ink at Transform{pos:sampleInRoot,scale:vec3(0.035)} tint vec4(1.0)
  text(vec2(46.0,55.0),24.0,vec4(1.0),LEFT,"Probe / root scale {unitRatio:.4}")
}
