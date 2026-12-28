// Compile-time only. All consumers see the same set of reachable materials,
// including shaders used only by dynamic placements. A cinema budget grants
// permission to evaluate a feature. It is not proof that the feature exists.
// Coverage follows the primary four-sample mask. A closed medium can opt in to a
// single-scattering source. Thin surfaces keep extinction only.
import {solarNodes,solarCharts} from './solar-disk.mjs';
import {normalGradient} from './normal-gradient.mjs';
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


// A coverage hole in deep water continues straight ahead. Only another
// transmitting material requires a finite interface, a continuation or a
// stack. Keep the layer modes in the same order as the WL dispatch.
export function planPath(cinema,materials,{gradients=false,solids=[],scatter=false,terminalDeep=true,forkMode='auto'}={}){
  const bounces=cinema.reflectionBounces??1,layers=cinema.reflectionLayers??0;
  const rough=cinema.rayRoughSamples,cloud=!!cinema.rayCloud;
  const masks=[],water=[],modes=new Map();
  let media=false,porous=false,slab=false,surfaceLayer=false;
  for(const [id,m] of materials){
    if(m.mask)masks.push(id);
    if(m.medium&&cinema.rayMedia){
      media=true;
      if(m.mask)porous=true;
      if(m.medium==='deep')water.push(id);
      else if(!solids.includes(id))slab=true;
      modes.set(id,m.twoSided?4:3);
    }else if(m.mask||m.blend){
      surfaceLayer=true;
      modes.set(id,m.twoSided?2:1);
    }
  }
  const deep=water.length>0,masked=masks.length>0,volumes=solids.length>0;
  const depth=volumes?cinema.rayMediumDepth:0;
  // Walk the general interface path unless a single terminal response
  // suffices. A cloud can contribute even when the mesh traversal misses.
  // With two segments and one sheet per segment the first interface
  // spends the only opportunity to fork. Both a reflected child and an
  // opaque continuation start on the last segment. A larger branch
  // budget cannot expose any additional paths in this case.
  const oneFork=slab&&bounces===2&&layers===1&&!rough&&!volumes;
  let strategy='general';
  if(bounces===1&&!layers&&!cloud)strategy='direct';
  else if(terminalDeep&&deep&&bounces===1&&!rough&&!cloud&&!slab&&!volumes&&!surfaceLayer)strategy='terminal';
  else if(volumes||rough&&media)strategy='stack';
  else if(media&&cinema.reflectionBranches&&!(forkMode==='inline'&&oneFork))strategy='branches';
  else if(media&&bounces>1)strategy='split';
  // A thin slab can end exactly at another interface or sheet. Reuse
  // the coincident hit only if a further interface can be consumed.
  const junction=slab&&(layers>1||deep);
  return {strategy,oneFork,cinema,bounces,layers,rough,cloud,media,gradients,solids,scatter,
    masks,water,modes,masked,porous,deep,depth,junction,contact:slab&&(junction||surfaceLayer),
    overlap:volumes&&cinema.rayOverlap,seeded:volumes&&cinema.rayOriginSolids,
    sky:media&&cinema.rayEnvironment,retain:deep&&bounces>1,
    // Without a directional change all open coverage ranks share one walk.
    single:masked&&bounces===1&&!media,
    // A delayed local response is only replayable with no footprint or medium.
    lazy:bounces>1&&!gradients&&!media};
}

