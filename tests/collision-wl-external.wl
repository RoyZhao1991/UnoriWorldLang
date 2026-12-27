// A user-owned integrator. Each of 32768 isolated chambers has two bodies.
// The two poses are close inside a chamber and far from every other chamber.
use contact from "std/contacts"
program "Paired elastic impact" {tick_rate:60hz}
cloud {count:65536,positions:"pos",radius:1.0,life:0}
storage pos:[vec4;65536]
storage speed:[vec4;65536]
compute startPos(i) start -> pos {
  let room=i/2
  let offset=if i%2==0 {-0.03125} else {0.03125}
  return vec4(f32(room%256)-127.5+offset,f32(room/256)-63.5,0.0,1.0)
}
compute startSpeed(i) start -> speed {
  let dx=if i%2==0 {1.0} else {-1.0}
  return vec4(dx,0.0,0.0,0.0)
}
compute bounce(i,t,dt) tick -> speed {
  let j=if i%2==0 {i+1} else {i-1}
  let dv=contact.velocityDelta(i,j,pos[i].xyz-pos[j].xyz,speed[i].xyz-speed[j].xyz,0.125,0.0,1.0,dt)
  return vec4(speed[i].xyz+dv,0.0)
}
compute move(i,t,dt) tick -> pos {
  let roomCenter=f32(i/2%256)-127.5
  let next=pos[i].x+speed[i].x*dt
  return vec4(clamp(next,roomCenter-0.3,roomCenter+0.3),pos[i].yz,1.0)
}
on view(_a){camera{eye:vec3(0.0,0.0,170.0),look:vec3(0.0),fov:75deg}}
