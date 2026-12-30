import {gpuPrograms} from './programs.js';
import {cloudTree,cloudBuilder} from './ray-cloud.js';
import {topologyCache} from './ray-geometry.js';
import {rayDeformer} from './ray-deform.js';

/*uniformnodes:start*/// Repeated walks of a small immutable tree can use a uniform binding.
// Reserve space for the declared maximum, including future animation.
// Keep storage for GPU writers and consumers that require storage layouts.
export function uniformRayNodeCount(meta,limits){
  const c=meta.cinema,n=c?.rayTriangles;
  if(!meta.rayLeafGroups||!meta.layout?.ray_colors||!meta.rayMedia||
      !Number.isInteger(n)||n<1||n>32||!(c.raySunPaths>1/*sunrepeat:start*/||meta.raySolarCharts/*sunrepeat:end*/)||!c.reflectionLayers||!c.rayMediumDepth||
      meta.rayDeform||meta.rayResidency||c.rayHitCache||c.rayRoughSamples||
      c.rayOriginSolids||c.rayScatterSteps||c.rayCloud)return 0;
  const count=n*2;
  if(limits&&!(limits.maxUniformBufferBindingSize>=count*64&&limits.maxUniformBuffersPerShaderStage>=6))return 0;
  return count;
}

/*uniformnodes:end*//*pageplans:start*/// Keep only tree connectivity for recurring rigid layouts. No geometry,
// materials, GPU resources or references into Wasm survive a page eviction.
// Every leaf and inner bound is repacked by the normal refit algorithm.
export function residentPartitions(stats,endpoints,byteLimit=2*1024*1024){
  const plans=[];
  const stride=13; // placement including batch, source offset, signed index count
  stats.rayPlanBytes=stats.rayPlanHits=0;
  function matches({key},list){
    if(key.length!==stride*list.length)return false;
    let i=0;
    for(const m of list){
      if(key[i++]!==m.indices.byteOffset||key[i++]!==m.indices.length*(m.material==null?-1:1))return false;
      for(let j=0;j<11;j++)if(key[i++]!==m.pose[j])return false;
    }
    return true;
  }
  function remember(list,order,cache){
    const cost=4*(stride*list.length+2*order.length-1);
    if(cost>byteLimit)return;
    const key=new Int32Array(stride*list.length);
    let i=0;
    for(const m of list){
      key[i++]=m.indices.byteOffset;
      key[i++]=m.indices.length*(m.material==null?-1:1);
      key.set(m.pose,i);i+=11;
    }
    const links=new Uint32Array(order.length-1);
    i=0;
    for(let k=16;k<cache.rows.length;k+=16)if(!cache.rows[k+15])links[i++]=cache.rows[k+3];
    while(plans.length>=8||stats.rayPlanBytes+cost>byteLimit)stats.rayPlanBytes-=plans.pop().cost;
    plans.unshift({key,order,links,cost,limit:cache.limit});
    stats.rayPlanBytes+=cost;
  }
  function recall(list){
    const index=plans.findIndex(p=>matches(p,list));
    if(index<0)return;
    const plan=plans[index],{order,links,limit}=plan;
    const rows=new Float32Array(order.length*32);
    rows[0]=order.length*2;rows[1]=1;
    let face=0;
    for(const m of list){
      const kind=m.material==null?1:2;
      for(let j=0;j<m.indices.length;j+=3,face++){
        const k=order[face];
        rows[k+3]=face;rows[k+15]=kind;
      }
    }
    let inner=0,faces=0;
    for(let k=16;k<rows.length;k+=16){
      if(rows[k+15]===0)rows[k+3]=links[inner++];
      else if(rows[k+15]===2)rows[k+13]=faces++;
    }
    const corners=faces&&new Float32Array(faces*28);
    const cache=topologyCache(list,rows,corners,order,endpoints,/*moving:start*/null,/*moving:end*/limit);
    if(!cache.update(list))return;
    if(index)plans.unshift(...plans.splice(index,1));
    stats.rayPlanHits++;
    return cache;
  }
  return {remember,recall,clear(){plans.length=stats.rayPlanBytes=0;}};
}
/*pageplans:end*//*projection:start*/// Internal records use a.xyz and b.xyz for the AABB and a.w for the
// escape index. The remaining b.w and c.xyzw can bound one extra axis.
// Recompute after each CPU refit using the exact f32 endpoints uploaded.
export function fitRaySlabs(rows){
  let fitted=0;
  for(let k=16;k<rows.length;k+=16){
    if(rows[k+15])continue;
    rows[k+7]=rows[k+8]=rows[k+9]=rows[k+10]=rows[k+11]=0;
    const end=16*rows[k+3],span=(end-k)/16;
    if(span<5||span>63)continue;
    let area=0,nx=0,ny=0,nz=0;
    for(let i=k+16;i<end;i+=16)if(rows[i+15]){
      const ux=rows[i+4]-rows[i],uy=rows[i+5]-rows[i+1],uz=rows[i+6]-rows[i+2];
      const vx=rows[i+8]-rows[i],vy=rows[i+9]-rows[i+1],vz=rows[i+10]-rows[i+2];
      const x=uy*vz-uz*vy,y=uz*vx-ux*vz,z=ux*vy-uy*vx;
      const a=x*x+y*y+z*z;
      if(a>area){area=a;nx=x;ny=y;nz=z;}
    }
    if(area===0)continue;
    // Use the largest triangle for the direction only. A plane fitted
    // to that triangle alone would cut off noncoplanar descendants.
    const s=1/Math.sqrt(area);
    nx=Math.fround(nx*s);ny=Math.fround(ny*s);nz=Math.fround(nz*s);
    let lo=Infinity,hi=-Infinity,extent=1;
    for(let i=k+16;i<end;i+=16)if(rows[i+15]){
      for(let j=i;j<i+12;j+=4){
        const x=rows[j],y=rows[j+1],z=rows[j+2],h=x*nx+y*ny+z*nz;
        extent=Math.max(extent,Math.abs(x),Math.abs(y),Math.abs(z));
        lo=Math.min(lo,h);hi=Math.max(hi,h);
      }
    }
    const pad=extent*.000003;
    rows[k+7]=lo-pad;
    rows[k+8]=nx;rows[k+9]=ny;rows[k+10]=nz;
    rows[k+11]=hi+pad;
    fitted++;
  }
  return fitted;
}

/*projection:end*//*opaquehdr:start*/// With ordinary opaque surfaces, main has already shaded all local
// lights. Keep separate optical, transmission and overlay paths intact.
// Use the same predicate for standalone builds and native ES modules.
export function opaqueCinema(meta){
  const c=meta.cinema;
  return !!c&&!meta.emptyDepth&&(!meta.output||meta.output==='scene')&&!meta.transparent&&
    !c.oit&&!meta.cloud&&!meta.reflection&&!meta.layout?.ray_colors&&!meta.rayShader&&
    !meta.rayImages&&!meta.rayCells&&!meta.rayDeform&&!meta.rayMedia&&!meta.raySolarDisk&&
    !meta.raySolarRound&&!c.rayCloud&&!c.rayHitCache&&!c.rayMaterials&&!c.reflectionLayers&&
    !(c.reflectionBounces>1)&&!!meta.materials?.length&&
    meta.materials.every(m=>m.entry?.fs&&!m.display&&!m.medium&&!m.blend&&!m.reflect);
}

