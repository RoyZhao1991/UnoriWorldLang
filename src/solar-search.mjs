// A point emitter, a differentiable pair of closed interfaces and enough
// attempts for both local and wide seeds. The caller owns the search per
// receiver. An absent usable central connection retains the ring search.
export function guidedSearch(count){
  return `
struct SolarSearch {
  axis:vec3f, weak:vec3f, direct:vec3f,
  first:vec3f, second:vec3f, a:f32, b:f32
}
// One pivoted elimination on the two directional columns. Project the
// smaller column off the larger to estimate the least responsive axis.
// The perpendicular axis of the *change* in direction tracks broad lenses
// even when the mapping reverses a direction without changing its length.
fn solarAxis(u:vec3f,v:vec3f,x:vec3f,y:vec3f,weak:bool)->vec3f{
  let a=dot(x,x);
  let b=dot(x,y);
  let c=dot(y,y);
  let base=select(v,u,a>=c);
  let alt=select(u,v,a>=c);
  let k=b/max(1e-12,max(a,c));
  return unit(select(base+alt*k,alt-base*k,weak));
}
fn solarGuess(sun:vec3f,trial:u32,h:SolarSearch)->vec3f{
  if(trial==0u){return sun;}
  if(all(h.direct==vec3f(0.))){return solarSeed(sun,trial);}
  if(trial==1u){return h.direct;}
  let side=select(-1.,1.,trial%2u==0u);
  if(trial<=3u){return unit(sun+side*.0078125*h.weak);}
  if(trial==4u){
    if(h.b!=0.){
      // The middle of a regular three-root fold has opposite orientation.
      // These are starting guesses only. Never infer power or visibility.
      if(h.a*h.b>0.){return unit(h.first+h.second);}
      let neg=select(h.second,h.first,h.a<0.);
      let pos=select(h.second,h.first,h.a>0.);
      return unit(2.*neg-pos);
    }
    return unit(h.direct+.015625*h.weak);
  }
  if(trial<=6u){return unit(sun+side*.125*h.axis);}
  if(trial<=8u){return unit(h.direct+side*.03125*h.weak);}
  ${count>9?'if(trial<=10u){return unit(sun+side*.125*cross(sun,h.axis));}':''}
  ${count>11?'if(trial<=12u){return unit(sun+side*.33333333*h.axis);}':''}
  ${count>13?'if(trial<=14u){return unit(h.direct+side*.00390625*h.weak);}':''}
  return unit(h.direct-.015625*h.weak);
}
// Optical momentum changes only along each oriented normal. The unknown
// final impulse cancels on projection into the exit tangent plane. Recover
// its normal component using (out - sun) perpendicular to (out + sun).
// Subtracting nearby normals first preserves small tangential differences.
fn solarResidual(d:vec3f,sun:vec3f,outDir:vec3f,enter:vec4f,leave:vec3f)->vec3f{
  let sum=outDir+sun;
  let den=dot(leave,sum);
  if(abs(den)<=.01){return outDir-sun;}
  let q=(d-sun)+enter.w*(enter.xyz-leave);
  return q-leave*(dot(q,sum)/den);
}
`;
}
