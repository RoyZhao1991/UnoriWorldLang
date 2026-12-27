// The raster and reflected programs use the same suspended-particle
// phase function. Shadow queries here start at the actual world hit.
// A shadow ray evaluates only opacity and interfaces, never illumination.
export function particleLighting(cinema,media,spots,indexed){
  const table=cinema.lights;
  const layers=cinema.reflectionLayers;
  const trans=layers
    ? (media?'rayTransmission(start,l,limit)':'vec3f(rayTransmission(start,l,limit))')
    : 'vec3f(select(1.,0.,rayHit(start,l,limit,true).w>0.))';
  // The extra light table lives in a world grid, independent of screen
  // tiles. Preserve its separate shadow-strength control.
  const extras=table?`
  let count=u32(Q.flags.z);
  let words=(count+31u)/32u;
  var cells=vec3u(0u);
  if(count>32u){
    let pos=(x-extra.origin.xyz)*extra.scale.xyz;
    cells=(vec3u(clamp(pos,vec3f(0.),vec3f(31.)))+vec3u(0u,32u,64u))*words;
  }
  ${indexed?'var pending=0u;\n  ':''}for(var w=0u;w<words;w++){
    ${indexed?`if(words>8u){
      let next=rayWord(cells,words,w,&pending);
      w=next&0x7fffffffu;
      if((next&0x80000000u)!=0u){continue;}
    }
    `:''}var mask=0xffffffffu>>(32u-min(32u,count-w*32u));
    if(count>32u){mask=extra.bits[cells.x+w]&extra.bits[cells.y+w]&extra.bits[cells.z+w];}
    while(mask!=0u){
      let i=w*32u+firstTrailingBit(mask);
      mask=mask&(mask-1u);
      light+=moteLamp(extra.items[i],32u,x,d,k,Q.light.z);
    }
  }`:'';
  return `
fn moteVisibility(x:vec3f,l:vec3f,distance:f32)->vec3f{
  if(distance<=.0002){return vec3f(1.);}
  let start=x+.0002*l;
  let limit=distance-.0002;
  return ${trans};
}
fn moteLamp(lamp:Light,i:u32,x:vec3f,d:vec3f,k:f32,strength:f32)->vec3f{
  let delta=lamp.p.xyz-x;
  let d2=dot(delta,delta);let r2=lamp.p.w*lamp.p.w;
  if(d2>=r2||!any(lamp.c.rgb>vec3f(0.))){return vec3f(0.);}
  let inv=inverseSqrt(max(d2,1e-7));
  let mu=dot(d,delta)*inv;
  let falloff=1.-(d2/r2)*(d2/r2);
  var gain=1.;
  ${spots?'if(i<32u){gain=cone_gain(i,delta*inv);if(gain<=0.){return vec3f(0.);}}':''}
  var visibility=vec3f(1.);
  if(strength>0.&&d2>4e-8){
    let dist=sqrt(d2);
    visibility=mix(visibility,moteVisibility(x,delta/dist,dist),strength);
  }
  return lamp.c.rgb*gain*(.125*phase_gain(k,mu)*falloff*falloff/(d2+.35))*visibility;
}
fn rayParticle(x:vec3f,d:vec3f,s:S_core_Surface)->vec3f{
  if(s.opacity_<=0.){return vec3f(0.);}
  if(all(s.albedo_==vec3f(0.))){return s.glow_;}
  let k=phase_k(clamp(s.phase_,-.95,.95));
  var light=${cinema.rayEnvironment?'env(vec2f(.5),6.)*F[8].w+irradiance(x,vec3f(0.,1.,0.)).rgb':'vec3f(0.)'};
  if(any(F[9].rgb>vec3f(0.))){
    let sun=F[8].xyz;
    let visibility=moteVisibility(x,sun,1e12);
    light+=F[9].rgb*(.25*visibility*phase_gain(k,dot(d,sun)));
  }
  for(var mask=local_lights(x,u32(F[9].w));mask!=0u;mask=mask&(mask-1u)){
    let i=firstTrailingBit(mask);
    light+=moteLamp(lamps.items[i],i,x,d,k,1.);
  }${extras}
  return s.glow_+s.albedo_*light;
}
`;
}
