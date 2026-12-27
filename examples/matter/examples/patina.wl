use m from "std/matter"
material Brass from "黄铜"
material Cu from "铜"
material St from "碳钢"
state dry:vec4=vec4(0.0)
state wet:vec4=vec4(0.0)
state bare:vec4=vec4(0.0)
state oldCoat:vec4=vec4(0.0)
fn inspect(s:Surface)->vec4{return vec4(s.metal,s.rough,s.spectrum,s.film_weight)}
on start{
 let f=Fragment{world:vec3(0.0),local:vec3(0.1,0.4,0.3),normal:vec3(0.0,1.0,0.0),view:vec3(0.0,1.0,0.0),tint:vec4(1.0),uv:vec2(0.0),time:0.0,dist:1.0}
 var p=Cu_spec
 bare=inspect(m.shade(f,p))
 p.damage=vec4(0.0,1.0,0.0,0.0)
 dry=inspect(m.shade(f,p))
 p.liquid=vec4(0.0,1.0,0.0,p.liquid.w)
 wet=inspect(m.shade(f,p))
 var q=St_spec
 q.finish=vec4(0.92,0.09,q.finish.zw)
 q.damage=p.damage
 let s=m.shade(f,q)
 oldCoat=vec4(s.metal,s.clearcoat,s.anisotropy,s.rough)
}
on view(_a){camera{eye:vec3(0.0,0.0,1.0),look:vec3(0.0)}}
