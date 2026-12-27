// A vector field sampled in the same world as the procedural forces.
program "02.04  Mixed fields" { tick_rate:60hz }
universe { adaptive:false }
cloud { count:1024, seed:27, emitter:"box", gravity:[0,-0.35,0], flow:[0.1,0,0],
        field:"wind", dims:[2,2,2], fieldOrigin:[-1,-1,-1], fieldExtent:[2,2,2], fieldGain:0.8,
        vortex:0.63, attract:0.3, target:[0,0,0], noise:0.15, frequency:1.7, drag:0.06, radius:2.0 }
storage wind:[vec4;8]
compute samples(i) start -> wind {
  return vec4(f32(i%2)-0.5,0.6+0.1*f32(i/2%2),f32(i/4)-0.5,0.0)
}
sky(_d){return vec3(0.0)}
on view(_a){camera{eye:vec3(0.0,0.0,5.0),look:vec3(0.0),near:0.05,range:100.0,fov:90deg}}
