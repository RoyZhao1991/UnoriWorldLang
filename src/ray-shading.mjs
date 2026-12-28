// Build a second entry for reachable surface closures. Raster and ray
// stages share the author function, texture views and filtering policy.
import {readFileSync} from 'node:fs';
import {deepWGSL} from './ray-deep.mjs';
import {cloudRays} from './ray-cloud.mjs';
import {particleLighting} from './ray-particle.mjs';
import {scatterWGSL} from './ray-scatter.mjs';
import {reflectionPath} from './reflect-path.mjs';
const renderer=readFileSync(new URL('../runtime/render.wgsl',import.meta.url),'utf8');
const tangent=renderer.split('/*mapped*/')[1].split('/*end-mapped*/')[0]
  .replace('let dx=dpdx(p); let dy=dpdy(p);','let dx=rayWorldX; let dy=rayWorldY;')
  .replace('let u=dpdx(uv); let v=dpdy(uv);','let gradient=rayGradient(0u,uv); let u=gradient.xy; let v=gradient.zw;');

// Coverage follows the primary four-sample mask. A closed medium can opt in to a
// single-scattering source. Thin surfaces keep extinction only.
const deepFields=new Set(['normal','ior','rough','thickness','absorption','scattering','phase',
  'crest_path','pixel_variance','slope_variance','foam','coverage']);
const rayMediumFields=new Set(['normal','ior','thickness','absorption','coverage']);
function disabledControl(name,e,locals){
  if(!e)return false;
  if(e.ref?.k==='const')return disabledControl(name,e.ref.decl.e,locals);
  if(locals.has(e.ref))return disabledControl(name,locals.get(e.ref),locals);
  if(e.k==='ifx'){
    if(e.c.k==='bool')return disabledControl(name,e.c.v?e.a:e.b,locals);
    return disabledControl(name,e.a,locals)&&disabledControl(name,e.b,locals);
  }
  if(e.k==='color')return e.v.every(v=>v===0);
  if(e.call?.k==='ctor')return e.args.every(a=>disabledControl(name,a,locals));
  if(e.call?.k==='conv')return disabledControl(name,e.args[0],locals);
  if(name==='pixel_variance')return e.k==='un'&&e.op==='-'&&e.a.v===1;
  if(name==='boundary')return e.v===false;
  if(e.k==='un'&&e.op==='-')return disabledControl(name,e.a,locals);
  return e.v===0||e.cv===0;
}

