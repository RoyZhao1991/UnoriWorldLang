// Both cameras instantiate this one optical model. The interface supplies
// the space of the footprint, shadow visibility, probe and local emitters.
// It never receives a copy of the other camera's shader to edit.
import {readFileSync} from 'node:fs';

const rayType=`struct OpticalRay { ng:vec3f,n:vec3f,dir:vec3f,eta:f32,rough:f32,width2:f32,wave:f32 }
`;
const shading=`  // At grazing angles a shading normal can reflect into its own surface.
  // Restrict only the offending component, continuously in the view angle.
  let inputN=select(ng,safe_normalize3(s.normal_),dot(s.normal_,s.normal_)>1e-9);
  let deflection=inputN-ng;
  let nv0=dot(ng,v);
  let scale=min(1.0,0.48*nv0/max(0.0001,-dot(v,deflection)));
  let n=safe_normalize3(ng+deflection*scale);
`;
// Symbol-only binding for historical compiler replays. Program literals
// and serialised options cannot select a different optical library.
export const referenceInterface=Symbol('reference optical interface');
// Older evidence can link its original module through the same slot.
export const dielectric=`// Unpolarized reflectance at the microfacet. Both sides have the same
// index at eta=1, including at grazing incidence.
fn dielectric(c:f32,eta:f32)->f32 {
  // Avoid rounding 1-c*c to one near grazing incidence.
  let t=eta*c;
  let ct=sqrt(max(0.0,(1.0-eta)*(1.0+eta)+t*t));
  let a=vec2f(c,t);let b=vec2f(eta*ct,ct);
  let r=(a-b)/max(a+b,vec2f(1e-6));
  return select(0.5*dot(r,r),0.0,eta==1.0);
}
`;
const emitter=`// Project a finite emitter onto the half-vector distribution. A disk of
// angular radius R has variance R²/4 per axis, compressed in half-angle
// space by 1/2 along the incidence plane and 1/(2 V.H) across it.
fn glint(ray:OpticalRay,v:vec3f,l:vec3f,nv:f32,nl:f32,radius2:f32)->f32 {
  let halfDir=v+l;
  let inv=inverseSqrt(max(dot(halfDir,halfDir),1e-37));
  let vh=saturate(dot(v,halfDir)*inv);
  let width2=min(1.0,ray.width2+radius2*0.125/max(0.001,vh));
  let nh=saturate(dot(ray.n,halfDir)*inv);
  let nh2=max(nh*nh,0.001);
  // Independent wave slopes have a Gaussian core (Beckmann). Retain
  // the long GGX tails in proportion to the intrinsic finish. Both NDFs
  // use the same width and integrate to one in projected solid angle.
  let denom=fma(nh*nh,width2-1.0,1.0);
  let ggx=width2/(3.14159265*denom*denom);
  let wave=exp((nh2-1.0)/(width2*nh2))/(3.14159265*width2*nh2*nh2);
  let distribution=mix(ggx,wave,ray.wave);
  let g=vec2f(nv,nl);
  let projected=sqrt(g*g*(1.0-width2)+width2);
  return dielectric(vh,ray.eta)*distribution*nl/(2.0*max(1e-5,dot(g.yx,projected)));
}
`;
const scatter=`  // Single scattering from local emitters, integrated along a short homogeneous
  // segment. Both legs attenuate, giving integral (1-exp(-2*tau))/2. The
  // isotropic 1/4 factor matches the direct-light normalization above.
  let scatterWeight=albedo*(vec3f(1.0)-tr*tr)*(0.125*(1.0-k*k)*(1.0-coverage));
  // Finite lights obey the same bounds, falloff and source radius as
  // opaque surfaces. Broaden the distribution before evaluating the glint.
`;