/*opaquehdr:end*/// Optional HDR pipeline, inserted before the stock bloom, atmospheric
// volumes, display surfaces and output transfer function.
export function cinemaMaterialPass(m,i,oit){
  if(m.display||m.medium||!m.entry.fs||(m.blend&&!oit))return null;
  return {vertex:m.blend?m.entry.vs:'motion_vs_'+i,fragment:(m.blend?'translucent_':'motion_fs_')+i};
}
export async function createCinema({dev,meta,mod,B,pipes,needed,g0,gMain,vbl,rays,smp,black,tex,environment,dirty,foldGrade=false}){
  const programs=gpuPrograms(dev);
  const cfg={gi:0,reflection:0,contact:0,scatter:0,shutter:0,focus:5,aperture:0,flare:0,taa:0,
    exposure:0,contrast:1,saturation:1,oit:false,...meta.cinema};
  /*solarround:start*/cfg.roundSolar=meta.raySolarRound;
  /*solarround:end*//*uniformnodes:start*/cfg.uniformNodes=uniformRayNodeCount(meta,dev.limits);
  /*uniformnodes:end*//*deeprays:start*/if(meta.rayDeep)cfg.rayDeep=true;
  /*deeprays:end*//*cloudrays:start*/if(cfg.rayCloud)cfg.rayAdditive=meta.cloud.additive!==false;
  /*cloudrays:end*//*profile:start*/cfg.emptyDepth=meta.emptyDepth;
  // Only a static display transform is needed. Keep the last linear
  // frame for snapshots and transitions to the general temporal path.
  /*opaquehdr:start*/cfg.opaque=opaqueCinema(meta)&&!rays;
  /*opaquehdr:end*/const colorOnly=()=>/*opaquehdr:start*/(/*opaquehdr:end*/meta.emptyDepth/*opaquehdr:start*/||
    (cfg.opaque&&hasSolid&&!hasOIT&&stats.extraLights===0))/*opaquehdr:end*/&&!cfg.gi&&!cfg.reflection&&!cfg.contact&&!cfg.scatter&&
    !cfg.shutter&&!cfg.aperture&&!cfg.flare&&!cfg.taa&&!cfg.exposure&&cfg.contrast===1&&cfg.saturation===1;
  /*profile:end*/const limits={gi:[0,1],reflection:[0,1],contact:[0,1],scatter:[0,1],shutter:[0,2],focus:[.001,62000],
    aperture:[0,48],flare:[0,2],taa:[0,.98],exposure:[-12,12],contrast:[.25,4],saturation:[0,3]};
  const G=GPUBufferUsage, X=GPUTextureUsage, hdr='rgba16float';
  const storage=(size,extra=0)=>dev.createBuffer({size,usage:G.STORAGE|G.COPY_DST|extra});
  const uniform=(size,extra=0)=>dev.createBuffer({size,usage:G.UNIFORM|G.COPY_DST|extra});
  const binding=buffer=>({buffer});
  const prior=uniform(64,G.COPY_SRC), priorObjects=storage(B.insts.size,G.COPY_SRC), params=uniform(/*hitcache:start*/cfg.rayHitCache?112:/*hitcache:end*/96);
  const motionLayout=dev.createBindGroupLayout({entries:[
    {binding:5,visibility:GPUShaderStage.VERTEX,buffer:{}},
    {binding:6,visibility:GPUShaderStage.VERTEX,buffer:{type:'read-only-storage'}}
  ]});
  const poses=dev.createBindGroup({layout:motionLayout,entries:[
    {binding:5,resource:binding(prior)},{binding:6,resource:binding(priorObjects)}
  ]});
  const sceneLayout=dev.createPipelineLayout({bindGroupLayouts:[g0,gMain]});
  const auxLayout=dev.createPipelineLayout({bindGroupLayouts:[g0,gMain,motionLayout]});
  const sum={srcFactor:'one',dstFactor:'one',operation:'add'};
  const add={color:sum,alpha:sum};
  let hasOIT=!!(cfg.oit&&meta.cloud),hasSolid=false;
  // Observe each root before post validation can suspend or a later call
  // can throw synchronously. Join the original promises below so source
  // diagnostics still take priority and pipeline failures still propagate.
  const ready=[],observe=()=>{};
  function track(job){job.catch(observe);ready.push(job);}
  function ensureOpen(){if(programs.closed)throw Error('Device lost during cinema setup');}
  for(const i of needed)track(material(i));
  async function material(i){
    const m=meta.materials[i];
    const pass=cinemaMaterialPass(m,i,cfg.oit);
    if(!pass)return;
    const oit=!!m.blend;
    if(oit)hasOIT=true;else hasSolid=true;
    const targets=oit?[{format:hdr,blend:add},{format:'r16float',blend:add}]:
      [{format:hdr},{format:hdr},{format:'rgba8unorm'}];
    pipes[i].cinema=await programs.createRenderPipelineAsync({
      layout:oit?sceneLayout:auxLayout,
      vertex:{module:mod,entryPoint:pass.vertex,buffers:vbl},
      fragment:{module:mod,entryPoint:pass.fragment,targets},
      primitive:{cullMode:m.twoSided?'none':'back'},multisample:{count:4},
      depthStencil:{format:'depth32float',depthWriteEnabled:false,depthCompare:oit?'greater':'greater-equal'}
    });
  }
  const varying=!!meta.rayDeform?.varying;
/*seam:start*/  // Keep shared endpoints bit-identical at every ray depth. Changing the
  // intersection test must not change the screen-space fallback order.
/*seam:end*/  const endpoints=!!(cfg.reflectionBounces>1||cfg.reflectionLayers/*cloudrays:start*/||cfg.rayCloud/*cloudrays:end*//*seam:start*/||meta.layout.ray_colors/*seam:end*/);
  const post=programs.createShaderModule({code:'const packedRays='+rays+';\n'+cinemaShader(meta.rayShader,meta.rayGradients,varying,cfg,meta.rayMedia,meta.rayDeferred/*raydust:start*/,meta.rayParticle/*raydust:end*//*seam:start*/,endpoints/*seam:end*/)});
  const e=(await programs.compilationInfo(post)).messages.filter(w=>w.type==='error');
  if(e.length)throw Error('cinema WGSL: '+e.map(w=>w.lineNum+' '+w.message).join('\n'));
  ensureOpen();
  const schedule=['sources','bounce','transport','temporal','lens'];
  if(meta.rayShader)schedule.push('relay');
  // Identical layouts for all full-screen passes. Distinct read and write
  // views, including the two history images. No read-after-write aliases.
  const frag=GPUShaderStage.FRAGMENT;
  /*raycells:start*/let baseEntries;
  /*raycells:end*//*cloudrays:start*/const tree=cfg.rayCloud&&cloudTree(meta.cloud);
  /*cloudgaps:start*/if(tree)tree.gaps=!!cfg.rayCloudGaps;
  /*cloudgaps:end*/const cloudBuffer=tree&&storage(tree.bytes);
  /*cloudrays:end*//*hitcache:start*/let hitEntries;
  /*hitcache:end*/const layout=dev.createBindGroupLayout({entries:/*hitcache:start*/hitEntries=/*hitcache:end*//*raycells:start*/baseEntries=/*raycells:end*/[
    {buffer:{}},{buffer:{}},{sampler:{}},...Array.from({length:8},()=>({texture:{}})),
    {buffer:{type:'read-only-storage'}},{buffer:{type:'read-only-storage'}},{buffer:{}},{buffer:{}},{buffer:/*uniformnodes:start*/cfg.uniformNodes?{}:/*uniformnodes:end*/{type:'read-only-storage'}},
    ...(meta.rayShader?[{buffer:{type:'read-only-storage'}},{buffer:{}}]:[]),
    ...(/*deeprays:start*/environment?.length===1?[{texture:{}}]:/*deeprays:end*/environment?[{texture:{}},{sampler:{}},{texture:{}},
      ...environment.slice(3).map(()=>({texture:{viewDimension:'3d'}}))]:[])
  ].map((r,binding)=>({...r,binding,visibility:frag}))/*rayfields:start*/
    .concat(meta.rayFields?[{binding:23,buffer:{type:'read-only-storage'},visibility:frag}]:[])/*rayfields:end*//*cloudrays:start*/
    .concat(tree?[{binding:24,buffer:{type:'read-only-storage'},visibility:frag}]:[])/*cloudrays:end*/});
  // The material group shares the texture bank's views and samplers
  // with raster passes. Only the reachable secondary union is bound here.
  const refs=meta.rayImages;
  const imageLayout=refs&&dev.createBindGroupLayout({entries:[
    ...refs.ids.map(()=>({texture:{}})),...refs.filters.map(()=>({sampler:{}}))/*raylabels:start*/,
    ...(refs.labels?[{texture:{viewDimension:'2d-array'}},{sampler:{}}]:[])/*raylabels:end*/
  ].map((r,binding)=>({...r,binding,visibility:frag}))});
  const activeImages=refs&&new Set();
  let imageGroup;
  function bindImages(views,samplers/*raylabels:start*/,labels=[]/*raylabels:end*/){
    const resources=[...refs.ids.map(id=>views[id]),...refs.filters.map(id=>samplers[id])/*raylabels:start*/,...labels/*raylabels:end*/];
    imageGroup=dev.createBindGroup({layout:imageLayout,entries:resources.map((resource,binding)=>({resource,binding}))});
    if(screen)for(const item of screen.stages)item[3]=imageGroup;
  }
  const pipelineLayout=dev.createPipelineLayout({bindGroupLayouts:refs?[layout,imageLayout]:[layout]});
  /*raycells:start*/// Only the direct lighting pass consults the tile index (binding 12).
  // Material passes share the BVH and lights, plus the active kernel outputs.
  const cells=meta.rayCells;
  const rayStage=name=>cells&&(name==='transport'||name==='bounce'||name==='relay');
  const rayLayout=cells&&dev.createBindGroupLayout({entries:baseEntries.filter(e=>e.binding!==12)});
  const cellLayout=cells&&dev.createBindGroupLayout({entries:cells.map((_,binding)=>({
    binding,visibility:frag,buffer:{type:'read-only-storage'}
  }))});
  const cellPipeline=cells&&dev.createPipelineLayout({bindGroupLayouts:refs?[rayLayout,imageLayout,cellLayout]:[rayLayout,cellLayout]});
  const cellGroups=cells&&[],cellSlot=refs?4:3;
  let cellGroup;
  function bindStorage(views,mask){
    // A kernel alternates two buffers. Mask only the reachable inputs
    // so changes in unrelated primary slots do not create new groups.
    let key=0;
    for(const i of cells)key|=mask&(1<<i);
    let next=cellGroups[key];
    if(!next){
      const entries=cells.map((i,binding)=>({binding,resource:{buffer:views[i]}}));
      next=cellGroups[key]=dev.createBindGroup({layout:cellLayout,entries});
      stats.rayStorageBindings++;
    }
    if(next===cellGroup)return;
    cellGroup=next;
    stats.rayStorageSwitches++;
    if(screen)for(const item of screen.cellStages)item[cellSlot]=next;
  }
  /*raycells:end*/const effects={};
  for(const name of schedule)track(programs.createRenderPipelineAsync({
    layout:/*raycells:start*/rayStage(name)?cellPipeline:/*raycells:end*/pipelineLayout,vertex:{module:post,entryPoint:'full'},fragment:{module:post,entryPoint:name,targets:[{format:hdr}]}
  }).then(p=>{effects[name]=p;}));
  /*sundisk:start*/// One shader, two constant-folded pipelines. With a zero angular
  // diameter the disk estimator, including its extra differential probes,
  // must not affect rounding in the original directional solution.
  if(meta.raySolarDisk)for(const name of ['transport','relay','bounce']){
    track(programs.createRenderPipelineAsync({
      layout:/*raycells:start*/rayStage(name)?cellPipeline:/*raycells:end*/pipelineLayout,
      vertex:{module:post,entryPoint:'full'},
      fragment:{module:post,entryPoint:name,constants:{solarDiskActive:0},targets:[{format:hdr}]}
    }).then(p=>{effects[name+'Point']=p;}));/*sunchart:start*/
    // The normal variant handles every orientation. Outside the overlap
    // a constant-folded pipeline removes the blend and extra iterations.
    if(meta.raySolarCharts)track(programs.createRenderPipelineAsync({
      layout:/*raycells:start*/rayStage(name)?cellPipeline:/*raycells:end*/pipelineLayout,
      vertex:{module:post,entryPoint:'full'},
      fragment:{module:post,entryPoint:name,constants:{solarChartActive:0},targets:[{format:hdr}]}
    }).then(p=>{effects[name+'Fixed']=p;}));/*sunchart:end*/
  }
  /*sundisk:end*//*hitcache:start*/// Keep the normal pipeline available even on devices that can
  // compile this variant. Its targets may outgrow the binding limit later.
  let hitLayout,hitPipeline,hitReason;
  if(cfg.rayHitCache){
    const entries=hitEntries.filter(e=>!meta.rayCells||e.binding!==12);
    const slots=entries.filter(e=>e.buffer?.type==='read-only-storage').length+(meta.rayCells?.length??0)+2;
    if(!meta.rayShader||!cfg.rayMaterials||cfg.reflectionBounces>1||cfg.reflectionLayers||
       cfg.rayRoughSamples||cfg.rayMediumDepth||meta.rayMedia||meta.rayDeform)hitReason='ineligible';
    else if(slots>dev.limits.maxStorageBuffersPerShaderStage||dev.limits.maxBindingsPerBindGroup<27)hitReason='binding-limit';
    else{
      hitLayout=dev.createBindGroupLayout({entries:entries.concat([25,26].map(binding=>({
        binding,buffer:{type:'storage'},visibility:frag
      })))});
      const groups=[hitLayout];
      if(refs)groups.push(imageLayout);
      /*raycells:start*/if(cells)groups.push(cellLayout);
      /*raycells:end*/const module=programs.createShaderModule({code:'const packedRays='+rays+';\n'+cinemaShader(meta.rayShader,
        meta.rayGradients,varying,{...cfg,cacheVariant:true},meta.rayMedia,meta.rayDeferred/*raydust:start*/,meta.rayParticle/*raydust:end*//*seam:start*/,endpoints/*seam:end*/)});
      track(programs.createRenderPipelineAsync({layout:dev.createPipelineLayout({bindGroupLayouts:groups}),
        vertex:{module,entryPoint:'full'},fragment:{module,entryPoint:'transport',targets:[{format:hdr}]}
      }).then(p=>{hitPipeline=p;}));
    }
  }
  /*hitcache:end*/await Promise.all(ready);
  ready.length=0;
  ensureOpen();
  const stats={history:0,restoredHistory:0,historyDownloads:0,historyBytes:0,historyDrops:0,frames:0,extraLights:0,droppedEntries:0,peakTile:0,bytes:0,passes:0,oit:hasOIT};
  /*raycells:start*/if(cells)stats.rayStorageBindings=stats.rayStorageSwitches=0;
  /*raycells:end*/const maxLights=4096,planes=8;
  const table=meta.cinemaLights;
  const authored=table&&new Float32Array(table.capacity*8);
  let lightRevision=0;
  Object.assign(stats,{peakCandidates:0,overflowTiles:0,overflowEntries:0,lightBins:0,lightUploads:0});
  // Independent of the camera. Off-screen hits can lie outside every
  // screen tile even when a lamp contributes to their reflected image.
  const spaceBins=meta.rayShader&&new Float32Array(8+3*32*(maxLights/32)/*lightwords:start*/+96*4/*lightwords:end*/);
  const lamps=storage(maxLights*32+(spaceBins?.byteLength??0));
  let lightData=new Float32Array(),next=0,lastTime=-Infinity,jitter=[0,0],screen;
  /*hitcache:start*/const hits=cfg.rayHitCache&&hitStore(dev,stats,hitPipeline,hitLayout,hitReason,storage);
  /*hitcache:end*/const reset=()=>{/*hitcache:start*/if(hits)hits.invalidate();/*hitcache:end*/stats.history=stats.restoredHistory=0;next=0;lastTime=-Infinity;jitter=[0,0];dirty();};
  function checkPatch(patch){
    for(const [k,v] of Object.entries(patch)){
      if(!Object.hasOwn(limits,k)||!Number.isFinite(v)||v<limits[k][0]||v>limits[k][1])throw RangeError('cinema.'+k);
    }
  }
  function set(patch){
    checkPatch(patch);
    // A shutter-only snapshot carries poses but no temporal texture.
    if(stats.restoredHistory&&!stats.history&&!cfg.taa&&patch.taa)reset();
    /*hitcache:start*/if(hits&&Object.keys(patch).some(k=>cfg[k]!==patch[k]))hits.invalidate();
    /*hitcache:end*/Object.assign(cfg,patch);/*profile:start*/
    if(screen?.expand&&!colorOnly())screen.expand();
    /*profile:end*/dirty();
  }
  function commitLights(data){
    stats.extraLights=data.length/8;/*opaquehdr:start*/
    // Host edits, WL-owned lamps and snapshot restoration all land here.
    if(screen?.expand&&!colorOnly())screen.expand();/*opaquehdr:end*/
    if(data.length){dev.queue.writeBuffer(lamps,0,data);stats.lightUploads++;}
    if(spaceBins&&data.length>8*32){
      const bytes=lightSpace(spaceBins,data);
      dev.queue.writeBuffer(lamps,maxLights*32,spaceBins.buffer,0,bytes);
      stats.rayLightBins=(stats.rayLightBins??0)+1;
    }
    lightData=data;lightRevision++;dirty();
  }
  function lights(values){
    if(table)throw Error('cinema lights are owned by the WL program');
    if(!Array.isArray(values)||values.length>maxLights)throw RangeError('expected <=4096 cinema lights');
    const data=new Float32Array(values.length*8);
    for(let i=0;i<values.length;i++){
      const {position:p,color:c,radius:r}=values[i],n=i*8;
      if(p?.length!==3||c?.length!==3||!(Math.fround(r)>0)||!Number.isFinite(r)||!p.every(Number.isFinite)
        ||!c.every(x=>Number.isFinite(x)&&x>=0))throw RangeError('cinema light '+i);
      data.set(p,n);data[n+3]=r;data.set(c,n+4);
    }
    if(!data.every(Number.isFinite))throw RangeError('cinema light outside f32 range');
    commitLights(data);
  }
  // Compare the active prefix, including its length. An edit to the WL
  // state alone must invalidate a still frame before the redraw check.
  function syncLights(f32,i32){
    const n=i32[table.count>>2],start=table.addr>>2;
    if(n<0||n>table.capacity)throw RangeError('cinema.lightCount '+n+' outside 0..'+table.capacity);
    const words=n*8;
    if(words===lightData.length){
      let i=0;
      while(i<words&&f32[start+i]===authored[i])i++;
      if(i===words)return;
    }
    for(let i=0;i<n;i++){
      const k=start+i*8;
      if(!(f32[k+3]>0)||f32[k+4]<0||f32[k+5]<0||f32[k+6]<0)
        throw RangeError('cinema light '+i+' requires positive radius and nonnegative RGB');
      for(let j=0;j<8;j++)if(!Number.isFinite(f32[k+j]))throw RangeError('non-finite cinema light '+i);
    }
    authored.set(f32.subarray(start,start+words));
    commitLights(authored.subarray(0,words));
  }
  function binLights(F){
    // The screen projection and source table are the only bin inputs.
    if(screen.revision===lightRevision&&F[31]===screen.near){
      let i=0;
      while(i<16&&F[i]===screen.camera[i])i++;
      if(i===16)return;
    }
    screen.revision=lightRevision;screen.near=F[31];screen.camera.set(F.subarray(0,16));
    const words=fillLightClusters(screen,F,lightData,stats);
    if(words){
      dev.queue.writeBuffer(screen.tiles,0,screen.indices,0,words);
      stats.lightBins++;
    }
  }
  // Flatten a binary tree in depth-first order. Interior nodes store a skip
  // index so rays have a fixed register footprint even for deep hierarchies.
  const capacity=meta.cinema.rayTriangles??8192;
  const geometryBuffer=/*uniformnodes:start*/cfg.uniformNodes?uniform(cfg.uniformNodes*64):/*uniformnodes:end*/storage(Math.max(1,2*capacity)*64);
  const faceWords=varying?40:28;
  const attributesBuffer=meta.rayShader&&storage(capacity*faceWords*4);
  const deform=meta.rayDeform&&await rayDeformer(dev,B,meta.rayDeform,capacity,geometryBuffer,attributesBuffer,rayFaceType(varying),stats,endpoints);
  ensureOpen();
  const reuseTopology=true;/*pageplans:start*/
  const partitions=reuseTopology&&meta.rayResidency&&!meta.rigs&&!meta.rayDeform?residentPartitions(stats,endpoints):null;/*pageplans:end*/
  let objects=[],cached,geometryReady=false;
  stats.rayReuses=stats.rayCacheBytes=stats.rayBuilds=stats.rayPartitions=0;
  function publishGeometry(list,rows,corners){
    stats.rayBuilds++;/*hitcache:start*/if(hits)hits.invalidate();/*hitcache:end*//*projection:start*/
    if(cfg.rayRoughSamples&&cfg.rayMediumDepth&&cfg.reflectionLayers&&endpoints&&!deform)
      stats.raySlabs=fitRaySlabs(rows);/*projection:end*/
    stats.rayTriangles=rows.length>>5;
    /*leafgroups:start*/if(meta.rayLeafGroups){
      // Capacity and triangle accounting use the complete two-record
      // reservation. Only upload the populated prefix to the same buffer.
      stats.rayPrunedNodes=(rows.length>>4)-rows[0];
      if(stats.rayPrunedNodes)rows=rows.subarray(0,rows[0]*16);
    }
    /*leafgroups:end*/stats.rayCacheBytes=cached?.bytes??0;
    if(refs){
      activeImages.clear();
      for(const obj of list)if(obj.material!=null)
        for(const id of meta.materials[obj.material].textures??[])activeImages.add(id);
    }
    if(corners)dev.queue.writeBuffer(attributesBuffer,0,corners);
    dev.queue.writeBuffer(geometryBuffer,0,rows);geometryReady=true;dirty();
  }
  function geometry(list){
    if(meta.layout.ray_colors)throw Error('WL radiance owns secondary geometry');
    syncGeometry(list);
  }
  function syncGeometry(list){
    if(!Array.isArray(list))throw TypeError('Expected an array of ray meshes');
    if(cached?.update(list)){
      stats.rayReuses++;
      return publishGeometry(list,cached.rows,cached.corners);
    }/*pageplans:start*/
    const recalled=partitions?.recall(list);
    if(recalled){
      cached=recalled;
      return publishGeometry(list,cached.rows,cached.corners);
    }/*pageplans:end*/
    const tris=[];
    let faces=0;
    for(const {positions,indices,radiance,offset=[0,0,0],material,tint,attributes/*volume:start*/,volume/*volume:end*/} of list){
      if(!positions?.length||positions.length%3||!indices?.length||indices.length%3||
        radiance?.length!==3||offset?.length!==3||!radiance.every(x=>Number.isFinite(x)&&x>=0&&x<=62000)||
        !offset.every(Number.isFinite)||tris.length+indices.length/3>capacity)throw RangeError('Invalid ray geometry or capacity exceeded');
      const at=i=>{
        if(!Number.isInteger(i)||i<0||i*3>=positions.length)throw RangeError('Invalid triangle index');
        const p=offset.map((x,j)=>positions[i*3+j]+x);
        if(!p.every(x=>Number.isFinite(x)&&Math.abs(x)<1e15))throw RangeError('Invalid vertex');
        return p;
      };
      for(let j=0;j<indices.length;j+=3){
        const a=at(indices[j]),b=at(indices[j+1]),c=at(indices[j+2]);
        const lo=a.map((v,i)=>Math.min(v,b[i],c[i])),hi=a.map((v,i)=>Math.max(v,b[i],c[i]));
        const face={a,b,c,lo,hi,radiance,rank:tris.length};
        if(material!=null){
          face.detail={material,tint,attributes,indices,j/*volume:start*/,volume/*volume:end*/};
          faces++;
        }
        tris.push(face);
      }
    }
    const rows=new Float32Array(Math.max(1,2*tris.length)*16);
    const corners=faces&&new Float32Array(faces*faceWords);
    const rest=deform&&[],levels=deform&&[];
    const order=reuseTopology&&meta.layout.ray_colors&&!deform&&tris.length>=128&&new Uint32Array(tris.length);
    /*leafgroups:start*/// A flat scan is bounded by the original tree's 4 KiB footprint.
    // Keep binary topology for every consumer that retains node indices,
    // refits bounds, projects slabs or enumerates potential beam blockers.
    const groupLeaves=meta.rayLeafGroups&&/*foldbounds:start*/(meta.rayForkArea||/*foldbounds:end*/rows.byteLength<=4096/*foldbounds:start*/)/*foldbounds:end*/&&meta.layout.ray_colors&&
      cfg.reflectionLayers&&cfg.rayMediumDepth&&meta.rayMedia&&!order&&!deform&&
      !meta.rayResidency&&!cfg.rayHitCache&&!cfg.rayRoughSamples&&!cfg.rayOriginSolids&&
      !cfg.rayScatterSteps&&!cfg.rayCloud;
    /*leafgroups:end*//*moving:start*/// Keep the depth bound used by rayDeformer. Its parent buffers
    // require median splits, independent of the static SAH heuristic.
    const movedOrder=reuseTopology&&meta.layout.ray_colors&&deform&&tris.length>=128&&new Uint32Array(tris.length);
    /*moving:end*/let used=1,cursor=0;
/*area:start*/    // For a refractive surface one primary hit can lead to many traversals.
    // Minimise the total child area weighted by primitive count. Scratch
    // storage is shared across the depth-first build, never across frames.
    const costs=/*forkarea:start*/meta.rayForkArea&&tris.length>=3&&tris.length<=1024?
      new Float64Array(tris.length):
      /*forkarea:end*/meta.cinema.rayMediumDepth&&order?new Float64Array(1024):null;
    function splitByArea(set){
      let best=Infinity,axis=-1,mid=0;
      function scan(reverse){
        let x=Infinity,y=Infinity,z=Infinity,X=-Infinity,Y=-Infinity,Z=-Infinity;
        for(let k=1;k<set.length;k++){
          const i=reverse?set.length-k:k-1;
          const a=set[i].lo,b=set[i].hi;
          x=Math.min(x,a[0]);y=Math.min(y,a[1]);z=Math.min(z,a[2]);
          X=Math.max(X,b[0]);Y=Math.max(Y,b[1]);Z=Math.max(Z,b[2]);
          const dx=X-x,dy=Y-y,dz=Z-z;
          const area=(dx*dy+dy*dz+dx*dz)*k;
          if(!reverse)costs[k]=area;
          else if(area+costs[i]<best){
            best=area+costs[i];mid=i;axis=dim;
          }
        }
      }
      let dim;
      const compare=(a,b)=>a.lo[dim]+a.hi[dim]-b.lo[dim]-b.hi[dim]||a.rank-b.rank;
      for(dim=0;dim<3;dim++){
        set.sort(compare);scan(false);scan(true);
      }
      if(axis>=0){dim=axis;set.sort(compare);}
      return mid;
    }
/*area:end*/    function flatten(set,depth=0/*foldbounds:start*/,parentLo,parentHi/*foldbounds:end*/){
      const pos=16*used++;
      if(set.length===1){
        const {a,b,c,radiance,detail,rank}=set[0];
        if(order)order[rank]=pos;/*moving:start*/
        if(movedOrder)movedOrder[rank]=pos;/*moving:end*/
        rows.set([...a,rank,...(endpoints?b:b.map((x,i)=>x-a[i])),0,...(endpoints?c:c.map((x,i)=>x-a[i])),0,...radiance,1],pos);
        if(detail){
          const {material,tint,attributes,indices,j}=detail;
          for(let i=0;i<3;i++){
            const start=indices[j+i]*8;
            corners.set(attributes.subarray(start,start+8),cursor*faceWords+i*8);
          }
          corners.set(tint,cursor*faceWords+24);
          if(deform?.movers.has(material))rest.push(...a,pos/16,...b,material,...c,cursor);
          rows.set([material,cursor++,/*volume:start*/detail.volume??/*volume:end*/0,2],pos+12);
          return deform?.shifters.has(material);
        }
        return;
      }
      const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
      // For refittable subtrees, split along the spread of face centres.
      // A single very long face must not dictate every descendant's axis.
      // Compute both extents together without allocating or sorting axes.
      const centres=depth>0&&endpoints&&order;
      let axis=0,score=-1;
      for(let i=0;i<3;i++){
        let min=Infinity,max=-Infinity,first=Infinity,last=-Infinity;
        for(const f of set){
          const a=f.lo[i],b=f.hi[i];
          min=Math.min(min,a);max=Math.max(max,b);
          if(centres){
            const centre=a+b;
            first=Math.min(first,centre);last=Math.max(last,centre);
          }
        }
        lo[i]=min;hi[i]=max;
        const span=centres?last-first:max-min;
        if(span>score){axis=i;score=span;}
      }
      const separateSpans=true;
      // Avoid pulling large planes through an entire hierarchy of tiny
      // primitives. A separate root child lets a ray miss the detailed
      // cluster as a whole. Keep median splits below it and on uniform meshes.
      let mid=0;
      if(separateSpans&&depth===0&&endpoints&&order){
        // If an array of long, narrow faces dominates the mesh, try a
        // coarser bin to isolate only the very largest outer faces.
        for(const divisor of [16,4]){
          const span=(hi[axis]-lo[axis])/divisor;
          const wide=[],small=[];
          for(const f of set){
            const a=f.lo,b=f.hi;
            (Math.max(b[0]-a[0],b[1]-a[1],b[2]-a[2])>=span?wide:small).push(f);
          }
          if(wide.length<2)break;
          if(wide.length*8<set.length){
            mid=wide.length;
            set=wide.concat(small);
            break;
          }
        }
      }
/*area:start*/      if(!mid&&costs&&set.length>=3&&set.length<=costs.length&&depth<28)mid=splitByArea(set);
/*area:end*/      if(mid===0){
        mid=set.length>>1;
        set.sort((a,b)=>a.lo[axis]+a.hi[axis]-b.lo[axis]-b.hi[axis]);
      }
      /*leafgroups:start*/// Both children retain their own bounds or recurse under the
      // same rule. A parent contains every descendant box. With the same
      // ray and a nonincreasing distance limit, rejecting that parent
      // implies rejection at each retained box, including parallel axes.
      // Keep DFS order, authored ranks and every leaf's last bound.
      const fold=groupLeaves&&mid>1&&set.length-mid>1/*foldbounds:start*/&&
        // On a larger area tree remove only the root (both children
        // have boxes) and repeated tests of the exact same bounds.
        (rows.byteLength<=4096||costs&&(!depth||
          lo.every((x,i)=>x===parentLo[i]&&hi[i]===parentHi[i])))/*foldbounds:end*/;
      if(fold)used--;
      /*leafgroups:end*/const left=flatten(set.slice(0,mid),depth+1/*foldbounds:start*/,lo,hi/*foldbounds:end*/);
      const right=flatten(set.slice(mid),depth+1/*foldbounds:start*/,lo,hi/*foldbounds:end*/);
      /*leafgroups:start*/if(fold)return;
      /*leafgroups:end*/rows.set([...lo,used,...hi,0],pos);
      if(left||right){
        (levels[depth]??=[]).push(pos/16);
        return true;
      }
    }
    if(tris.length)flatten(tris);
    rows[0]=used;
    rows[1]=meta.layout.ray_colors&&tris.length?1:0;
    // Derived instances are recreated from restored Wasm placements. Do
    // not clone their entire shared index buffer into each checkpoint.
    objects=meta.layout.ray_colors?[]:structuredClone(list);
    cached=order?topologyCache(list,rows,corners,order,endpoints):/*moving:start*/
      movedOrder?topologyCache(list,rows,corners,movedOrder,endpoints,
        {deform,faceWords,points:new Float32Array(rest.length)}):/*moving:end*/null;
    stats.rayPartitions++;/*pageplans:start*/
    if(order&&partitions)partitions.remember(list,order,cached);/*pageplans:end*/
    deform?.update(rest,levels);
    publishGeometry(list,rows,corners);
  }

  function resize(w,h,all,depth,hdrView,z/*reuse:start*/,hdrTiles/*reuse:end*/){
    reset();
    const grid=lightClusters(w,h),tiles=storage(grid.indices.byteLength);
    all.push(tiles);
    stats.bytes=tiles.size/*cloudrays:start*/+(tree?tree.bytes:0)/*cloudrays:end*/+prior.size+priorObjects.size+params.size+lamps.size+geometryBuffer.size+(attributesBuffer?.size??0)+(deform?.bytes??0);
    stats.targetBytes=0;/*reuse:start*/
    stats.reusedTargetBytes=0;/*reuse:end*/
    function make(format=hdr,ms=1,retain=null){
      const o=retain?{usage:X.TEXTURE_BINDING|X.COPY_SRC|X.COPY_DST}:ms===4?{ms,usage:X.TRANSIENT_ATTACHMENT??0}:{};
      const t=tex(w,h,format,o);
      if(retain)retain.push(t);
      all.push(t);
      stats.targetBytes+=w*h*(format===hdr?8:format==='r16float'?2:4)*ms;
      return t.createView();
    }
    function aux(formats){/*reuse:start*/
      // Each pass clears, resolves to its own texture and discards the tile.
      // A tile can serve the next pass but never two slots in the same pass.
      let cursor=0;
      function borrow(f){
        if(f!==hdr||!hdrTiles||cursor>=hdrTiles.length)return;
        stats.reusedTargetBytes+=w*h*8*4;
        return hdrTiles[cursor++];
      }/*reuse:end*/
      const resolved=formats.map(f=>make(f));
      const colorAttachments=formats.map((f,i)=>({view:/*reuse:start*/borrow(f)??/*reuse:end*/make(f,4),resolveTarget:resolved[i],
        loadOp:'clear',clearValue:[0,0,0,0],storeOp:'discard'}));
      return {resolved,pass:{colorAttachments,depthStencilAttachment:{view:depth.createView(),depthReadOnly:true}}};
    }
    /*profile:start*/const single=colorOnly(),keep=[];
    /*profile:end*/const motion=()=>hasSolid&&aux([hdr,hdr,'rgba8unorm']);
    let geometry=/*opaquehdr:start*/!single&&/*opaquehdr:end*/motion();
    const transparent=hasOIT&&aux([hdr,'r16float']);
    const [acc,tau]=transparent?transparent.resolved:[black,black];
    /*latentsky:start*/const lazy=(meta.emptyDepth&&!meta.cloud&&!meta.materials.length&&!meta.batches.length)||
      (cfg.opaque&&foldGrade);
    /*latentsky:end*/const scene=/*profile:start*/single?/*latentsky:start*/lazy?null:/*latentsky:end*/make(hdr,1,keep):/*profile:end*/make(),diffuse=/*profile:start*/single?null:/*profile:end*/make(),outgoing=/*profile:start*/single?null:/*profile:end*/make(),images=[],hist=/*profile:start*/single?null:/*profile:end*/[make(hdr,1,images),make(hdr,1,images)];
    const stages=[];/*hitcache:start*/const hitStages=[];/*hitcache:end*//*raycells:start*/
    const cellStages=[];/*raycells:end*/
    const stage=(name,src,extra,dst)=>{
      const [velocity,normal,base]=geometry?geometry.resolved:[black,black,black];
      const resources=[binding(B.frame),binding(params),smp,z,src,extra,velocity,normal,base,acc,tau,binding(lamps),binding(tiles),binding(B.lights),binding(prior),binding(geometryBuffer)];
      if(attributesBuffer)resources.push(binding(attributesBuffer),binding(B.uniforms));
      if(environment)resources.push(...environment);
      /*raycells:start*/const readCells=rayStage(name);
      /*raycells:end*//*hitcache:start*/let descriptor;
      /*hitcache:end*/const group=dev.createBindGroup(/*hitcache:start*/descriptor=/*hitcache:end*/{layout/*raycells:start*/:readCells?rayLayout:layout/*raycells:end*/,entries:resources.map((resource,binding)=>({resource,binding}))/*raycells:start*/
        .filter(e=>!readCells||e.binding!==12)/*raycells:end*//*rayfields:start*/
        .concat(meta.rayFields?[{binding:23,resource:binding(B.fields)}]:[])/*rayfields:end*//*cloudrays:start*/
        .concat(tree?[{binding:24,resource:binding(cloudBuffer)}]:[])/*cloudrays:end*/});
      const item=[{colorAttachments:[{view:dst,loadOp:'clear',storeOp:'store',clearValue:[0,0,0,0]}]},effects[name],group,imageGroup];
      /*hitcache:start*/if(hits&&name==='transport')hitStages.push({item,entries:descriptor.entries});
      /*hitcache:end*//*raycells:start*/if(readCells){item[cellSlot]=cellGroup;cellStages.push(item);}
      /*raycells:end*/if(refs)stages.push(item);
      return item;
    };
    /*profile:start*/if(single){
      // The unsigned packed radiance fits in binary16 exactly up to
      // the transport clamp. No additional lighting, temporal blend
      // or lens effects intervene. Preserve the actual distance in A.
      const pass=stage('transport',hdrView,black,scene);
      /*latentsky:start*/let resolved=scene;
      function materialize(){
        if(resolved)return;
        resolved=make(hdr,1,keep);
        pass[0].colorAttachments[0].view=resolved;
        screen.images.fill(keep[0]);
        onOutput(resolved);
      }
      /*latentsky:end*/screen={...grid,tiles,images:[keep[0],keep[0]],single:pass,/*latentsky:start*/materialize,/*latentsky:end*/expand(){/*latentsky:start*/
        materialize();/*latentsky:end*/
        const pair=[make(hdr,1,images),make(hdr,1,images)];
        if(age()){
          const e=dev.createCommandEncoder();
          /*latentsky:start*/if(screen.deferred){
            // Preserve the most recent radiance and distance before the
            // next draw overwrites the resolve or changes the camera.
            const p=e.beginRenderPass(pass[0]);
            p.setPipeline(pass[1]);p.setBindGroup(0,pass[2]);
            if(pass[3])p.setBindGroup(1,pass[3]);
            p.draw(3);p.end();
          }
          /*latentsky:end*/e.copyTextureToTexture({texture:keep[0]},{texture:images[next^1]},[w,h]);
          dev.queue.submit([e.finish()]);
        }
        /*opaquehdr:start*/geometry=motion();
        /*opaquehdr:end*/build(make(),make(),pair/*latentsky:start*/,resolved/*latentsky:end*/);
      }};
      return scene/*latentsky:start*/??hdrView/*latentsky:end*/;
    }
    return build(diffuse,outgoing,hist/*latentsky:start*/,scene/*latentsky:end*/);
    function build(diffuse,outgoing,hist/*latentsky:start*/,scene/*latentsky:end*/){
    /*profile:end*/// Ping-pong: scene -> diffuse -> outgoing; re-use diffuse after the
    // second bounce and scene after temporal, once their inputs are dead.
    const source=stage('sources',hdrView,black,scene);
    const first=stage('bounce',scene,scene,diffuse);
    const second=stage(meta.rayShader?'relay':'bounce',diffuse,scene,outgoing);
    /*cloudrays:start*/// Resolve foreground after lighting. Reuse a discarded MSAA colour
    // tile and the inactive side of the lighting ping-pong pair.
    const front=tree&&(!hasOIT||cfg.rayAdditive);
    const tile=front&&(geometry?.pass.colorAttachments[0].view??transparent?.pass.colorAttachments[0].view??make(hdr,4));
    const overlay=front&&[outgoing,scene].map(resolveTarget=>({
      colorAttachments:[{view:tile,resolveTarget,loadOp:'clear',clearValue:[0,0,0,0],storeOp:'discard'}],
      depthStencilAttachment:{view:depth.createView(),depthReadOnly:true}
    }));
    /*cloudrays:end*/const integrate=stage('transport',outgoing,/*cloudrays:start*/front?scene:/*cloudrays:end*/black,diffuse);
    const direct=stage('transport',scene,/*cloudrays:start*/front?outgoing:/*cloudrays:end*/black,diffuse);
    const history=hist.map((dst,i)=>[stage('temporal',diffuse,hist[i^1],dst),stage('lens',dst,black,scene)]);
    screen={...grid,stages,/*cloudrays:start*/overlay,/*cloudrays:end*//*raycells:start*/cellStages,/*raycells:end*/tiles,source,first,second,integrate,direct,history,geometry,transparent,images};
    /*hitcache:start*/if(hits)hits.resize(w,h,all,hitStages);
    /*hitcache:end*/return scene;/*profile:start*/
    }/*profile:end*/
  }
  const samples=[[.5,1/3],[.25,2/3],[.75,1/9],[.125,4/9],[.625,7/9],[.375,2/9],[.875,5/9],[.0625,8/9]];
  const fixedBytes=meta.nStatic*64,dynamicCapacity=priorObjects.size-fixedBytes;
  let warmStatic=false,activeBytes=0,dynamicBytes=0;
  function prepare(input,time,count=dynamicCapacity/64){
    activeBytes=Math.min(dynamicCapacity,Math.max(0,count*64));
    if(time<lastTime||time-lastTime>.25)reset();
    lastTime=time;
    /*latentsky:start*/screen.deferred=!!screen.single&&input[49]===0&&(
      (!!meta.emptyDepth&&!meta.cloud&&!meta.materials.length&&!meta.batches.length)||
      (cfg.opaque&&foldGrade));
    if(screen.single&&!screen.deferred)screen.materialize();
    /*latentsky:end*/const a=samples[age()%8],{w,h}=screen;
    const j=cfg.taa?[a[0]-.5,a[1]-.5]:[0,0];
    const F=input.slice(),dx=j[0]*2/w,dy=-j[1]*2/h;
    for(let i=0;i<4;i++){
      F[i]+=dx*F[12+i];F[4+i]+=dy*F[12+i];
      if(i<3)F[28+i]-=dx*F[20+i]+dy*F[24+i];
    }
    /*sundisk:start*/if(meta.raySolarDisk){
      // F[25].x contains the tangent of the current source half-angle.
      const suffix=F[100]>0?/*sunchart:start*/meta.raySolarCharts&&
        (Math.abs(F[34])<=meta.raySolarCharts[0]||Math.abs(F[34])>=meta.raySolarCharts[1])?'Fixed':/*sunchart:end*/'':'Point';
      screen.first[1]=effects['bounce'+suffix];
      screen.second[1]=effects['relay'+suffix];
      screen.direct[1]=screen.integrate[1]=effects['transport'+suffix];
    }
    /*sundisk:end*/dev.queue.writeBuffer(B.frame,0,F);
    binLights(F);
    dev.queue.writeBuffer(params,0,new Float32Array([
      cfg.gi,cfg.reflection,cfg.contact,cfg.scatter,
      cfg.shutter,cfg.focus,cfg.aperture,cfg.flare,
      cfg.taa,cfg.exposure,cfg.contrast,cfg.saturation,
      +!!age(),screen.nx,stats.extraLights,+hasOIT,
      j[0]-jitter[0],j[1]-jitter[1],w,h,
      screen.start??0,screen.dz??0,screen.ny,planes/*hitcache:start*/,...(hits?[hits.prepare(F),0,0,0]:[])/*hitcache:end*/
    ]));
    jitter=j;
  }
  function encode(e,begin,run,bind/*cloudrays:start*/,clouds,drawFront/*cloudrays:end*/){
    const {geometry,transparent,source,first,second,integrate,direct,history}=screen;
    /*profile:start*/if(screen.single){/*latentsky:start*/if(!screen.deferred)/*latentsky:end*/run(screen.single);}else{
    /*profile:end*/if(geometry)bind(begin(geometry.pass),poses);
    if(transparent)bind(begin(transparent.pass),null);
    run(source);
    /*cloudrays:start*/if(tree){
      if(cfg.gi>0){run(first);run(second);}
      if(screen.overlay)drawFront(begin(screen.overlay[+(cfg.gi>0)]));
      if(cfg.reflection>0){
        clouds[0].reflectCloud(e,tree,cloudBuffer,cloudBuilder);
        stats.rayCloudBuilds=(stats.rayCloudBuilds??0)+1;
        stats.rayCloudPrimitives=tree.count;stats.rayCloudBytes=tree.bytes;
      }
      run(cfg.gi>0?integrate:direct);
    }else /*cloudrays:end*/if(cfg.gi>0){run(first);run(second);run(integrate);}else run(direct);
    for(const pass of history[next])run(pass);/*profile:start*/
    }/*profile:end*/
    next^=1;
    e.copyBufferToBuffer(B.frame,0,prior,0,64);
    // Baked instance transforms never change. Carry them across once,
    // then copy just this draw's active dynamic prefix. Previously used
    // slots retain their last pose until the author reuses the slot.
    const from=warmStatic?fixedBytes:0;
    const length=fixedBytes+activeBytes-from;
    if(length)e.copyBufferToBuffer(B.insts,from,priorObjects,from,length);
    warmStatic=true;
    dynamicBytes=Math.max(dynamicBytes,activeBytes);
    stats.history++;stats.frames++;
    stats.passes=/*profile:start*//*latentsky:start*/screen.deferred?0:/*latentsky:end*/screen.single?1:/*profile:end*/4+2*(cfg.gi>0)+!!geometry+!!transparent/*cloudrays:start*/+!!screen.overlay/*cloudrays:end*/;
  }
  function save(){
    const patch=Object.fromEntries(Object.keys(limits).map(k=>[k,cfg[k]]));
    const list=Array.from({length:lightData.length/8},(_,i)=>({
      position:Array.from(lightData.subarray(8*i,8*i+3)),color:Array.from(lightData.subarray(8*i+4,8*i+7)),radius:lightData[8*i+3]}));
    return {patch,list,objects:structuredClone(objects)};
  }
  // Only the just-written history image is needed by the next temporal
  // pass. Static transforms already live in the scene. Preserve every
  // dynamic slot, including slots dormant in the most recently drawn frame.
  const age=()=>stats.restoredHistory+stats.history;
  function historyLayout(w,h,taa){
    const stride=taa?Math.ceil(w*8/256)*256:0;
    const poseEnd=64+dynamicBytes;
    const imageStart=taa?Math.ceil(poseEnd/256)*256:poseEnd;
    return {stride,poseEnd,imageStart,bytes:imageStart+stride*h};
  }
  async function snapshot(){
    const saved=save();
    if(!screen||!age()||(!cfg.taa&&!cfg.shutter))return saved;
    const {w,h,images}=screen;
    const {stride,poseEnd,imageStart,bytes}=historyLayout(w,h,cfg.taa);
    if(bytes>dev.limits.maxBufferSize)throw RangeError('Temporal snapshot exceeds device limits');
    // Capture CPU metadata and submit all copies before the first await.
    // A subsequent draw, resize or control edit cannot change this record.
    const frame={w,h,next,slots:dynamicBytes/64,age:age(),time:lastTime,jitter:[...jitter]};
    const transfer=dev.createBuffer({size:bytes,usage:G.COPY_DST|G.MAP_READ});
    try{
      const e=dev.createCommandEncoder();
      e.copyBufferToBuffer(prior,0,transfer,0,64);
      if(dynamicBytes)e.copyBufferToBuffer(priorObjects,fixedBytes,transfer,64,dynamicBytes);
      if(stride)e.copyTextureToBuffer({texture:images[next^1]},
        {buffer:transfer,offset:imageStart,bytesPerRow:stride},[w,h]);
      dev.queue.submit([e.finish()]);
      await transfer.mapAsync(GPUMapMode.READ);
      const data=transfer.getMappedRange();
      frame.poses=new Uint8Array(data.slice(0,poseEnd));
      if(stride){
        if(stride===w*8)frame.image=new Uint8Array(data.slice(imageStart));
        else{
          frame.image=new Uint8Array(w*h*8);
          for(let y=0;y<h;y++)frame.image.set(new Uint8Array(data,imageStart+y*stride,w*8),y*w*8);
        }
      }
      stats.historyDownloads++;
      stats.historyBytes=poseEnd+(frame.image?.byteLength??0);
      saved.temporal=frame;
      return saved;
    }finally{transfer.destroy();}
  }
  function validate(data){
    if(!data?.patch||!Object.keys(limits).every(k=>Object.hasOwn(data.patch,k))||
       !Array.isArray(data.list)||data.list.length>maxLights||
       (data.objects!==undefined&&!Array.isArray(data.objects)))throw Error('Invalid cinema controls');
    checkPatch(data.patch);
    // World restore validates before it rewinds Wasm, input and compute
    // state. Reject bad upload data here, while all of those are intact.
    const vector=v=>Array.isArray(v)||ArrayBuffer.isView(v);
    const finite=x=>Number.isFinite(x)&&Number.isFinite(Math.fround(x));
    const triple=(v,valid)=>vector(v)&&v.length===3&&valid(v[0])&&valid(v[1])&&valid(v[2]);
    for(const lamp of data.list){
      if(!triple(lamp?.position,finite)||!triple(lamp.color,x=>finite(x)&&x>=0)||
        !finite(lamp.radius)||Math.fround(lamp.radius)<=0)throw Error('Invalid cinema light checkpoint');
    }
    // WL-owned triangles are always rebuilt from the restored placements.
    // Only the host geometry API serializes a list of indexed meshes.
    let triangles=0;
    for(const item of data.objects??[]){
      const {positions,indices,radiance,offset=[0,0,0]}=item??{};
      if(meta.layout.ray_colors||item?.material!=null||
        !vector(positions)||!positions.length||positions.length%3||
        !vector(indices)||!indices.length||indices.length%3||
        !triple(radiance,x=>Number.isFinite(x)&&x>=0&&x<=62000)||!triple(offset,finite))
        throw Error('Invalid cinema geometry checkpoint');
      triangles+=indices.length/3;
      if(triangles>capacity)throw Error('Invalid cinema geometry checkpoint capacity');
      for(const i of indices){
        if(!Number.isInteger(i)||i<0||i>=positions.length/3)throw Error('Invalid cinema geometry checkpoint index');
        for(let d=0;d<3;d++){
          const x=positions[i*3+d];
          if(!Number.isFinite(x)||Math.abs(x+offset[d])>=1e15)throw Error('Invalid cinema geometry checkpoint vertex');
        }
      }
    }
    const t=data.temporal;
    if(t===undefined)return;
    const size=n=>Number.isSafeInteger(n)&&n>0&&n<=dev.limits.maxTextureDimension2D;
    if(!t||!size(t.w)||!size(t.h)||!Number.isFinite(t.time)||
       !Number.isSafeInteger(t.age)||t.age<1||t.next!==(t.age&1)||
       !Array.isArray(t.jitter)||t.jitter.length!==2||![...t.jitter].every(v=>Number.isFinite(v)&&Math.abs(v)<=.5)||
       !Number.isInteger(t.slots)||t.slots<0||t.slots>dynamicCapacity/64||
       !(t.poses instanceof Uint8Array)||t.poses.byteLength!==64+t.slots*64||
       !(data.patch.taa||data.patch.shutter)||
       (data.patch.taa>0?!(t.image instanceof Uint8Array)||t.image.byteLength!==t.w*t.h*8:t.image!==undefined))
      throw Error('Invalid temporal checkpoint');
    // A pose buffer starts with four camera rows. Only position, rotation
    // and scale in each following instance are floating-point motion data.
    const pose=new DataView(t.poses.buffer,t.poses.byteOffset,t.poses.byteLength);
    for(let i=0;i<pose.byteLength;i+=4){
      const field=(i>>2)&15;
      if(i>=64&&(field===3||field>10))continue;
      if(!Number.isFinite(pose.getFloat32(i,true)))throw Error('Invalid temporal checkpoint pose');
    }
  }
  function load(data){
    validate(data);
    set(data.patch);if(!table)lights(data.list);
    if(meta.layout.ray_colors){
      geometryReady=false;
      cached=null;
      stats.rayCacheBytes=0;/*pageplans:start*/
      partitions?.clear();/*pageplans:end*/
    }else syncGeometry(data.objects??[]);
    reset();
    const t=data.temporal;
    const compatible=t&&screen&&t.w===screen.w&&t.h===screen.h;
    const q=dev.queue;
    // Clear future slots even when no history can be loaded. A dormant
    // slot might return several frames after the history has warmed up.
    const savedBytes=compatible?t.slots*64:0;
    const copyStatic=compatible&&!warmStatic&&fixedBytes;
    if(dynamicBytes>savedBytes||copyStatic){
      const e=dev.createCommandEncoder();
      if(copyStatic)e.copyBufferToBuffer(B.insts,0,priorObjects,0,fixedBytes);
      if(dynamicBytes>savedBytes)e.clearBuffer(priorObjects,fixedBytes+savedBytes,dynamicBytes-savedBytes);
      q.submit([e.finish()]);
      if(copyStatic)warmStatic=true;
    }
    dynamicBytes=savedBytes;
    if(!compatible){
      if(t)stats.historyDrops++;
      return;
    }
    q.writeBuffer(prior,0,t.poses,0,64);
    if(dynamicBytes)q.writeBuffer(priorObjects,fixedBytes,t.poses,64,dynamicBytes);
    if(t.image)q.writeTexture({texture:screen.images[t.next^1]},t.image,
      {bytesPerRow:t.w*8},[t.w,t.h]);
    next=t.next;lastTime=t.time;jitter=[...t.jitter];
    stats.restoredHistory=t.age;
  }
  /*latentsky:start*/let onOutput=()=>{};
  /*latentsky:end*/return {/*latentsky:start*/get deferred(){return screen?.deferred;},set onOutput(fn){onOutput=fn;},/*latentsky:end*/api:{stats,set,lights,geometry,reset,save,load,snapshot,validate},resize,prepare,encode,hasOIT,syncLights,syncGeometry,bindImages,/*raycells:start*/bindStorage,/*raycells:end*/activeImages,deform,get geometryReady(){return geometryReady;}};
}

