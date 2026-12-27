use g from "std/lineage" with {RECORDS:16,EDGES:16,BINDINGS:8}
output ok:bool=false
output sources:i32=0
output sum:f32=0.0
on start {
  for i in 0..6 {
    g.origin(100+i,20+i,f32(i+1))
    g.bind(100+i,g.View{scene:1+i%2,kind:g.TABLE,key:i})
  }
  // The first origin reaches the aggregate by two different branches.
  g.split(100,8,200,0.25,201,0.75)
  g.begin(9)
  g.include(200)
  g.include(201)
  for i in 1..6 {g.include(100+i)}
  g.produce(300,21.0)
  g.commit()
  sources=g.origins(300)
  var found=0
  for i in 0..sources {
    let id=g.result(i)
    let v=g.locate(id,-1,0)
    if g.resolve(v)==id && v.key==id-100 && v.scene==1+v.key%2 {found+=1}
    sum+=g.get(id).value
  }
  ok=sources==6 && found==6 && sum==g.get(300).value
}
on view(_a){
  text(vec2(48.0,64.0),25.0,vec4(1.0),LEFT,"{sources} unique origins    total {sum:.1}")
  for i in 0..g.count(){
    let id=g.result(i)
    let v=g.locate(id,-1,0)
    text(vec2(48.0,124.0+48.0*f32(i)),22.0,vec4(0.36,0.83,0.78,1.0),LEFT,"{id}     scene {v.scene}     row {v.key}     source {g.get(id).source}")
  }
}
