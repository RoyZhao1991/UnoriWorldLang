// Build a second entry for reachable surface closures. Raster and ray
// stages share the author function, texture views and filtering policy.
import {readFileSync} from 'node:fs';
import {deepWGSL} from './ray-deep.mjs';
import {cloudRays} from './ray-cloud.mjs';
import {particleLighting} from './ray-particle.mjs';
import {scatterWGSL} from './ray-scatter.mjs';
import {describeRays,planRays} from './ray-plan.mjs';
import {diskLighting} from './solar-disk.mjs';
import {solarFocus} from './ray-focus.mjs';
import {reflectionPath} from './reflect-path.mjs';
import {surfaceModules,solarScope} from './surface-optics.mjs';
import {render} from './render-functions.mjs';
const surface=surfaceModules('ray');
const {heightGradient,tangent}=surface;
const phase=render('phase_k')+render('phase_gain');
const integrated=render('integrated');
const horizon=render('horizon_visibility');
const probe=render('probe_uv');
const width=render('filtered_width');

export function emitRayShader(prog,module,diags,context){
  const plan=planRays(prog,module,diags,context);
  if(!plan)return;
  module.rayPlan=describeRays(prog,plan);
  const {structs,consts,fns,rayFunctions}=context;
  const {path,materials,deps,vertexFns,deform,particle,unlit,
    sampled,rayCells,ids,filters,labels,filtered,offsets,relief}=plan;
  if(path.media)module.rayMedia=true;
  if(path.focus&&[...deps].some(f=>context.uses.get(f).rayBrushed))module.rayBrushed=true;
  if(path.solarGroups)module.rayLeafGroups=true;
  if(path.deep)module.rayDeep=true;
  if(plan.forkArea)module.rayForkArea=true;
  if(sampled.length)module.rayFields=sampled;
  if(rayCells.length)module.rayCells=rayCells;
  if(ids.length||labels)module.rayImages={ids,filters,...(labels?{labels:true}:{})};
  const {stage,normal}=rayFunctions(deps,path.primalRoots);
  if(path.gradients)module.rayGradients=true;
  const shared=[
    ...[2,3,4].map(i=>'fn safe_normalize'+i+'(v:vec'+i+'f)->vec'+i+'f{'+(i===3?'return v*inverseSqrt(max(dot(v,v),1e-37));':'let l=length(v);return select(vec'+i+'f(0.0),v/l,l>0.0);')+'}'),
    ...structs.values(),...consts.values()
  ];
  if(deform){
    // Use the same emitted WL functions and stage order as the raster vertex entry.
    const code=[
      ...shared,...[...vertexFns].map(f=>fns.get(f)),
      '@group(0) @binding(4) var<uniform> U:array<vec4f,'+Math.max(1,prog.uniforms.length)+'>;',
      'struct RayVertex { world:vec3f, attr:vec4f }',
      'fn rayVertex(id:u32,start:S_core_Vertex)->RayVertex{var v=start;var a=vec4f(0.0);switch id{',
      ...deform.ids.map(i=>{
        const m=materials.get(i);
        return 'case '+i+'u:{'+(m.displace?'v.world_+='+m.displace+'(v);':'')+(m.varying?'a='+m.varying+'(v);':'')+'}';
      }),
      'default:{}} return RayVertex(v.world_,a);}'
    ].join('\n');
    const {ids,displaced,varying,changes,...bindings}=deform;
    module.rayDeform={ids,displaced,varying,code,...changes,...bindings};
  }
  if(unlit)module.rayUnlit=true;
  const cases=medium=>[...materials.keys()].filter(i=>!!materials.get(i).medium===medium).map(i=>{
    const m=materials.get(i),args=(m.textures??[]).map(id=>',rayImage_'+id).join('');
    return 'case '+i+'u:{return '+m.surface+'(f'+args+');}';
  });
  module.rayShader=[
    '@group(0) @binding(17) var<uniform> U:array<vec4f,'+Math.max(1,prog.uniforms.length)+'>;',
    ...ids.map((id,i)=>'@group(1) @binding('+i+') var rayImage_'+id+': texture_2d<f32>;'),
    ...filters.map((id,i)=>'@group(1) @binding('+(i+ids.length)+') var filter_'+id+': sampler;'),
    ...shared,
    relief.length?heightGradient:'',module.rayGradients?gradients:'',normal?tangent:'',stage,
    'fn rayMaterial(id:u32,f:S_core_Fragment)->S_core_Surface{switch id{',
    ...cases(false),
    'default:{return S_core_Surface();}}}'
  ].join('\n');
  if(module.rayMedia)module.rayShader+=[
    '\nfn rayMedium(id:u32,f:S_core_Fragment)->S_core_Medium{switch id{',
    ...cases(true),'default:{return S_core_Medium();}}}'
  ].join('\n');
  if(path.lazy)module.rayDeferred=true;
  if(path.cloud)module.rayShader+=cloudRays(prog.cloud,{...prog.cinema,rayMedia:path.media});
  module.rayShader+=reflectionPath(path);
  if(path.focus)module.rayShader+=solarFocus(path);
  if(module.rayDeep){
    if(!prog.cinema.rayEnvironment)module.rayShader+='\n@group(0) @binding(18) var ggxTable:texture_2d<f32>;\n';
    module.rayShader+=deepWGSL(prog.cinema,prog.rt.spots,module.interfaceWGSL);
  }
  if(path.scatter)module.rayShader+=scatterWGSL(prog.cinema.rayScatterSteps,
    phase,prog.rt.spots,prog.cinema.lights);
  if(particle){
    module.rayParticle=true;
    if(!path.scatter)module.rayShader+='\n'+phase;
    module.rayShader+=particleLighting(prog.cinema,module.rayMedia,prog.rt.spots,prog.cinemaLights?.capacity>256);
  }
  if(module.rayGradients){
    // Skip differential evaluation for other materials in the same scene.
    const match=ids=>ids.map(i=>'id=='+i+'u').join('||')||'false';
    module.rayShader+=`
fn rayNeedsGradients(id:u32)->bool{return ${match(filtered)};}
fn rayNeedsOffsets(id:u32)->bool{return ${match(offsets)};}
fn rayFinish(id:u32,s:S_core_Surface)->S_core_Surface{
  ${relief.length?'if('+match(relief)+'){return relief(s);}':''}
  return s;
}`;
  }
}