// An inline raster loop skips an emitter with continue. A reflected lamp
// returns its accumulator and may additionally trace a coloured shadow.
export function mediumOptics(view,{spots=false,environment=false,interfaceWGSL=dielectric}={}){
  if(view!=='raster'&&view!=='ray')throw Error('Unknown optical view '+view);
  const glint=interfaceWGSL+emitter;
  const ray=view==='ray';
  const world=ray?'x':'o.world';
  const footprint=ray?'variance':'normal_variance(n)';
  const phaseK=ray?'deepPhaseK':'phase_k',phaseGain=ray?'deepPhaseGain':'phase_gain';
  const shadow=ray?'deepVisibility(x,sun,1e12)':'shadow_at(o.world,ng,ign(o.pos.xy))';
  const lit=ray?'nl>0.0&&any(visibility>vec3f(0.))':'visibility*nl>0.0';
  const fill=(!ray||environment)?`env(probe_uv(ng),5.0)*F[8].w+irradiance(${world},ng).rgb`:'vec3f(0.)';
  const skip=ray?'return local;':'continue;';
  const control=ray?`var gain=1.;
    ${spots?'if(index<32u){gain=cone_gain(index,dir);if(gain<=0.){return local;}}':''}
    var`:'let';
  const gain=ray?'*gain':spots?'*cone_gain(firstTrailingBit(mask),dir)':'';
  const occlusion=ray?`    if(strength>0.&&dist2>4e-8){
      let reach=sqrt(dist2);
      intensity*=mix(vec3f(1.),deepVisibility(x,delta/reach,reach),strength);
    }
`:'';
  const travel=`  let eta=1.0/max(1.0,s.ior_);
  let travel=refract(-v,n,eta);
  let a=clamp(s.rough_,0.06,1.0);
  let wave=2.0*max(0.0,s.slope_variance_);
  let footprint=select(${footprint},s.pixel_variance_,s.pixel_variance_>=0.);
  let total=a*a*a*a+footprint+wave;
  let width2=min(1.0,total);
  return OpticalRay(ng,n,travel,eta,sqrt(sqrt(width2)),width2,wave/(a*a*a*a+wave));
`;
  const incident=`  let ng=ray.ng;let n=ray.n;let travel=ray.dir;let eta=ray.eta;
  let rough=ray.rough;let nv=saturate(dot(n,v));
  let scatter=max(s.scattering_,vec3f(0.0));
  let loss=scatter+max(s.absorption_,vec3f(0.0));
  let tau=loss*max(0.0,distance);
  let tr=select(exp(-tau),vec3f(0.0),distance<0.0);
  let albedo=scatter/max(loss,vec3f(1e-7));
  let sun=F[8].xyz;
  let nl=saturate(dot(n,sun));
  let coverage=saturate(s.foam_);
  var visibility=${ray?'vec3f(0.0)':'0.0'};
  // A backlit crest can receive sunlight through the far face.
  if((nl>0.0 || coverage>0.0 || s.crest_path_>0.0) && any(F[9].xyz!=vec3f(0.0))){
    visibility=${shadow};
  }
  let key=F[9].xyz*visibility;
  let g=clamp(s.phase_,-0.95,0.95);
  let k=${phaseK}(g);
  let phase=${phaseGain}(k,dot(travel,sun));
  let fill=${fill};
  // Single-scattering source with the incident leg attenuated as well.
  let mu=max(0.01,-dot(travel,ng));
  let path=1.0+mu/max(0.1,nl);
  let irradianceWeight=select((1.0-exp(-tau*path))/path,vec3f(1.0/path),distance<0.0);
  // A grazing sun lengthens its own path, not the path of the whole
  // sky. Use the cosine-weighted hemisphere mean for the diffuse term.
  let diffusePath=1.0+1.5*mu;
  let skyWeight=select((1.0-exp(-tau*diffusePath))/diffusePath,vec3f(1.0/diffusePath),distance<0.0);
  var volume=albedo*(skyWeight*fill+irradianceWeight*key*(0.25*nl*phase));
  // Extra forward-scattered sunlight crossing a finite wave crest.
  // Keep its colour tied to extinction, and its intensity to shadowing.
  if(s.crest_path_>0.0){
    let across=select(min(distance,s.crest_path_),s.crest_path_,distance<0.0);
    let beamTau=loss*across;
    let forward=smoothstep(0.56,0.96,dot(-v,sun));
    volume+=key*albedo*(1.0-exp(-beamTau))*exp(-beamTau)*(0.19*forward);
  }
  let amplitude=(1.0-eta)/(1.0+eta);
  let f0=amplitude*amplitude;
  let fresnel=integrated(vec3f(f0),rough,nv).x;
  let reflectance=fresnel*horizon_visibility(reflect(-v,n),ng,rough);
  var shine=0.0;
  if(${lit}){shine=glint(ray,v,sun,nv,nl,F[25].x*F[25].x);}
  // A thin cloud of bubbles scatters illumination from both sides.
  // Redistribute a portion of the incident energy over the sphere.
  let wrap=0.36*coverage;
  // A finite membrane admits light through the opposing face. Split the
  // diffuse budget between the two sides, attenuating the transmitted ray.
  var diffuse=fill+key*mix(nl,0.25,wrap);
  if(s.thickness_>0.0 && coverage>0.0){
    let back=saturate(-dot(n,sun));
    let through=0.46*exp(-tau*0.5);
    diffuse+=key*through*(1.0-wrap)*(back-nl);
  }
  var local=mix(volume*(1.0-fresnel)+${ray?'':'reflected*reflectance+'}key*(3.14159265*shine),
                0.81*diffuse,coverage);
`;
  const lamp=`    let delta=lamp.p.xyz-${world};
    let r2=lamp.p.w*lamp.p.w;
    let dist2=dot(delta,delta);
    if(dist2>=r2){${skip}}
    let dir=delta*inverseSqrt(max(dist2,1e-7));
    let falloff=1.0-(dist2/r2)*(dist2/r2);
    ${control} intensity=lamp.c.rgb${gain}*(falloff*falloff/(dist2+0.35));
${occlusion}    let denom=max(0.001,1.0-k*dot(travel,dir));
    local+=intensity*scatterWeight/(denom*denom);
    let facing=saturate(dot(n,dir));
    if(dot(ng,dir)<=0.0 || facing<=0.0){${skip}}
    let size=max(0.0,lamp.c.w);
    let spec=glint(ray,v,dir,nv,facing,size*size/(dist2+size*size+1e-6));
    local+=intensity*mix(3.14159265*spec,0.81*facing,coverage);
`;

  return {rayType,shading,travel,glint,incident,scatter,lamp};
}

