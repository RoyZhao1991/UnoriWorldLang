use s from "std/stock"
use layers from "std/layers"
program "07.01 · 金属基底与双层介质" {tick_rate:60hz}
input patina:f32=0.0
input coat:f32=0.7
input liquid:f32=0.4
uniform blendShift:f32=0.0
uniform varnish:f32=1.0
uniform film:f32=0.0
material Patched {
  surface(f){
    let brass=Surface{normal:f.normal,albedo:#edbb59,rough:0.18,metal:0.95}
    let oxide=Surface{normal:f.normal,albedo:#1e8277,rough:0.48,metal:0.32}
    let mixWeight=smoothstep(-0.32,0.32,f.local.x+0.18*f.local.y+blendShift)
    let base=layers.blend(brass,oxide,mixWeight)
    return layers.coat(base,
      layers.Film{coverage:varnish,rough:0.11,transmission:vec3(0.67,0.82,0.99),thickness:0.7},
      layers.Film{coverage:film,rough:0.17,transmission:vec3(0.93,0.54,0.26),thickness:0.85})
  }
}
world{place s.Panel with Patched at transform(vec3(0.0),NO_ROTATION,vec3(2.6,1.5,1.0))}
sky(d){return vec3(0.15+0.15*d.y)}
on view(_a){
  blendShift=patina
  varnish=coat
  film=liquid
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}
  sun{dir:vec3(0.25,0.15,1.0),color:vec3(1.7),ambient:0.7}
  grade{bloom:0.0,vignette:0.0}
}
