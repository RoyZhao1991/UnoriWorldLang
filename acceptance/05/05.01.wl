use g from "std/lineage" with {RECORDS:4,EDGES:1,BINDINGS:1}
output ok:bool=false
output owner:i32=0
on start {
  let old=g.View{scene:5,kind:g.PARTICLE,key:0,generation:8}
  let current=g.View{scene:5,kind:g.PARTICLE,key:0,generation:9}
  g.origin(2000000001,103,9.5)
  g.origin(42,105,1.5)
  g.bind(2000000001,old)
  let before=g.resolve(old)
  g.unbind(old)
  g.bind(42,current)
  owner=g.resolve(current)
  ok=before==2000000001 && g.get(before).source==103 && owner==42 &&
     g.resolve(old)==0 && !g.origin(42,108,22.0) && g.size()==2
}
on view(_a){
  text(vec2(42.0,64.0),24.0,vec4(1.0),LEFT,"Slot 0   /   generation 9   /   object {owner}")
}
