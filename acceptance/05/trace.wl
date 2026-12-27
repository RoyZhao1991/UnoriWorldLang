// Space computes and records a new aggregate. Arrows follow its sources.
use g from "std/lineage" with {RECORDS:8,EDGES:8,BINDINGS:2}
program "Trace a derived value" {aspect:1.7777778}
output ok:bool=false
output target:i32=0
output source:i32=0
output total:f32=0.0
output path:i32=0
output scene:i32=0
output row:i32=0
state choice:i32=0
fn inspect(){
  let n=g.origins(target)
  choice=choice%n
  source=g.result(choice)
  let location=g.locate(source,-1,0)
  scene=location.scene
  row=location.key
  g.focus(g.resolve(location))
  var id=source
  path=0
  while id!=0 {
    path=10*path+g.get(id).operation
    id=g.via(id)
  }
  total=g.get(target).value
  ok=g.focused()==source && g.get(source).source!=0 && g.has(target)
}
on start {
  g.origin(10,601,4.0)
  g.origin(20,602,9.0)
  g.bind(10,g.View{scene:1,kind:g.TABLE,key:11})
  g.bind(20,g.View{scene:2,kind:g.TABLE,key:30})
  target=10
  inspect()
}
on key "Space" down{
  if target==10 {
    g.derive(30,10,1,2.0*g.get(10).value)
    g.derive(40,20,2,3.0*g.get(20).value)
    g.merge(50,30,40,3,g.get(30).value+g.get(40).value)
    target=50
    inspect()
  }
}
on key "ArrowRight" down {choice+=1;inspect()}
on key "ArrowLeft" down {choice+=g.count()-1;inspect()}
on key "KeyR" down {restart()}
on view(_a){
  text(vec2(64.0,72.0),26.0,vec4(1.0),LEFT,"Result {target}     value {total:.0}     operation path {path}")
  for i in 0..g.count(){
    let id=g.result(i)
    let y=185.0+f32(i)*120.0
    let c=if g.focused()==id {vec4(0.2,0.85,0.75,1.0)} else {vec4(0.25,0.32,0.41,1.0)}
    text(vec2(64.0,y),24.0,c,LEFT,"Source {g.get(id).source}")
    rect(vec2(290.0,y),vec2(80.0*g.get(id).value,42.0),c,4.0)
  }
  text(vec2(64.0,510.0),24.0,vec4(1.0),LEFT,"Focus {source}     scene {scene}     table row {row}")
  text(vec2(64.0,638.0),20.0,vec4(0.8),LEFT,"Space to merge     Left / Right to trace     R to replay")
}
