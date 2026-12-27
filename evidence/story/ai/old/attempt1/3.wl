program "实验" {}
input hold:bool=false
output elapsed:f32=0.0
output pulse:f32=0.0
on tick(dt){
  pulse+=dt
  if hold == false { elapsed+=dt }
}
on view(_a){text(vec2(60.0,180.0),32.0,vec4(1.0),LEFT,"{elapsed:.1}")}