/*hitcache:start*/// Only the closest geometry record survives the frame. Per-pixel depth
// and normal bits are checked in WGSL. The other inputs to startRay and r
// are the pixel coordinate, target extent and twelve camera components.
export function hitStore(dev,stats,pipeline,layout,reason,storage){
  let eye,keys,current,epoch=0;
  const invalidate=()=>{eye=null;};
  const disable=why=>{
    keys=null;
    invalidate();
    stats.rayHitCacheBytes=0;
    stats.rayHitCacheReason=why;
  };
  disable(reason??'pending');
  function resize(w,h,all,stages){
    const job=current={},size=16*w*h;
    if(!pipeline)return disable(reason);
    if(size>Math.min(dev.limits.maxStorageBufferBindingSize,dev.limits.maxBufferSize))
      return disable('buffer-limit');
    disable('pending');
    // resize is synchronous. Keep the uncached bindings until both
    // allocations succeed. A newer resize owns a different stages array.
    const buffers=[];
    dev.pushErrorScope('out-of-memory');
    dev.pushErrorScope('validation');
    let failed=false;
    try{
      for(let i=0;i<2;i++)buffers.push(storage(size));
      all.push(...buffers);
    }catch{failed=true;}
    function discard(){
      for(const b of buffers)b.destroy();
      if(job===current)disable('allocation');
    }
    Promise.all([dev.popErrorScope(),dev.popErrorScope()]).then(errors=>{
      if(failed||job!==current||errors.some(Boolean))return discard();
      const extra=buffers.map((buffer,i)=>({binding:25+i,resource:{buffer}}));
      const groups=stages.map(s=>dev.createBindGroup({layout,entries:s.entries.concat(extra)}));
      for(const [i,{item}] of stages.entries()){
        item[1]=pipeline;
        item[2]=groups[i];
      }
      keys=buffers[1];
      stats.rayHitCacheReason=null;
      stats.rayHitCacheBytes=size*2;
      stats.bytes+=size*2;
    },discard);
  }
  function prepare(F){
    if(!keys)return 0;
    // Compare complete f32 bit patterns, including the jittered basis.
    // Each w channel (e.g. animation time) is independent of the ray.
    const words=new Uint32Array(F.buffer,F.byteOffset+64,16);
    if(!eye||words.some((v,i)=>i%4!==3&&v!==eye[i])){
      eye=words.slice();
      // The uniform is f32. Never round or reuse an epoch with live keys.
      if(epoch===16777215){
        const cmd=dev.createCommandEncoder();
        cmd.clearBuffer(keys);
        dev.queue.submit([cmd.finish()]);
        epoch=0;
      }
      stats.rayHitCacheEpoch=++epoch;
    }
    return epoch;
  }
  return {resize,invalidate,prepare};
}

