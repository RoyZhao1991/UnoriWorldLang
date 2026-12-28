// A deep hit has no transmitted background. Reuse the raster optical
// model up to (but not including) its camera-space fog correction.
import {readFileSync} from 'node:fs';
const optics=readFileSync(new URL('../runtime/medium.wgsl',import.meta.url),'utf8');
const render=readFileSync(new URL('../runtime/render.wgsl',import.meta.url),'utf8');
function section(text,begin,end){
  const a=text.indexOf(begin),b=text.indexOf(end,a+1);
  if(a<0||b<a)throw Error('Missing shared deep-medium section '+begin);
  return text.slice(a,b);
}

const rayType=section(optics,'struct OpticalRay','fn optical_ray(');
const shading=section(optics,'  // At grazing angles','  let eta=1.0/');
const travel=section(optics,'  let eta=1.0/','// Unpolarized')
  .replace('normal_variance(n)','variance');
const glint=section(optics,'// Unpolarized','struct OpticalFlux');
// Keep these independent of the optional particle and volume helpers.
const phase=section(render,'fn phase_k(','/*particle*/');
const flux=section(optics,'  let ng=ray.ng;', '  /*emitters*/');
const scatter=section(optics,'  // Single scattering from local emitters','  for(var mask=local_lights(');
const emitter=section(optics,'    let delta=lamp.p.xyz-o.world;', '  }\n  /*end-emitters*/');
const dfg=section(render,'fn integrated(','// Elliptical GGX').replace('ggxTable,envSmp','ggxTable,smp')+
  section(render,'fn horizon_visibility(','// Phase approximation');

// The optional authored light table uses the same world-space bit masks
// as rayLamps. No projection onto the primary view or its screen tiles.
const table=`
  let count=u32(Q.flags.z);
  let words=(count+31u)/32u;
  var cells=vec3u(0u);
  if(count>32u){
    let pos=(x-extra.origin.xyz)*extra.scale.xyz;
    cells=(vec3u(clamp(pos,vec3f(0.),vec3f(31.)))+vec3u(0u,32u,64u))*words;
  }
  for(var w=0u;w<words;w++){
    var mask=0xffffffffu>>(32u-min(32u,count-w*32u));
    if(count>32u){mask=extra.bits[cells.x+w]&extra.bits[cells.y+w]&extra.bits[cells.z+w];}
    while(mask!=0u){
      let i=w*32u+firstTrailingBit(mask);
      mask=mask&(mask-1u);
      local=deepLamp(local,extra.items[i],32u,x,ray,v,nv,k,scatterWeight,coverage,Q.light.z);
    }
  }`;

export function deepWGSL(cinema,spots){
  const env=cinema.rayEnvironment;
  const fill=env?'env(probe_uv(ng),5.0)*F[8].w+irradiance(x,ng).rgb':'vec3f(0.)';
  const incident=flux
    .replace('var visibility=0.0;','var visibility=vec3f(0.0);')
    .replace('visibility=shadow_at(o.world,ng,ign(o.pos.xy));','visibility=deepVisibility(x,sun,1e12);')
    .replace('if(visibility*nl>0.0)','if(nl>0.0&&any(visibility>vec3f(0.)))')
    .replace('env(probe_uv(ng),5.0)*F[8].w+irradiance(o.world,ng).rgb',fill)
    .replace('+reflected*reflectance+','+');
  const lamp=emitter.replaceAll('o.world','x').replaceAll('continue;','return local;')
    .replace('/*spot*/*cone_gain(firstTrailingBit(mask),dir)/*end-spot*/','*gain')
    .replace('    let intensity=',`    var gain=1.;
    ${spots?'if(index<32u){gain=cone_gain(index,dir);if(gain<=0.){return local;}}':''}
    var intensity=`)
    .replace('    let denom=',`    if(strength>0.&&dist2>4e-8){
      let reach=sqrt(dist2);
      intensity*=mix(vec3f(1.),deepVisibility(x,delta/reach,reach),strength);
    }
    let denom=`);
  const visibility=cinema.reflectionLayers?
    'vec3f(rayTransmission(start,dir,limit))':
    'vec3f(select(1.,0.,rayHit(start,dir,limit,true).w>0.))';
  const code=`
${rayType}
${env?'':dfg}
${phase}
fn deepSky(dir:vec3f,rough:f32)->vec3f{
  return ${env?'env(probe_uv(dir),spec_band(rough))*F[8].w':'vec3f(0.)'};
}
fn deepFace(normal:vec3f,d:vec3f)->vec3f{
  return safe_normalize3(normal)*select(-1.,1.,dot(normal,-d)>=0.);
}
fn deepNormal(s:S_core_Medium,normal:vec3f,d:vec3f)->vec3f{
  let v=-d;
  let ng=deepFace(normal,d);
${shading}  return n;
}
fn deepOptics(s:S_core_Medium,normal:vec3f,d:vec3f,variance:f32)->OpticalRay{
  let v=-d;
  let ng=deepFace(normal,d);
  let n=deepNormal(s,normal,d);
${travel}
${glint}
fn deepVisibility(x:vec3f,dir:vec3f,reach:f32)->vec3f{
  let start=x+.0002*dir;
  let limit=max(0.,reach-.0002);
  return ${visibility};
}
fn deepLamp(base:vec3f,lamp:Light,index:u32,x:vec3f,ray:OpticalRay,v:vec3f,nv:f32,
            k:f32,scatterWeight:vec3f,coverage:f32,strength:f32)->vec3f{
    let ng=ray.ng;let n=ray.n;let travel=ray.dir;
    var local=base;
${lamp}    return local;
}
struct DeepLight {local:vec3f,weight:vec3f,normal:vec3f,rough:f32}
fn rayDeep(s:S_core_Medium,normal:vec3f,x:vec3f,d:vec3f,variance:f32)->DeepLight{
  let v=-d;
  let ray=deepOptics(s,normal,d,variance);
  let distance=-1.0;
${incident}
${scatter}
  for(var mask=local_lights(x,u32(F[9].w));mask!=0u;mask=mask&(mask-1u)){
    let i=firstTrailingBit(mask);
    local=deepLamp(local,lamps.items[i],i,x,ray,v,nv,k,scatterWeight,coverage,1.);
  }${cinema.lights?table:''}
  // Keep the probe separate. Subtracting it again after a hit can
  // erase a dim local source beneath a very bright environment.
  let weight=vec3f((1.-coverage)*reflectance);
  return DeepLight(local,weight,n,rough);
}
`.replaceAll('phase_k(','deepPhaseK(').replaceAll('phase_gain(','deepPhaseGain(');
  if(/\bo\.|\b(?:ign|shadow_at|dpdx|dpdy|normal_variance|HEIGHT_FOG|mirrorMap|backdrop)\b/.test(code))
    throw Error('Primary-view dependency in deep ray lighting');
  return code;
}