// For each hit, run the exact WL UV expressions on two neighbouring rays,
// then on the central ray. No quad derivatives in divergent BVH control
// flow. Check site and ordinal before pairing values, because the surface
// may branch or sample inside a loop. The conservative fallback is the
// hit triangle's raw UV footprint, never an unrelated prior intersection.
const gradients=`
var<private> rayHeightX:vec3f;
var<private> rayHeightY:vec3f;
var<private> rayWorldX:vec3f;
var<private> rayWorldY:vec3f;
var<private> rayNative:vec4f;
var<private> rayPhase:u32;
var<private> rayIndex:u32;
var<private> rayLength:vec2u;
var<private> rayTags:array<vec2u,16>;
var<private> rayValues:array<vec4f,16>;
fn rayGradient(site:u32,uv:vec2f)->vec4f {
  let k=rayIndex;
  rayIndex++;
  if(k<16u){
    if(rayPhase==1u){
      rayTags[k].x=site;
      rayValues[k].x=uv.x;rayValues[k].y=uv.y;
    }else if(rayPhase==2u){
      rayTags[k].y=site;
      rayValues[k].z=uv.x;rayValues[k].w=uv.y;
    }else if(k<min(rayLength.x,rayLength.y)&&all(rayTags[k]==vec2u(site))){
      return rayValues[k]-uv.xyxy;
    }
  }
  return rayNative;
}
fn rayFiltered(site:u32,tex:texture_2d<f32>,s:sampler,uv:vec2f)->vec4f {
  let g=rayGradient(site,uv);
  return textureSampleGrad(tex,s,uv,g.xy,g.zw);
}
`;


