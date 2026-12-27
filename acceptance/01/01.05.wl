// 131,072 triangles. Each slot carries an independent local scale,
// unit quaternion and moving origin. Spin and scale have their usual meanings.
program "01.05  Instance transforms" { tick_rate:60hz }
universe { adaptive:false }
cloud { count:131072, baseId:500001, mesh:[-0.55,-0.35,0, 0.55,-0.35,0, 0,0.70,0.22],
        positions:"origins", rotations:"attitudes", scales:"sizes", colors:"pigments", scale:0.018 }
storage origins:[vec4;131072]
storage attitudes:[vec4;131072]
storage sizes:[vec4;131072]
storage pigments:[vec4;131072]
fn origin(i:i32,t:f32)->vec4{
  let x=(f32(i%512)-255.5)*0.021
  let y=(f32(i/512)-127.5)*0.021
  return vec4(x,y,0.36*sin(x*2.0+t)*cos(y*3.0-t),1.0)
}
fn rotation(p:vec4,t:f32)->vec4{
  let axis=normalize(vec3(sin(p.y),cos(p.x),1.0))
  let halfAngle=t+0.6*p.x-p.y
  return vec4(axis*sin(halfAngle),cos(halfAngle))
}
fn dimensions(p:vec4)->vec4{
  return vec4(0.7+0.4*p.z,1.2-0.5*p.z,0.6+0.1*sin(p.x),0.0)
}
compute initPos(i) start -> origins {return origin(i,0.0)}
compute initRot(i) start -> attitudes {return rotation(origins[i],0.0)}
compute initSize(i) start -> sizes {return dimensions(origins[i])}
compute pigment(i) start -> pigments {return vec4(1.0+0.12*origins[i].x,1.3,1.9,1.0)}
compute displace(i,k,dt) tick -> origins {return origin(i,f32(k)*dt)}
compute orient(i,k,dt) tick -> attitudes {return rotation(origins[i],f32(k)*dt)}
compute stretch(i) tick -> sizes {return dimensions(origins[i])}
sky(_d){return vec3(0.0)}
on view(_a){camera{eye:vec3(0.0,0.0,6.5),look:vec3(0.0),near:0.05,range:100.0,fov:70deg}}