export function emitRayShader(prog,module,diags,{uses,reach,fns,structs,consts,helpers,sampler,changes,mediaLets,terminalDeep}){
  const roots=new Map(),deps=new Set(),textures=new Set();
  for(const b of prog.batches)if(b.autoRay&&b.reachable)roots.set(b.mat.id,b);
  if(!roots.size)return;
  const drivers=[],vertexFns=new Set(),mediaFns=mediaLets&&new Set();
  const solids=[],scattering=new Set(),sheets=new Set(),water=new Set();
  for(const [i,b] of roots){
    const m=module.mats[i],sub=reach(b.mat.fns.surface);
    const sheet=(m.blend||(!m.medium&&m.mask))&&prog.cinema.reflectionLayers;
    const medium=m.medium&&prog.cinema.rayMedia;
    const deep=medium&&m.medium==='deep';
    if(medium)module.rayMedia=true;
    if(deep)module.rayDeep=true;
    if(medium&&!deep&&prog.cinema.rayMediumDepth){
      const boundary=[...sub].flatMap(f=>uses.get(f).mediumWrites??[])
        .find(f=>f.name==='boundary'&&!disabledControl(f.name,f.value,mediaLets));
      if(prog.cinema.rayScatterSteps){
        const target=boundary?scattering:sheets;
        for(const f of sub)target.add(f);
      }
      if(boundary){
        solids.push(i);
        if(!m.twoSided)diags.error('E0266',boundary.sp,
          'cinema.rayMediumDepth requires two_sided on a Medium boundary',
          'declare material '+m.name+' medium two_sided so reflected rays can exit the closed mesh');
      }
    }
    if((m.medium&&!medium)||m.display||(m.blend&&!sheet)||[...sub].some(f=>{
      const u=uses.get(f);return (u.cutout&&!sheet)||(u.rayAttribute&&!m.varying);
    }))diags.error('E0266',b.autoRay,m.medium?
      'cinema.rayMaterials needs rayMedia:true and a Medium without unbound attributes':sheet?
      'cinema.reflectionLayers needs a layered Surface without display or unbound attributes':
      'cinema.rayMaterials needs an opaque procedural Surface without unbound attributes or cutout',
      m.medium&&!prog.cinema.rayMedia?'enable cinema.rayMedia and set reflectionLayers, or provide explicit radiance vec3':
      (m.blend||m.mask)&&!sheet?'enable cinema.reflectionLayers for blend or two-sided cutout surfaces, or provide explicit radiance vec3':
      'use explicit radiance vec3 on this placement or remove the unsupported dependency');
    else if(medium)for(const f of sub)(deep?water:mediaFns).add(f);
    if(m.displace||m.varying){
      const stage=new Set();
      if(m.displace)reach(b.mat.fns.displace,stage);
      if(m.varying)reach(b.mat.fns.varying,stage);
      for(const f of stage){
        const dependency=uses.get(f);
        if(dependency.rayLabels||dependency.textures.size)
          diags.error('E0266',b.autoRay,'secondary vertex programs require pure functions of vertex data, uniforms, time, storage and sample_field');
        vertexFns.add(f);
      }
      drivers.push(i);
    }
    for(const f of sub)deps.add(f);
    for(const id of m.textures??[])textures.add(id);
  }
  // The same grid may be reached from several helpers and stages.
  // Track grid offsets per stage so fragment edits do not refit geometry.
  const fieldBases=stage=>[...new Set([...stage].flatMap(f=>[...(uses.get(f).field??[])]))];
  const sampled=fieldBases(deps);
  if(sampled.length)module.rayFields=sampled;
  // Bind only storage used by reachable secondary surface closures.
  // Keep the primary identifiers even when some buffers are raster-only.
  function cellSlots(stage){
    if(!module.cells)return [];
    const active=new Set([...stage].flatMap(f=>[...(uses.get(f).cells??[])]));
    return module.cells.flatMap((b,i)=>active.has(b.id)?[i]:[]);
  }
  const rayCells=cellSlots(deps);
  if(rayCells.length)module.rayCells=rayCells;
  const volumes=solids.length!==0;
  const scatter=[...scattering].some(f=>uses.get(f).mediumWrites?.some(w=>
    w.name==='scattering'&&!disabledControl(w.name,w.value,mediaLets)));
  for(const fn of water)for(const {name,sp,value} of uses.get(fn).mediumWrites??[]){
    if(!deepFields.has(name)&&!disabledControl(name,value,mediaLets))
      diags.warn('W0307',sp,'cinema.rayMedia ignores Medium.'+name+' on reflected deep media',
        'The primary view keeps this setting. Use a finite medium for transmission, or provide radiance vec3 on the placement.');
  }
  if(mediaFns)for(const fn of mediaFns)for(const {name,sp,value} of uses.get(fn).mediumWrites??[]){
    if((volumes&&name==='boundary')||(prog.cinema.rayRoughSamples&&name==='rough')||rayMediumFields.has(name)||disabledControl(name,value,mediaLets))continue;
    if(scatter&&(name==='scattering'||name==='phase')&&scattering.has(fn)&&!sheets.has(fn))continue;
    const effect=scatter&&sheets.has(fn)&&(name==='scattering'||name==='phase')?
      'uses Medium.'+name+' for in-scattering only inside closed solids, not on sheets':
      name==='scattering'?'uses Medium.scattering only for extinction, without in-scattered light':
      'ignores Medium.'+name;
    diags.warn('W0307',sp,'cinema.rayMedia '+effect+' on reflected rays',
      'The primary view keeps this setting. Omit it if unnecessary or set radiance vec3(...) on the placement to supply an opaque reflected color.');
  }
  const ids=[...textures],filters=[...new Set(ids.map(id=>sampler[id]))];
  // An explicit LOD label read uses the original array layer, even if
  // earlier labels are only reachable from the primary view.
  const labels=[...deps].some(f=>uses.get(f).rayLabels);
  if(ids.length||labels)module.rayImages={ids,filters,...(labels?{labels:true}:{})};
  const bodies=[...deps].map(f=>fns.get(f)).join('\n');
  // Only texture sets used by this stage need the PBR sampling helpers.
  const sets=helpers.filter(s=>s.startsWith('fn sample_set_')&&new RegExp('\\b'+s.split('(')[0].slice(3)+'\\(').test(bodies));
  const code=[...sets,bodies].join('\n');
  let sites=0;
  const stage=code.replace(/\btextureSample\(/g,()=> 'rayFiltered('+(++sites)+'u,');
  const normal=/\bmap_normal\(/.test(stage);
  const filtered=[],offsets=[],relief=[];
  for(const [i,b] of roots){
    const sub=[...reach(b.mat.fns.surface)];
    const bump=module.mats[i].bump;
    if(bump)relief.push(i);
    const variance=module.mats[i].medium==='deep'&&sub.some(f=>uses.get(f).autoVariance);
    if(variance||bump||sub.some(f=>/\b(?:textureSample|sample_set_[23]|map_normal)\(/.test(fns.get(f))))offsets.push(i);
    if(offsets.includes(i)||sub.some(f=>uses.get(f).rayFootprint))filtered.push(i);
  }
  if(filtered.length)module.rayGradients=true;
  const shared=[
    ...[2,3,4].map(i=>'fn safe_normalize'+i+'(v:vec'+i+'f)->vec'+i+'f{'+(i===3?'return v*inverseSqrt(max(dot(v,v),1e-37));':'let l=length(v);return select(vec'+i+'f(0.0),v/l,l>0.0);')+'}'),
    ...structs.values(),...consts.values()
  ];
  if(drivers.length){
    // Use the same emitted WL functions and stage order as the raster vertex entry.
    const code=[
      ...shared,...[...vertexFns].map(f=>fns.get(f)),
      '@group(0) @binding(4) var<uniform> U:array<vec4f,'+Math.max(1,prog.uniforms.length)+'>;',
      'struct RayVertex { world:vec3f, attr:vec4f }',
      'fn rayVertex(id:u32,start:S_core_Vertex)->RayVertex{var v=start;var a=vec4f(0.0);switch id{',
      ...drivers.map(i=>{
        const m=module.mats[i];
        return 'case '+i+'u:{'+(m.displace?'v.world_+='+m.displace+'(v);':'')+(m.varying?'a='+m.varying+'(v);':'')+'}';
      }),
      'default:{}} return RayVertex(v.world_,a);}'
    ].join('\n');
    module.rayDeform={ids:drivers,displaced:drivers.filter(i=>module.mats[i].displace),
      varying:drivers.some(i=>module.mats[i].varying),code,...changes(vertexFns)};
    const moved=fieldBases(vertexFns);
    const vertexCells=cellSlots(vertexFns),positions=new Set();
    for(const i of drivers)if(module.mats[i].displace)reach(roots.get(i).mat.fns.displace,positions);
    if(moved.length){
      module.rayDeform.fields=moved;
      module.rayDeform.positionFields=fieldBases(positions);
    }
    if(vertexCells.length){
      module.rayDeform.cells=vertexCells;
      module.rayDeform.positionCells=cellSlots(positions);
    }
  }
  // Only the secondary material dispatch matters. Explicit radiance is
  // returned before dispatch and Medium uses its own boundary evaluator.
  const surfaces=[...roots].filter(([i])=>!module.mats[i].medium);
  if(surfaces.length&&surfaces.every(([,b])=>uses.get(b.mat.fns.surface)?.onlyGlow===true))
    module.rayUnlit=true;
  const cases=medium=>[...roots.keys()].filter(i=>!!module.mats[i].medium===medium).map(i=>{
    const m=module.mats[i],args=(m.textures??[]).map(id=>',rayImage_'+id).join('');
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
  // Full reflection has zero local weight until a miss. Footprints
  // cannot be replayed after a change of direction.
  if(prog.cinema.reflectionBounces>1&&!module.rayGradients&&!module.rayMedia)module.rayDeferred=true;
  if(prog.cinema.rayCloud)module.rayShader+=cloudRays(prog.cloud,prog.cinema);
  module.rayShader+=reflectionPath(prog.cinema,module.mats,roots,module.rayGradients,module.rayMedia,module.rayDeferred,solids,scatter,terminalDeep);
  if(module.rayDeep){
    if(!prog.cinema.rayEnvironment)module.rayShader+='\n@group(0) @binding(18) var ggxTable:texture_2d<f32>;\n';
    module.rayShader+=deepWGSL(prog.cinema,prog.rt.spots);
  }
  if(scatter)module.rayShader+=scatterWGSL(prog.cinema.rayScatterSteps,
    section('fn phase_k(','/*particle*/'),prog.rt.spots,prog.cinema.lights);
  if(surfaces.some(([,b])=>[...reach(b.mat.fns.surface)].some(f=>uses.get(f).rayParticle))){
    module.rayParticle=true;
    if(!scatter)module.rayShader+='\n'+section('fn phase_k(','/*particle*/');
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
function section(begin,end){
  const a=renderer.indexOf(begin),b=renderer.indexOf(end,a+1);
  if(a<0||b<a)throw Error('Missing shared shading section '+begin);
  return renderer.slice(a,b);
}
// Reuse the primary environment response verbatim. Screen-space ray
// bookkeeping belongs only to the primary pass. The probe, integration
// table and local light grids are the original renderer resources.
function indirectLighting(grid){
  const helpers=[
    '@group(0) @binding(18) var envMap:texture_2d<f32>;',
    '@group(0) @binding(19) var envSmp:sampler;',
    '@group(0) @binding(20) var ggxTable:texture_2d<f32>;',
    grid.replace('@group(1) @binding(6)','@group(0) @binding(21)')
      .replace('@group(1) @binding(7)','@group(0) @binding(22)')
      .replace(/\bradiance\b/g,'rayGrid').replace(/\btransport\b/g,'rayWeights'),
    section('fn probe_uv(','fn probe_dir('),
    section('fn env(','// Both the eye ray'),
    section('fn integrated(','// Elliptical GGX'),
    section('fn horizon_visibility(','// Phase approximation')
  ].join('\n');
  const body=section('// A single direction for the distant field','var c = s.glow_ + indirect')
    .replace(/^( +)if\s*\(SCREEN_RAYS\s*&&[\s\S]*?^\1\}/gm,'')
    .replace('irradiance(o.world, n)','irradiance(x, n)');
  if(/SCREEN_RAYS|rayData|rayWeight|\bo\./.test(body))throw Error('Unexpected raster dependency in environment shading');
  return {helpers,body};
}
export function secondaryDirect(lighting,spotSections,spots,sheets,media,grid){
  const indirect=grid?indirectLighting(grid):null;
  const lamps=section('@group(0) @binding(1) var<uniform> lamps','@group(0) @binding(2)')
    .replace('@binding(1)','@binding(13)').replace(spotSections,spots?'$1':'');
  const setup=section('let n = normalize(s.normal_); let n1','// A single direction for the distant field')
    .replace('let n = normalize(s.normal_);','').replace('let ng = normalize(o.normal);','');
  return [
    lighting,lamps,spectra,...(indirect?[indirect.helpers]:[]),
    section('fn pow5(','// Integrated GGX'),section('struct Liquid {','/*mapped*/'),
    section('fn filtered_width(','fn horizon_visibility('),
    `fn rayDirect(x:vec3f,n:vec3f,v:vec3f,s:S_core_Surface${indirect?',ng:vec3f':''})->vec3f{
      let sun=F[8].xyz;
      let count=u32(F[9].w);
      ${indirect?'':'if(count==0u && all(F[9].rgb==vec3f(0.0))){return vec3f(0.0);}'}
      let variance=0.0;
      ${setup}
      ${indirect?.body??''}
      var c=${indirect?'indirect*(saturate(s.ao_)*ambientField.a)':'vec3f(0.0)'};
      let nl=dot(n,sun);
      if((nl > -fringe || (coatWeight>0.0 && dot(top,sun)>0.0) || (wet>0.0 && dot(wn,sun)>0.0))
        && any(F[9].rgb>vec3f(0.0))${sheets?'':' && rayHit(x+sun*.0002,sun,1e12,true).w==0.0'}){
        c+=brdf(n,v,sun,viewCos,nl,lambert,f0,rough,coatWeight,finish,0.0,wrap,fuzz,layers)*F[9].rgb*3.14159265${sheets?'*rayTransmission(x+sun*.0002,sun,1e12)':''};
      }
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

// Use the raster surface gradient with the two explicit neighbouring
// height samples. WGSL quad derivatives are illegal in divergent BVH walks.
const heightGradient=section('fn relief(', '// GGX alpha is squared')
  .replace('p:vec3f, s:', 's:')
  .replace('let x=dpdx(p); let y=dpdy(p);','let x=rayWorldX; let y=rayWorldY;')
  .replace('let dx=dpdx(h); let dy=dpdy(h);','let dx=rayHeightX-h; let dy=rayHeightY-h;');
