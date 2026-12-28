import {reflectionWeight} from './ray-branches.mjs';
import {terminalShadow} from './ray-terminal.mjs';
import {volumeWGSL} from './ray-volumes.mjs';
import {rankedTransmission,deepBlocker} from './ray-mask.mjs';

// Generate only for reachable WL Medium closures. One entrance interface,
// an optional parallel exit at the normal thickness, no hidden proxy plane.
// The finite interval is traversed before advancing to its exit: objects
// inside a slab must not disappear or acquire a full slab's attenuation.
export function rayMediaWGSL(layers,gradients,depth,rough,overlap,scatter,masked,porous,deep,terminal,focus){
  return `
struct RayInterface {
  ng:vec3f, n:vec3f, inside:vec3f, eta:f32,
  loss:vec3f, distance:f32, reflectance:f32${depth||rough?', change:i32, index:f32, internal:bool':''}${rough?', alpha:f32, passWeight:f32':''}${overlap?', hidden:u32':''}${scatter?', haze:vec4f':''}${porous?', coverage:f32':''}${focus?', focus:f32':''}
}
fn rayInterface(s:S_core_Medium,normal:vec3f,d:vec3f)->RayInterface{
  let ng=select(normal,-normal,dot(normal,d)>0.0);
  let input=select(ng,unit(s.normal_),dot(s.normal_,s.normal_)>1e-9);
  let oriented=select(input,-input,dot(input,ng)<0.0);
  // Same view-dependent grazing safeguard as the primary optical surface.
  let delta=oriented-ng;
  let n=unit(ng+delta*min(1.0,-.48*dot(ng,d)/max(.0001,dot(delta,d))));
  ${depth||rough?`let side=select(1,-1,dot(normal,d)>0.);
  let loss=max(s.absorption_,vec3f(0.))+max(s.scattering_,vec3f(0.));
  return RayInterface(ng,n,d,0.,loss,s.thickness_,0.,${depth?'select(0,side,s.boundary_)':'0'},max(1.,s.ior_),false${rough?',saturate(s.rough_)*saturate(s.rough_),0.':''}${overlap?',0u':''}${scatter?',vec4f(max(s.scattering_,vec3f(0.)),phase_k(clamp(s.phase_,-.95,.95)))':''}${porous?',saturate(s.coverage_)':''}${focus?',saturate(s.caustics_)':''});
}
${volumeWGSL(depth,layers,gradients,rough,overlap,scatter,masked,porous,deep)}`:`let eta=1.0/max(1.0,s.ior_);
  let cosine=saturate(-dot(n,d));
  let ct=sqrt(max(0.0,1.0-eta*eta*(1.0-cosine*cosine)));
  let a=vec2f(cosine,eta*cosine);let b=vec2f(eta*ct,ct);
  let ratio=(a-b)/max(a+b,vec2f(1e-7));
  let fresnel=select(.5*dot(ratio,ratio),0.0,eta==1.0);
  let inside=select(refract(d,n,eta),d,eta==1.0);
  let distance=max(s.thickness_,0.0)/max(.001,-dot(ng,inside));
  return RayInterface(ng,n,inside,eta,max(s.absorption_,vec3f(0.))+max(s.scattering_,vec3f(0.)),distance,fresnel${porous?',saturate(s.coverage_)':''});
}
// Visibility follows the straight receiver-to-light connection. Extinction
// accumulates in RGB, clipped to the finite source and the next boundary.
// This is direct transmission, not a caustic solver.
${porous?rankedTransmission:'fn rayTransmission'}(p:vec3f,d:vec3f,limit:f32)->vec3f{${terminal?terminalShadow(layers,gradients,masked):`
  var after=.0001;
  var trans=vec3f(1.0);${masked?' var covered=0u;':''}
  var loss=vec3f(0.);
  var until=0.;
  for(var j=0u;j<${deep?layers+1:layers}u;j++){
    let h=rayHitSegment(p,d,limit,false,after,true,0u);
    let end=select(h.w,limit,h.w==0.);
    trans*=exp(-loss*max(0.,min(until,end)-after));
    if(h.w==0.){return trans;}${deep?`\n    if(j==${layers}u){return vec3f(0.);}`:''}
    let tag=rayScene[u32(h.x)].color;
    if(tag.w<2.0){return vec3f(0.);}
    let mode=rayLayerMode(u32(tag.x));
    if(mode==0u){return vec3f(0.);}
    ${gradients?'let saved=rayTravel; rayTravel=0.;':''}
    ${deep?deepBlocker(porous):''}if(mode>=3u){
      let m=rayInterfaceAt(h,p+d*h.w,d,tag);
      ${porous?'if(rayAccept(m.coverage)){':''}trans*=1.-m.reflectance;
      loss=m.loss;
      until=select(limit,h.w+m.distance,m.distance>0.);${porous?'}':''}
    }else{
      let s=raySurfaceAt(h,p+d*h.w,d,tag);
      trans*=1.-${masked?'rayOpacity(u32(tag.x),s.opacity_,&covered)':'saturate(s.opacity_)'};
    }
    ${gradients?'rayTravel=saved;':''}
    after=h.w;
    if(!any(trans>vec3f(0.))){return vec3f(0.);}
  }
  if(rayHitSegment(p,d,limit,true,after,false,0u).w>0.){return vec3f(0.);}
  return trans*exp(-loss*max(0.,min(until,limit)-after));`}
}`}
${gradients?interfaceOffsets:''}`;
}

