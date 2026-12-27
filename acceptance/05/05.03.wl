use g from "std/lineage" with {RECORDS:4,EDGES:1,BINDINGS:4}
use dots from "std/particles" with {CAPACITY:1}
use s from "std/stock"
program "One object in four views" {aspect:1.7777778}
material Blue display {surface(f){return Surface{albedo:#4b92df,normal:f.normal}}}
output ok:bool=false
const model:g.View=g.View{kind:g.MODEL,key:10}
const point:g.View=g.View{kind:g.PARTICLE,key:0,generation:1}
const label:g.View=g.View{kind:g.TEXT,key:7}
const bar:g.View=g.View{kind:g.CHART,key:30}
on start {
  g.origin(375,22,4.0)
  g.bind(375,model)
  g.bind(375,point)
  g.bind(375,label)
  g.bind(375,bar)
  let p=g.resolve(point)
  dots.spawn(vec3(0.0),vec3(0.0),g.get(p).value*4.0,p)
  ok=g.resolve(model)==375 && dots.get(0).tag==375 && g.resolve(label)==375 && g.resolve(bar)==375
}
on view(_a){
  camera{eye:vec3(0.0,0.0,6.0),look:vec3(0.0)}
  draw s.Block with Blue at Transform{pos:vec3(-1.6,0.0,0.0),scale:vec3(g.get(g.resolve(model)).value*0.18)}
  let p=dots.get(point.key)
  circle(hud_project(p.pos).xy,p.radius,vec4(1.0))
  text(vec2(770.0,314.0),28.0,vec4(1.0),LEFT,"Object {g.resolve(label)}")
  rect(vec2(770.0,350.0),vec2(g.get(g.resolve(bar)).value*75.0,16.0),vec4(0.25,0.7,0.9,1.0),4.0)
}
