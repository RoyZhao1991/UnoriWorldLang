// Static diffuse field. Only world code can populate it. Box sizes are
// half-extents in world units. A record consumes no simulation state.
const FIELD_BOXES:i32=1
struct Box { center:vec3, half:vec3, flux:vec3, blocked:f32 }
@rt state field_n:i32=0
@rt @baked state field_boxes:[Box; FIELD_BOXES]=[0;1]

@eff(place) fn record(center:vec3,h:vec3,color:vec3,blocked:f32) {
  require(field_n<FIELD_BOXES,"too many light volumes")
  field_boxes[field_n]=Box{center:center,half:h,flux:color,blocked:blocked}
  field_n+=1
}
pub fn volume(lo:vec3,hi:vec3,cell:f32) {
  require(field_n==0,"use one light volume per world")
  let d=hi-lo
  require(cell>0.0 && d.x>0.0 && d.y>0.0 && d.z>0.0,"invalid light volume bounds or cell size")
  record(lo,hi,vec3(cell),0.0)
}
pub fn source(center:vec3,h:vec3,color:vec3) {
  require(field_n>0,"declare the light volume first")
  require(h.x>=0.0 && h.y>=0.0 && h.z>=0.0 && color.x>=0.0 && color.y>=0.0 && color.z>=0.0,"invalid radiant box")
  record(center,h,color,0.0)
}
pub fn wall(center:vec3,h:vec3) {
  require(field_n>0,"declare the light volume first")
  require(h.x>0.0 && h.y>0.0 && h.z>0.0,"invalid light blocker")
  record(center,h,vec3(0.0),1.0)
}

// Diffuse disk proxy. Place on the exposed side of the receiving surface.
pub fn reflector(center:vec3,normal:vec3,radius:f32,albedo:vec3) {
  require(field_n>0,"declare the light volume first")
  require(radius>0.0 && length(normal)>0.00001,"invalid reflector radius or normal")
  require(albedo.x>=0.0 && albedo.y>=0.0 && albedo.z>=0.0 && albedo.x<=1.0 && albedo.y<=1.0 && albedo.z<=1.0,"reflectance must be in [0,1]")
  record(center,normalize(normal),albedo,-radius)
}
