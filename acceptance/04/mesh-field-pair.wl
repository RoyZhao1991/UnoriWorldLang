// Two closed imported assets sharing one physical sampling lattice.
use grid from "std/meshfield" with {NX:64,NY:32,NZ:8,PITCH:0.0390625,PAD_ROWS:216}
use iso from "std/isosurface"
mesh Disk from "../../examples/imported/mesh0.obj"
mesh Plate from "../../examples/imported/mesh1.obj"
const src:[vec4;372]=mesh_triangles(Disk)
const dst:[vec4;444]=mesh_triangles(Plate)
pub const SIDE:i32=4
pub const TILES:i32=grid.NX*grid.NY*grid.NZ/(SIDE*SIDE*SIDE)
pub const PITCH:f32=grid.PITCH
// Make a wide oval blank and align the two-hole plate's front with +Z.
// Both transforms have positive determinant. Units are model-local.
fn source(p:vec3)->vec3{return p*vec3(4.25,2.0,2.0)}
fn target(p:vec3)->vec3{return vec3(p.x,-p.z*1.125,p.y*0.6875)}
pub fn bake()->bool{
  grid.begin()
  for i in 0..len(src)/3{
    let k=3*i
    grid.face(source(src[k].xyz),source(src[k+1].xyz),source(src[k+2].xyz))
  }
  if !grid.finish(false){return false}
  grid.begin()
  for i in 0..len(dst)/3{
    let k=3*i
    grid.face(target(dst[k].xyz),target(dst[k+1].xyz),target(dst[k+2].xyz))
  }
  return grid.finish(true)
}
pub fn origin(i:i32)->vec3{
  let w=grid.NX/SIDE
  let h=grid.NY/SIDE
  return grid.LOW+vec3(f32(i%w),f32((i/w)%h),f32(i/(w*h)))*(PITCH*f32(SIDE))
}
pub fn distances(p:vec3)->vec2{return grid.node(p)}
fn blend(d:vec2,t:f32)->f32{return mix(d.x,d.y,t)}
pub fn section(tile:i32,slot:i32,t:f32)->iso.Patch{
  let q=iso.lattice(slot,SIDE,origin(tile),PITCH)
  return iso.cut(q,vec4(blend(grid.node(q.a),t),blend(grid.node(q.b),t),
                        blend(grid.node(q.c),t),blend(grid.node(q.d),t)))
}
pub fn offset(v:Vertex,t:f32)->vec3{
  let q=iso.lattice(i32(v.uv.x),SIDE,v.world-v.local,PITCH)
  let patch=iso.cut(q,vec4(blend(grid.read(q.a),t),blend(grid.read(q.b),t),
                          blend(grid.read(q.c),t),blend(grid.read(q.d),t)))
  return iso.corner(patch,i32(v.uv.y))-v.world
}
