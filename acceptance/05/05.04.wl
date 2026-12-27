use g from "std/lineage" with {RECORDS:12,EDGES:12,BINDINGS:1}
output ok:bool=false
output value:f32=0.0
on start {
  g.origin(50,7,12.0)
  g.split(50,1,51,5.0,52,7.0)
  g.derive(53,52,2,g.get(52).value*2.0)
  g.merge(54,51,53,3,g.get(51).value+g.get(53).value)
  g.select(54,true)
  g.inherit(55,54,4)
  g.select(54,false)
  value=g.get(55).value
  ok=value==19.0 && g.parent(54,0)==51 && g.parent(54,1)==53 && g.parent(53,0)==52 &&
     g.get(52).operation==1 && g.get(50).value==12.0 && g.descendants(50)==5 &&
     g.parent(55,0)==54 && g.interaction(55).selected && !g.interaction(54).selected
}
on view(_a){
  text(vec2(32.0,48.0),22.0,vec4(1.0),LEFT,"Derived value {value} from {g.size()} records")
}
