// Convert bounded RGB values at a display or image boundary. Linear-light
// scene shading and HDR grading do not use these clamped conversions.
fn encode(value:f32)->f32{
  let x=saturate(value)
  if x<=0.0031308 {return 12.92*x}
  return 1.055*pow(x,1.0/2.4)-0.055
}
fn decode(value:f32)->f32{
  let x=saturate(value)
  if x<=0.04045 {return x/12.92}
  return pow((x+0.055)/1.055,2.4)
}
/// Linear RGB, including a #rrggbb literal, to display sRGB in [0,1].
pub fn srgb(rgb:vec3)->vec3{
  return vec3(encode(rgb.x),encode(rgb.y),encode(rgb.z))
}
/// Display sRGB to bounded linear RGB for lighting and mixing.
pub fn linear(rgb:vec3)->vec3{
  return vec3(decode(rgb.x),decode(rgb.y),decode(rgb.z))
}
/// Straight-alpha sRGB for text, diagrams, paint and other display inputs.
pub fn rgba(rgb:vec3,alpha:f32)->vec4{
  return vec4(srgb(rgb),saturate(alpha))
}
