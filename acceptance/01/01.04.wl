// One host word drives 65536 independent updates. Read just the requested pair.
program "Conditional exchange" {tick_rate:60hz}
input address:i32=7
input active:bool=true
state slot:i32=0
state source:[i32;65536]=[0;65536]
output pair:vec2=vec2(0.0)
storage field:[i32;65536] from source
storage result:[vec2;65536]
on tick(dt){
  slot=max(0,min(65535,address))
  source[slot]+=1
}
compute evaluate(i,t) tick -> result {
  return vec2(f32(field[i]),f32(i+t))
}
readback tick -> pair = result[slot] when active
on view(_a){camera{eye:vec3(0.0,0.0,5.0),look:vec3(0.0)}}
