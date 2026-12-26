// Ready-to-mount stock. Dimensions are in local units. Parts also work
// from on view. For custom finishes use the meshes directly.
use form from "std/form"
use finish from "std/finish"

pub mesh Block { form.box(vec3(0.0),vec3(1.0),NO_ROTATION) }
pub mesh Pipe { form.rod(vec3(0.0,-1.0,0.0),vec3(0.0,1.0,0.0),1.0,1.0,14) }
pub material Brushed {
  surface(f) {
    return finish.brushed(vec2(f.world.x+f.world.z,f.world.y+f.world.z*0.28),f.dist,f.tint.xyz,f.normal)
  }
}
pub material Lamp {
  surface(f) { return Surface{albedo:vec3(0.0),normal:f.normal,unlit:true,glow:f.tint.xyz} }
}
pub part Plate(x:vec3,h:vec3,c:vec3) { place Block with Brushed at transform(x,NO_ROTATION,h) tint vec4(c,1.0) }
pub part Neon(x:vec3,h:vec3,c:vec3) { place Block with Lamp at transform(x,NO_ROTATION,h) tint vec4(c,1.0) }
pub part Post(x:vec3,h:f32,r:f32,c:vec3) { place Pipe with Brushed at transform(x,NO_ROTATION,vec3(r,h,r)) tint vec4(c,1.0) }
pub part Strut(a:vec3,b:vec3,r:f32,col:vec3) {
  place Pipe with Brushed at transform((a+b)*0.5,rotation_between(vec3(0.0,1.0,0.0),normalize(b-a)),vec3(r,distance(a,b)*0.5,r)) tint vec4(col,1.0)
}

// Front faces +Z. Scale by full width and height. UV origin at top left.
pub mesh Panel {
  let n=vec3(0.0,0.0,1.0)
  let a=vert_full(vec3(-0.5,-0.5,0.0),n,vec2(0.0,1.0))
  let b=vert_full(vec3( 0.5,-0.5,0.0),n,vec2(1.0))
  let c=vert_full(vec3( 0.5, 0.5,0.0),n,vec2(1.0,0.0))
  let d=vert_full(vec3(-0.5, 0.5,0.0),n,vec2(0.0))
  quad(a,b,c,d)
}
