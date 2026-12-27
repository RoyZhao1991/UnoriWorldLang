// All six moving meshes are behind the eye. Only the mirror is visible
// in the primary camera. Reflect the actual shaded, indexed surfaces.
use stock from "std/stock"
use sphere from "std/sphere"
program "07.03 · Moving surfaces in a mirror" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayTriangles:2642,curve:"linear"}

input phase:f32=0.0
input animate:bool=true
state elapsed:f32=0.0
on tick(dt){if animate{elapsed+=dt}}
mesh Orb{sphere.unit(20,12)}
material Mirror {
  surface(f){return Surface{normal:f.normal,metal:1.0,rough:0.05,albedo:vec3(1.0)}}
}
material Glaze {
  surface(f){
    let color=f.tint.xyz
    let line=smoothstep(0.85,1.0,cos(17.0*f.local.y+3.0*f.local.x))
    return Surface{normal:f.normal,albedo:color,rough:0.31,metal:0.18,
      glow:color*(0.11+0.13*line),clearcoat:0.26,coat_rough:0.24}
  }
}
sky(_d){return vec3(0.0)}
world{
  place stock.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(3.6,2.0,1.0))
}
const colors:[vec3;6]=[#f26328,#30cdf6,#edc45a,#3ee7b7,#ed5486,#7389ff]
fn position(i:i32,t:f32)->vec3{
  let id=f32(i)
  let a=(0.82+0.065*id)*t+id*1.31
  let x=3.36*f32(i%3-1)+0.42*cos(a)
  let y=1.27*f32(1-2*(i/3))+0.24*sin(a*1.27)
  let z=4.45+0.41*sin(a)
  return vec3(x,y,z)
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.927295218}
  grade{bloom:0.0,vignette:0.0}
  sun{dir:vec3(-0.38,0.6,-0.9),color:vec3(1.55),ambient:0.0}
  light{at:vec3(-2.2,0.3,2.65),color:vec3(2.6,1.8,1.2),size:0.16,radius:2.5}
  light{at:vec3(2.1,-0.2,2.65),color:vec3(1.2,2.0,3.0),size:0.2,radius:2.5}
  let t=if animate{elapsed+phase}else{phase}
  for i in 0..6{
    let r=0.91+f32(i%3)*0.043
    let pose=transform(position(i,t),NO_ROTATION,vec3(r))
    draw Orb with Glaze at pose tint vec4(colors[i],1.0)
  }
}
