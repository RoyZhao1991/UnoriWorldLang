// At this count every slot can inspect every other slot, even in one cell.
program "02.05  Local contacts" { tick_rate:60hz }
universe { adaptive:false }
cloud { count:512, seed:319, emitter:"box", extent:[1,1,1], collision:0.125, contactLimit:512,
        stiffness:32.0, restitution:0.5, radius:2.0, color:[0.6,0.8,1,1] }
observe perf
output overflow:f32=-1.0
on tick(dt){overflow=perf.contact_overflow}
sky(_d){return vec3(0.0)}
on view(_a){camera{eye:vec3(0.0,0.0,5.0),look:vec3(0.0),near:0.05,range:100.0,fov:90deg}}