/*hitcache:end*/// Project a triangle along the ray's dominant axis. Both triangles on a
// shared edge must subtract the very same endpoint values, even after
// deformation. Canonical endpoint order keeps the sign antisymmetric on
// targets that contract multiply-add. No epsilon widens silhouettes.
const projectedEdges=`
fn rayAxes(v:vec3f,k:u32)->vec3f{
  return select(select(v,v.yzx,k==0u),v.zxy,k==1u);
}
fn rayEdge(a:vec2f,b:vec2f)->f32{
  let rev=a.x>b.x||(a.x==b.x&&a.y>b.y);
  let u=select(a,b,rev);let v=select(b,a,rev);
  let value=u.y*v.x-u.x*v.y;
  return select(value,-value,rev);
}
`;

// HDR texture A is current radiance. Texture B is either direct light or
// previous radiance with eye-space depth in alpha. All taps use the target
// resolution, independent of the host device pixel ratio.
function cinemaShader(materials,gradients,varying,cfg,media,deferred/*raydust:start*/,particles/*raydust:end*//*seam:start*/,endpoints/*seam:end*/){
  const layers=!!(materials&&cfg.reflectionLayers);
  const geometryFirst=!!(cfg.reflectionBounces>1||cfg.reflectionLayers/*cloudrays:start*/||cfg.rayCloud/*cloudrays:end*/);
  const path=!!materials&&geometryFirst;/*origin:start*/
  const locate=cfg.rayOriginSolids&&media;/*origin:end*/
  const footprint=gradients?`
        rayTravel=z*length(dir);
        raySpreadX=reflect(F[5].xyz,n)*(2.0/(extent().x*length(dir)));
        raySpreadY=reflect(F[6].xyz,n)*(-2.0/(extent().y*length(dir)));`:'';
  return `
@group(0) @binding(0) var<uniform> F:array<vec4f,28>;
struct Controls { light:vec4f, lens:vec4f, tone:vec4f, flags:vec4f, jitterSize:vec4f, cluster:vec4f/*hitcache:start*/${cfg.cacheVariant?', stamp:vec4f':''}/*hitcache:end*/ }
@group(0) @binding(1) var<uniform> Q:Controls;
@group(0) @binding(2) var smp:sampler;
@group(0) @binding(3) var zTex:texture_2d<f32>;
@group(0) @binding(4) var image:texture_2d<f32>;
@group(0) @binding(5) var other:texture_2d<f32>;
@group(0) @binding(6) var velocity:texture_2d<f32>;
@group(0) @binding(7) var normals:texture_2d<f32>;
@group(0) @binding(8) var base:texture_2d<f32>;
@group(0) @binding(9) var sums:texture_2d<f32>;
@group(0) @binding(10) var depthSum:texture_2d<f32>;
struct Light { p:vec4f,c:vec4f }
struct LightStore {
  items:array<Light,4096>,
  ${materials?'origin:vec4f, scale:vec4f, bits:array<u32>,':''}
}
@group(0) @binding(11) var<storage,read> extra:LightStore;
@group(0) @binding(12) var<storage,read> tileList:array<u32>;
${materials?'':'@group(0) @binding(13) var<uniform> local:array<Light,32>;'}
@group(0) @binding(14) var<uniform> prior:array<vec4f,4>;

@vertex fn full(@builtin(vertex_index) id:u32)->@builtin(position) vec4f {
  return vec4f(vec2f(f32((id<<1u)&2u),f32(id&2u))*2.0-1.0,0.0,1.0);
}
fn extent()->vec2f{return Q.jitterSize.zw;}
fn pixel(uv:vec2f)->vec2i{return vec2i(clamp(uv*extent(),vec2f(0.0),extent()-1.0));}
fn inside(uv:vec2f)->bool{return all(uv>vec2f(0.0))&&all(uv<vec2f(1.0));}
fn unit(v:vec3f)->vec3f{return v*inverseSqrt(max(dot(v,v),1e-12));}
fn energy(c:vec3f)->f32{return dot(c,vec3f(0.2126,0.7152,0.0722));}
fn radiance(uv:vec2f)->vec3f{return textureSampleLevel(image,smp,uv,0.0).rgb;}
fn depth(p:vec2i)->f32{
  /*profile:start*/${cfg.emptyDepth?'if(true){return 62016.0;}':''}/*profile:end*/let v=textureLoad(zTex,p,0);return select(v.x+v.y,v.x,packedRays);
}
fn ray(uv:vec2f)->vec3f {
  let ndc=uv*vec2f(2.0,-2.0)+vec2f(-1.0,1.0);
  return F[7].xyz+F[5].xyz*ndc.x+F[6].xyz*ndc.y;
}
fn screen(q:vec3f)->vec3f {
  let x=vec4f(q,1.0);
  let d=dot(x,F[3]);
  return vec3f(vec2f(dot(x,F[0]),dot(x,F[1]))/max(d,0.0001)*vec2f(0.5,-0.5)+0.5,d);
}
struct RayMeshNode { a:vec4f, b:vec4f, c:vec4f, color:vec4f }
@group(0) @binding(15) /*uniformnodes:start*/${cfg.uniformNodes?`var<uniform> rayScene:array<RayMeshNode,${cfg.uniformNodes}>;`:`/*uniformnodes:end*/var<storage,read> rayScene:array<RayMeshNode>;/*uniformnodes:start*/`}/*uniformnodes:end*/
${geometryFirst/*seam:start*/||endpoints/*seam:end*/?projectedEdges:''}
fn rayHit(p:vec3f,d:vec3f,limit:f32,anyHit:bool)->vec4f{${layers?`
  return rayHitSegment(p,d,limit,anyHit,.0001,false,0u);
}
fn rayHitSegment(p:vec3f,d:vec3f,limit:f32,anyHit:bool,after:f32,specularPath:bool,previous:u32)->vec4f{/*origin:start*/${locate?`
  return rayMeshQuery(p,d,limit,anyHit,after,specularPath,previous,false);
}
fn rayMeshQuery(p:vec3f,d:vec3f,limit:f32,anyHit:bool,after:f32,specularPath:bool,previous:u32,probe:bool)->vec4f{`:''}/*origin:end*/`:path?`
  return rayReflectedHit(p,d,limit,anyHit,0u);
}
fn rayReflectedHit(p:vec3f,d:vec3f,limit:f32,anyHit:bool,previous:u32)->vec4f{`:''}
  /*hitcache:start*/${cfg.cacheVariant?`
  // Only transport sets the key, and only its first closest-hit query
  // consumes it. Never reuse a shadow, GI or later material query.
  let savedKey=hitKey;
  let remember=!anyHit&&savedKey.w!=0u;
  if(remember){
    hitKey.w=0u;
    if(all(hitKeys[hitPixel]==savedKey)){return hitValues[hitPixel];}
  }
  `:''}/*hitcache:end*/let end=u32(rayScene[0].a.x);
  var k=1u;
  var result=vec4f(0.0);
  var best=limit;
  var rank=0.0;
  let parallel=d==vec3f(0.0);
  let inv=1.0/select(d,vec3f(1.0),parallel);
  ${geometryFirst/*seam:start*/||endpoints/*seam:end*/?`let m=abs(d);
  let axis=select(select(2u,1u,m.y>m.z),0u,m.x>max(m.y,m.z));
  let localDir=rayAxes(d,axis);
  let shear=localDir.xy/localDir.z;`:''}
  while(k<end){
    let node=rayScene[k];
    k++;
    if(node.color.w==0.0){/*projection:start*/${cfg.rayRoughSamples&&cfg.rayMediumDepth&&layers?`
      // Only reject continuation rays pointing away from the entire
      // padded slab. A zero axis or a grazing ray always falls through.
      let slope=dot(d,node.c.xyz);
      let offset=dot(p,node.c.xyz)+after*slope;
      let pad=max(max(abs(p.x),abs(p.y)),abs(p.z))*.000003;
      if(previous!=0u&&after==.0001&&((slope>.125&&offset>node.c.w+pad)||(slope<-.125&&offset<node.b.w-pad))){
        k=u32(node.a.w);continue;
      }`:''}/*projection:end*/
      let a=(node.a.xyz-p)*inv;let b=(node.b.xyz-p)*inv;
      if(!any(parallel)){
        let near=min(a,b);
        let far=max(a,b);
        if(max(0.0,max(near.x,max(near.y,near.z)))>min(best,min(far.x,min(far.y,far.z)))){k=u32(node.a.w);}
        continue;
      }
      if(any(parallel&((p<node.a.xyz)|(p>node.b.xyz)))){k=u32(node.a.w);continue;}
      let near=select(min(a,b),vec3f(0.0),parallel);
      let far=select(max(a,b),vec3f(best),parallel);
      if(max(0.0,max(near.x,max(near.y,near.z)))>min(best,min(far.x,min(far.y,far.z)))){k=u32(node.a.w);}
      continue;
    }
    ${geometryFirst/*seam:start*/||endpoints/*seam:end*/?`${path?'if(k-1u==previous){continue;}':''}/*origin:start*/${locate?`
    if(probe&&(node.color.w<2.||!rayOriginEligible(u32(node.color.x)))){continue;}`:''}/*origin:end*/
    let a=rayAxes(node.a.xyz-p,axis);
    let b=rayAxes(node.b.xyz-p,axis);
    let c=rayAxes(node.c.xyz-p,axis);
    let pa=a.xy-a.z*shear;let pb=b.xy-b.z*shear;let pc=c.xy-c.z*shear;
    let w=vec3f(rayEdge(pb,pc),rayEdge(pc,pa),rayEdge(pa,pb));
    if(any(w<vec3f(0.0))&&any(w>vec3f(0.0))){continue;}
    let den=w.x+w.y+w.z;
    let det=den*localDir.z;
    if(abs(det)<1e-10){continue;}${layers?`
    // A blend shell casts no opaque shadow. Its front face has positive
    // determinant. Explicit radiance overrides always stay opaque.
    if(node.color.w>=2.0){
      let mode=rayLayerMode(u32(node.color.x));
      if(mode!=0u&&(!specularPath||(${media?'(mode==1u||mode==3u)':'mode==1u'}&&det<0.0))){continue;}
    }`:''}
    let s=w.y/den;let t=w.z/den;
    let dist=dot(w,vec3f(a.z,b.z,c.z))/det;`:`
    let h=cross(d,node.c.xyz);
    let det=dot(node.b.xyz,h);
    if(abs(det)<1e-10){continue;}
    let v=p-node.a.xyz;
    let s=dot(v,h)/det;
    if(s<0.0||s>1.0){continue;}
    let w=cross(v,node.b.xyz);
    let t=dot(d,w)/det;
    if(t<0.0||s+t>1.0){continue;}
    let dist=dot(node.c.xyz,w)/det;`}
    /*origin:start*/${locate?`if(probe){
      if(dist>after&&dist<limit&&!rayOriginKeep(vec4f(f32(k-1u),s,t,dist),u32(abs(node.color.z)),node.a.w)){
        return vec4f(0.,0.,0.,-1.);
      }
      continue;
    }
    `:''}/*origin:end*/// A tie belongs to the earliest authored face, regardless of tree order.
    if(dist>${layers?'after':'0.0001'}&&(dist<best||(dist==best&&node.a.w<rank))){
      rank=node.a.w;
      best=dist;result=vec4f(${materials?'f32(k-1u),s,t':'node.color.rgb'},dist);
      if(anyHit){return result;}
    }
  }
  /*hitcache:start*/${cfg.cacheVariant?`if(remember){hitValues[hitPixel]=result;hitKeys[hitPixel]=savedKey;}
  `:''}/*hitcache:end*/return result;
}

${materials?rayLighting(materials,gradients,varying,path,layers,media,deferred,cfg.rayEnvironment/*deeprays:start*/,cfg.rayDeep/*deeprays:end*//*raydust:start*/,particles/*raydust:end*//*seam:start*/,endpoints/*seam:end*/):''}
fn contact(p:vec3f,toLight:vec3f,z:f32)->f32 {
  if(Q.light.z==0.0){return 0.0;}
  if(rayHit(p,unit(toLight),length(toLight),true).w>0.0){return Q.light.z;}
  let reach=min(1.0,z*0.6/max(length(toLight),0.0001));
  // Concentrate samples near the receiver. Reject thin self intersection
  // as well as geometry far in front of the marched point.
  for(var i=1;i<=10;i++){
    let t=f32(i)/11.0;
    let a=screen(p+toLight*(t*t*reach));
    if(a.z<F[7].w||!inside(a.xy)){break;}
    let delta=a.z-depth(pixel(a.xy));
    if(delta>max(.0015,z*.002)&&delta<max(.015,z*.08)){
      return Q.light.z*(1.0-.45*t);
    }
  }
  return 0.0;
}
fn incident(l:Light,world:vec3f,n:vec3f,z:f32,albedo:vec3f,subtract:bool)->vec3f {
  let delta=l.p.xyz-world;
  let d2=dot(delta,delta);let radius2=l.p.w*l.p.w;
  if(d2>=radius2||dot(n,delta)<=0.0){return vec3f(0.0);}
  let falloff=1.0-d2*d2/(radius2*radius2);
  let incoming=l.c.rgb*(max(0.0,dot(n,unit(delta)))*falloff*falloff/(.35+d2));
  let shadow=contact(world+n*(z*.001),delta,z);
  return incoming*albedo*select(1.0-shadow,-shadow,subtract);
}
@fragment fn sources(@builtin(position) q:vec4f)->@location(0) vec4f {
  let p=vec2i(q.xy);let uv=q.xy/extent();
  var c=textureLoad(image,p,0).rgb;
  let nr=textureLoad(normals,p,0);let z=depth(p);
  if(z<61000.0&&dot(nr.xyz,nr.xyz)>.5){
    let n=unit(nr.xyz);
    let world=F[4].xyz+ray(uv)*z;
    let mat=textureLoad(base,p,0);
    let albedo=mat.rgb*(1.0-mat.w);
    // Existing local lights have already been shaded. Only subtract
    // the occluded diffuse estimate; retain emission and indirect light.
    if(Q.light.z>0.0){
      var loss=vec3f(0.0);
      for(var i=0u;i<min(32u,u32(F[9].w));i++){
        loss-=incident(${materials?'lamps.items':'local'}[i],world,n,z,albedo,true);
      }
      c-=min(c*.9,loss);
    }
    if(Q.flags.z>0.0){
      let tile=vec2u(q.xy)/32u;
      let level=u32(clamp((z-Q.cluster.x)*Q.cluster.y,0.0,Q.cluster.w-1.0));
      let first=((level*u32(Q.cluster.z)+tile.y)*u32(Q.flags.y)+tile.x)*49u;
      let count=tileList[first];
      let retained=min(count,48u);
      for(var i=1u;i<=retained;i++){
        c+=incident(extra.items[tileList[first+i]],world,n,z,albedo,false);
      }
      // Continue in source order immediately after the last inline index.
      // Only oversized clusters read the three compact axis masks.
      if(count>48u){
        let nx=u32(Q.flags.y);let ny=u32(Q.cluster.z);
        let stride=(u32(Q.flags.z)+31u)/32u;
        let baseWord=nx*ny*u32(Q.cluster.w)*49u;
        let x=baseWord+tile.x*stride;
        let y=baseWord+(nx+tile.y)*stride;
        let slice=baseWord+(nx+ny+level)*stride;
        let start=tileList[first+48u]+1u;
        var keep=0xffffffffu<<(start&31u);
        var done=48u;
        for(var w=start>>5u;w<stride&&done<count;w++){
          var mask=keep&tileList[x+w]&tileList[y+w]&tileList[slice+w];
          keep=0xffffffffu;
          while(mask!=0u){
            let id=w*32u+firstTrailingBit(mask);
            c+=incident(extra.items[id],world,n,z,albedo,false);
            mask=mask&(mask-1u);
            done++;
          }
        }
      }
    }
  }
  if(/*cloudrays:start*/${cfg.rayCloud?'false&&':''}/*cloudrays:end*/Q.flags.w>0.0){
    let total=textureLoad(sums,p,0);
    let retain=exp(-textureLoad(depthSum,p,0).x);
    c=mix(total.rgb/max(total.a,1e-7),c,retain);
  }
  return vec4f(clamp(c,vec3f(0.0),vec3f(62000.0)),1.0);
}

// Include radiance from marked meshes missing in the visible buffers.
// Cosine-weighted directions use a stable world-space tangent frame.
// Visible surface hits are already covered by screen-space transport.
fn hiddenLight(origin:vec3f,n:vec3f,z:f32,again:bool)->vec3f{
  let axis=select(vec3f(0.0,0.0,1.0),vec3f(0.0,1.0,0.0),abs(n.z)>.95);
  let u=unit(cross(axis,n));let v=cross(n,u);
  let p=origin+n*max(0.0002,z*0.0002);
  var sum=vec3f(0.0);
  var spoke=vec2f(1.0,0.0);
  for(var k=0;k<16;k++){
    let r2=(f32(k)+.5)/16.0;
    let d=(spoke.x*u+spoke.y*v)*sqrt(r2)+n*sqrt(1.0-r2);
    spoke=mat2x2f(-.73736888,.6754903,-.6754903,-.73736888)*spoke;
    let hit=rayHit(p,d,1e12,false);
    if(hit.w<=0.0${materials?'':'||!any(hit.rgb>vec3f(0.0))'}){continue;}
    let at=screen(p+d*hit.w);
    if(at.z>=F[7].w&&inside(at.xy)){
      if(abs(depth(pixel(at.xy))-at.z)<max(.0003,at.z*.003)){continue;}
    }
    sum+=${materials?'returnedLight(hit,p,d,again,k)':'hit.rgb'};
  }
  return sum/16.0;
}

// Two iterations of L = direct + R(L). Occlusion and the two geometric
// cosines bound the contribution of nearby visible surfaces. Weight
// normalisation prevents energy growth with increasing sample count.
@fragment fn bounce(@builtin(position) q:vec4f)->@location(0) vec4f {return transfer(q,false);}
${materials?'@fragment fn relay(@builtin(position) q:vec4f)->@location(0) vec4f {return transfer(q,true);}':''}
fn transfer(q:vec4f,again:bool)->vec4f {
  let p=vec2i(q.xy);let uv=q.xy/extent();let z=depth(p);
  let direct=textureLoad(other,p,0).rgb;
  let normal=textureLoad(normals,p,0).xyz;
  if(z>61000.0||dot(normal,normal)<.5){return vec4f(direct,1.0);}
  let n=unit(normal);let origin=z*ray(uv);let mat=textureLoad(base,p,0);
  var sum=vec3f(0.0);var total=0.0;
  var tap=vec2f(1.0,0.0);
  for(var i=0;i<16;i++){
    let fraction=(f32(i)+.5)/16.0;
    let cell=vec2i(q.xy+tap*(2.0+extent().y*.16*fraction*fraction));
    tap=mat2x2f(-.73737,.67549,-.67549,-.73737)*tap;
    if(any(cell<vec2i(0))||any(cell>=vec2i(extent()))){continue;}
    let point=(vec2f(cell)+.5)/extent();
    let delta=depth(cell)*ray(point)-origin;
    let d=unit(delta);let cosine=dot(n,d);
    let facing=textureLoad(normals,cell,0).xyz;
    let facingCos=select(max(0.0,-dot(facing,d)),1.0,dot(facing,facing)<.1);
    let radial=1.0/(1.0+45.0*dot(delta,delta)/(z*z));
    let weight=max(0.0,cosine)*facingCos*radial;
    if(weight<.001){continue;}
    let center=screen(F[4].xyz+origin+delta*.5);
    if(depth(pixel(center.xy))+.04*z<center.z){continue;}
    sum+=textureLoad(image,cell,0).rgb*weight;total+=weight;
  }
  var result=direct+sum*(Q.light.x/max(2.0,total))*mat.rgb*(1.0-mat.w);
  if(rayScene[0].a.y>0.0&&mat.w<1.0){
    result+=hiddenLight(F[4].xyz+origin,n,z,again)*Q.light.x*mat.rgb*(1.0-mat.w);
  }
  return vec4f(min(result,vec3f(62000.0)),1.0);
}

// World-space reflection ray against the frontmost visible depth.
// Refine the first crossing and reduce confidence at the viewport edge.
fn trace(origin:vec3f,dir:vec3f,z:f32,rough:f32)->vec4f {
  var start=0.0;
  for(var i=1;i<=26;i++){
    let t=f32(i)/26.0;
    let step=z*(.002+1.4*t*t);
    let v=screen(origin+dir*step);
    if(v.z<F[7].w||!inside(v.xy)){break;}
    let gap=v.z-depth(pixel(v.xy));
    if(gap>.0005*z&&gap<.012*z+(step-start)*1.6){
      var hi=step;var lo=start;
      for(var k=0;k<5;k++){
        let mid=(lo+hi)*.5;let a=screen(origin+dir*mid);
        if(a.z>depth(pixel(a.xy))){hi=mid;}else{lo=mid;}
      }
      let hit=screen(origin+dir*hi);
      let edge=min(hit.xy,1.0-hit.xy);
      let residual=abs(hit.z-depth(pixel(hit.xy)))/z;
      let confidence=smoothstep(.0,.075,min(edge.x,edge.y))*(1.0-t*t)*(1.0-smoothstep(.008,.025,residual));
      let radius=rough*rough*hi/max(z,.001)*.04;
      let shift=vec2f(radius,0.0);
      let c=(radiance(hit.xy)*2.0+radiance(hit.xy+shift)+radiance(hit.xy-shift)+radiance(hit.xy+shift.yx)+radiance(hit.xy-shift.yx))/6.0;
      return vec4f(c,confidence);
    }
    start=step;
  }
  return vec4f(0.0);
}
/*hitcache:start*/${cfg.cacheVariant?`@group(0) @binding(25) var<storage,read_write> hitValues:array<vec4f>;
@group(0) @binding(26) var<storage,read_write> hitKeys:array<vec4u>;
var<private> hitPixel:u32;
var<private> hitKey:vec4u;
`:''}/*hitcache:end*/@fragment fn transport(@builtin(position) q:vec4f)->@location(0) vec4f {
  let p=vec2i(q.xy);let uv=q.xy/extent();let z=depth(p);/*opaquehdr:start*/
  ${cfg.opaque?`// Preserve the source clamp even on a signed HDR fallback.
  // A single pass has no per-pixel normal attachment to read.
  if(all(Q.light==vec4f(0.0))&&Q.flags.z==0.0){
    return vec4f(clamp(textureLoad(image,p,0).rgb,vec3f(0.0),vec3f(62000.0)),z);
  }
  `:''}/*opaquehdr:end*/
  let dir=ray(uv);let view=unit(dir);
  var c=textureLoad(image,p,0).rgb;
  let nr=textureLoad(normals,p,0);let rough=saturate(nr.w);
  if(Q.light.y>0.0&&z<61000.0&&rough<.85&&dot(nr.xyz,nr.xyz)>.5){
    let n=unit(nr.xyz);let r=reflect(view,n);
    let startRay=F[4].xyz+z*(dir+.002*n);/*hitcache:start*/${cfg.cacheVariant?`
    // Normals come from rgba16float. Refuse to cache an inexact
    // round trip (e.g. denormal flushing) rather than alias two rays.
    let packed=pack2x16float(nr.xy);
    if(all(bitcast<vec2u>(unpack2x16float(packed))==bitcast<vec2u>(nr.xy))){
      hitPixel=u32(q.y)*u32(extent().x)+u32(q.x);
      hitKey=vec4u(bitcast<u32>(z),packed,bitcast<u32>(nr.z),u32(Q.stamp.x));
    }`:''}/*hitcache:end*/
    ${geometryFirst&&!materials?`// Explicit WL radiance terminates even when its surface is on screen.
    let h=rayHit(startRay,r,1e12,false);
    var hit=vec4f(h.rgb,1.0);
    if(h.w==0.0){hit=trace(startRay,r,z,rough);}`:path?`// Screen-space radiance already flattened any further reflections.
    // Resolve geometry first when the author requested additional transport.
    ${footprint}
    /*cloudrays:start*/${cfg.rayCloud?'cloudFirst=cloudLens(n,z);':''}
    /*cloudrays:end*/var hit=reflectedPath(startRay,r,c/*rough:start*/${cfg.rayRoughSamples?',view,n,rough,z,p':''}/*rough:end*/);
    if(hit.w==0.0){hit=trace(startRay,r,z,rough);}`:`
    var hit=trace(startRay,r,z,rough);
    if(hit.w<1.0){
      let alt=rayHit(startRay,r,1e12,false);
      if(alt.w>0.0){
        ${footprint}
        let fallback=${materials?'returnedLight(alt,startRay,r,false,0)':'alt.rgb'};
        hit=vec4f(mix(fallback,hit.rgb,hit.w),1.0);
      }
    }`}
    let mat=textureLoad(base,p,0);
    let f0=mix(vec3f(.04),mat.rgb,mat.a);
    let fr=mix(f0,vec3f(1.0),pow(1.0-saturate(-dot(n,view)),5.0));
    let weight=Q.light.y*hit.w*(1.0-smoothstep(.15,.85,rough))*fr;
    c=mix(c,hit.rgb,weight);
  }/*cloudrays:start*/${cfg.rayCloud?`${cfg.oit&&!cfg.rayAdditive?'':`
  let foreground=textureLoad(other,p,0);
  c=foreground.rgb+c*${cfg.rayAdditive?'1.':'(1.-foreground.a)'};`}
  if(Q.flags.w>0.){
    let total=textureLoad(sums,p,0);
    let keep=exp(-textureLoad(depthSum,p,0).x);
    c=mix(total.rgb/max(total.a,1e-7),c,keep);
  }`:''}/*cloudrays:end*/
  if(Q.light.w>0.0){
    // Stratified extinction in exponential height density, terminated at
    // the visible surface. Blue-biased molecular and grey aerosol lobes.
    let distance_=min(z*length(dir),80000.0);
    let mu=dot(view,F[8].xyz);
    let rayleigh=vec3f(.26,.55,1.0);
    let mie=vec3f(.15);let sigma=rayleigh+mie;
    let phase=rayleigh*(.75*(1.0+mu*mu))+mie*(.3916*inverseSqrt(pow(max(.03,1.6084-1.56*mu),3.0)));
    let H=min(8000.0,8.0/max(Q.light.w,1e-6));
    let dy=view.y*distance_/H;
    let air=exp(clamp(-F[4].y/H,-4.0,4.0));
    let path=air*distance_*select((1.0-exp(clamp(-dy,-8.0,8.0)))/select(dy,1.0,abs(dy)<.001),1.0,abs(dy)<.001);
    let trans=exp(-sigma*Q.light.w*path);
    let sun=F[9].rgb*smoothstep(-.16,.18,F[8].y);
    c=c*trans+(1.0-trans)*(phase/sigma*sun+F[8].w*.22);
  }
  /*solarround:start*/${cfg.roundSolar?`// Keep SDR unchanged. For HDR channels the two formats share the
  // normal range up to the existing clamp. Drop 13 low mantissa bits,
  // adding half a step minus one plus the retained low bit (ties to even).
  let m=bitcast<vec3u>(c);
  let rounded=(m+vec3u(4095u)+((m>>vec3u(13u))&vec3u(1u)))&vec3u(0xffffe000u);
  c=select(c,bitcast<vec3f>(rounded),c>vec3f(1.));
  `:''}/*solarround:end*/return vec4f(min(c,vec3f(62000.0)),z);
}

// Velocity uses the previous pose of this instance in the previous
// camera. Sky, uncovered pixels and media fall back to camera reprojection.
fn correspondence(p:vec2i,uv:vec2f,z:f32)->vec3f{
  let v=textureLoad(velocity,p,0);
  if(v.w>.98){return vec3f(uv+v.xy,v.z);}
  let q=vec4f(F[4].xyz+z*ray(uv),1.0);let d=dot(q,prior[3]);
  return vec3f(vec2f(dot(q,prior[0]),dot(q,prior[1]))/max(d,.0001)*vec2f(.5,-.5)+.5,select(d,62000.0,z>61000.0));
}
@fragment fn temporal(@builtin(position) q:vec4f)->@location(0) vec4f{
  let p=vec2i(q.xy);let uv=q.xy/extent();
  let center=textureLoad(image,p,0);
  if(Q.flags.x==0.0||Q.tone.x==0.0){return center;}
  let prev=correspondence(p,uv,center.a);
  if(prev.z<=0.0||!inside(prev.xy)){return center;}
  let old=textureSampleLevel(other,smp,prev.xy,0.0);
  if(abs(old.a-prev.z)>max(.004,prev.z*.022)){return center;}
  var lo=center.rgb;var hi=lo;
  for(var j=-1;j<=1;j++){for(var i=-1;i<=1;i++){
    let neighbor=textureLoad(image,clamp(p+vec2i(i,j),vec2i(0),vec2i(extent())-1),0);
    if(abs(neighbor.w-center.w)>.04*center.w){continue;}
    lo=min(lo,neighbor.rgb);hi=max(hi,neighbor.rgb);
  }}
  let delta=length((uv-prev.xy)*extent()-Q.jitterSize.xy);
  let clip=clamp(old.rgb,lo,hi);
  let change=abs(energy(clip-center.rgb))/(.05+energy(center.rgb+clip));
  let w=Q.tone.x*(1.0-.75*change)/(1.0+.035*delta);
  return vec4f(mix(center.rgb,clip,w),center.w);
}
fn circle(z:f32)->f32{return clamp(Q.lens.z*(1.0-Q.lens.y/max(z,1e-4)),-48.0,48.0);}
fn highlight(uv:vec2f)->vec3f{
  let c=radiance(uv);
  return c*max(0.0,1.0-1.0/max(energy(c),.0001));
}
@fragment fn lens(@builtin(position) q:vec4f)->@location(0) vec4f{
  let p=vec2i(q.xy);let uv=q.xy/extent();let center=textureLoad(image,p,0);
  var c=center.rgb;
  let z=center.a;
  var trail=vec2f(0.0);
  if(Q.lens.x>0.0&&Q.flags.x!=0.0){
    let previous=correspondence(p,uv,z);
    if(previous.z>0.0){
      let velocityPx=((previous.xy-uv)*extent()+Q.jitterSize.xy)*Q.lens.x;
      trail=velocityPx*min(1.0,56.0/max(length(velocityPx),.001));
    }
  }
  // Extend a fast foreground silhouette into the neighbouring background
  // only when its swept path reaches this pixel. Reject more distant paths.
  var carried=false;
  if(Q.lens.x>0.0&&Q.flags.x!=0.0){
    var closest=z;
    for(var k=0;k<8;k++){
      let dir=array<vec2f,8>(vec2f(1,0),vec2f(-1,0),vec2f(0,1),vec2f(0,-1),
        vec2f(.707,.707),vec2f(-.707,.707),vec2f(.707,-.707),vec2f(-.707,-.707))[k];
      for(var j=0;j<2;j++){
        let offset=dir*select(4.0,15.0,j==1);
        let u=uv+offset/extent();
        if(!inside(u)){continue;}
        let cell=pixel(u);let vz=textureLoad(image,cell,0).a;
        if(vz>=closest*.97){continue;}
        let v=textureLoad(velocity,cell,0);
        if(v.w<.99){continue;}
        let speed=(v.xy*extent()+Q.jitterSize.xy)*Q.lens.x;
        let span=length(speed);
        if(span<.45||abs(dot(speed,dir))<.86*span){continue;}
        let sweep=speed*min(1.0,56.0/span);
        // A probe finds a candidate velocity, not the distance to the edge.
        // When it lies beyond the shutter interval, verify the actual end
        // of the swept segment against the candidate's depth instead.
        if(length(offset)>.5*length(sweep)){
          let end=uv+.5*sign(dot(speed,dir))*sweep/extent();
          if(!inside(end)||abs(textureLoad(image,pixel(end),0).a-vz)>.03*vz){continue;}
        }
        closest=vz;trail=sweep;carried=true;
      }
    }
  }
  let coc=circle(z);
  if(abs(coc)>.4||length(trail)>.45){
    var sum=c;var weight=1.0;
    var tap=vec2f(1.0,0.0);
    // Uniform area samples over the aperture plus a permuted exposure
    // time. Read before tone mapping to preserve out-of-focus highlights.
    for(var k=0;k<24;k++){
      let t=(f32((k*7)%24)+.5)/24.0-.5;
      let radius=abs(coc)*sqrt((f32(k)+.5)/24.0);
      let angle=(atan2(tap.y,tap.x)+3.14159265)*6.0/6.2831853;
      let blade=.8660254/cos((fract(angle)-.5)*1.04719755);
      let v=uv+(tap*radius*blade+t*trail)/extent();
      var sample_=textureSampleLevel(image,smp,v,0.0);
      // A bilinear tap straddling two depth planes invents a third focal
      // distance and carries the sharp foreground's colour into a blurred
      // background. Use the actual surface sample at such discontinuities.
      if(abs(coc)>.4&&abs(sample_.w-z)>max(.001,.002*z)){
        let surface=textureLoad(image,pixel(v),0);
        if(abs(surface.w-sample_.w)>max(.001,.002*surface.w)){sample_=surface;}
      }
      let sampleCoc=circle(sample_.w);let spread=abs(sampleCoc);
      let same=abs(sample_.w-z)<max(.001,.025*z);
      var w=select(smoothstep(radius-1.0,radius+1.0,spread),1.0,same);
      // A nearer plane on the far side of focus has a smaller footprint
      // for this aperture ray. Mixed MSAA edge pixels are in that interval
      // too. They must not deposit sharp foreground colour into the far blur.
      // Near-field defocus and covered shutter sweeps still contribute.
      if(coc>.4&&sampleCoc>=-.4&&sample_.w<z*.975){w=0.0;}
      if(sample_.w<z*.96&&spread<.5*radius){w=0.0;}
      if(carried&&sample_.w<z*.97&&textureLoad(velocity,pixel(v),0).w>.97){w=1.0;}
      // Do not blend past the outer edge of the framebuffer.
      if(!inside(v)){w=0.0;}
      sum+=sample_.rgb*w;weight+=w;
      tap=mat2x2f(-.73737,.67549,-.67549,-.73737)*tap;
    }
    c=sum/weight;
  }
  if(Q.lens.w>0.0){
    var glow=vec3f(0.0);
    for(var k=1;k<=8;k++){
      let r=f32(k)/8.0;
      let axis=vec2f(.12*r*r,0.0);
      glow+=(highlight(uv-axis)+highlight(uv+axis))*(1.0-r)*vec3f(.08,.1,.14);
      let reflected=.5+(.5-uv)*(.28+1.15*r);
      if(inside(reflected)){glow+=highlight(reflected)*vec3f(.035,.052,.048);}
    }
    c+=glow*Q.lens.w;
  }
  c*=exp2(Q.tone.y);
  c=mix(vec3f(energy(c)),c,Q.tone.w);
  if(Q.tone.z!=1.0){c=.18*pow(clamp(c/.18,vec3f(0.0),vec3f(4e8)),vec3f(Q.tone.z));}
  return vec4f(clamp(c,vec3f(0.0),vec3f(62000.0)),1.0);
}
`;}

