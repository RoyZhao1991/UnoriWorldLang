// Press Space to replace a representation, click to select or deselect.
use g from "std/lineage" with {RECORDS:4,EDGES:1,BINDINGS:1}
output ok:bool=false
output revision:i32=0
output selected:bool=false
fn current()->g.View {
  return g.View{kind:if revision%2==0 {g.NODE} else {g.CHART},key:2,generation:revision}
}
fn inspect(){
  let id=g.resolve(current())
  let item=g.interaction(id)
  selected=item.selected
  ok=id==301 && g.focused()==id && item.flags==5 && item.data.y==0.75
}
on start{
  g.origin(301,31,3.0)
  g.bind(301,current())
  g.update(301,g.Interaction{selected:true,flags:5,data:vec4(0.0,0.75,1.0,0.0)})
  g.focus(301)
  inspect()
}
on key "Space" down{
  let old=current()
  g.unbind(old)
  revision+=1
  g.bind(g.focused(),current())
  inspect()
  ok=ok && g.resolve(old)==0
}
on pointer down(_pos,_button){
  let id=g.resolve(current())
  g.select(id,!g.interaction(id).selected)
  inspect()
}
on view(_a){
  let item=g.interaction(g.focused())
  let colour=if item.selected {vec4(0.25,0.84,0.74,1.0)} else {vec4(0.38,0.42,0.46,1.0)}
  if current().kind==g.NODE {circle(vec2(640.0,360.0),130.0*item.data.y,colour)}
  else {rect(vec2(320.0,332.0),vec2(640.0*item.data.y,56.0),colour,6.0)}
  text(vec2(50.0,68.0),23.0,vec4(1.0),LEFT,"Focus {g.focused()}    generation {revision}    flags {item.flags}")
  text(vec2(50.0,640.0),20.0,vec4(0.8),LEFT,"Space to switch view     Click to toggle selection")
}
