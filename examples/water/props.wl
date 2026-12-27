use shapes from "../shared/shapes.wl"
use boat from "skiff.wl"
use n from "std/noise"
use g from "std/form"
use items from "debris.wl"
use kit from "std/stock"

mesh Sphere{shapes.ball(vec3(0.0),1.0,40,0.0,1.93)}
mesh Stone{shapes.ball(vec3(0.0),1.0,24,0.135,2.47)}
material Marker{
  surface(f){
    let band=abs(f.local.y)
    let tape=1.0-smoothstep(0.12,0.14,abs(band-0.41))
    let c=mix(#fc4d14,#fff5d7,tape)
    let shine=1.0-smoothstep(0.01,0.21,f.world.y)
    return Surface{normal:f.normal,albedo:c,rough:0.29,clearcoat:0.09+shine*0.47,glow:c*(0.035+0.085*tape)}
  }
}
material Shale{
  surface(f){
    let s=n.fbm3(f.local*7.7,4)
    return Surface{normal:f.normal,albedo:mix(#242d32,#938b7d,s),rough:0.54,height:s*0.002}
  }
}
material Timber{
  surface(f){
    let uv=vec2(f.local.y+f.local.z,f.local.x)*0.26
    let k=1.0-smoothstep(0.015,0.153,f.world.y)
    return boat.timber(f,uv,#d49248,k,k*0.7)
  }
}
material Strap{surface(f){return Surface{normal:f.normal,albedo:#364450,rough:0.36,metal:0.71}}}
pub part Crate(){
  place kit.Block with Timber at transform(vec3(0.0),NO_ROTATION,items.BOX*0.5)
  for i in 0..2{
    let x=(f32(i)-0.5)*0.32
    place kit.Block with Strap at transform(vec3(x,0.0,0.0),NO_ROTATION,vec3(0.017,0.142,0.207))
  }
}
pub part Floater(k:i32,r:f32){
  if k==1{place Sphere with Marker at transform(vec3(0.0),NO_ROTATION,vec3(r))}
  if k==2{mount Crate()}
  if k==3{place Stone with Shale at transform(vec3(0.0),NO_ROTATION,vec3(r))}
}
