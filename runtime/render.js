// WebGPU backend: copies the module's frame buffers to the GPU and issues the draws it selected. No per-program knowledge.
import {openDevice} from './device.js';
import {instanceRays} from './ray-geometry.js';
import {createCinema,opaqueCinema} from './cinema.js';
import {WordSpan} from './vector.js';
import {textureBank} from './textures.js';
import {poseBank} from './rig.js';
import { patchCache } from './patches.js';
const SHADOW = 2048, HDR = 'rgba16float';

// Inspect the exact WordSpan sent to binding 4. A full count alone does
// not prove identity: grouping by material can permute the BVH order.
export function identityOrder({data,words},nStatic) {
  if(words!==nStatic)return false;
  for(let i=0;i<words;i++)if(data[i]!==i)return false;
  return true;
}

/*inkupload:start*/// Imprint fields are written only by the view. Each renderer owns its own
// revision stamp so recreating a device always sends the current snapshot.
// queue.writeBuffer copies the bytes before returning, so no mirror is needed.
export class InkFieldSpan {
  constructor(prog){this.prog=prog;}
  update(src,start,n){
    const versions=this.prog.inkVersions;
    if(!versions){
      // A host without the presentation runtime may still populate Wasm.
      this.versions=null;
      const span=this.fallback??=new WordSpan();
      if(!span.update(src,start,n))return false;
      this.first=span.first;this.length=span.length;this.data=span.data;
      return true;
    }
    const version=versions.get(start*4);
    if(this.versions===versions && this.version===version)return false;
    this.versions=versions;this.version=version;this.fallback=null;
    this.first=0;this.length=n;this.data=src.subarray(start,start+n);
    return true;
  }
}