// A cluster has 48 inline indices. Its complete membership is the
// intersection of its X, Y and depth bit sets, at most 128 words per axis.
// Reserve by the sum of the axes, never by (clusters * maximum lights).
// One bit per source on each axis. The adjacent-cell halo covers
// float32 rounding at boundaries. A degenerate extent uses a single cell.
export function lightSpace(buffer,data){
  const words=Math.ceil(data.length/256),end=8+96*words;
  const bins=new Uint32Array(buffer.buffer,buffer.byteOffset,buffer.length);
  bins.fill(0,8,end);
  for(let axis=0;axis<3;axis++){
    let lo=Infinity,hi=-Infinity;
    for(let i=0;i<data.length;i+=8){
      const p=data[i+axis],r=data[i+3];
      lo=Math.min(lo,p-r);hi=Math.max(hi,p+r);
    }
    const origin=buffer[axis]=Math.fround(lo);
    const factor=Math.fround(32/(hi-lo));
    const valid=Number.isFinite(origin)&&Number.isFinite(factor)&&Math.abs(origin)<3e38&&hi-lo<3e38;
    if(!valid)buffer[axis]=0;
    const scale=buffer[4+axis]=valid?factor:0;
    const cell=x=>Math.max(0,Math.min(31,Math.floor(x)));
    for(let i=0;i<data.length;i+=8){
      const p=data[i+axis]-buffer[axis],radius=data[i+3];
      const a=cell((p-radius)*scale-1),b=cell((p+radius)*scale+1);
      const index=i>>3;
      for(let k=a;k<=b;k++)bins[8+(axis*32+k)*words+(index>>5)]|=1<<(index&31);
    }
  }
  /*lightwords:start*/if(words>8){
    const groups=(words+31)>>5,total=end+96*groups;
    if(bins.length<total)throw RangeError('missing light word index');
    bins.fill(0,end,total);
    // A summary bit means that a 32-light word intersects this slab.
    // The fine masks still decide the intersection of all three axes.
    for(let cell=0;cell<96;cell++){
      const base=8+cell*words,to=end+cell*groups;
      for(let w=0;w<words;w++)if(bins[base+w])bins[to+(w>>5)]|=1<<(w&31);
    }
    return total*4;
  }
  /*lightwords:end*/return end*4;
}

