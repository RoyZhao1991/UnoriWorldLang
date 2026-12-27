// Left/right navigate. R restarts with the original identity and chapter.
use g from "std/lineage" with {RECORDS:4,EDGES:1,BINDINGS:3}
program "Identity through chapters" {aspect:1.7777778}
output ok:bool=false
output chapter:i32=1
output active:i32=0
fn visit(n:i32) {
  chapter=clamp(n,1,3)
  let v=g.locate(g.focused(),chapter,0)
  active=g.resolve(v)
  ok=active==804 && v.scene==chapter && g.interaction(active).selected
}
on start {
  g.origin(804,22,84.5)
  g.bind(804,g.View{scene:1,kind:g.NODE,key:20})
  g.bind(804,g.View{scene:2,kind:g.CHART,key:0})
  g.bind(804,g.View{scene:3,kind:g.TEXT,key:3})
  g.focus(804)
  g.select(804,true)
  visit(1)
}
on key "ArrowRight" down {visit(chapter+1)}
on key "ArrowLeft" down {visit(chapter-1)}
on key "KeyR" down {restart()}
on view(_a){
  let v=g.locate(active,chapter,0)
  let amount=g.get(active).value
  let accent=if ok {vec4(0.26,0.85,0.78,1.0)} else {vec4(1.0,0.2,0.2,1.0)}
  text(vec2(60.0,84.0),23.0,vec4(1.0),LEFT,"Chapter {chapter}   /   object {active}   /   key {v.key}")
  if v.kind==g.NODE {circle(vec2(640.0,360.0),amount,accent)}
  if v.kind==g.CHART {rect(vec2(240.0,335.0),vec2(amount*8.0,50.0),accent,6.0)}
  if v.kind==g.TEXT {text(vec2(640.0,360.0),96.0,accent,CENTER,"{amount:.1}")}
  text(vec2(60.0,650.0),20.0,vec4(0.8),LEFT,"Left / Right to navigate      R to replay")
}
