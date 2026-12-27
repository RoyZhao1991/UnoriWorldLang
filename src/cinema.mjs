// Optional companion passes. Link with exactly the same vertex deformation,
// material function, texture page and footprint as the main colour pass.
export function cinemaStages({mats,vertex,moved,footprint,surface,oit,mirrored}){
  let code=`
@group(2) @binding(5) var<uniform> priorFrame: array<vec4f, 4>;
@group(2) @binding(6) var<storage, read> priorObjects: array<Inst>;
struct MotionData {
  @location(0) previous:vec4f,
  @location(1) normal:vec4f,
  @location(2) tint:vec4f,
}
struct TranslucentData { @location(0) sums:vec4f, @location(1) tau:f32 }
`;
  for(const [id,m] of mats.entries()){
    if(!m.entry.fs||m.display||m.medium)continue;
    const setup=`${footprint}
  let ray=F[4].xyz-o.world; let d=length(ray); let v=ray/max(d,1e-8); let s=${surface(m)};`;
    if(m.blend){
      if(oit)code+=`
@fragment fn translucent_${id}(o:VOut)->TranslucentData {
  ${setup}
  let base=shade(o,s,v,d,normal_variance(o.normal));
  let lit=${mirrored?'coat(o,s,v,base)':'base'};
  let alpha=saturate(s.opacity_);
  // Weighted blended transparency. RGB and optical thickness both
  // use additive blending. An empty layer has exp(-0) visibility.
  let weight=alpha*(0.05+alpha*alpha)/(1.0+0.03*d*d);
  return TranslucentData(vec4f(min(lit.rgb,vec3f(512.0))*weight,weight),-log(max(1e-6,1.0-alpha)));
}`;
      continue;
    }
    code+=`
@vertex fn motion_vs_${id}(v:VIn)->VOut {
  var o=vertex_base(v);
  ${moved(m)} ${m.varying?`o.attr=${m.varying}(${vertex});`:''}
  o.pos=project(o.world);
  let index=visible[v.ii]; let a=insts[index]; let b=priorObjects[index];
  // Express this exact deformed vertex in the local coordinates of
  // its current instance. Carry those coordinates to the previous pose.
  let p=rot(vec4f(-a.rot.xyz,a.rot.w),o.world-a.p.xyz);
  let local=p/select(vec3f(1.0),a.s.xyz,abs(a.s.xyz)>vec3f(1e-7));
  let prior=vec4f(b.p.xyz+rot(b.rot,b.s.xyz*local),1.0);
  let valid=dot(b.rot,b.rot)>0.1;
  o.previous=vec4f(dot(priorFrame[0],prior),dot(priorFrame[1],prior),dot(priorFrame[3],prior),select(0.0,1.0,valid));
  return o;
}
@fragment fn motion_fs_${id}(o:VOut)->MotionData {
  ${setup}
  let prior=o.previous;
  let uv=prior.xy/max(1e-5,prior.z)*vec2f(0.5,-0.5)+0.5;
  let ok=prior.w>0.5 && prior.z>0.0;
  let motion=vec4f(clamp(uv-o.pos.xy/vec2f(F[5].w,F[6].w),vec2f(-2.0),vec2f(2.0)),clamp(prior.z,0.0,62000.0),select(0.0,1.0,ok));
  let n=select(safe_normalize3(s.normal_),vec3f(0.0),s.unlit_);
  let rough=select(s.rough_,1.0,s.scene_reflection_>0.0);
  return MotionData(motion,vec4f(n,rough),vec4f(saturate(s.albedo_),saturate(s.metal_)));
}`;
  }
  return code;
}