export function lightClusters(w,h){
  const nx=Math.ceil(w/32),ny=Math.ceil(h/32),inline=nx*ny*8*49;
  return {w,h,nx,ny,inline,indices:new Uint32Array(inline+(nx+ny+8)*128),
    camera:new Float32Array(16),depths:new Float64Array(4096*2)};
}
export function fillLightClusters(grid,F,data,stats){
  const {w,h,nx,ny,indices:a,inline,depths}=grid;
  const n=data.length/8,words=Math.ceil(n/32),end=inline+(nx+ny+8)*words;
  stats.peakTile=stats.peakCandidates=stats.overflowEntries=stats.overflowTiles=stats.droppedEntries=0;
  if(!n)return 0;
  a.fill(0,inline,end);
  const scaleX=Math.hypot(F[0],F[1],F[2]),scaleY=Math.hypot(F[4],F[5],F[6]);
  const clip=Math.max(1e-8,F[31]);
  let near=Infinity,far=0;
  for(let i=0;i<n;i++){
    const k=i*8,x=data[k],y=data[k+1],z=data[k+2];
    // Bound the sphere by its camera-space box. Widen the box to
    // accommodate rounding in the GPU's f32 world reconstruction.
    const epsilon=2e-6*(Math.abs(x)+Math.abs(y)+Math.abs(z)+Math.abs(F[15])+1);
    const d=F[12]*x+F[13]*y+F[14]*z+F[15],r=data[k+3]+epsilon;
    const lo=Math.max(clip,d-r),hi=Math.min(61000,d+r);
    if(hi<lo)continue;
    const sx=F[0]*x+F[1]*y+F[2]*z+F[3],sy=-(F[4]*x+F[5]*y+F[6]*z+F[7]);
    const l=sx-r*scaleX,u=sx+r*scaleX,b=sy-r*scaleY,t=sy+r*scaleY;
    const x0=Math.max(0,Math.floor((1+l/(l<0?lo:hi))*w/64));
    const x1=Math.min(nx-1,Math.floor((1+u/(u<0?hi:lo))*w/64));
    const y0=Math.max(0,Math.floor((1+b/(b<0?lo:hi))*h/64));
    const y1=Math.min(ny-1,Math.floor((1+t/(t<0?hi:lo))*h/64));
    if(x1<x0||y1<y0)continue;
    const word=inline+(i>>5),bit=1<<(i&31);
    for(let j=x0;j<=x1;j++)a[word+j*words]|=bit;
    for(let j=nx+y0;j<=nx+y1;j++)a[word+j*words]|=bit;
    near=Math.min(near,lo);far=Math.max(far,hi);
    depths[2*i]=lo;depths[2*i+1]=hi;
  }
  grid.start=Number.isFinite(near)?Math.fround(near):0;
  grid.dz=Math.fround(8/Math.max(.001,far-grid.start));
  const zBase=inline+(nx+ny)*words;
  for(let i=0;i<n;i++){
    const x0=Math.min(7,Math.max(0,Math.floor((depths[2*i]-grid.start)*grid.dz-.00001)));
    const x1=Math.min(7,Math.floor((depths[2*i+1]-grid.start)*grid.dz+.00001));
    // An off-screen light has neither an X nor a Y bit. Any stale
    // depth interval for it is eliminated by the intersection.
    for(let j=x0;j<=x1;j++)a[zBase+j*words+(i>>5)]|=1<<(i&31);
  }
  let dst=0,peak=0;
  for(let z=0;z<8;z++)for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){
    const X=inline+x*words,Y=inline+(nx+y)*words,Z=zBase+z*words;
    let count=0;
    for(let k=0;k<words;k++){
      let mask=a[X+k]&a[Y+k]&a[Z+k];
      if(!mask)continue;
      while(mask&&count<48){
        a[dst+(++count)]=32*k+31-Math.clz32(mask&-mask);
        mask&=mask-1;
      }
      if(mask){
        // Count overflow in parallel without walking the candidate list.
        let q=mask-((mask>>>1)&0x55555555);
        q=(q&0x33333333)+((q>>>2)&0x33333333);
        count+=Math.imul((q+(q>>>4))&0x0f0f0f0f,0x01010101)>>>24;
      }
    }
    a[dst]=count;dst+=49;
    peak=Math.max(peak,count);
    if(count>48){stats.overflowTiles++;stats.overflowEntries+=count-48;}
  }
  stats.peakCandidates=peak;
  stats.peakTile=Math.min(48,peak);
  return peak>48?end:inline;
}

