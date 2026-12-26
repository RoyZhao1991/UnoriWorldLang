// Reusable 480 x 270 paint, independent of projection and frame rate.
pub fn height(t:f32)->f32 {return 1.6+0.52*sin(t*0.6)}
pub fn face(t:f32) {
  rect(vec2(0.0),vec2(480.0,270.0),vec4(1.0,0.91,0.70,1.0),10.0)
  let ink=vec4(0.055,0.21,0.23,1.0)
  text(vec2(32.0,32.0),25.0,ink,LEFT,"TIDAL HEIGHT    /    m")
  let level=height(t)
  text(vec2(27.0,73.0),77.0,ink,LEFT,"{level:.2}")
  for i in 0..35 {
    let f=f32(i)
    let h=30.0+24.0*cos(f*0.24+t)
    rect(vec2(34.0+12.0*f,235.0-h),vec2(7.0,h),if i==17 {vec4(0.99,0.29,0.15,1.0)} else {ink},3.0)
  }
  circle(vec2(392.0,105.0),34.0,vec4(0.99,0.29,0.15,1.0))
}
