program "02.02  Recycled slots" { tick_rate:60hz }
universe { adaptive:false }
cloud { count:4096, seed:5, emitter:"ring", life:0.25, delay:0.1, stagger:0.2, loop:true,
        velocity:[0,5,0], spread:1.0, color:[0.3,0.8,1.0,0.5], radius:1.75 }
sky(_d){return vec3(0.0)}
on view(_a){camera{eye:vec3(0.0,0.0,5.0),look:vec3(0.0),near:0.05,range:100.0,fov:90deg}}
