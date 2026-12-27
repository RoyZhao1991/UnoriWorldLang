// S records one checkpoint. R replays it. Space pauses the fixed-step clock.
program "Playback" {tick_rate:60hz}
universe {pauseKey:"Space",adaptive:false}
state store:bool=false
state rewind:bool=false
state ready:bool=false
checkpoint when store restore when rewind
on key "KeyS" down {store=true;ready=true}
on key "KeyR" down {if ready {rewind=true}}
output steps:i32=0
on tick(_dt){steps+=1}
storage glow:[vec4;131072]
compute colors(i,t) tick -> glow {
  return vec4(f32((i+t)%129)/128.0,0.4,0.75,0.16)
}
cloud {count:131072,seed:107,emitter:"sphere",colors:"glow",extent:[2.0,1.8,0.4],
       radius:1.5,life:3.0,stagger:1.0,attract:0.2,flow:[0.05,0.04,0.0],trail:0.6,segments:3}
sky(_d){return vec3(0.0)}
on view(_a){camera{eye:vec3(0.0,0.0,5.0),look:vec3(0.0)}}
