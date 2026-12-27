// Full simulation and full density. No adaptive reduction.
program "02.01  One million particles" { tick_rate:60hz }
universe { adaptive:false }
cloud { count:1048576, seed:416, emitter:"sphere", extent:[2.8,2.15,1.2], life:4.0, stagger:1.0,
        vortex:0.26, attract:0.42, drag:0.6, radius:0.8, color:[0.10,0.48,1.0,0.065], density:1.0 }
sky(_d){return vec3(0.0)}
on view(_a){camera{eye:vec3(0.0,0.0,5.0),look:vec3(0.0),near:0.05,range:100.0,fov:90deg}}