// Only compiled when reachable WL materials participate in world-space
// transport. Intersection records contain leaf, two barycentrics, distance.
function rayFaceType(varying){
  return `struct RayFace {
    a:vec4f, na:vec4f, b:vec4f, nb:vec4f, c:vec4f, nc:vec4f, tint:vec4f
    ${varying?', va:vec4f, vb:vec4f, vc:vec4f':''}
  }`;
}
function rayLighting(materials,gradients,varying,path,layers,media,lazy,environment/*deeprays:start*/,deep/*deeprays:end*//*raydust:start*/,particles/*raydust:end*//*seam:start*/,endpoints/*seam:end*/){
  // Separate surface evaluation from lighting when a shadow ray can
  // evaluate opacity. Keep the opaque shader's original inline code.
  const fragment=`let a=rayFaces[u32(tag.y)];
  let w=1.0-hit.y-hit.z;
  let pt=w*a.a+hit.y*a.b+hit.z*a.c;
  let ns=w*a.na+hit.y*a.nb+hit.z*a.nc;
  let n=unit(ns.xyz);
  var f=S_core_Fragment(x,pt.xyz,n,-d,a.tint,vec2f(pt.w,ns.w),F[4].w,hit.w,${varying?'w*a.va+hit.y*a.vb+hit.z*a.vc':'vec4f(0.0)'},0.0,vec3f(0.0),vec3f(0.0));
  ${gradients?'if(rayNeedsGradients(u32(tag.x))){f=rayOffsets(hit,a,d,f,u32(tag.x));}':''}
  `;
  const evaluate=fragment+`let s=${gradients?'rayFinish(u32(tag.x),rayMaterial(u32(tag.x),f))':'rayMaterial(u32(tag.x),f)'};`;
  const one=media?'vec3f(1.0)':'1.0';
  return materials+'\n'+rayFaceType(varying)+`
@group(0) @binding(16) var<storage,read> rayFaces:array<RayFace>;
struct RaySample { radiance:vec3f, diffuse:vec3f, normal:vec3f${path?', optics:vec4f':''} }
${gradients?rayDifferentials(varying,path/*seam:start*/||endpoints/*seam:end*/,media/*deeprays:start*/,deep/*deeprays:end*/):''}
/*deeprays:start*/${deep?`struct DeepInput { s:S_core_Medium, normal:vec3f, variance:f32 }
var<private> deepX:vec3f;
var<private> deepY:vec3f;
fn rayDeepAt(hit:vec4f,x:vec3f,d:vec3f,tag:vec4f)->DeepInput{
  ${fragment}let s=rayMedium(u32(tag.x),f);
  ${gradients?`let face=deepNormal(s,n,d);
  let dx=deepX-face;let dy=deepY-face;
  return DeepInput(s,n,min(.018,(dot(dx,dx)+dot(dy,dy))*(1./12.)));`:'return DeepInput(s,n,0.);'}
}
`:''}/*deeprays:end*/${media?`fn rayInterfaceAt(hit:vec4f,x:vec3f,d:vec3f,tag:vec4f)->RayInterface{
  ${fragment}return rayInterface(rayMedium(u32(tag.x),f),n,d);
}`:''}
/*lightwords:start*/// Retain the original ascending order, including bit 31 and partial words.
fn rayWord(cells:vec3u,words:u32,w:u32,pending:ptr<function,u32>)->u32{
  if(words<=8u){return w;}
  if((w&31u)==0u){
    let groups=(words+31u)>>5u;
    let slot=vec3u(96u*words+(w>>5u))+(cells/vec3u(words))*groups;
    *pending=extra.bits[slot.x]&extra.bits[slot.y]&extra.bits[slot.z];
  }
  if(*pending==0u){return w|0x8000001fu;}
  let next=(w&0xffffffe0u)+firstTrailingBit(*pending);
  *pending=*pending&(*pending-1u);
  return next;
}
/*lightwords:end*/fn rayLamps(world:vec3f,n:vec3f,albedo:vec3f)->vec3f{
  let count=u32(Q.flags.z);
  if(count==0u||!any(albedo>vec3f(0.0))){return vec3f(0.0);}
  var result=vec3f(0.0);
  let words=(count+31u)/32u;
  var cells=vec3u(0u);
  if(count>32u){
    let pos=(world-extra.origin.xyz)*extra.scale.xyz;
    cells=(vec3u(clamp(pos,vec3f(0.0),vec3f(31.0)))+vec3u(0u,32u,64u))*words;
  }
  /*lightwords:start*/var pending=0u;
  /*lightwords:end*/for(var w=0u;w<words;w++){
    /*lightwords:start*/if(words>8u){
      let next=rayWord(cells,words,w,&pending);
      w=next&0x7fffffffu;
      if((next&0x80000000u)!=0u){continue;}
    }
    /*lightwords:end*/var mask=0xffffffffu>>(32u-min(32u,count-w*32u));
    if(count>32u){mask=extra.bits[cells.x+w]&extra.bits[cells.y+w]&extra.bits[cells.z+w];}
    while(mask!=0u){
      let i=w*32u+firstTrailingBit(mask);
      mask=mask&(mask-1u);
      let light=extra.items[i];
      let delta=light.p.xyz-world;
      let d2=dot(delta,delta);let r2=light.p.w*light.p.w;
      if(d2>=r2||dot(n,delta)<=0.0){continue;}
      let direction=unit(delta);
      let falloff=1.0-d2*d2/(r2*r2);
      var visibility=${one};
      ${layers?`if(Q.light.z>0.0){
        visibility=mix(${one},rayTransmission(world+direction*.0002,direction,sqrt(d2)-.0002),Q.light.z);
      }`:`if(Q.light.z>0.0&&rayHit(world+direction*.0002,direction,sqrt(d2)-.0002,true).w>0.0){
        visibility-=Q.light.z;
      }`}
      result+=light.c.rgb*(max(0.0,dot(n,direction))*falloff*falloff/(.35+d2))*albedo*visibility;
    }
  }
  return result;
}
${layers?`fn raySurfaceAt(hit:vec4f,x:vec3f,d:vec3f,tag:vec4f)->S_core_Surface{
  ${evaluate}
  return s;
}
`:''}fn sampleRay(hit:vec4f,x:vec3f,d:vec3f${lazy?',canDefer:bool':''})->RaySample{
  let tag=rayScene[u32(hit.x)].color;
  if(tag.w<2.0){return RaySample(tag.xyz,vec3f(0.0),vec3f(0.0)${path?',vec4f(0.,0.,0.,-1.)':''});}
  ${layers?'let s=raySurfaceAt(hit,x,d,tag); let n=unit(s.normal_);':evaluate}
  let glow=clamp(s.glow_,vec3f(0.0),vec3f(62000.0));
  ${path?`let sheetAlpha=${layers?'select(-1.0,saturate(s.opacity_),rayLayerMode(u32(tag.x))!=0u)':'-1.0'};`:''}
  /*lit:start*/if(s.unlit_){/*lit:end*/return RaySample(glow,vec3f(0.0),n${path?',vec4f(0.,0.,0.,sheetAlpha)':''});/*lit:start*/}/*raydust:start*/${particles?`
  if(s.particle_){
    return RaySample(rayParticle(x,d,s),vec3f(0.),vec3f(0.)${path?',vec4f(0.,0.,0.,sheetAlpha)':''});
  }`:''}/*raydust:end*/
  // Face the outgoing hemisphere on either side of the triangle.
  let normal=unit(s.normal_)*select(1.0,-1.0,dot(s.normal_,d)>0.0);
  let rho=saturate(s.albedo_)*(1.0-saturate(s.metal_));
  ${lazy?`let weight=rayResponse(s,normal,d);
  if(canDefer&&sheetAlpha<0.0&&all(weight==vec3f(1.0))){
    return RaySample(vec3f(0.0),rho,normal,vec4f(weight,-2.0));
  }`:''}
  ${environment?`let face=rayFaces[u32(tag.y)];
  let ng=unit((1.-hit.y-hit.z)*face.na.xyz+hit.y*face.nb.xyz+hit.z*face.nc.xyz);
  let front=select(ng,-ng,dot(ng,d)>0.);`:''}
  let outgoing=glow+rayDirect(x,normal,-d,s${environment?',front':''})+rayLamps(x,normal,rho);
  return RaySample(outgoing,rho,normal${lazy?',vec4f(weight,sheetAlpha)':path?',vec4f(rayResponse(s,normal,d),sheetAlpha)':''});/*lit:end*/
}
fn returnedLight(hit:vec4f,p:vec3f,d:vec3f,again:bool,k:i32)->vec3f {
  let x=p+hit.w*d;
  let a=sampleRay(hit,x,d${lazy?',false':''});
  if(!again || !any(a.diffuse>vec3f(0.0)) || dot(a.normal,a.normal)<.5){return a.radiance;}
  // Permute the second set of strata so parallel cards do not cause
  // every path to retrace the lateral offset of the first segment.
  let j=(k*11+7)%16;
  let n=a.normal;
  let axis=select(vec3f(0.0,0.0,1.0),vec3f(0.0,1.0,0.0),abs(n.z)>.95);
  let u=unit(cross(axis,n));let v=cross(n,u);
  let theta=f32(j)*2.39996323;
  let r2=(f32(j)+.5)/16.0;
  let outgoing=(cos(theta)*u+sin(theta)*v)*sqrt(r2)+n*sqrt(1.0-r2);
  let start=x+n*.0002;
  let otherHit=rayHit(start,outgoing,1e12,false);
  if(otherHit.w==0.0){return a.radiance;}
  let b=sampleRay(otherHit,start+otherHit.w*outgoing,outgoing${lazy?',false':''});
  return a.radiance+Q.light.x*a.diffuse*b.radiance;
}
`;
}