/*inkupload:end*/export async function createRenderer(canvas, prog, files, onLost, onCompile, warm) {
  let bank;
  const {adapter,dev}=await (warm ?? openDevice(prog.meta.requiredLimits));
  const timing=dev.features.has('timestamp-query');
  // The previous surface is the radiance fallback of a transmitted path.
  // Preserve its low blue bits instead of requantizing a packed HDR value.
  const preciseLayers=!!(prog.meta.rayShader&&prog.meta.cinema?.reflectionLayers);
  const rgb=!preciseLayers&&dev.features.has('rg11b10ufloat-renderable')?'rg11b10ufloat':HDR;
  const { meta, mem, sections } = prog, L = meta.layout, sdrFormat = navigator.gpu.getPreferredCanvasFormat(), ctx = canvas.getContext('webgpu'); let alive = true;
  /*latentsky:start*/const skyOnly=meta.emptyDepth&&meta.cinema&&!meta.cloud&&!meta.batches.length&&!meta.materials.length;
  /*latentsky:end*/const direct=meta.output==='direct', mixed=meta.output==='mixed', emptyDepth=!!meta.emptyDepth;
  // Direct solid output clears and writes alpha=1 everywhere. It is
  // already premultiplied, so the compositor need not force it opaque.
  const solidCanvas=direct && !meta.materials.some(m=>m.blend);
  const {gamut='srgb',curve='aces',headroom=1}=meta.cinema??{};
  const extended=headroom>1,p3=gamut==='display-p3',fmt=extended?HDR:sdrFormat;
  const config={device:dev,format:fmt,alphaMode:meta.transparent||solidCanvas?'premultiplied':'opaque'};
  if(p3)config.colorSpace=gamut;
  if(extended)config.toneMapping={mode:'extended'};
  ctx.configure(config);
  if(p3||extended){
    const active=ctx.getConfiguration?.();
    if((p3&&active?.colorSpace!==gamut)||(extended&&active?.toneMapping?.mode!=='extended')){
      dev.destroy();
      throw Error('Requested cinema output unavailable: '+gamut+' at '+headroom+'x reference white');
    }
  }
  const errors = [];
  dev.lost.then(i => { if (alive) { alive = false; bank?.destroy(); onLost(i); } }); dev.onuncapturederror = e => { errors.push(e.error.message); console.error('WebGPU: ' + e.error.message); };

  // ---- program shaders
  onCompile?.();
  const code = sections.wgsl;
  // AO and bilateral depth use two half-floats. A third channel is
  // needed only by scenes with volumetric shafts.
  const aoFormat=meta.shafts ? HDR : 'rg16float';
  const sharpMirror=meta.reflection && meta.materials.some(m=>m.sharpMirror);
  const rays=!direct && meta.materials.some(m=>m.reflect);
  const volumes=rays && !!L.proxy_rays;
  const mist=!direct && !!L.fog_regions;
  const depthFormat=rays?HDR:'rg16float';
  const postCode=direct?null:`const EMPTY_DEPTH=${emptyDepth}; const P3=${p3}; const HEADROOM:f32=${headroom}; const CURVE=${['aces','linear','reinhard'].indexOf(curve)}; const SCREEN_RAYS=${rays}; const SHAFTS=${!!meta.shafts}; const RAIN=${!!meta.rain};\n`+files.post.replace('/*display*/',mixed?'@group(0) @binding(8) var displayTex:texture_2d<f32>;':'')
    .replace(/\/\*volume\*\/([\s\S]*?)\/\*end-volume\*\//g,volumes?'$1':'')
    .replace(/\/\*dof\*\/([\s\S]*?)\/\*end-dof\*\//g,meta.dof?'$1':'')
    .replace(/\/\*local-fog\*\/([\s\S]*?)\/\*end-local-fog\*\//g,mist?'$1':'')
    .replace('/*rays*/',rays?'c+=bounce_light(i.uv,z);':/*latentsky:start*/skyOnly?'c=select(c,quantizeToF16(min(c,vec3f(62000.0))),c>vec3f(61984.0));':/*latentsky:end*/'')
    .replace('/*coverage*/',mixed?'let display=textureSampleLevel(displayTex,smp,i.uv,0.0);':'let display=vec4f(0.0);');
  const mod = dev.createShaderModule({ code }), post = postCode && dev.createShaderModule({ code:postCode });
  // Validation and pipeline compilation may overlap. Await both before
  // publishing a renderer so a broken program can never submit a frame.
  const validation = Promise.all([[mod,code],[post,postCode]].filter(([m])=>m).map(async ([m,src])=>{
    const e=(await m.getCompilationInfo()).messages.filter(x=>x.type==='error');
    if(e.length)throw new Error('WGSL: '+e.map(x=>`${x.message} @ ${src.split('\n')[x.lineNum-1]?.slice(0,200)}`).join('\n'));
  }));

  /*patchrays:start*/// Reserve the combined host footprint before any reflected grid is
  // submitted. Reuse the resulting indexed pool for the whole device.
  let reservedPool;
  function reserveGeometry(patchBytes){
    const state=new Int32Array(mem.buffer),counts=new Int32Array(mem.buffer,L.count.addr,L.count.words);
    reservedPool=geometryPages(dev,meta,sections,counts,state,patchBytes);
  }
  /*patchrays:end*/const patchJob = meta.patches && patchCache(dev,mod,meta,new Int32Array(mem.buffer,L.count.addr,L.count.words)/*patchrays:start*/,reserveGeometry/*patchrays:end*/);
  // ---- buffers
  const G = GPUBufferUsage, buf = (size, usage) => dev.createBuffer({ size: Math.max(16, size), usage: usage | G.COPY_DST }), bytes = n => L[n].words * 4;
  // A 64^3 periodic lattice shared across all regions and octaves.
  // Match std/noise.hash3 exactly in integer arithmetic. Upload once.
  const regions=mist && buf(bytes('fog_regions'),G.STORAGE);
  const fogResources=[];
  /*local-fog-js*/
  if(mist){
    const voxels=new Uint8Array(64**3);
    for(let i=0;i<voxels.length;i++){
      const m=Math.imul((i&63)*1619+((i>>6)&63)*31337+(i>>12)*6971,374761393);
      const k=Math.imul(m^(m>>>13),1274126177);
      voxels[i]=(k^(k>>>16))>>>16;
    }
    const grid=dev.createTexture({dimension:'3d',size:[64,64,64],format:'r8unorm',usage:GPUTextureUsage.COPY_DST|GPUTextureUsage.TEXTURE_BINDING});
    dev.queue.writeTexture({texture:grid},voxels,{bytesPerRow:64,rowsPerImage:64},[64,64,64]);
    const wrap=dev.createSampler({minFilter:'linear',magFilter:'linear',addressModeU:'repeat',addressModeV:'repeat',addressModeW:'repeat'});
    fogResources.push({buffer:regions},grid.createView(),wrap);
  }
  /*end-local-fog-js*/
  const proxies=volumes && buf(bytes('proxy_rays'),G.UNIFORM);
  const staging=meta.cinema&&!direct?G.COPY_SRC:0;
  const B = { frame: buf(bytes('frame'), G.UNIFORM|staging), lights: buf(direct?16:bytes('lights') + (L.cones?102:70)*16, G.UNIFORM), uniforms: buf(bytes('uniforms'), G.UNIFORM), insts: buf(L.columns||L.staticFields?64:bytes('insts'), G.STORAGE|staging), visible: buf(bytes('visible'), G.STORAGE), morph: buf(L.staticFields?meta.nStatic*L.staticFields.length*4:bytes(L.columns?'columns':'morph'), G.STORAGE) };
  // What the GPU was last given, by name: unchanged data is not sent again, and a frame whose inputs are all unchanged is not drawn again.
  // Each dynamic instance ends in a tint. Inspect the old draw records
  // only when colours changed and displacement cannot read those colours.
  function moved(old,src,start,lo,hi){
    if((lo&15)<12)return true;
    for(let i=(lo|15)+1;i<hi;i+=16)
      for(let k=i;k<i+12;k++)if(old[k]!==src[start+k])return true;
    return false;
  }
  const sent = {insts:new WordSpan(direct||meta.motion.tint?null:moved)};
  function up(buffer,name,words=L[name].words,skip=0,source) {
    const span=sent[name]??=new WordSpan();
    if(!span.update(source??i32,source?0:at(name)+skip,words))return false;
    if(buffer&&span.length)dev.queue.writeBuffer(buffer,(skip+span.first)*4,span.data,span.first,span.length);
    return true;
  }
  // No morph factors exist on a rigid one-level batch. Its binding can
  // carry the compiler's dense f32 columns, compared independently.
  const streams=L.columns&&Array.from({length:L.columns.count},()=>new WordSpan());
  function sendColumns(n){
    let changed=false;
    for(const [i,span] of streams.entries()){
      const first=i*L.columns.stride;
      if(!span.update(i32,at('columns')+first,n))continue;
      changed=true;
      if(span.length)dev.queue.writeBuffer(B.morph,(first+span.first)*4,span.data,span.first,span.length);
    }
    return changed;
  }
  if(L.staticFields){
    // Keep Wasm's full records for bounds and diagnostics. Upload only
    // independent, nonconstant words. Preserve the compiler's BVH order.
    const lanes=L.staticFields,n=lanes.length;
    const source=new Int32Array(mem.buffer,L.insts.addr,16*meta.nStatic);
    const packed=new Int32Array(n*meta.nStatic);
    for(let i=0,base=0;i<meta.nStatic;i++,base+=16)
      for(let k=0;k<n;k++)packed[i*n+k]=source[base+lanes[k]];
    dev.queue.writeBuffer(B.morph,0,packed);
  }else if (meta.nStatic) dev.queue.writeBuffer(B.insts, 0, mem.buffer, L.insts.addr, meta.nStatic * 64);

  // ---- layouts and pipelines
  const S = GPUShaderStage, V = S.VERTEX | S.FRAGMENT, bgl = e => dev.createBindGroupLayout({ entries: e.map((x, binding) => ({ binding, ...x })) });
  // Read-only snapshots in a single pool. Keep the simulation authoritative
  // in Wasm, including restart, playback and device reconstruction.
  const fields=meta.fields?.map(f=>({...f,span:/*inkupload:start*/f.imprint?new InkFieldSpan(prog):/*inkupload:end*/new WordSpan()}));
  const fieldBuffer=fields && buf(fields.reduce((n,f)=>n+4*f.words,0),G.STORAGE);
  /*rayfields:start*/if(meta.rayFields||meta.rayDeform?.fields)B.fields=fieldBuffer;
  /*rayfields:end*//*gridmotion:start*/const vertexFields=new Set(meta.rayDeform?.fields);
  const positionFields=new Set(meta.rayDeform?.positionFields);
  let rayFieldChanged=false,rayPositionChanged=false;
  /*gridmotion:end*/function syncFields(){
    let dirty=false;/*gridmotion:start*/
    rayFieldChanged=rayPositionChanged=false;/*gridmotion:end*/
    for(const {addr,base,span,words} of fields)if(span.update(i32,addr>>2,words)){
      /*gridmotion:start*/if(vertexFields.has(base))rayFieldChanged=true;
      if(positionFields.has(base))rayPositionChanged=true;
      /*gridmotion:end*/dev.queue.writeBuffer(fieldBuffer,base*16+span.first*4,span.data,span.first,span.length);
      dirty=true;
    }
    return dirty;
  }
  const skin=meta.rigs&&poseBank(dev,meta,mem,sections.skin);
  const pages=meta.texturePages;
  const slots=pages?pages.reduce((n,p)=>Math.max(n,p.length),0):meta.textures?.length??0;
  const g0 = bgl([{ visibility: V, buffer: {} }, { visibility: S.FRAGMENT, buffer: {} }, { visibility: V, buffer: {} }, { visibility: S.VERTEX, buffer: { type: 'read-only-storage' } }, { visibility: S.VERTEX, buffer: { type: 'read-only-storage' } },
    { visibility: S.VERTEX, buffer: { type: 'read-only-storage' } },
    ...(meta.labels ? [{ visibility:S.FRAGMENT, texture:{viewDimension:'2d-array'} }, { visibility:S.FRAGMENT, sampler:{} }] : []),
    ...Array.from({length:slots},()=>({visibility:S.FRAGMENT,texture:{}})),
    ...(meta.samplers??[]).map(()=>({visibility:S.FRAGMENT,sampler:{}})),
    ...(skin?[skin.source,skin.motion].map(()=>({visibility:S.VERTEX,buffer:{type:'read-only-storage'}})):[]),
    ...(meta.cells??[]).map(({binding}/*cellmotion:start*/,i/*cellmotion:end*/)=>({binding,visibility:/*cellmotion:start*/(meta.motion.cells?.vertex&(1<<i))?V:/*cellmotion:end*/S.FRAGMENT,buffer:{type:'read-only-storage'}})),
    ...(fields?[{binding:meta.fieldBinding,visibility:V,buffer:{type:'read-only-storage'}}]:[])]);
  const litBindings = [{ visibility: S.FRAGMENT, texture: { sampleType: 'depth', viewDimension: '2d-array' } }, { visibility: S.FRAGMENT, sampler: { type: 'comparison' } }, { visibility: S.FRAGMENT, texture: {} }, { visibility: S.FRAGMENT, sampler: {} }];
  const indirect = [];
  let response;
  if(sections.dfg){
    const grid=dev.createTexture({size:[32,32],format:'rg8unorm',usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
    dev.queue.writeTexture({texture:grid},sections.dfg,{bytesPerRow:64},[32,32]);
    response=grid.createView();
    litBindings.push({binding:8,visibility:S.FRAGMENT,texture:{}});
  }
  for(const data of direct?[]:[sections.light,sections.transfer])if(data){
    const [w,h,d] = meta.lightGrid;
    const grid = dev.createTexture({dimension:'3d', size:[w,h,d], format:'rgba8unorm',
      usage:GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST});
    dev.queue.writeTexture({texture:grid},data,{bytesPerRow:w*4,rowsPerImage:h},[w,h,d]);
    indirect.push(grid.createView());
    litBindings.push({binding:5+indirect.length,visibility:S.FRAGMENT,texture:{viewDimension:'3d'}});
  }
  const g1 = !direct && bgl(litBindings);
  const extra = [];
  if(meta.reflection) extra.push({binding:4,visibility:S.FRAGMENT,texture:{}},{binding:5,visibility:S.FRAGMENT,sampler:{}});
  const gMain = extra.length ? bgl([...litBindings,...extra]) : g1;
  const g2 = !direct && bgl([{ visibility: S.VERTEX, buffer: {} }]), empty = bgl([]), lay = (...l) => dev.createPipelineLayout({ bindGroupLayouts: l }), full = { module: mod, entryPoint: 'fullscreen' };
  // Two matching endpoints. Keep positions and UVs at full precision;
  // an octahedral unit normal fits in the fourth word of each endpoint.
  const vbl = [{ arrayStride: 48, attributes: [
    {shaderLocation:0,offset:0,format:'float32x3'}, {shaderLocation:1,offset:12,format:'snorm16x2'},
    {shaderLocation:2,offset:16,format:'float32x2'}, {shaderLocation:3,offset:24,format:'float32x3'},
    {shaderLocation:4,offset:36,format:'uint32'}, {shaderLocation:5,offset:40,format:'float32x2'}
  ] }], ms = { count: 4/*samplemask:start*/, mask: 15/*samplemask:end*/ };
  const target = (m,format) => m.blend ? {format, blend:{
    color:{srcFactor:'src-alpha',dstFactor:'one-minus-src-alpha'},
    alpha:{srcFactor:'one',dstFactor:'one-minus-src-alpha'}
  }} : {format};
  const outputs=m=>{
    if(direct)return [target(m,fmt)];
    const a=[target(m,rgb),{format:depthFormat,writeMask:m.blend?(m.reflect?14:0):15}];
    if(rays){
      // One local ray per pixel. A reflective veil owns the nearest ray,
      // while ordinary transparent surfaces only attenuate its energy.
      const energy=m.reflect?{format:HDR}:target(m,HDR);
      if(m.blend&&!m.reflect)energy.blend.alpha={srcFactor:'zero',dstFactor:'one'};
      a.push(energy);
    }
    if(!mixed)return a;
    const overlay=target(m,'rgba8unorm-srgb');
    // A translucent scene surface attenuates display light behind it.
    if(m.blend&&!m.display)overlay.blend.alpha.srcFactor='zero';
    return [...a,overlay];
  };
  const P = d => dev.createRenderPipelineAsync(d);
  const refracts=meta.materials.some(m=>m.entry.fs && m.medium==='layer');
  const captureLayout=refracts && bgl([
    {binding:1,visibility:S.FRAGMENT,texture:{}},
    {binding:2,visibility:S.FRAGMENT,texture:{}},
    {binding:3,visibility:S.FRAGMENT,sampler:{}},
    ...(mixed?[{binding:4,visibility:S.FRAGMENT,texture:{}}]:[])
  ]);
  const mediumLayout=refracts && lay(g0,gMain,captureLayout);
  const depth = new Map(), shadowLayout = !direct && lay(g0, empty, g2), mainLayout = direct?lay(g0):lay(g0,gMain), reflectLayout = meta.reflection && lay(g0,g1);
  const needed = new Set(meta.batches.filter(b=>!direct||meta.materials[b.mat].display).map(b=>b.mat));
  for (const [i,m] of meta.materials.entries()) if (!direct && needed.has(i) && !m.blend && !m.medium && !depth.has(m.entry.sh)) {
    depth.set(m.entry.sh, P({ layout: shadowLayout, vertex: { module: mod, entryPoint: m.entry.sh, buffers: vbl }, primitive: { cullMode: 'none' }, depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less', depthBias: 1, depthBiasSlopeScale: 1.5 } }));
  }
  const mainSurface=(m,entryPoint)=>P({
    label:entryPoint===m.entry.identity?entryPoint:'',
    layout:m.medium==='layer'?mediumLayout:mainLayout,
    vertex:{module:mod,entryPoint,buffers:m.positionOnly?[{arrayStride:48,attributes:[vbl[0].attributes[0]]}]:vbl},
    fragment:{module:mod,entryPoint:m.entry.fs,targets:outputs(m)},
    primitive:{cullMode:m.twoSided?'none':'back'},
    depthStencil:{format:'depth32float',depthWriteEnabled:!m.blend,depthCompare:'greater'},
    multisample:direct?undefined:ms
  });
  const surfaces = Promise.all(meta.materials.map((m,i) => !needed.has(i) || !m.entry.fs ? null : Promise.all([
    meta.reflection && !m.medium && P({
      layout: reflectLayout, vertex: {module:mod, entryPoint:m.entry.mv, buffers:vbl},
      fragment: {module:mod, entryPoint:m.entry.mf, targets:[target(m,HDR)]},
      primitive: {cullMode:m.twoSided?'none':'front'}, depthStencil: {format:'depth32float', depthWriteEnabled:!m.blend, depthCompare:'greater'}
    }),
    mainSurface(m,m.entry.vs),
    depth.get(m.entry.sh),
    m.entry.identity && mainSurface(m,m.entry.identity)
  ]).then(([mirror,main,shadow,identity])=>({mirror,main,shadow,identity}))));

  const skyState = { depthStencil: /*latentsky:start*/skyOnly?undefined:/*latentsky:end*/{ format: 'depth32float', depthWriteEnabled: false, depthCompare: 'greater-equal' }, multisample: ms };
  const skyTargets = [{ format: rgb },...(emptyDepth?[]:[{format:depthFormat,writeMask:0}]),...(rays?[{format:HDR,writeMask:0}]:[]),...(mixed?[{format:'rgba8unorm-srgb',writeMask:0}]:[])];
  const skyJob = !direct && P({ layout: mainLayout, vertex: full, fragment: { module: mod, entryPoint: 'sky_fs', targets: skyTargets }, ...skyState });
  const envJob = !direct && !emptyDepth && P({ layout: lay(g0), vertex: full, fragment: { module: mod, entryPoint: 'env_fs', targets: [{ format: HDR }] } });
  const pl = !direct && bgl([{ visibility: V, buffer: {} }, { visibility: S.FRAGMENT, sampler: {} }, { visibility: S.FRAGMENT, texture: {} }, { visibility: S.FRAGMENT, texture: {} }, { visibility: S.FRAGMENT, texture: {} }, { visibility: S.FRAGMENT, texture: { sampleType: 'unfilterable-float' } }, { visibility: S.FRAGMENT, texture: { sampleType: 'depth', viewDimension: '2d-array' } }, { visibility: S.FRAGMENT, sampler: { type: 'comparison' } },...(mixed?[{visibility:S.FRAGMENT,texture:{}}]:[]),
    ...(mist?[{binding:9,visibility:V,buffer:{type:'read-only-storage'}},{binding:10,visibility:S.FRAGMENT,texture:{viewDimension:'3d'}},
              {binding:11,visibility:S.FRAGMENT,sampler:{}},{binding:12,visibility:S.FRAGMENT,texture:{}}]:[])]);
  const rayLayout=rays && bgl([{visibility:S.FRAGMENT,texture:{}},{visibility:S.FRAGMENT,texture:{}},{visibility:S.FRAGMENT,texture:{}},{visibility:S.FRAGMENT,sampler:{}},...(volumes?[{visibility:S.FRAGMENT,buffer:{}}]:[])]);
  // Refraction needs a full background even when the near surface fills the
  // viewport. Reuse exact HDR pixels only for an unchanged procedural sky.
  const backdrop = !direct && refracts && meta.sky && Promise.all([
    P({layout:lay(g0),vertex:full,fragment:{module:mod,entryPoint:'sky_fs',targets:[{format:rgb}]}}),
    P({layout:lay(pl),vertex:{module:post,entryPoint:'fullscreen'},fragment:{module:post,entryPoint:'sky_copy',targets:skyTargets},...skyState})
  ]);
  const fx = (entryPoint, format, blend, ...more) => P({ layout: lay(pl, ...more), vertex: { module: post, entryPoint: 'fullscreen' }, fragment: { module: post, entryPoint, targets: [{ format, blend }] } }), add = { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'one', dstFactor: 'one' } };
  // Emit a variant of the same grade shader. Never bypass a consumer of
  // the intermediate image, e.g. defocus taps, bloom, or a temporal stage.
  const foldGrade=/*opaquehdr:start*/!!(/*moduleopaque:start*/opaqueCinema(meta)&&/*moduleopaque:end*/meta.cinema&&!emptyDepth&&!meta.dof&&!rays&&!mixed&&
    !extended&&!p3&&!meta.cloud&&!refracts&&rgb==='rg11b10ufloat')||/*opaquehdr:end*/false;
  const foldedJob=foldGrade&&P({layout:lay(pl),vertex:{module:post,entryPoint:'fullscreen'},
    fragment:{module:post,entryPoint:'grade_fs',constants:{packed_transport:true},targets:[{format:fmt}]}});
  // Render the endpoint once with the same attachment conversion used
  // by transport. Neither a clear nor quantizeToF16 guarantees this bit.
  const endpointJob=foldGrade&&P({layout:'auto',vertex:{module:post,entryPoint:'fullscreen'},
    fragment:{module:post,entryPoint:'stored_limit',targets:[{format:HDR}]}});
  const postJob = direct?[]:Promise.all([!emptyDepth&&fx('half_fs', aoFormat), !emptyDepth&&fx('blur_fs', aoFormat), fx('down_fs', rgb), fx('up_fs', rgb, add), meta.reflection && fx('copy_fs', HDR), fx('grade_fs', fmt,undefined,...(rays?[rayLayout]:[])),!emptyDepth&&fx('filter_env', HDR),(extended||p3)&&fx('preview_fs',sdrFormat,undefined,...(rays?[rayLayout]:[])),mist && P({layout:lay(pl),vertex:{module:post,entryPoint:'mist_vs'},primitive:{topology:'triangle-strip'},fragment:{module:post,entryPoint:'mist_fs',targets:[{format:HDR,blend:add}]}})]);

  // Overlap work independent of the new pipelines (fonts, textures and
  // immutable attachment state) with driver compilation.
  const images=meta.textures && textureBank(dev,prog,canvas,mod);
  // ---- targets
  const X = GPUTextureUsage, tex = (w, h, format, o = {}) => dev.createTexture({ size: [w, h, o.layers ?? 1], format, usage: X.RENDER_ATTACHMENT | (o.usage ?? X.TEXTURE_BINDING), sampleCount: o.ms ?? 1, mipLevelCount: o.mips ?? 1 });
  const shadowWidth=emptyDepth?1:SHADOW,envWidth=emptyDepth?1:224;
  const shadow = !direct && tex(shadowWidth, shadowWidth, 'depth32float', { layers: 3 }), shadowArr = !direct && shadow.createView({ dimension: '2d-array' }), layers = (direct?[]:[0, 1, 2]).map(i => shadow.createView({ dimension: '2d', baseArrayLayer: i, arrayLayerCount: 1 })), ENV_MIPS = emptyDepth?1:7, env = !direct && tex(envWidth, envWidth, HDR, { mips: ENV_MIPS }), envViews = direct||emptyDepth?[]:Array.from({ length: ENV_MIPS }, (_, i) => env.createView({ baseMipLevel: i, mipLevelCount: 1 }));
  const cmp = !direct && dev.createSampler({ compare: 'less', magFilter: 'linear', minFilter: 'linear' }), smp = !direct && dev.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' }), envSmp = !direct && dev.createSampler({ addressModeU: 'repeat', magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
  const bg = (layout, ...r) => dev.createBindGroup({ layout, entries: r.map((resource, binding) => ({ binding, resource })) }), b = x => ({ buffer: x });
  const mirrorSmp = meta.reflection && dev.createSampler({magFilter:'linear',minFilter:'linear',mipmapFilter:'linear'});
  const lighting = (layout, ...mirror) => dev.createBindGroup({layout,entries:[
    ...(response?[{binding:8,resource:response}]:[]),
    ...[shadowArr,cmp,env.createView(),envSmp,...mirror].map((resource,binding)=>({binding,resource})),
    ...indirect.map((resource,i)=>({binding:6+i,resource}))]});

  const common=[b(B.frame),b(B.lights),b(B.uniforms),b(B.insts),b(B.visible),b(B.morph),...(meta.labels?labelAtlas(dev,meta.labels):[])];
  const bind=images=>{
    const resources=[...common,...images,...(bank?.samplers??[]),...(skin?[b(skin.source),b(skin.motion)]:[])];
    const entries=resources.map((resource,binding)=>({resource,binding}));
    for(const {name,binding} of meta.cells??[])entries.push({binding,resource:b(r.compute.buffer(name))});
    if(fields)entries.push({binding:meta.fieldBinding,resource:b(fieldBuffer)});
    return dev.createBindGroup({layout:g0,entries});
  };
  let data,groups,storageViews;/*cellviews:start*/
  let firstViews;
  const viewCache=(meta.rayCells||meta.motion.cells)&&[];
  let viewMask=0;/*cellviews:end*//*cellmotion:start*/
  const stages=meta.motion.cells,versions=[];
  const maskOf=ids=>ids?.reduce((mask,id)=>mask|(1<<id),0)??0;
  const rayMoves=maskOf(meta.rayDeform?.positionCells);
  const rayInputs=maskOf(meta.rayDeform?.cells);
  function changedInputs(){
    if(!stages)return 0;
    // Bindings can be unchanged after two ticks or an in-place upload.
    // A write generation tracks content separately from buffer identity.
    let dirty=0;
    for(let i=0;i<meta.cells.length;i++){
      const v=r.compute.revision(meta.cells[i].name);
      if(v!==versions[i]){versions[i]=v;dirty|=1<<i;}
    }
    return dirty;
  }/*cellmotion:end*/
  const lit = !direct && lighting(g1), none = bg(empty);
  const casc = (direct?[]:[0, 1, 2]).map(i => { const u = buf(16, G.UNIFORM); dev.queue.writeBuffer(u, 0, new Uint32Array([i, 0, 0, 0])); return bg(g2, b(u)); }), black = !direct && tex(1, 1, HDR).createView(), z1 = !direct && tex(1, 1, 'r32float').createView();
  const pg = (src, aux = black, bloom = black, z = z1, display=black,sampler=smp,air=black) => {
    const common=[b(B.frame), sampler, src, aux, bloom, z, shadowArr, cmp,...(mixed?[display]:[])];
    if(!mist)return bg(pl,...common);
    const entries=common.map((resource,binding)=>({resource,binding}));
    for(const [i,resource] of [...fogResources,air].entries())entries.push({binding:9+i,resource});
    return dev.createBindGroup({layout:pl,entries});
  };
  // Every pass that does not depend on the frame is described once, here or per size in `targets`: [descriptor, pipeline, bind group, second group].
  const onto = (view, o) => ({ colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1], ...o }] });
  // Issue every independent compilation before waiting for any one pipeline.
  // Scissored clears use the existing depth atlas, with no extra copy.
  const partial=!direct && meta.nStatic>0 && !meta.patches && !skin;
  const clearJob=partial && P({layout:'auto',vertex:{module:mod,entryPoint:'clear_depth'},
    depthStencil:{format:'depth32float',depthWriteEnabled:true,depthCompare:'always'}});
  const [pipes,skyPipe,envPipe,patches,[halfP,blurP,downP,upP,copyP,gradeP,filterP,previewP,mistP],readyBank,resetDepth,skyCache,foldedGrade,endpointPipe] =
    await Promise.all([surfaces, skyJob, envJob, patchJob, postJob, images, clearJob, backdrop, foldedJob, endpointJob, validation]).catch(async e=>{
      // Prefer the source diagnostic over a downstream invalid-module error.
      alive=false; dev.destroy();
      await validation;
      throw e;
    });

  bank=readyBank;
  const endpoint=foldGrade&&tex(1,1,HDR).createView();
  if(endpoint){
    const e=dev.createCommandEncoder();
    const p=e.beginRenderPass(onto(endpoint));
    p.setPipeline(endpointPipe);p.draw(3);p.end();
    dev.queue.submit([e.finish()]);
  }
  const envPasses = envViews.map((v, i) => i ? [onto(v), filterP, pg(env.createView({baseMipLevel:0,mipLevelCount:i}),black,black,z1,black,envSmp)] : [onto(v), envPipe, data]), shadowPasses = layers.map(view => ({ colorAttachments: [], depthStencilAttachment: { view, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' } })); let T = null, shown = null;
  const cinema=staging?await createCinema({dev,meta,mod,foldGrade,B,pipes,needed,g0,gMain,vbl,rays,smp,black,tex,environment:meta.rayShader&&meta.cinema.rayEnvironment?[env.createView(),envSmp,response,...indirect]:/*deeprays:start*/meta.rayDeep?[response]:/*deeprays:end*/null,dirty:()=>{shown=null;}}):null;
  function targets(w, h) {
    if (T) for (const t of T.all) t.destroy();
    if(direct){
      // Only used inside this pass. If the transient bit is unavailable,
      // tex() keeps the original usage and the experiment reports it.
      const usage=meta.transientDepth?X.TRANSIENT_ATTACHMENT:undefined;
      const depth=tex(w,h,'depth32float',{usage});
      r.directDepthUsage=depth.usage;
      T={w,h,all:[depth],main:{...onto(null,{clearValue:[0,0,0,meta.transparent?0:1]}),
        depthStencilAttachment:{view:depth.createView(),depthClearValue:0,depthLoadOp:'clear',depthStoreOp:'discard'}}};
      return;
    }
    // the multisampled colour is resolved inside the pass, so it needs no memory outside the tiles where the browser can say so
    const msUsage=refracts||cinema?0:(X.TRANSIENT_ATTACHMENT??0);
    const depth = /*latentsky:start*/!skyOnly&&/*latentsky:end*/tex(w, h, 'depth32float', { ms:4, usage:msUsage });
    const local=localChanged && !patches;
    const all=/*latentsky:start*/skyOnly?[]:/*latentsky:end*/[depth], colors=[], outputs=[];
    function layer(format,clearValue=[0,0,0,0]){
      const tile=tex(w,h,format,{ms:4,usage:msUsage}),resolved=tex(w,h,format,local?{usage:X.TEXTURE_BINDING|X.COPY_DST}:{});
      outputs.push(resolved);
      all.push(tile,resolved);
      const resolveTarget=resolved.createView();
      colors.push({view:tile.createView(),resolveTarget,loadOp:'clear',storeOp:'discard',clearValue});
      return resolveTarget;
    }
    const hdr=layer(rgb),z=emptyDepth?z1:layer(depthFormat,[62000,0,0,0]);
    const coupling=rays && layer(HDR),display=mixed?layer('rgba8unorm-srgb'):black;
    // Resolve opaque radiance and view depth once for all optical interfaces.
    // Retain per-sample coverage and depth across the boundary, including
    // silhouettes, mixed display output and the optional reflection mask.
    let capture;
    if(refracts){
      const snapshot=format=>{
        const t=tex(w,h,format); all.push(t);return t.createView();
      };
      // One resolved background for one interface, two alternating
      // backgrounds for any number of ordered strata. Never sample the
      // target currently being written. MSAA depth stays resident.
      const buffers=Array.from({length:Math.min(2,media.length)},()=>{
        const views=[snapshot(rgb),snapshot(depthFormat),...(rays?[undefined]:[]),...(mixed?[snapshot('rgba8unorm-srgb')]:[])];
        const group=dev.createBindGroup({layout:captureLayout,entries:[
          {binding:1,resource:views[0]}, {binding:2,resource:views[1]}, {binding:3,resource:smp},
          ...(mixed?[{binding:4,resource:views.at(-1)}]:[])
        ]});
        return {group,views};
      });
      function pass(dst,load){
        return {
          colorAttachments:colors.map((a,i)=>({...a,loadOp:load,...(dst?{resolveTarget:dst.views[i],storeOp:'store'}:{})})),
          depthStencilAttachment:{view:depth.createView(),depthClearValue:0,depthLoadOp:load,depthStoreOp:dst||cinema?'store':'discard'}
        };
      }
      capture={buffers,opaque:pass(buffers[0],'clear'),next:buffers.map(buf=>pass(buf,'load')),finish:pass(null,'load')};
    }
    const hw=Math.max(1,w>>1),hh=Math.max(1,h>>1),half=!emptyDepth&&tex(hw,hh,aoFormat),blur=!emptyDepth&&tex(hw,hh,aoFormat);
    const mips=Math.max(1,Math.min(6,1+Math.floor(Math.log2(Math.max(hw,hh))))),bloom=tex(hw,hh,rgb,{mips});
    const graded=cinema?cinema.resize(w,h,all,depth,hdr,/*profile:start*/emptyDepth?black:/*profile:end*/z/*reuse:start*/,
      // After the last optical interface only resolved colours and MSAA
      // depth remain live. Borrow colour tiles of exactly the required format.
      meta.cinema?.rayRoughSamples?colors.filter((_,i)=>outputs[i].format===HDR).map(a=>a.view):null/*reuse:end*/):hdr;
    const bv=Array.from({length:mips},(_,i)=>bloom.createView({baseMipLevel:i,mipLevelCount:1})),down=[graded,...bv].map(x=>pg(x));
    if(!emptyDepth)all.push(half,blur);
    all.push(bloom);
    const radiance=rays && bg(rayLayout,coupling,bloom.createView({baseMipLevel:Math.min(1,mips-1)}),env.createView(),envSmp,...(volumes?[b(proxies)]:[]));
    let primary=lit,reflected=null;
    if (meta.reflection) {
      const mw=sharpMirror?w:hw, mh=sharpMirror?h:hh;
      const levels = Math.min(4, 1 + Math.floor(Math.log2(Math.max(mw, mh))));
      const image = tex(mw, mh, HDR, {mips:levels});
      const clip = tex(mw, mh, 'depth32float', {usage:X.TRANSIENT_ATTACHMENT ?? 0});
      all.push(image, clip);
      const views = Array.from({length:levels}, (_,i)=>image.createView({baseMipLevel:i,mipLevelCount:1}));
      primary = lighting(gMain, image.createView(), mirrorSmp);
      reflected = {
        scene: {...onto(views[0], {clearValue:[0,0,0,0]}), depthStencilAttachment: {
          view:clip.createView(), depthClearValue:0, depthLoadOp:'clear', depthStoreOp:'discard'
        }},
        mips: views.slice(1).map((v,i)=>[onto(v),copyP,pg(views[i])])
      };
    }
    let cloud,air;
    if(mist){
      const field=tex(hw,hh,HDR);
      all.push(field);
      air=field.createView();
      cloud=[onto(air,{clearValue:[0,0,0,0]}),mistP,pg(black,black,black,z)];
    }
    const post=[!emptyDepth&&[onto(half.createView()),halfP,pg(black,black,black,z)],!emptyDepth&&[onto(blur.createView()),blurP,pg(half.createView())],
      ...bv.map((x,i)=>[onto(x),downP,down[i]])];
    if(mips>1)post.push([onto(bv[0],{loadOp:'load'}),upP,pg(bloom.createView({baseMipLevel:1}))]);
    T={w,h,all,primary,reflected,z,capture,local,outputs,main:{colorAttachments:colors,depthStencilAttachment:/*latentsky:start*/skyOnly?undefined:/*latentsky:end*/{
      view:depth.createView(),depthClearValue:0,depthLoadOp:'clear',depthStoreOp:cinema?'store':'discard'}},
      /*latentsky:start*/ungraded:skyOnly&&pg(hdr,black,black,z),/*latentsky:end*/post,cloud,grade:[onto(null),gradeP,pg(graded,emptyDepth?black:blur.createView(),bv[0],z,display,smp,air),radiance]};/*latentsky:start*/
    if(skyOnly)cinema.onOutput=view=>{
      // The initial bindings read the resolve. Update both consumers
      // before the first bloom or temporal draw that needs a half image.
      T.normalGrade=pg(view,black,bv[0],z,display,smp,air);
      T.post[2][2]=pg(view);
    };/*latentsky:end*/
    if(!emptyDepth&&!rays){
      // Avoid sampling a stale pyramid after a live positive -> zero edit.
      // Keep the same AO, depth, display and fog bindings on either route.
      T.withBloom=T.grade[2];
      T.noBloom=pg(graded,blur.createView(),black,z,display,smp,air);
      /*opaquehdr:start*/if(foldGrade){
        T.folded=pg(hdr,blur.createView(),endpoint,z,display,smp,air);
        cinema.onOutput=view=>{
          T.withBloom=pg(view,blur.createView(),bv[0],z,display,smp,air);
          T.noBloom=pg(view,blur.createView(),black,z,display,smp,air);
          T.post[2][2]=pg(view);
        };
      }/*opaquehdr:end*/
    }
  }

  // ---- GPU timing (a small ring of readback buffers)
  // Keep the single-pass path free of a readback fence on most frames.
  // Set renderer.gpuSampleInterval=1 for per-frame profiling.
  let timingFrame=0;
  // Streaming can substitute a temporary set of morph factors even
  // when the Wasm visibility pass hits its cache.
  const reuseLists=!!L.visibility_revision && !sections.detail;
  const identityDirect=direct && L.staticFields && meta.batches.every(b=>meta.materials[b.mat].entry.identity);
  let listRevision, mainKind='main';
  const qs = timing && dev.createQuerySet({ type: 'timestamp', count: 2 }), resolve = timing && dev.createBuffer({ size: 16, usage: G.QUERY_RESOLVE | G.COPY_SRC }), ring = timing ? Array.from({ length: 4 }, () => ({ b: dev.createBuffer({ size: 16, usage: G.COPY_DST | G.MAP_READ }), busy: false })) : [];
  const i32 = new Int32Array(mem.buffer), f32 = new Float32Array(mem.buffer), at = n => L[n].addr >> 2, LOD = meta.lodLevels, NB = Math.max(1, meta.batches.length), STEP = 3;
  const indexFormat = meta.indexFormat;
  const pool = /*patchrays:start*/reservedPool??/*patchrays:end*/geometryPages(dev,meta,sections,i32.subarray(at('count'),at('count')+L.count.words),i32);
  // material, count/first slot, index count of everything that can be drawn, grouped by material
  // Thin, single-layer glazing follows opaque surfaces and sky. Keep
  // identical batch offsets for the indirect tables and the patch cache.
  const listFor = (kind, layer, accept=()=>true) => Int32Array.from(meta.materials.flatMap((mat, m) =>
    !accept(mat) || (mat.medium||(mat.blend?'blend':'opaque')) !== kind || (layer!==undefined && (mat.layer??0)!==layer) ? [] : meta.batches.flatMap((x, i) => x.mat === m ? meta.meshes[x.mesh].lods.flatMap(([, n], l) => [m, i * LOD + l, n]) : [])));
  const opaque = listFor('opaque'), glazed = listFor('blend');
  const materialPass=cinema&&listFor('opaque',undefined,m=>!m.display);
  const blended=cinema?.hasOIT?listFor('blend',undefined,m=>m.display):glazed;
  const translucent=cinema?.hasOIT&&listFor('blend',undefined,m=>!m.display);
  const media=refracts && [...new Set(meta.materials.filter(m=>m.entry.fs && m.medium==='layer')
    .map(m=>m.layer??0))].sort((a,b)=>a-b).map(id=>listFor('layer',id));
  const active=[];
  const deep = meta.materials.some(m=>m.entry.fs && m.medium==='deep') && listFor('deep');
  function visibleIn(drawList,view){
    const c=at('count')+view*NB*LOD;
    for(let j=1;j<drawList.length;j+=STEP)if(i32[c+drawList[j]])return true;
    return false;
  }
  function drawView(pass, view, kind, drawList = opaque, clip) {
    const f = at('first') + view * NB * LOD, c = at('count') + view * NB * LOD; let bound = -1;
    let active,currentGroup;
    for (let d = 0; d < drawList.length; d += STEP) {
      const slot = drawList[d + 1]; let n = i32[c + slot];
      if (!n) continue;
      let first=i32[f+slot];
      if(clip){
        // Static instances are in BVH order. Trim disjoint ends, then
        // skip interior runs only where they save substantial geometry.
        let end=first+n;
        while(first<end && !touches(first,clip))first++;
        if(first===end)continue;
        while(!touches(end-1,clip))end--;
        n=end-first;
      }
      const pipeline = pipes[drawList[d]][kind];
      if (bound !== pipeline) {
        if(groups && kind!=='shadow'){
          const group=groups[meta.materials[drawList[d]].page??0];
          if(currentGroup!==group)pass.setBindGroup(0,currentGroup=group);
        }
        pass.setPipeline(bound = pipeline);
      }
      const grid = patches?.slots[slot];
      if (grid !== active) {
        active = grid;
        pass.setVertexBuffer(0, grid?.vb ?? B.vb);
        pass.setIndexBuffer(grid?.ib ?? B.ib, grid ? 'uint16' : indexFormat);
      }
      if (grid) patches.stats.draws++;
      const page = pool.slots[slot]?.resident;
      const indices=page?.length ?? drawList[d+2];
      const offset=page ? page.first : 0, base=page ? page.mesh.base : 0;
      const end=first+n;
      if(clip && indices*(n-2)>=4096){
        let gap=first+1;
        for(let i=gap;i<end;i++)if(touches(i,clip)){
          if(indices*(i-gap)>=4096){
            pass.drawIndexed(indices,gap-first,offset,base,first);
            first=i;
          }
          gap=i+1;
        }
      }
      pass.drawIndexed(indices,end-first,offset,base,first);
    }
  }
  // Stage dependencies are resolved by the compiler. Compare the raw bits
  // (including the optional shader time) at the same precision the GPU sees.
  function watch(slots,clock=false) {
    const words = slots.flatMap(slot => {
      const i=at('uniforms') + 4*slot;
      return [i,i+1,i+2,i+3];
    });
    if (clock) words.push(at('frame')+19);
    const previous=new Int32Array(words.length);
    let first=true;
    return () => {
      let dirty=first;
      first=false;
      for(let i=0;i<words.length;i++){
        const w=i32[words[i]];
        if(previous[i]!==w){previous[i]=w; dirty=true;}
      }
      return dirty;
    };
  }
  const skyChanged=watch(meta.skySlots);
  const localChanged=meta.motion.local && meta.motion.region && watch(meta.motion.local);
  // Compare the complete frame apart from time. The compiler tracks which
  // passes actually depend on the clock, including nested shader calls.
  function frameChanged(key){
    let changed=false;
    const start=at('frame');
    for(let i=0;i<key.length;i++)if(i!==19 && key[i]!==i32[start+i]){
      changed=true;key[i]=i32[start+i];
    }
    return changed;
  }
  const mirrorMotion=meta.motion.mirror;
  const mirrorChanged=mirrorMotion && watch(mirrorMotion.slots,mirrorMotion.clock);
  const rayVerticesChanged=meta.rayDeform&&watch(meta.rayDeform.slots,meta.rayDeform.clock);
  const verticesChanged=watch(meta.motion.slots,meta.motion.clock);
  const casterMotion=meta.motion.casters;
  const castersChanged=casterMotion && watch(casterMotion.slots,casterMotion.clock);
  // Shadow depth depends on the projection, caster list and vertex positions.
  // A moving light colour, a rippling surface normal or a UI change alone
  // cannot displace a vertex. Compare the projection bits, not rounded poses.
  const casts = new Int32Array(36);
  function dirtyShadows(geometry) {
    const off = at('frame') + 56;
    if (!geometry) {
      let i = 0;
      while (i < casts.length && casts[i] === i32[off+i]) i++;
      if (i === casts.length) return false;
    }
    casts.set(i32.subarray(off, off + casts.length));
    return true;
  }
  // A fixed sun projection can reuse every texel outside the union
  // of the previous and current dynamic caster footprints. A change in
  // any static draw, morph or projection invalidates that cascade.
  const caches=[];
  // A set bit certifies the entire persistent cascade is at clear depth.
  // The other shadow bookkeeping still runs, including swept footprints.
  let clearedCascades=0;
  function shadowRegion(k,invalidate) {
    if(!partial)return null;
    const key=caches[k]??={ids:new Int32Array(3*meta.nStatic),matrix:new Int32Array(12)};
    const m=at('frame')+56+12*k, offset=(1+k)*NB*LOD;
    let dirty=invalidate||key.size===undefined;
    for(let i=0;i<12;i++){
      if(key.matrix[i]!==i32[m+i])dirty=true;
      key.matrix[i]=i32[m+i];
    }
    const v=at('visible'), c=at('count')+offset, f=at('first')+offset;
    const scale=Math.max(Math.hypot(f32[m],f32[m+1],f32[m+2]),
                         Math.hypot(f32[m+4],f32[m+5],f32[m+6]));
    let size=0,x0=1,y0=1,x1=-1,y1=-1;
    for(let j=1;j<opaque.length;j+=STEP){
      const slot=opaque[j], n=i32[c+slot], first=i32[f+slot];
      for(let i=first;i<first+n;i++){
        const id=i32[v+i];
        if(id<meta.nStatic){
          const lod=sent.morph.data[i];
          if(key.ids[size]!==id || key.ids[size+1]!==lod || key.ids[size+2]!==slot)dirty=true;
          key.ids[size++]=id;key.ids[size++]=lod;key.ids[size++]=slot;
        }else{
          const a=at('bounds')+4*id, r=f32[a+3]*scale;
          const x=projected(m,a),y=projected(m+4,a);
          x0=Math.min(x0,x-r);y0=Math.min(y0,y-r);
          x1=Math.max(x1,x+r);y1=Math.max(y1,y+r);
        }
      }
    }
    dirty ||= size!==key.size;
    const last=key.box;
    key.size=size;key.box=[x0,y0,x1,y1];
    if(dirty)return null;
    x0=Math.min(last[0],x0);y0=Math.min(last[1],y0);
    x1=Math.max(last[2],x1);y1=Math.max(last[3],y1);
    if(x1<x0 || y1<y0)return false;
    const lo=q=>Math.max(0,Math.floor((q+1)*SHADOW/2)-2);
    const hi=q=>Math.min(SHADOW,Math.ceil((q+1)*SHADOW/2)+2);
    const x=lo(x0),y=lo(-y1),w=hi(x1)-x,h=hi(-y0)-y;
    if(!(w*h<0.5*SHADOW*SHADOW && w>0 && h>0))return null;
    // Round outwards to whole texels and allow one guard texel.
    const step=2/SHADOW;
    return {x,y,w,h,m,x0:(x-1)*step-1,y0:1-(y+h+1)*step,
            x1:(x+w+1)*step-1,y1:1-(y-1)*step};
  }
  function projected(m,a){
    return f32[m]*f32[a]+f32[m+1]*f32[a+1]+f32[m+2]*f32[a+2]+f32[m+3];
  }
  function touches(i,b){
    const id=i32[at('visible')+i];
    if(id>=meta.nStatic)return true; // in the union by construction
    const a=at('bounds')+4*id,h=at('half_box')+3*id;
    const x=projected(b.m,a),y=projected(b.m+4,a);
    const rx=extent(b.m,h),ry=extent(b.m+4,h);
    return x+rx>=b.x0 && x-rx<=b.x1 && y+ry>=b.y0 && y-ry<=b.y1;
  }
  function extent(m,h){
    return Math.abs(f32[m])*f32[h]+Math.abs(f32[m+1])*f32[h+1]+Math.abs(f32[m+2])*f32[h+2];
  }
  // No tolerance. A one-bit change can move a silhouette by a pixel.
  // T owns the depth and two occlusion textures, including on resize.
  function depthChanged(geometry) {
    let dirty = geometry || !T.depthKey;
    // AO alone reads the camera. Shafts additionally use the sun,
    // cascade projections, fog falloff, base and intensity.
    const key = T.depthKey ??= new Int32Array(meta.shafts ? 96 : 32), off = at('frame');
    for (let i=0; i<key.length; i++) {
      // Skip clock (displacement invalidates geometry), ambient,
      // light count, density, rain, and tone mapping. Include cascade splits.
      if (i===19 || i===35 || (i>=39 && i<44) || (i>=47 && i<56)) continue;
      if (key[i]!==i32[off+i]) { dirty=true; key[i]=i32[off+i]; }
    }
    return dirty;
  }
  // Projection of a conservative displacement box. Each clip inequality
  // is affine, so all eight corners must satisfy it, including behind
  // the eye. An unbounded side expands to the corresponding image edge.
  function region(box,full=false){
    const off=at('frame');
    function bound(row,sign){
      const a=off+4*row, b=off+12;
      let limit=-1, behind=Infinity;
      for(let i=0;i<8;i++){
        const x=box[(i&1)?3:0],y=box[(i&2)?4:1],z=box[(i&4)?5:2];
        const w=f32[b]*x+f32[b+1]*y+f32[b+2]*z+f32[b+3];
        const v=sign*(f32[a]*x+f32[a+1]*y+f32[a+2]*z+f32[a+3]);
        if(w>0)limit=Math.max(limit,v/w);
        else if(w<0)behind=Math.min(behind,v/w);
        else if(v>0)return 1;
      }
      return limit<=behind?Math.min(1,limit):1;
    }
    const w=full?T.w:Math.max(1,T.w>>1),h=full?T.h:Math.max(1,T.h>>1);
    // half_fs samples up to 15% of image height away. Include the
    // bilateral filter and integer rounding at both resolutions.
    const pad=full?4:Math.ceil(0.15*T.h/2)+5;
    const x=Math.max(0,Math.floor((1-bound(0,-1))*w/2)-pad);
    const y=Math.max(0,Math.floor((1-bound(1, 1))*h/2)-pad);
    const endX=Math.min(w,Math.ceil((1+bound(0,1))*w/2)+pad);
    const endY=Math.min(h,Math.ceil((1+bound(1,-1))*h/2)+pad);
    if(endX>x && endY>y && (endX-x)*(endY-y)<w*h)return [x,y,endX-x,endY-y];
  }
  const bounce=meta.transport && new Float32Array(16);
  const bins = new Float32Array(direct?0:66*4), bits = new Uint32Array(bins.buffer);
  const spheres = new Int32Array(4*32);
  let nSpheres = -1;
  function updateBins(n) {
    const a = at('lights');
    let dirty = nSpheres!==n;
    for(let i=0; i<n; i++) for(let k=0;k<4;k++) {
      const v=i32[a+8*i+k];
      if(spheres[4*i+k]!==v) { dirty=true; spheres[4*i+k]=v; }
    }
    if (!dirty) return;
    nSpheres=n;
    lightSlabs(bins, bits, f32, a, n);
    dev.queue.writeBuffer(B.lights,bytes('lights'),bins);
  }
  let detailVersion=-1,rayDirty=true;
  const r = {
    clouds:[], output:meta.output??'scene', cinema:cinema?.api,
    /*fieldstats:start*/fieldBytes:fieldBuffer?.size??0,
    /*fieldstats:end*/get targetBytes() {
      let total=0;
      for(const a of T?.all??[])if(a.format){
        const unit=a.format==='rgba16float'?8:a.format==='r16float'?2:4;
        for(let j=0;j<a.mipLevelCount;j++)
          total+=Math.max(1,a.width>>j)*Math.max(1,a.height>>j)*a.depthOrArrayLayers*a.sampleCount*unit;
      }
      // Persistent shadow cascades and reflection environment.
      if(!direct){
        total+=3*shadowWidth*shadowWidth*4;
        for(let j=0;j<ENV_MIPS;j++)total+=(env.width>>j)*(env.height>>j)*8;
      }
      return total;
    },
    textures:bank && {update:bank.update,clear:bank.clear,stats:bank.stats},
    joints:skin?.joints, geometry:pool.stats, patches: patches?.stats, errors, gpuTimes: [], gpuSampleInterval:direct?(meta.universe?8:64):/*opaquehdr:start*/
      // Fixed-budget worlds with no language observer cannot consume GPU
      // telemetry. Keep the ring and per-frame queries on explicit targets.
      /*moduleopaque:start*/opaqueCinema(meta)&&/*moduleopaque:end*/!emptyDepth&&meta.universe?.adaptive===false&&!meta.observe?64:
      /*opaquehdr:end*//*skyclock:start*/skyOnly&&meta.universe?.adaptive===false&&!meta.observe?64:/*skyclock:end*/1, device: dev, info: { vendor: adapter.info.vendor, architecture: adapter.info.architecture, description: adapter.info.description, fallback: !!adapter.info.isFallbackAdapter }, get alive() { return alive; }, redraw() { shown = null; }, destroy() { alive = false; bank?.destroy(); dev.destroy(); },
    frame(time, target, morph, gradeRect, preview=false) {
      if (!alive) return; if(meta.universe)r.postCPU=0; const w = canvas.width, h = canvas.height; if (!T || T.w !== w || T.h !== h) targets(w, h);
      f32[at('frame') + 19] = meta.clock || f32[at('frame')+47] > 0 ? time : 0;
      const pose = up(B.frame, 'frame');
      const fogCount=mist && f32[at('fog_regions')];
      const fogChanged=mist && up(regions,'fog_regions',4+24*fogCount);
      const volumeChanged=volumes && up(proxies,'proxy_rays',4+12*f32[at('proxy_rays')]);
      const nLights=f32[at('frame')+39];
      const coneChange=!direct && L.cones && up(null,'cones',nLights*4);
      if(coneChange && nLights)dev.queue.writeBuffer(B.lights,bytes('lights')+70*16,mem.buffer,L.cones.addr,nLights*16);
      const lights = !direct && (up(B.lights, 'lights', nLights*8) || coneChange);
      if (lights && sent.lights.words > 32) updateBins(sent.lights.words / 8);
      if(lights && bounce){
        diffuseBounce(bounce,meta,sections.transfer,f32,at('lights'),sent.lights.words/8,L.cones?at('cones'):null);
        dev.queue.writeBuffer(B.lights,bytes('lights')+66*16,bounce);
      }
      const uniforms = up(B.uniforms, 'uniforms');
      const instances = streams ? sendColumns(i32[at('n_dyn')]) : up(B.insts, 'insts', i32[at('n_dyn')] * 16, meta.nStatic * 16);
      // A later geometry allocation or light check can fail before
      // secondary instances are synchronized. Keep the pose dirty.
      if(L.ray_colors&&instances)rayDirty=true;
      const revision = reuseLists && !morph ? i32[at('visibility_revision')] : undefined;
      const scan = revision===undefined || revision!==listRevision;
      const visible = scan && up(B.visible, 'visible', i32[at('n_visible')]);
      // instance_index includes drawIndexed's firstInstance. Verify the
      // whole list, including later batches, on each visibility revision.
      if(scan && identityDirect)mainKind=identityOrder(sent.visible,meta.nStatic)?'identity':'main';
      const shape = scan && !streams && !L.staticFields && up(B.morph, 'morph', i32[at('n_visible')], 0, morph);
      listRevision=revision;
      const version=sections.detail?.stats.revision??sections.detail?.stats.ready??0;
      const refined=version!==detailVersion;
      const counts = up(null,'count') || refined;
      detailVersion=version;
      B.ib=B.vb=pool.prepare(counts);/*residerays:start*/
      if(pool.rayPages?.dirty)rayDirty=true;/*residerays:end*/
      const skinChanged=skin?.update();
      if(L.ray_colors&&skin?.rayChanged)rayDirty=true;
      const geometry = skinChanged || visible || counts || shape || (instances && (meta.motion.tint || sent.insts.significant));
      let rayUpdate=false;
      if(meta.cinemaLights)cinema.syncLights(f32,i32);
      if(L.ray_colors){
        const n=meta.nStatic+i32[at('n_dyn')];
        const changed=up(null,'ray_colors',n*4);
        if(changed||rayDirty||!cinema.geometryReady){
          // Preserve dirty state across a rejected upload. The instance
          // spans already carry the candidate state, including its pose.
          rayDirty=true;
          cinema.syncGeometry(instanceRays(meta,sections,f32,i32,n,skin/*residerays:start*/,pool.rayPages/*residerays:end*//*patchrays:start*/,patches?.raySources/*patchrays:end*/));/*residerays:start*/
          if(pool.rayPages)pool.rayPages.dirty=false;/*residerays:end*/
          rayDirty=false;rayUpdate=true;
        }
      }
      const painted=bank?.flush(counts || !data || rayUpdate,cinema?.activeImages);
      if(meta.cells&&meta.cells.some(({name},i)=>storageViews?.[i]!==r.compute.buffer(name))){
        data=null;storageViews=meta.cells.map(({name})=>r.compute.buffer(name));/*cellviews:start*/
        if(viewCache){
          firstViews??=storageViews;
          viewMask=0;
          for(let i=0;i<storageViews.length;i++)if(firstViews[i]!==storageViews[i])viewMask|=1<<i;
          if(meta.rayCells)cinema.bindStorage(storageViews,viewMask);
          if(meta.rayDeform?.cells)cinema.deform.bindStorage(storageViews,viewMask);
          const cached=viewCache[viewMask];
          if(cached){data=cached.data;groups=cached.groups;if(envPasses.length)envPasses[0][2]=data;}
        }/*cellviews:end*/
      }
      /*cellviews:start*/if(bank?.resized&&viewCache)viewCache.length=0;
      /*cellviews:end*/if(!data || bank?.resized){
        const images=bank?.resources??[];
        if(meta.rayImages)cinema.bindImages(images,/*raylabels:start*/bank==null?[]:/*raylabels:end*/bank.samplers/*raylabels:start*/,
          // Reuse the label atlas view and sampler from the primary group.
          meta.rayImages.labels?common.slice(6,8):[]/*raylabels:end*/);
        if(pages){
          groups=pages.map(page=>bind(Array.from({length:slots},(_,i)=>images[page[i]??page[0]])));
          data=groups[0];
        }else data=bind(images);
        /*cellviews:start*/if(viewCache)viewCache[viewMask]={data,groups};
        /*cellviews:end*/if(envPasses.length)envPasses[0][2]=data;
      }
      const fieldChanged=fields && syncFields();/*cellmotion:start*/
      const mutations=changedInputs();/*cellmotion:end*/
      const changed=rayUpdate || fogChanged || fieldChanged || pose || volumeChanged || lights || uniforms || instances || geometry || painted;
      if (!meta.cells && !r.clouds.length && !changed && shown === T && !target) return;
      cinema?.prepare(f32.subarray(at('frame'),at('frame')+L.frame.words),time,i32[at('n_dyn')]);
      shown = target ? null : T;
      const displaced = !direct && (verticesChanged() || (meta.motion.field && fieldChanged)/*cellmotion:start*/ || (mutations&stages?.displaced)/*cellmotion:end*/);
      const casterMoved = castersChanged ? castersChanged() || (meta.motion.casterField && fieldChanged)/*cellmotion:start*/ || (mutations&stages?.casters)/*cellmotion:end*/ : displaced;
      const shadows = !direct && !emptyDepth && dirtyShadows(geometry || casterMoved);
      const e = dev.createCommandEncoder(), slot = (target || timingFrame++ % r.gpuSampleInterval===0) && ring.find(x => !x.busy), sky = !direct && (skyChanged() || (meta.fieldSky && fieldChanged)/*cellmotion:start*/ || (mutations&stages?.sky)/*cellmotion:end*/);
      const plane=at('frame')+96;
      // A moving interface is never part of its own reflected scene.
      // Ignore its clock, but track geometry, poses, lighting and exposure
      // inputs sampled by any material rendered into the capture.
      let reflect=false;
      if(T.reflected){
        const key=T.reflected.key??=new Int32Array(L.frame.words);
        const changed=mirrorChanged() | frameChanged(key);
        reflect=(f32[plane] || f32[plane+1] || f32[plane+2]) &&
          (changed || instances || geometry || sky || lights || painted || (fieldChanged && mirrorMotion.field)/*cellmotion:start*/ || (mutations&stages?.mirror)/*cellmotion:end*/);
      }
      // The first work may be a paint, mip, geometry, sky or scene pass.
      // Bracket the actual span, including a single-pass direct output.
      const output=direct?T.main:T.grade[0];
      let started=false;
      function track(d){
        if(!slot||(started&&d!==output))return d;
        const timestampWrites={querySet:qs};
        if(!started)timestampWrites.beginningOfPassWriteIndex=0;
        if(d===output)timestampWrites.endOfPassWriteIndex=1;
        started=true;
        return {...d,timestampWrites};
      }
      const begin=d=>e.beginRenderPass(track(d));
      if(painted)bank.encode(begin,()=>e.beginComputePass(track({})));
      if(rayVerticesChanged&&(rayVerticesChanged()||rayUpdate/*gridmotion:start*/||rayPositionChanged/*gridmotion:end*//*vertexcells:start*/||(mutations&rayMoves)/*vertexcells:end*/))cinema.deform.encode(e,track);/*gridmotion:start*/
      else if(rayFieldChanged/*vertexcells:start*/||(mutations&rayInputs)/*vertexcells:end*/)cinema.deform.encode(e,track,false);/*gridmotion:end*/
      patches?.prepare(e,track,shadows,reflect);
      const run = ([d, pipe, g, more/*raycells:start*/, cells/*raycells:end*/], rect, vertices=3, instances=1) => {
        const p = begin(rect ? {colorAttachments:[{...d.colorAttachments[0],loadOp:'load'}]} : d);
        if(rect)p.setScissorRect(...rect);
        p.setPipeline(pipe); p.setBindGroup(0, g); if (more) p.setBindGroup(1, more); /*raycells:start*/if (cells) p.setBindGroup(2,cells); /*raycells:end*/p.draw(vertices,instances); p.end(); };
      if (sky) for(const args of envPasses)run(args);
      let clearedAfterSubmit=clearedCascades;
      if (shadows) for (let k=0;k<3;k++){
        const box=shadowRegion(k,(casterMoved && !meta.motion.fixedCasters)/*cellmotion:start*/ || (mutations&stages?.casters)/*cellmotion:end*/ || refined);
        if(box===false)continue;
        // Only a full clear followed by an empty draw list proves this.
        // A scissored update or any caster invalidates the certificate.
        const bit=1<<k;
        if(!box && !visibleIn(opaque,1+k)){
          if(clearedCascades&bit)continue;
          clearedAfterSubmit|=bit;
        }else clearedAfterSubmit&=~bit;
        const pass=shadowPasses[k];
        pass.depthStencilAttachment.depthLoadOp=box?'load':'clear';
        const p=begin(pass);
        if(box){
          p.setScissorRect(box.x,box.y,box.w,box.h);
          p.setPipeline(resetDepth);p.draw(3);
        }
        p.setBindGroup(0,data);p.setBindGroup(1,none);p.setBindGroup(2,casc[k]);
        p.setVertexBuffer(0,B.vb);p.setIndexBuffer(B.ib,indexFormat);
        drawView(p,1+k,'shadow',opaque,box);
        p.end();
      }
      if (reflect) {
        const mirror = begin(T.reflected.scene);
        mirror.setBindGroup(0,data); mirror.setBindGroup(1,lit);
        mirror.setVertexBuffer(0,B.vb); mirror.setIndexBuffer(B.ib,indexFormat);
        drawView(mirror,4,'mirror');
        if (glazed.length) { mirror.setVertexBuffer(0,B.vb); mirror.setIndexBuffer(B.ib,indexFormat); drawView(mirror,4,'mirror',glazed); }
        mirror.end();
        for(const args of T.reflected.mips)run(args);
      }
      const fullDepth = !direct && !emptyDepth && (cinema || depthChanged(geometry || casterMoved));
      const updateDepth = fullDepth || displaced;
      const rect = !fullDepth && displaced && meta.motion.region ? region(meta.motion.region) : null;
      if(!direct&&!rays&&!emptyDepth)T.main.colorAttachments[1].resolveTarget=updateDepth?T.z:undefined;
      if(direct)T.main.colorAttachments[0].view=target??ctx.getCurrentTexture().createView();
      if(T.capture){
        active.length=0;
        for(const group of media)if(visibleIn(group,0))active.push(group);
      }
      const layer=active.length?T.capture:null;
      let clip;
      if(T.local&&!meta.cells&&!r.clouds.length){
        const key=T.staticKey??=new Int32Array(L.frame.words);
        const changed=localChanged() | frameChanged(key);
        if(rect && !changed && !instances && !lights && !sky && !volumeChanged && !painted && !geometry && !fieldChanged){
          clip=region(meta.motion.region,true);
        }
      }
      // Resolve into scratch only when a conservative rectangle covers
      // less than half the frame. Copy that rectangle into the persistent
      // colour, depth and ray textures. No multisample attachment survives.
      if(clip && clip[2]*clip[3]*2<w*h){
        if(!T.slice){
          T.tiles=T.outputs.map(t=>tex(w,h,t.format,{usage:X.COPY_SRC}));
          T.all.push(...T.tiles);
          T.slice={...T.main,colorAttachments:T.main.colorAttachments.map((a,i)=>({...a,resolveTarget:T.tiles[i].createView()}))};
        }
      }else clip=null;
      let reuse=false;
      if(skyCache && layer){
        const changed=frameChanged(T.skyKey??=new Int32Array(L.frame.words));
        if(changed || sky || painted) T.skyValid=false;
        else {
          if(!T.skyView){
            const t=tex(T.w,T.h,rgb);
            T.all.push(t);
            T.skyView=t.createView();
            T.skyData=pg(T.skyView);
          }
          if(!T.skyValid)run([onto(T.skyView),skyCache[0],data]);
          T.skyValid=reuse=true;
        }
      }else T.skyValid=false;
      /*opaquehdr:start*/if(foldGrade){
        // Geometric depth has no consumer after the single opaque pass.
        // Retain both view-distance components and their four samples.
        T.main.depthStencilAttachment.depthStoreOp=cinema.deferred?'discard':'store';
      }/*opaquehdr:end*/
      let p=begin(clip?T.slice:layer?layer.opaque:T.main);
      if(clip)p.setScissorRect(...clip);
      p.setBindGroup(0, data);
      if(!direct)p.setBindGroup(1, T.primary);
      p.setVertexBuffer(0, B.vb); p.setIndexBuffer(B.ib, indexFormat); drawView(p, 0, mainKind);
      if(deep){
        p.setVertexBuffer(0,B.vb);p.setIndexBuffer(B.ib,indexFormat);
        drawView(p,0,'main',deep);
      }
      if(!direct){
        p.setPipeline(reuse?skyCache[1]:skyPipe);
        if(reuse)p.setBindGroup(0,T.skyData);
        p.draw(3);
      }
      for(let i=0;i<active.length;i++){
        p.end();
        p=begin(i+1===active.length?layer.finish:layer.next[(i+1)&1]);
        p.setBindGroup(0,data);p.setBindGroup(1,T.primary);p.setBindGroup(2,layer.buffers[i&1].group);
        p.setVertexBuffer(0,B.vb);p.setIndexBuffer(B.ib,indexFormat);
        drawView(p,0,'main',active[i]);
      }
      if (blended.length) { p.setVertexBuffer(0,B.vb); p.setIndexBuffer(B.ib,indexFormat); drawView(p,0,mainKind,blended); }
      /*cloudrays:start*/if(!meta.cinema?.rayCloud)/*cloudrays:end*/for(const cloud of r.clouds)if(!cinema?.hasOIT||cloud.additive)cloud.draw(p,{frame:f32.subarray(at('frame'),at('frame')+16),width:w,height:h,
        formats:direct?[fmt]:skyTargets.map(t=>t.format),samples:direct?1:4,depth:direct||emptyDepth?null:T.z});
      p.end();
      if(clip){
        const origin=clip.slice(0,2);
        for(let i=0;i<T.outputs.length;i++)e.copyTextureToTexture({texture:T.tiles[i],origin},{texture:T.outputs[i],origin},clip.slice(2));
      }
      if(!direct){
        const postStart=meta.universe?performance.now():0;
        cinema?.encode(e,begin,run,(pass,poses)=>{
          pass.setBindGroup(0,data);pass.setBindGroup(1,T.primary);
          if(poses)pass.setBindGroup(2,poses);
          pass.setVertexBuffer(0,B.vb);pass.setIndexBuffer(B.ib,indexFormat);
          drawView(pass,0,'cinema',poses?materialPass:translucent);
          if(!poses)for(const cloud of r.clouds)if(!cloud.additive)
            cloud.draw(pass,{frame:f32.subarray(at('frame'),at('frame')+16),width:w,height:h,
              formats:[HDR,'r16float'],samples:4,depth:T.z,oit:true});
          pass.end();
        }/*cloudrays:start*/,r.clouds,pass=>{
          for(const cloud of r.clouds)if(!cinema.hasOIT||cloud.additive)
            cloud.draw(pass,{frame:f32.subarray(at('frame'),at('frame')+16),width:w,height:h,
              formats:[HDR],samples:4,depth:T.z});
          pass.end();
        }/*cloudrays:end*/);
        // Half resolution AO and its bilateral filter precede the pyramid.
        // Screen-space reflections read its radiance even at zero bloom.
        const needMips=rays || f32[at('frame')+49]!==0;
        const stop=needMips?T.post.length:2;
        for(let i=updateDepth&&!emptyDepth?0:2;i<stop;i++)run(T.post[i],i<2?rect:null);
        if(T.noBloom)T.grade[2]=needMips?T.withBloom:T.noBloom;
        if(fogCount && (fogChanged || updateDepth || shadows || !T.fogKey || pose)){
          const key=T.fogKey??=new Int32Array(L.frame.words);
          if(frameChanged(key) || fogChanged || updateDepth || shadows)run(T.cloud,null,4,fogCount);
        }
        T.grade[0].colorAttachments[0].view = target ?? ctx.getCurrentTexture().createView();
        T.grade[1]=preview&&previewP?previewP:gradeP;
        /*opaquehdr:start*/if(foldGrade&&cinema.deferred){
          T.grade[1]=foldedGrade;
          T.grade[2]=T.folded;
        }/*opaquehdr:end*/
        /*latentsky:start*/if(skyOnly){
          T.normalGrade??=T.grade[2];
          T.grade[2]=cinema.deferred?T.ungraded:T.normalGrade;
        }
        /*latentsky:end*/run(T.grade,gradeRect);
        if(meta.universe)r.postCPU=performance.now()-postStart;
      }
      if (slot) { e.resolveQuerySet(qs, 0, 2, resolve, 0); e.copyBufferToBuffer(resolve, 0, slot.b, 0, 16); }
      dev.queue.submit([e.finish()]);
      clearedCascades=clearedAfterSubmit;
      if (slot) { slot.busy = true; slot.b.mapAsync(GPUMapMode.READ).then(() => { const t = new BigInt64Array(slot.b.getMappedRange()); r.gpuTimes.push(Number(t[1] - t[0]) / 1e6); if (r.gpuTimes.length > 2000) r.gpuTimes.shift(); slot.b.unmap(); slot.busy = false; }, () => {}); }
      return true;
    },
    // Screenshots always return sRGB bytes. Native capture returns the
    // canvas encoding, including unclipped binary16 words for HDR tests.
    async readback(time,native=false) {
      const w=canvas.width,h=canvas.height,format=native?fmt:sdrFormat;
      const bytes=w*(format===HDR?8:4),row=Math.ceil(bytes/256)*256;
      const t=dev.createTexture({size:[w,h],format,usage:X.RENDER_ATTACHMENT|X.COPY_SRC});
      const out=dev.createBuffer({size:row*h,usage:G.COPY_DST|G.MAP_READ});
      try{
        r.frame(time,t.createView(),undefined,undefined,!native);
        const e=dev.createCommandEncoder();
        e.copyTextureToBuffer({texture:t},{buffer:out,bytesPerRow:row},[w,h]);
        dev.queue.submit([e.finish()]);await out.mapAsync(GPUMapMode.READ);
        const src=new Uint8Array(out.getMappedRange()),px=new Uint8Array(bytes*h);
        for(let y=0;y<h;y++)px.set(src.subarray(y*row,y*row+bytes),y*bytes);
        if(format.startsWith('bgra'))for(let i=0;i<px.length;i+=4){
          const b=px[i];px[i]=px[i+2];px[i+2]=b;
        }
        return format===HDR?new Uint16Array(px.buffer):px;
      }finally{out.destroy();t.destroy();}
    },
  };
  return r;
}

// Coverage is rasterized only once on load. Keep mip levels within a layer
// so small oblique labels cannot sample an unrelated neighbour.
function labelAtlas(dev, entries) {
  const W=256,H=128,batch=Math.min(16,entries.length);
  const canvas=new OffscreenCanvas(W,H*batch);
  const ctx = canvas.getContext('2d', {willReadFrequently:true});
  const tex = dev.createTexture({size:[W,H,entries.length], format:'r8unorm', mipLevelCount:8,
    usage:GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING});
  ctx.font = '900 108px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillStyle = '#fff';
  // Same 8-bit mip chain, one upload per level for each bounded batch.
  const mask = new Uint8Array(W*H*batch);
  for(let layer=0;layer<entries.length;layer+=batch){
    const count=Math.min(batch,entries.length-layer);
    ctx.resetTransform();ctx.clearRect(0,0,W,H*count);
    for(let i=0;i<count;i++){
      const text=entries[layer+i];
      ctx.save();ctx.translate(0,H*i);ctx.beginPath();ctx.rect(0,0,W,H);ctx.clip();
      const m=ctx.measureText(text);
      ctx.translate(6,5);
      ctx.scale((W-12)/Math.max(1,m.actualBoundingBoxLeft+m.actualBoundingBoxRight),
        (H-10)/Math.max(1,m.actualBoundingBoxAscent+m.actualBoundingBoxDescent));
      ctx.fillText(text,m.actualBoundingBoxLeft,m.actualBoundingBoxAscent);
      ctx.restore();
    }
    // Read each slab once. Clipping keeps the same independent tile edges.
    const rgba=ctx.getImageData(0,0,W,H*count).data;
    for(let j=0;j<W*H*count;j++)mask[j]=rgba[4*j+3];
    for(let w=W,h=H,level=0;h;w>>=1,h>>=1,level++){
      dev.queue.writeTexture({texture:tex,origin:[0,0,layer],mipLevel:level},mask.subarray(0,w*h*count),{bytesPerRow:w,rowsPerImage:h},[w,h,count]);
      if(h===1)break;
      for(let y=0,j=0;y<h*count;y+=2)for(let x=0;x<w;x+=2){
        const k=y*w+x;
        mask[j++]=(mask[k]+mask[k+1]+mask[k+w]+mask[k+w+1]+2)>>2;
      }
    }
  }
  return [tex.createView({dimension:'2d-array'}),dev.createSampler({magFilter:'linear', minFilter:'linear', mipmapFilter:'linear'})];
}

// Conservative separable bins. A bit must survive on all three axes.
// Visit lights in index order and keep the exact radial test in the shader.
export function lightSlabs(bins, bits, values, offset, n) {
  bits.fill(0);
  for (let axis=0; axis<3; axis++) {
    let lo=Infinity, hi=-Infinity;
    for (let i=0; i<n; i++) {
      const k=offset+8*i, p=values[k+axis], r=Math.abs(values[k+3]);
      lo=Math.min(lo,p-r); hi=Math.max(hi,p+r);
    }
    bins[axis]=lo;
    bins[4+axis]=64/Math.max(0.001,hi-lo);
    for (let i=0; i<n; i++) {
      const k=offset+8*i, p=values[k+axis]-bins[axis], r=Math.abs(values[k+3]);
      // A sub-cell guard for the f32 coordinate transform at bin edges.
      const first=Math.max(0,Math.floor((p-r)*bins[4+axis]-0.001));
      const last=Math.min(63,Math.floor((p+r)*bins[4+axis]+0.001));
      for(let j=first;j<=last;j++) bits[8+4*j+axis]|=1<<i;
    }
  }
}

// Physical pages for indexed geometry. CPU sections remain the backing
// store. A frame pins the union of its camera, cascades and mirror views.
// Formula patches have their own generated GPU pages in patchCache.
export function geometryPages(dev,meta,sections,counts,state/*patchrays:start*/,patchBytes=0/*patchrays:end*/) {
  const width=meta.indexFormat==='uint16'?2:4, stride=meta.batches.length*meta.lodLevels;
  // The three input sections were decoded before initialization. Check the
  // combined size before allocating lookup, packed vertices or local indices.
  // Typed views of existing sections share their backing stores.
  const backing=sections.vertices.byteLength+sections.indices.byteLength+(sections.parents?.byteLength??0);
  const localLength=sections.indices.byteLength/width+(width===2?1:0);
  const hostBytes=backing+meta.vertices*(4+48)+localLength*width/*patchrays:start*/+patchBytes/*patchrays:end*/;
  const hostLimit=meta.universe?.geometryHostBytes??Infinity;
  if(hostBytes>hostLimit)throw RangeError('Indexed geometry requires '+hostBytes+' host bytes, geometryHostBytes limit '+hostLimit);
  // Preserve the original vertex order on the wire (better byte deltas).
  // Remap a level once, on first demand, into the mesh's shared prefix.
  const slots=[], pages=[], meshes=[];
  const Index=width===2?Uint16Array:Uint32Array;
  const lookup=new Uint32Array(meta.vertices), packed=new Uint32Array(meta.vertices*12);
  const parents=new Uint32Array(sections.parents), normals=new Float32Array(sections.vertices);
  const vertices=new Uint32Array(sections.vertices), indices=new Index(sections.indices);
  // Individual uint16 ranges may start and end on odd indices.
  // A final 3-index range still needs a 4-byte-aligned queue write.
  const local=new Index(localLength);
  function endpoint(dst,i,level,position=i) {
    const k=i*8;
    const x=normals[k+3],y=normals[k+4],z=normals[k+5];
    const r=32767/(Math.abs(x)+Math.abs(y)+Math.abs(z)||1);
    const u=Math.round(z>=0?x*r:(x<0?-1:1)*(32767-Math.abs(y)*r));
    const v=Math.round(z>=0?y*r:(y<0?-1:1)*(32767-Math.abs(x)*r));
    const j=position*8;
    packed[dst]=vertices[j]; packed[dst+1]=vertices[j+1]; packed[dst+2]=vertices[j+2];
    packed[dst+3]=(v<<16)|(level<0?u&65535:(u&65528)|level);
    packed[dst+4]=vertices[k+6]; packed[dst+5]=vertices[k+7];
  }
  function resolve(p){
    const m=p.mesh;
    const off=m.src/48;
    for(let l=m.finest-1;l>=p.level;l--){
      const row=m.levels[l];
      for(let j=row.start;j<row.start+row.length;j++){
        const i=off+indices[j];
        if(!lookup[i]){
          const dst=off+m.used;
          lookup[i]=++m.used;
          const code=parents[i]||0, to=code?off+((code&0x7fffffff)>>>3):i, d=dst*12;
          endpoint(d,i,-1);
          endpoint(d+6,code&0x80000000?i:to,code&7,to);
          const rig=meta.meshes[m.id].rig;
          if(rig!=null)packed[d+9]=((rig+2*(i-off))<<3)|7;
        }
        local[j]=lookup[i]-1;
      }
      row.vertices=m.used*48;
    }
    m.finest=p.level;
  }
  const align=n=>Math.ceil(n/48)*48;
  for(const [id,m] of meta.meshes.entries()) {
    if(m.grids)continue;
    const mesh=meshes[id]={id,src:m.base*48,bytes:0,need:0,levels:[],used:0,finest:m.lods.length};
    for(const [first,n] of m.lods){
      const entry={src:first*width,bytes:Math.ceil(n*width/4)*4,start:first,length:n,level:mesh.levels.length,mesh,first:-1,refs:[]};
      pages.push(entry);mesh.levels.push(entry);
    }
  }
  for(const [i,b] of meta.batches.entries()) meshes[b.mesh]?.levels.forEach((p,l)=>{
    const slot=i*meta.lodLevels+l;
    slots[slot]=p;
    for(let j=slot;j<counts.length;j+=stride)p.refs.push(j);
  });
  const stats={backing,hostBytes,active:0,capacity:0,uploaded:0,rebuilds:0};
  const owners=meta.residency?.map(r=>({...r,meshes:r.ids.map(id=>meshes[id]),last:-1,code:0}));
  const limit=Math.floor(Math.min(meta.universe?.geometryBytes??Infinity,dev.limits.maxBufferSize)/48)*48;
  if(owners){stats.evictions=0;stats.denied=0;}
  let arena,end=0,idle=0;/*residerays:start*/
  // A prefetch does not imply a draw. Remember which selected pages
  // contributed to the last secondary traversal, even outside the camera.
  const rayPages=meta.rayResidency&&{levels:new Uint8Array(meshes.length),used:new Uint8Array(meshes.length),dirty:false};
  let retry=false;/*residerays:end*/
  function prepare(changed=true){
    // A camera cut can briefly hide most pages. Reclaim the reserve
    // after sustained low demand, even if visibility is then constant.
    const expired=idle && ++idle>=120;
    if(owners)for(const r of owners){
      const want=state[r.want>>2];
      if(r.last!==want||state[r.status>>2]!==r.code)changed=true;
      r.last=want;
    }
    if(!changed&&!expired&&arena/*residerays:start*/&&!retry/*residerays:end*/)return arena;/*residerays:start*/
    retry=true;/*residerays:end*/
    let live=0,extra=0;
    for(const m of meshes)if(m)m.need=0;
    for(const p of pages)p.show=false;
    for(const p of pages) {
      p.resident=p.level===0 && sections.detail && !sections.detail.available(p.mesh.id) ? p.mesh.levels[1] : p;
      if(p.refs.some(j=>counts[j]>0))p.resident.show=true;
    }
    for(const p of pages) {
      if(!p.show)continue;
      if(p.level<p.mesh.finest)resolve(p);
      p.mesh.need=Math.max(p.mesh.need,p.vertices);
      live+=align(p.bytes);
      if(p.first<0)extra+=align(p.bytes);
    }
    for(const m of meshes)if(m)live+=m.need;
    // Actual view requirements take precedence. Prefetch only complete mesh
    // groups and never bypass a requested detail level to fit the budget.
    if(live>limit)throw Error('Visible geometry requires '+live+' bytes, GPU geometry limit '+limit);
    let evict=false;
    if(owners)for(const r of owners){
      let code=0;
      if(r.last){
        if(r.ids.some(id=>sections.detail?.denied?.(id))){
          code=-2;
          if(r.code!==code)stats.denied++;
        }else if(r.ids.some(id=>sections.detail?.failed?.(id)))code=-1;
        else if(r.ids.some(id=>sections.detail&&!sections.detail.available(id)))code=1;
        else{
          let cost=0;
          for(const m of r.meshes){
            const p=m.levels[0];
            if(m.finest>0)resolve(p);
            if(!p.show)cost+=align(p.bytes)+Math.max(0,p.vertices-m.need);
          }
          if(live+cost>limit){
            code=-2;
            if(r.code!==code)stats.denied++;
          }else{
            code=2;live+=cost;
            for(const m of r.meshes){
              const p=m.levels[0];
              if(!p.show&&p.first<0)extra+=align(p.bytes);
              p.show=true;m.need=Math.max(p.vertices,m.need);
            }
          }
        }
      }
      for(const m of r.meshes)if(!m.levels[0].show&&m.levels[0].first>=0)evict=true;
      state[r.status>>2]=r.code=code;
    }
    for(const m of meshes)if(m&&m.need>m.bytes)extra+=m.need;
    stats.active=live;
    // Grow from the previous capacity on a miss. Growing from the
    // instantaneous working set alone can re-upload it at every LOD.
    const shrink=evict||expired && live*3<arena.size;
    if(evict)stats.evictions++;
    if(!arena || end+extra>arena.size || shrink) {
      const goal=Math.max(live,shrink?0:stats.capacity)*1.25;
      const reserve=Math.min(goal,live+4*1024*1024,stats.backing,Math.floor(dev.limits.maxBufferSize/48)*48);
      const size=Math.min(limit,Math.max(48,live,align(reserve)));
      if(size>dev.limits.maxBufferSize)throw Error('Visible geometry exceeds the GPU buffer limit');
      const G=GPUBufferUsage, next=dev.createBuffer({size,usage:G.VERTEX|G.INDEX|G.COPY_DST,mappedAtCreation:true});
      const dest=new Uint8Array(next.getMappedRange());
      end=0;
      for(const m of meshes)if(m) {
        m.bytes=m.need; m.base=end/48;
        if(m.bytes)dest.set(new Uint8Array(packed.buffer,m.src,m.bytes),end);
        end+=m.bytes;
      }
      for(const p of pages) {
        p.first=p.show?end/width:-1;
        if(!p.show)continue;
        dest.set(new Uint8Array(local.buffer,p.src,p.bytes),end);
        end+=align(p.bytes);
      }
      next.unmap(); arena?.destroy(); arena=next;
      stats.rebuilds++;stats.capacity=size;stats.uploaded+=live;
    } else if(extra) {
      for(const m of meshes)if(m && m.need>m.bytes) {
        m.base=end/48;m.bytes=m.need;
        dev.queue.writeBuffer(arena,end,packed.buffer,m.src,m.need);end+=m.need;
      }
      for(const p of pages)if(p.show && p.first<0){
        p.first=end/width;
        dev.queue.writeBuffer(arena,end,local.buffer,p.src,p.bytes);end+=align(p.bytes);
      }
      stats.uploaded+=extra;
    }
    idle=arena.size>Math.max(262144,live*3)?idle||1:0;/*residerays:start*/
    // Publish after a successful allocation. A primary or shadow view
    // can pin fine data with no prefetch, even when status is zero.
    if(rayPages)for(const id of meta.rayResidency){
      const level=meshes[id].levels[0].show?0:1;
      if(rayPages.levels[id]!==level){
        rayPages.levels[id]=level;
        if(rayPages.used[id])rayPages.dirty=true;
      }
    }
    retry=false;/*residerays:end*/
    return arena;
  }
  return {slots,stats,prepare/*residerays:start*/,rayPages/*residerays:end*/};
}

// Reuse disk-to-cell visibility in reverse. Only changes to the local
// lamps require work. A stationary frame never recomputes visibility.
export function diffuseBounce(out,meta,transfer,lights,start,count,cones=null) {
  const {origin,step,disks}=meta.transport, [w,h,d]=meta.lightGrid;
  const data=new Uint8Array(transfer);
  out.fill(0);
  for(let i=start;i<start+8*count;i+=8){
    const x=(lights[i]-origin[0])/step+.5,y=(lights[i+1]-origin[1])/step+.5,z=(lights[i+2]-origin[2])/step+.5;
    if(x<0||y<0||z<0||x>=w-1||y>=h-1||z>=d-1)continue;
    const u=x%1,v=y%1,t=z%1,base=4*((x|0)+w*((y|0)+h*(z|0)));
    for(let k=0;k<disks.length;k++){
      const {center,radius,albedo}=disks[k];
      const r2=(lights[i]-center[0])**2+(lights[i+1]-center[1])**2+(lights[i+2]-center[2])**2;
      const range=lights[i+3];
      if(range<=0 || r2>=range*range || r2>=64*radius*radius)continue;
      let f=0;
      for(let n=0;n<8;n++){
        const j=base+k+4*((n&1)+((n>>1)&1)*w+(n>>2)*w*h);
        f+=data[j]*(n&1?u:1-u)*(n&2?v:1-v)*(n&4?t:1-t);
      }
      const q=r2/(range*range);
      if(cones!==null){
        const a=cones+(i-start)/2,cut=lights[a+3];
        if(cut>=-.5){
          const dot=((center[0]-lights[i])*lights[a]+(center[1]-lights[i+1])*lights[a+1]+(center[2]-lights[i+2])*lights[a+2])/Math.sqrt(Math.max(1e-7,r2));
          const u=Math.min(1,Math.max(0,(dot-cut)/Math.max(1e-6,.25*(1-cut))));
          f*=Math.sqrt(u*u*(3-2*u));
        }
      }
      const gain=(f/255)**2*(1+r2/(radius*radius))*(1-q*q)**2/(r2+.35);
      for(let c=0;c<3;c++)out[4*k+c]+=albedo[c]*lights[i+4+c]*gain;
    }
  }
}
