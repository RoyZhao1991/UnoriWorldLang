// Density and LOD are author choices for this test only.
program "02.08  Distance density" { tick_rate:60hz, frame_ms:16.67 }
universe { adaptive:true, budgetMB:512 }
cloud { count:1024, positions:"layers", radius:2.0, density:0.75,
        lodNear:4.0, lodFar:6.0, lodDensity:0.0, color:[0.1,0.6,1.0,1.0] }
storage layers:[vec4;1024]
compute strata(i) start -> layers {
  return vec4(0.15*(f32(i%32)-15.5),0.15*(f32(i/32)-15.5),if i%2==0{1.5}else{-1.5},1.0)
}
sky(_d){return vec3(0.0)}
on view(_a){camera{eye:vec3(0.0,0.0,5.0),look:vec3(0.0),near:0.05,range:100.0,fov:90deg}}