// Keep the direct-light lobes, light masks, optical constants and spot
// falloff identical to the raster entry. The visibility test is a world
// intersection instead of a projection into the main camera's shadow map.
const spectra=readFileSync(new URL('../runtime/spectral.wgsl',import.meta.url),'utf8');
// Reuse the primary environment response verbatim. Screen-space ray
// bookkeeping belongs only to the primary pass. The probe, integration
// table and local light grids are the original renderer resources.
function indirectLighting(grid){
  const helpers=[
    '@group(0) @binding(18) var envMap:texture_2d<f32>;',
    '@group(0) @binding(19) var envSmp:sampler;',
    '@group(0) @binding(20) var ggxTable:texture_2d<f32>;',
    grid,probe,surface.environment,integrated,horizon
  ].join('\n');
  const body=surface.indirect;
  if(/SCREEN_RAYS|rayData|rayWeight|\bo\./.test(body))throw Error('Unexpected raster dependency in environment shading');
  return {helpers,body};
}
// Refracted light can be antiparallel to the view even for a front-lit
// receiver. An anisotropic lobe has an undefined half-vector there.
const variableResponse=surfaceModules('ray',{variableSun:true}).response;
export function secondaryDirect(lighting,{spots,lamps,resolvedSolar},sheets,media,grid,focus=false,attempts=1,brushed=false,disk=false,charts,guided=false){
  const {solarBegin,solarEnd}=solarScope(resolvedSolar);
  const indirect=grid?indirectLighting(grid):null;
  const {distribution,setup}=surface;
  const response=focus&&brushed?variableResponse:surface.response;
  const solar=(l,nl)=>`brdf(n,v,${l},viewCos,${nl},lambert,f0,rough,coatWeight,finish,0.0,wrap,fuzz,layers)*F[9].rgb*3.14159265`;
  const multi=focus&&attempts>1;
  const faces=(l,nl)=>`${nl} > -fringe || (coatWeight>0.0 && dot(top,${l})>0.0) || (wet>0.0 && dot(wn,${l})>0.0)`;
  const facing=faces('sun','nl');
  return [
    lighting,lamps,spectra,...(indirect?[indirect.helpers]:[]),
    distribution,response,width,
    `fn rayDirect(x:vec3f,n:vec3f,v:vec3f,s:S_core_Surface${indirect?',ng:vec3f':''})->vec3f{
      ${disk?'':'let sun=F[8].xyz;'}
      let count=u32(F[9].w);
      ${indirect?'':'if(count==0u && all(F[9].rgb==vec3f(0.0))){return vec3f(0.0);}'}
      let variance=0.0;
      ${setup}
      ${indirect?.body??''}
      var c=${indirect?'indirect*(saturate(s.ao_)*ambientField.a)':'vec3f(0.0)'};
      ${solarBegin}${focus?`if(any(F[9].rgb>vec3f(0.0))){
        ${disk?diskLighting(charts):''}${multi?`var directions:array<vec3f,${attempts}>;
        var countSun=0u;
        ${guided?'var search:SolarSearch;\n        ':''}for(var trial=0u;trial<${attempts}u;trial++){
        let beam=raySunlight(x,sun,trial${guided?',&search':''});
        if(beam.root&&any(beam.power>vec3f(0.))){
          // Count a geometric connection once, even when several starting
          // directions converge to it. Compare chords, not rounded cosines.
          var seen=false;
          for(var j=0u;j<countSun;j++){
            let delta=beam.dir-directions[j];
            if(dot(delta,delta)<4e-10){seen=true;break;}
          }
          if(seen){continue;}
          directions[countSun]=beam.dir;
          countSun++;
        }else if(trial>0u){continue;}`:'let beam=raySunlight(x,sun);'}
        let nl=dot(n,sun);
        var key=vec3f(0.);
        if(${multi?'trial==0u&&':''}beam.mixIn<1.&&(${facing})){
          key=${solar('sun','nl')}*rayTransmission(x+sun*.0002,sun,1e12);
        }
        if(beam.mixIn>0.){
          ${brushed?`var bent=vec3f(0.);
          let cosine=dot(n,beam.dir);
          if(any(beam.power>vec3f(0.))&&(${faces('beam.dir','cosine')})){
            bent=${solar('beam.dir','cosine')}*beam.power;
          }`:`let bent=${solar('beam.dir','dot(n,beam.dir)')}*beam.power;`}
          key=mix(key,bent,beam.mixIn);
        }
        c+=key${disk?'*diskWeight':''};${multi?'\n        }':''}${disk?'\n        }':''}
      }`:`let nl=dot(n,sun);
      if((${facing})
        && any(F[9].rgb>vec3f(0.0))${sheets?'':' && rayHit(x+sun*.0002,sun,1e12,true).w==0.0'}){
        c+=${solar('sun','nl')}${sheets?'*rayTransmission(x+sun*.0002,sun,1e12)':''};
      }`}${solarEnd}
      for(var mask=local_lights(x,count);mask!=0u;mask=mask&(mask-1u)){
        let i=firstTrailingBit(mask);
        let lamp=lamps.items[i];
        let d=lamp.p.xyz-x;
        let d2=dot(d,d);let r=lamp.p.w;let cosine=dot(n,d);
        if(d2>=r*r || (cosine<=0.0 && fringe==0.0 && (coatWeight==0.0 || dot(top,d)<=0.0)
            && (wet==0.0 || dot(wn,d)<=0.0))){continue;}
        let inv=inverseSqrt(d2+1e-6);let l=d*inv;
        let axis=${spots?'cone_gain(i,l)':'1.0'};
        ${sheets?`if(axis<=0.0){continue;}
        let trans=rayTransmission(x+l*.0002,l,max(0.0,sqrt(d2)-.0002));
        if(${media?'all(trans==vec3f(0.0))':'trans==0.0'}){continue;}`:'if(axis<=0.0 || rayHit(x+l*.0002,l,max(0.0,sqrt(d2)-.0002),true).w>0.0){continue;}'}
        let size=max(0.0,lamp.c.w);
        let spread=0.5*size*inverseSqrt(d2+size*size+1e-6);
        let q=d2/(r*r);let w=1.0-q*q;
        c+=brdf(n,v,l,viewCos,cosine*inv,lambert,f0,min(1.0,rough+spread),coatWeight,finish,spread,wrap,fuzz,layers)
            *lamp.c.xyz*axis*(w*w*3.14159265/(d2+.35))${sheets?'*trans':''};
      }
      return c;
    }`
  ].join('\n');
}
