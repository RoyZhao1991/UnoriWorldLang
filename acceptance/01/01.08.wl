// Press S after any tick to capture the simulation, R to return to it.
state saveNow:bool=false
state loadNow:bool=false
state saved:bool=false
checkpoint when saveNow restore when loadNow
on key "KeyS" down {saveNow=true;saved=true}
on key "KeyR" down {if saved {loadNow=true}}
// A dense contact cloud replays on the same fixed clock as the integer field.
cloud {count:512,seed:715,emitter:"box",extent:[0.03,0.03,0.03],collision:0.125,contactLimit:512,
       stiffness:0.08,restitution:0.5,radius:1.4,life:0}
output steps:i32=0
output first:i32=0
storage tickNumber:[i32;1] from steps
storage cells:[i32;65536]
compute seed(i) start -> cells {return i}
compute evolve(i,t) tick -> cells {
  return (cells[(i+65535)%65536]+tickNumber[0]+t)%1000003
}
readback tick -> first = cells[0]
on tick(_dt){steps+=1}
on view(_a){camera{eye:vec3(0.0,0.0,4.0),look:vec3(0.0)}}
