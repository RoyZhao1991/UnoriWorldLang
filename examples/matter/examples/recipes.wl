program "Materia" {tick_rate:60hz}
use m from "std/matter"
use kit from "std/stock"
pub material Timber from "未上漆的风化松木" with {wet:0.3}
material Copper from "轻微氧化的拉丝铜" with {angle: -18, color:#f4aa80}
material Lens from "磨砂玻璃" with {thickness:0.015}
material Transition {
 surface(f){return m.blendLayers(m.shade(f,Timber_spec),m.shade(f,Copper_spec),smoothstep(-0.3,0.3,f.local.x))}
}
on view(_a){
 camera{eye:vec3(0.0,0.0,2.1),look:vec3(0.0)}
 draw kit.Panel with Transition at translate(vec3(0.0))
}