// A refracted ray has both an angular change and a displaced origin.
// Carry the two offsets separately to the exit and through later mirrors.
const interfaceOffsets=`
var<private> rayShiftX:vec3f;
var<private> rayShiftY:vec3f;
fn rayPlaneDelta(offset:vec3f,d:vec3f,n:vec3f)->vec3f{
  return offset+d*(dot(offset,n)/max(1e-6,-dot(d,n)));
}
fn rayTurn(m:RayInterface,d:vec3f,t:f32){
  let at=rayTravel+t;
  let sx=rayPlaneDelta(rayShiftX+at*raySpreadX,d,m.ng);
  let sy=rayPlaneDelta(rayShiftY+at*raySpreadY,d,m.ng);
  raySpreadX=refract(unit(d+raySpreadX),m.n,m.eta)-m.inside;
  raySpreadY=refract(unit(d+raySpreadY),m.n,m.eta)-m.inside;
  rayShiftX=sx-at*raySpreadX;
  rayShiftY=sy-at*raySpreadY;
  rayTravel=at;
}
fn rayResume(d:vec3f,ng:vec3f,t:f32,sx:vec3f,sy:vec3f){
  rayTravel+=t;
  rayShiftX=rayPlaneDelta(rayShiftX+rayTravel*raySpreadX,d,ng)-rayTravel*sx;
  rayShiftY=rayPlaneDelta(rayShiftY+rayTravel*raySpreadY,d,ng)-rayTravel*sy;
  raySpreadX=sx;
  raySpreadY=sy;
}
`;

export function mediumSteps(gradients,bounces,tree,sky,contact,cloud,porous,junction){
  const setup=`
  var exitAt=0.0;
  var outside=d;
  var loss=vec3f(0.);
  var travelled=0.;
  ${gradients?`var exitNormal=vec3f(0.);
  var oldX=raySpreadX;var oldY=raySpreadY;`:''}`;
  const advance=`
    let exiting=exitAt>0.0&&(h.w==0.||h.w>exitAt)${contact?'&&!atExit':''};
    let reach=select(h.w,exitAt,exiting${contact?'||atExit':''});
    scale*=exp(-loss*max(0.,reach-travelled));
    travelled=reach;
    if(exiting${junction?'||joining':''}){
      ${gradients?'rayResume(d,exitNormal,exitAt,oldX,oldY);':''}
      ${cloud?'lens=cloudTurn(lens,d,outside,exitAt);':''}p+=exitAt*d;
      d=outside;
      ${contact?'after=select(0.,eps,abs(after-exitAt)<=eps);\n      ':''}exitAt=0.;loss=vec3f(0.);travelled=0.;${contact?'':'\n      after=0.;'}
      ${junction?'if(!joining){continue;}h.w=0.;':'continue;'}
    }`;
  const enter=`
    let material=rayScene[u32(h.x)].color;
    if(material.w>=2.&&rayLayerMode(u32(material.x))>=3u){
      let m=rayInterfaceAt(h,x,d,material);${porous?`
      if(!rayAccept(m.coverage)){
        after=${junction?'select(h.w,eps,joining)':'h.w'};sheets++;continue;
      }`:''}
      ${tree?tree.prepare:bounces>1?`if(segment<${bounces}u&&m.reflectance>0.){
        let reflected=reflect(d,m.n);
        ${gradients?`let savedTravel=rayTravel;
        let sx=raySpreadX;let sy=raySpreadY;
        let ux=rayShiftX;let uy=rayShiftY;
        rayTravel+=h.w+.0002;
        raySpreadX=reflect(sx,m.n);raySpreadY=reflect(sy,m.n);
        rayShiftX=reflect(ux,m.n);rayShiftY=reflect(uy,m.n);`:''}
        let bounce=rayRebound(x+reflected*.0002,reflected,segment+1u,u32(h.x)${cloud?',cloudFold(lens,m.n,lens.depth+dot(lens.z,d)*(h.w+.0002))':''});
        sum+=${reflectionWeight}*bounce.rgb;
        ${gradients?`rayTravel=savedTravel;
        raySpreadX=sx;raySpreadY=sy;rayShiftX=ux;rayShiftY=uy;`:''}
      }`:''}
      ${sky?'throughGlass=true;':''}
      scale*=1.-m.reflectance;
      ${tree?'':'if(!any(scale>vec3f(0.))){break;}'}
      loss=m.loss;
      exitAt=m.distance;
      outside=d;
      ${gradients?`oldX=raySpreadX;oldY=raySpreadY;exitNormal=m.ng;
      rayTurn(m,d,h.w);`:''}
      ${cloud?'lens=cloudTurn(lens,d,m.inside,h.w);':''}d=m.inside;
      p=x;
      after=.0001;
      previous=u32(h.x);
      travelled=0.;
      sheets++;${tree?.launch??''}
      continue;
    }`;
  return {setup,advance,enter};
}
