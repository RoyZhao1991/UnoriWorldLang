// Sampled at the previous presented frame. A value of -1 means unavailable.
observe perf
output times:vec4=vec4(0.0)
output computeTimes:vec2=vec2(-1.0)
output memory:vec4=vec4(0.0)
output stages:vec4=vec4(0.0)
storage points:[vec4;8192]
compute orbit(i,t) tick -> points {
  let u=f32(i)*0.03+f32(t)*0.005
  return vec4(cos(u),sin(u),f32(i%31)*0.01,1.0)
}
cloud {count:8192,positions:"points",radius:1.0,life:0}
on tick(dt){
  computeTimes=vec2(perf.tick_gpu_ms,perf.frame_gpu_ms)
  times=vec4(perf.frame_ms,perf.cpu_ms,perf.render_gpu_ms,perf.wait_ms)
  memory=vec4(perf.wasm_mib,perf.heap_mib,perf.gpu_known_mib,perf.storage_mib)
  stages=vec4(perf.compute_cpu_ms,perf.cloud_cpu_ms,perf.post_cpu_ms,perf.cloud_mib)
}
on view(_a){camera{eye:vec3(0.0,0.0,4.0),look:vec3(0.0)}}
