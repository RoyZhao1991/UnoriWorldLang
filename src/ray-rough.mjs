// Deterministic projected GGX microfacets. Each event receives one point
// from each radial stratum. Permute the correspondence between successive
// interfaces so two parallel frosted faces do not cancel one another.
export function roughPattern(count){
  const table=[];
  let seed=4381;
  for(let set=0;set<4;set++){
    const order=Array.from({length:count},(_,i)=>i);
    if(set)for(let i=count-1;i>0;i--){
      seed=(Math.imul(1664525,seed)+1013904223)>>>0;
      const j=Math.floor((i+1)*seed/4294967296);
      [order[i],order[j]]=[order[j],order[i]];
    }
    for(const k of order){
      const phi=2*Math.PI*(k*.6180339887498949+set*.3819660112501051);
      table.push([Math.cos(phi),Math.sin(phi),(k+.5)/count]);
    }
  }
  return table;
}

// Sample a spherical cap in the stretched tangent frame. The half-vector
// maps back to a visible GGX normal. Single scattering uses correlated
// Smith G2/G1 for the outgoing hemisphere, separately for each branch.
// See Dupuy & Benyoub, 2023, arXiv:2306.05044.
export function roughWGSL(count){
  const table=roughPattern(count).map(a=>'vec3f('+a.map(x=>x.toPrecision(10)).join(',')+')');
  return `
const rayPoints=array<vec3f,${table.length}>(
  ${table.join(',\n  ')});
var<private> rayFirst:vec4f;
var<private> rayPixel:vec2u;
var<private> rayLane:u32;
var<private> rayVaries:bool;
var<private> rayGloss:f32;
fn rayFacet(d:vec3f,n:vec3f,alpha:f32,event:u32)->vec3f{
  rayVaries=true;
  let plane=select(vec3f(0.,0.,1.),vec3f(0.,1.,0.),abs(n.z)>.95);
  let tangent=unit(cross(plane,n));
  let basis=mat3x3f(tangent,cross(n,tangent),n);
  let stretch=vec3f(alpha,alpha,1.);
  let eye=unit(stretch*(transpose(basis)*(-d)));
  let pair=rayPoints[(event%4u)*${count}u+rayLane];
  let z=1.-pair.z*(1.+saturate(eye.z));
  // Stable spatial scrambling suppresses repeated silhouettes. Rotate
  // each interface independently, without moving the strata over time.
  var phase=(rayPixel.x*1973u+rayPixel.y*9277u+event*26699u+1013u);
  phase=(phase^(phase>>16u))*2246822519u;
  phase=(phase^(phase>>13u))*3266489917u;
  let angle=f32(phase>>12u)*(6.28318530718/1048576.);
  let rotate=vec2f(cos(angle),sin(angle));
  let arc=(rotate*pair.x+vec2f(-rotate.y,rotate.x)*pair.y)*sqrt(max(0.,1.-z*z));
  let halfVector=eye+vec3f(arc,z);
  return basis*unit(halfVector*stretch);
}
fn raySmith(inCos:f32,outCos:f32,alpha:f32)->f32{
  if(outCos<=0.||inCos<=0.){return 0.;}
  let c=vec2f(inCos,outCos);
  let g=sqrt(1.+alpha*alpha*max(vec2f(0.),1./max(c*c,vec2f(1e-12))-1.));
  return (1.+g.x)/(g.x+g.y);
}
`;
}

export function roughPath(count,gradients,media,layers,seeded,cloud){
  return `
fn reflectedPath(origin:vec3f,direction:vec3f,original:vec3f,view:vec3f,n:vec3f,rough:f32,z:f32,pixelId:vec2i)->vec4f{
  ${seeded?'if(!rayOriginSeed(origin)){return vec4f(0.,0.,0.,1.);}\n  ':''}rayPixel=vec2u(pixelId);
  // A smooth primary mirror sends every lane to the same first hit.
  // Cache that hit only, never a continuation or a later reflection.
  rayFirst=vec4f(-1.);
  if(rough==0.){rayFirst=${layers?'rayHitSegment(origin,direction,1e12,false,.0001,true,0u)':'rayReflectedHit(origin,direction,1e12,false,0u)'};}
  ${gradients?`let startX=raySpreadX;let startY=raySpreadY;
  let startTravel=rayTravel;`:''}
  var total=vec3f(0.);
  rayVaries=false;
  for(var lane=0u;lane<${count}u;lane++){
    rayLane=lane;
    var outgoing=direction;
    var mask=1.;
    ${gradients?`rayTravel=startTravel;
    raySpreadX=startX;raySpreadY=startY;
    ${media?'rayShiftX=vec3f(0.);rayShiftY=vec3f(0.);':''}`:''}
    if(rough>0.){
      let facet=rayFacet(view,n,rough*rough,0u);
      outgoing=reflect(view,facet);${cloud?'cloudFirst=cloudLens(facet,z);':''}
      mask=raySmith(-dot(view,n),dot(outgoing,n),rough*rough);
      if(mask<=0.){continue;}
      ${gradients?`raySpreadX=reflect(reflect(startX,n),facet);
      raySpreadY=reflect(reflect(startY,n),facet);`:''}
    }
    var hit=reflectedSample(origin,outgoing,original);
    if(!rayVaries){return hit;}
    if(hit.w==0.){
      let screen=trace(origin,outgoing,z,0.);
      hit=vec4f(mix(original,screen.rgb,screen.w),1.);
    }
    total+=mask*hit.rgb;
  }
  return vec4f(total/${count}.,1.);
}
`;
}
