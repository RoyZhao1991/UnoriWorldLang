// One segment containing only opaque surfaces and deep interfaces.
// An open rank is the only way a ray can reach the next intersection.
export function terminalShadow(layers,gradients,masked){
  if(!masked)return `
  let h=rayHitSegment(p,d,limit,true,.0001,true,0u);
  return vec3f(select(0.,1.,h.w==0.));`;
  return `
  var after=.0001;
  for(var j=0u;j<=${layers}u;j++){
    let h=rayHitSegment(p,d,limit,false,after,true,0u);
    if(h.w==0.){return vec3f(1.);}
    let tag=rayScene[u32(h.x)].color;
    if(j==${layers}u||tag.w<2.0||!rayCutout(u32(tag.x))){return vec3f(0.);}
    ${gradients?'let saved=rayTravel;rayTravel=0.;':''}
    let closed=rayAccept(rayDeepAt(h,p+d*h.w,d,tag).s.coverage_);
    ${gradients?'rayTravel=saved;':''}
    if(closed){return vec3f(0.);}
    after=h.w;
  }
  return vec3f(0.);`;
}

export function terminalPath(layers,masked){
  return `fn ${masked?'reflectedRank':'reflectedPath'}(p:vec3f,d:vec3f,original:vec3f)->vec4f{
  ${masked?`var after=.0001;
  for(var i=0u;i<=${layers}u;i++){`:''}
    let h=rayHitSegment(p,d,1e12,false,${masked?'after':'.0001'},true,0u);
    if(h.w==0.){return ${masked?'select(vec4f(original,1.),vec4f(0.),i==0u)':'vec4f(0.)'};}
    let x=p+h.w*d;
    let tag=rayScene[u32(h.x)].color;
    if(tag.w<2.||!rayIsDeep(u32(tag.x))){return vec4f(sampleRay(h,x,d).radiance,1.);}
    let water=rayDeepAt(h,x,d,tag);
    ${masked?'if(!rayAccept(water.s.coverage_)){after=h.w;continue;}':''}
    let body=rayDeep(water.s,water.normal,x,d,water.variance);
    return vec4f(body.local+body.weight*deepSky(reflect(d,body.normal),body.rough),1.);
  ${masked?' }\n  return vec4f(0.,0.,0.,1.);':''}
}
`;
}