// Verify the seven required slots and the nesting of camera-only features
// once when loading the adapter. Disabled code never reaches a GPU stage.
function rasterTemplate(source){
  const slots=new Set(['rayType','shading','travel','glint','incident','scatter','lamp']);
  const chunks=[],guards=[];
  const parts=source.split(/^[ \t]*\/\*(@\w+)\*\/[ \t]*\r?\n|\/\*((?:end-)?\w+)\*\//m);
  for(let i=0;i<parts.length;i+=3){
    const text=parts[i],slot=parts[i+1],flag=parts[i+2];
    chunks.push({text,when:[...guards]});
    if(slot){
      const key=slot.slice(1);
      if(!slots.delete(key))throw Error('Unexpected optical slot '+key);
      chunks.push({key,when:[...guards]});
    }else if(flag?.startsWith('end-')){
      if(guards.pop()!==flag.slice(4))throw Error('Mismatched optical guard '+flag);
    }else if(flag){
      if(!['emitters','planar','background','display'].includes(flag))throw Error('Unknown optical guard '+flag);
      guards.push(flag);
    }
  }
  if(guards.length||slots.size)throw Error('Incomplete optical template '+[...guards,...slots].join(', '));
  return chunks;
}
const raster=rasterTemplate(readFileSync(new URL('../runtime/medium.wgsl',import.meta.url),'utf8'));
export function rasterMedium({spots,interfaceWGSL,...enabled}){
  const model=mediumOptics('raster',{spots,interfaceWGSL});
  let code='';
  for(const {text,key,when} of raster)if(when.every(flag=>enabled[flag]))code+=text??model[key];
  return code;
}
