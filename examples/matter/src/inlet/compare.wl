// The comparison is a material selection in a single view. Both sides
// share transforms, illumination, simulation, depth and post-processing.
uniform axisZ:vec3=vec3(0.0,0.0,1.0)
uniform plane:vec4=vec4(1.0,0.0,0.0,-1.0)
pub uniform absorbed:f32=0.0
pub uniform rain:f32=0.0
pub fn set(z:vec3,halfWidth:f32,cut:f32,moisture:f32,water:f32){
  axisZ=z
  plane=vec4(normalize(cross(vec3(0.0,1.0,0.0),z))/(2.0*halfWidth),cut)
  rain=water
  absorbed=moisture
}
pub uniform restrictPlate:bool=false
pub fn old(f:Fragment)->bool{
  return !restrictPlate && before(f)
}
pub fn before(f:Fragment)->bool{
  if plane.w<0.0{return false}
  if plane.w>1.0{return true}
  return 0.5-dot(f.view,plane.xyz)/max(0.001,dot(f.view,axisZ))<plane.w
}
