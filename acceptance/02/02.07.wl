program "02.07  Curved ribbons" { tick_rate:60hz }
universe { adaptive:false }
cloud { count:32, positions:"heads", segments:4, trail:0.3, radius:2.4, color:[0.2,0.55,1,0.8] }
storage heads:[vec4;32]
fn curl(i:i32,t:f32)->vec4{
  let phase=t+f32(i)*0.19634954
  return vec4(2.0*cos(phase),1.7*sin(phase),sin(t+phase),1.0)
}
compute begin(i) start -> heads {return curl(i,0.0)}
compute stream(i,k,dt) tick -> heads {return curl(i,4.0*f32(k)*dt)}
sky(_d){return vec3(0.0)}
on view(_a){camera{eye:vec3(0.0,0.0,5.0),look:vec3(0.0),near:0.05,range:100.0,fov:90deg}}
