// x and y are local surface coordinates. t is wave time in seconds.
pub fn normal(x:f32,y:f32,t:f32,gain:f32)->vec3 {
  let a=16.0*x+2.0*y+1.25*sin(6.2*y+2.1*x+0.41*t)+0.72*sin(5.7*y-3.4*x-0.64*t)+0.81*t
  let b=23.0*y-2.8*x+1.20*cos(7.8*x-1.5*y-0.25*t)+0.59*sin(7.9*x+3.25*y+0.37*t)-0.79*t
  return normalize(vec3(gain*vec2(0.0074*sin(a),0.0082*sin(b)),1.0))
}