// Reflect the two camera ray offsets through the local tangent plane.
// Extend the hit triangle continuously beyond its edges, exactly as a
// rasterizer uses helper lanes for derivatives at a primitive boundary.
function rayDifferentials(varying,path,media/*deeprays:start*/,deep/*deeprays:end*/){return `
var<private> rayTravel:f32;
var<private> raySpreadX:vec3f;
var<private> raySpreadY:vec3f;
fn rayNeighbour(f:S_core_Fragment,h:vec4f,a:RayFace,d:vec3f,step:vec3f${media?',isX:bool':''})->S_core_Fragment{
  let node=rayScene[u32(h.x)];
  let u=node.b.xyz${path?'-node.a.xyz':''};let v=node.c.xyz${path?'-node.a.xyz':''};
  let dir=d+step;
  let det=dot(u,cross(dir,v));
  if(abs(det)<1e-12){return f;}
  let travel=rayTravel+h.w;
  ${media?`let shift=select(vec3f(0.),select(rayShiftY,rayShiftX,isX),rayTravel>0.);
  let diff=travel*step+shift;
  let ds=dot(diff,cross(dir,v))/det;
  let dt=dot(dir,cross(diff,u))/det;`:`let ds=-travel*dot(d,cross(dir,v))/det;
  let dt=-travel*dot(dir,cross(d,u))/det;`}
  let s=h.y+ds;let t=h.z+dt;
  let pt=(1.0-s-t)*a.a+s*a.b+t*a.c;
  let ns=(1.0-s-t)*a.na+s*a.nb+t*a.nc;
  var g=f;
  g.world_+=ds*u+dt*v;
  ${varying?'g.attr_=(1.0-s-t)*a.va+s*a.vb+t*a.vc;':''}
  g.local_=pt.xyz;g.uv_=vec2f(pt.w,ns.w);
  g.normal_=unit(ns.xyz);g.view_=-unit(dir);
  g.dist_=length(g.world_-f.world_+h.w*d);
  return g;
}
fn footprint(f:S_core_Fragment)->S_core_Fragment{
  var g=f;
  g.worldDx_=rayWorldX;g.worldDy_=rayWorldY;
  g.pixelSpan_=max(length(rayWorldX),length(rayWorldY));
  return g;
}
fn rayOffsets(hit:vec4f,a:RayFace,d:vec3f,f:S_core_Fragment,id:u32)->S_core_Fragment{
  var dx=raySpreadX;var dy=raySpreadY;
  if(rayTravel==0.0){
    // For a diffuse leg use a cone with the angular width of one camera
    // pixel. No distinct neighbouring pixel owns the same stochastic path.
    let axis=select(vec3f(0.,0.,1.),vec3f(0.,1.,0.),abs(d.z)>.95);
    dx=unit(cross(axis,d))*(2.*length(F[5].xyz)/extent().x);
    dy=unit(cross(d,dx))*(2.*length(F[6].xyz)/extent().y);
  }
  let gx=rayNeighbour(f,hit,a,d,dx${media?',true':''});
  let gy=rayNeighbour(f,hit,a,d,dy${media?',false':''});
  rayWorldX=gx.world_-f.world_;rayWorldY=gy.world_-f.world_;
  rayNative=vec4f(gx.uv_-f.uv_,gy.uv_-f.uv_);
  if(rayNeedsOffsets(id)){
    ${media?`if(rayLayerMode(id)>=3u){
      /*deeprays:start*/${deep?`rayIndex=0u;rayPhase=1u;let mx=rayMedium(id,footprint(gx));rayLength.x=rayIndex;
      rayIndex=0u;rayPhase=2u;let my=rayMedium(id,footprint(gy));rayLength.y=rayIndex;
      if(rayIsDeep(id)){
        deepX=deepNormal(mx,gx.normal_,-gx.view_);
        deepY=deepNormal(my,gy.normal_,-gy.view_);
      }`:`/*deeprays:end*/rayIndex=0u;rayPhase=1u;_=rayMedium(id,footprint(gx));rayLength.x=rayIndex;
      rayIndex=0u;rayPhase=2u;_=rayMedium(id,footprint(gy));rayLength.y=rayIndex;/*deeprays:start*/`}/*deeprays:end*/
      rayIndex=0u;rayPhase=0u;
      return footprint(f);
    }`:''}
    rayIndex=0u;rayPhase=1u;let sx=rayMaterial(id,footprint(gx));rayLength.x=rayIndex;
    rayIndex=0u;rayPhase=2u;let sy=rayMaterial(id,footprint(gy));rayLength.y=rayIndex;
    rayHeightX=vec3f(sx.height_,sx.coat_height_,sx.grain_);
    rayHeightY=vec3f(sy.height_,sy.coat_height_,sy.grain_);
    rayIndex=0u;rayPhase=0u;
  }
  return footprint(f);
}
`;}
