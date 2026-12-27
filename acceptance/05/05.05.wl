use g from "std/lineage" with {RECORDS:12,EDGES:12,BINDINGS:1}
output ok:bool=false
output path:i32=0
output depth:i32=0
on start {
  g.origin(101,6,12.0)
  g.origin(102,7,16.0)
  g.derive(103,101,1,g.get(101).value*0.5)
  g.merge(104,103,102,2,g.get(103).value+g.get(102).value)
  g.derive(105,104,3,g.get(104).value*10.0)
  let affected=g.descendants(101)
  let n=g.trace(105)
  var id=101
  while id!=0 {
    path=10*path+g.get(id).operation
    depth+=1
    id=g.via(id)
  }
  ok=affected==3 && n==5 && depth==4 && path==123 && g.get(101).source==6 && g.get(105).value==220.0
}
on view(_a){
  for i in 0..g.count(){
    let r=g.get(g.result(i))
    text(vec2(48.0,66.0+52.0*f32(i)),23.0,vec4(1.0),LEFT,"{r.id}     source {r.source}     operation {r.operation}     value {r.value:.1}")
  }
}