// Compiler choices only. The reference harness can suppress each lowering.
// The author controls optical intent and explicit work bounds in WL.
const automaticSun=Object.freeze({analytic:true,scalar:true,groups:true});
export function planRays(prog,module,diags,{uses,reach,sampler,changes,mediaLets,terminalDeep,forkMode,generalFocus,solar=automaticSun,ex,ty}){
  const roots=new Map(),deps=new Set(),textures=new Set();
  for(const b of prog.batches)if(b.autoRay&&b.reachable)roots.set(b.mat.id,b);
  if(!roots.size)return;
  const drivers=[],vertexFns=new Set(),mediaFns=mediaLets&&new Set();
  const materials=new Map(),positions=new Set();
  const filtered=[],offsets=[],relief=[];
  let particle=false;
  const solids=[],scattering=new Set(),sheets=new Set(),water=new Set();
  const focus=new Set(),other=new Set();
  for(const [i,b] of roots){
    const m=module.mats[i],sub=[...reach(b.mat.fns.surface)];
    materials.set(i,m);
    const sheet=(m.blend||(!m.medium&&m.mask))&&prog.cinema.reflectionLayers;
    const medium=m.medium&&prog.cinema.rayMedia;
    const deep=medium&&m.medium==='deep';
    if(!m.medium&&sub.some(f=>uses.get(f).rayParticle))particle=true;
    if(m.bump)relief.push(i);
    const variance=deep&&sub.some(f=>uses.get(f).autoVariance);
    const offset=variance||m.bump||sub.some(f=>{
      const read=uses.get(f);
      return read.mipRead||read.tangentNormal||read.pbrSets?.size;
    });
    if(offset)offsets.push(i);
    if(offset||sub.some(f=>uses.get(f).rayFootprint))filtered.push(i);
    if(medium&&!deep&&prog.cinema.rayMediumDepth){
      const boundary=sub.flatMap(f=>uses.get(f).mediumWrites??[])
        .find(f=>f.name==='boundary'&&!disabledControl(f.name,f.value,mediaLets));
      const focusing=boundary&&!m.mask&&prog.cinema.reflectionLayers>=2&&sub.some(f=>
        uses.get(f).mediumWrites?.some(w=>w.name==='caustics'&&!disabledControl(w.name,w.value,mediaLets)));
      for(const f of sub)(focusing?focus:other).add(f);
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
    if((m.medium&&!medium)||m.display||(m.blend&&!sheet)||sub.some(f=>{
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
      if(m.displace){
        reach(b.mat.fns.displace,stage);
        for(const f of stage)positions.add(f);
      }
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
  // Bind only storage used by reachable secondary surface closures.
  // Keep the primary identifiers even when some buffers are raster-only.
  function cellSlots(stage){
    if(!module.cells)return [];
    const active=new Set([...stage].flatMap(f=>[...(uses.get(f).cells??[])]));
    return module.cells.flatMap((b,i)=>active.has(b.id)?[i]:[]);
  }
  const rayCells=cellSlots(deps);
  // Explicit radiance returns before dispatch. Only actual non-medium
  // closures count towards the proof that direct lighting can be omitted.
  const surfaces=[...roots].filter(([i])=>!materials.get(i).medium);
  const unlit=surfaces.length>0&&surfaces.every(([,b])=>uses.get(b.mat.fns.surface)?.onlyGlow===true);
  const receiver=surfaces.some(([,b])=>uses.get(b.mat.fns.surface)?.skipsBRDF!==true);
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
    if(receiver&&name==='caustics'&&focus.has(fn)&&!other.has(fn))continue;
    if(scatter&&(name==='scattering'||name==='phase')&&scattering.has(fn)&&!sheets.has(fn))continue;
    const effect=receiver&&name==='caustics'&&focus.has(fn)?
      'uses Medium.caustics only for smooth, closed, fully covered boundaries':
      scatter&&sheets.has(fn)&&(name==='scattering'||name==='phase')?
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
  const path=planPath(prog.cinema,materials,{gradients:filtered.length>0,solids,scatter,terminalDeep,forkMode});
  // Only lit reflected surfaces consume a bent solar connection. Limits
  // on the available interfaces are shared with the viewing path.
  path.focus=focus.size>0&&receiver;
  // The existing source_angle sets the extent of refracted sunlight.
  // Emit only for a reachable caustic connection and a possible aperture.
  if(path.focus&&prog.penumbra){
    path.sunDisk=solarNodes;
    if(!solar.legacyDisk)path.sunCharts=solarCharts;
  }
  // A complete air-to-air path must enter and leave. With only two
  // interfaces available its smooth probes have statically known length.
  const pair=path.focus&&path.layers===2;
  const simple=pair&&path.depth===1&&!path.overlap&&!path.rough&&!path.scatter;
  path.focusPair=pair&&!generalFocus;
  path.solarScalar=simple&&path.focusPair&&!!solar.scalar;
  path.solarGroups=path.focus&&!!solar.groups;
  // Keep the same derivative method in the general and paired walks.
  if(simple&&solar.analytic&&!path.gradients&&!path.porous&&!path.deep){
    let calls=0,spatial=false;
    const slopes=solids.map(id=>{
      const stats={};
      const fn=normalGradient(roots.get(id).mat.fns.surface,{ex,ty,bindLiterals:solar.bindings!==false},'solarSlope'+id,stats);
      if(stats.fallback){
        const {sp,scope,reason}=stats.fallback;
        (path.solarFallbacks??=[]).push({material:materials.get(id).name,reason,scope,
          ...(sp?diags.pos(sp):{})});
      }
      spatial||=stats.spatialConstant===false;
      calls+=stats.calls??0;
      return [id,fn];
    });
    if(slopes.every(([,fn])=>fn)){
      path.slopes=slopes;
      if(calls)path.differentiatedCalls=calls;
      // A point source, a varying normal and a complete air-to-air pair.
      // Planar normals cannot create a smooth fold. Preserve remote seeds.
      if(spatial&&!path.sunDisk&&prog.cinema.raySunPaths>=9&&solar.guided!==false)
        path.guided=true;
    }
  }
  // Only proven closures can be expanded. Unproved materials and the
  // original finite-difference lowering retain their regular function calls.
  if(path.differentiatedCalls&&solar.bindings!==false)
    path.primalRoots=new Set(solids.map(id=>roots.get(id).mat.fns.surface));
  let deform;
  if(drivers.length){
    const fields=fieldBases(vertexFns),cells=cellSlots(vertexFns);
    deform={ids:drivers,displaced:drivers.filter(i=>materials.get(i).displace),
      varying:drivers.some(i=>materials.get(i).varying),changes:changes(vertexFns)};
    if(fields.length)Object.assign(deform,{fields,positionFields:fieldBases(positions)});
    if(cells.length)Object.assign(deform,{cells,positionCells:cellSlots(positions)});
  }
  // Area partitioning reuses the existing solid BVH builder. Deforming
  // vertex programs need its original median depth bound. Runtime checks
  // the actual primitive count, which can change on each draw.
  // Repeated local searches revisit the same small part of the scene.
  // Separating wide faces from tight clusters pays for the area scan.
  // A compact tree already folds inner nodes into leaf groups. Keep
  // the median build there. The bound is two 64-byte nodes per face,
  // the same 4 KiB read-only working set used by cinema's groupLeaves.
  const compact=2*64*prog.cinema.rayTriangles<=4096;
  const repeated=path.guided&&path.solarGroups&&(solar.area??!compact);
  const forkArea=(path.strategy==='branches'&&path.oneFork||repeated)&&!deform&&forkMode!=='median';
  return {path,materials,deps,vertexFns,deform,particle,unlit,forkArea,
    sampled,rayCells,ids,filters,labels,filtered,offsets,relief};
}

// Only emitted by the compiler inspection report. Do not put author
// spelling, diagnostic names or strategy labels into the runtime payload.
export function describeRays(prog,{path,materials,particle,deform,forkArea,sampled,rayCells,ids}){
  const authored=prog.main.decls.find(d=>d.k==='cinema')?.value??{};
  const config=path.cinema,derived={};
  for(const name of ['rayMaterials','rayMedia']){
    if(!Object.hasOwn(authored,name)&&config[name]===true)derived[name]=true;
  }
  const budgets={};
  for(const name of ['rayTriangles','reflectionLayers','reflectionBounces','reflectionBranches',
    'rayMediumDepth','rayOriginSolids','rayRoughSamples','rayScatterSteps','raySunPaths']){
    if(Object.hasOwn(authored,name))budgets[name]=authored[name];
  }
  return {reflection:authored.reflection,derived,budgets,strategy:path.strategy,
    ...(path.oneFork?{singleFork:true}:{}),...(forkArea?{areaPartition:true}:{}),
    materials:[...materials.values()].map(m=>m.name),
    ...(path.solarFallbacks?{solarFallbacks:path.solarFallbacks}:{}),
    features:{...(path.guided?{solarSearch:'guided'}:{}),...(path.differentiatedCalls?{solarHelperCalls:path.differentiatedCalls}:{}),
      ...(path.sunCharts?{solarDiskMaxSamples:path.sunDisk*2,solarDiskTransition:path.sunCharts}:{}),
      ...(path.sunDisk?{solarDiskSamples:path.sunDisk}:{}),...(path.slopes?{solarDifferentials:true}:{}),...(path.focus?{solarCaustics:true,pairedProbes:path.focusPair}:{}),deep:path.deep,media:path.media,cloud:path.cloud,particle,scatter:path.scatter,
      gradients:path.gradients,displacement:!!deform?.displaced.length},
    resources:{fieldSources:new Set([...sampled,...(deform?.fields??[])]).size,
      storageSlots:new Set([...rayCells,...(deform?.cells??[])]).size,textures:ids.length}};
}
