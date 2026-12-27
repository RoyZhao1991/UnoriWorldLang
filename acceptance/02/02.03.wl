// Triangles of area 2 and 1, with different depths.
program "02.03  Surface emission" { tick_rate:60hz }
universe { adaptive:false }
cloud { count:8192, seed:917, emitter:"surface",
        surface:[-2,-1,0, 0,-1,0, -2,1,0, 1,-1,1, 2,-1,1, 1,1,1],
        velocity:[0,0.12,0], life:2.0, radius:1.25, color:[0.2,0.65,0.9,0.36] }
sky(_d){return vec3(0.0)}
on view(_a){camera{eye:vec3(0.0,0.0,5.0),look:vec3(0.0),near:0.05,range:100.0,fov:90deg}}
