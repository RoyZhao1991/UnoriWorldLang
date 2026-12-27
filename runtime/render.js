// WebGPU backend: copies the module's frame buffers to the GPU and issues the draws it selected. No per-program knowledge.
import {WordSpan} from './vector.js';
import {textureBank} from './textures.js';
import {poseBank} from './rig.js';
import { patchCache } from './patches.js';
const SHADOW = 2048, HDR = 'rgba16float';

export async function createRenderer(canvas, prog, files, onLost, onCompile, warm) {
  let bank;
  const adapter = await (warm ?? navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' }));
  if (!adapter) throw new Error('WebGPU is not available in this browser');
  const features = ['timestamp-query','rg11b10ufloat-renderable'].filter(name=>adapter.features.has(name));
  const timing=features.includes('timestamp-query'), dev=await adapter.requestDevice({requiredFeatures:features});
  const rgb = features.includes('rg11b10ufloat-renderable') ? 'rg11b10ufloat' : HDR;
  const { meta, mem, sections } = prog, L = meta.layout, fmt = navigator.gpu.getPreferredCanvasFormat(), ctx = canvas.getContext('webgpu'); let alive = true;
  const direct=meta.output==='direct', mixed=meta.output==='mixed';
  ctx.configure({ device: dev, format: fmt, alphaMode: meta.transparent?'premultiplied':'opaque' });
  const errors = [];
  dev.lost.then(i => { if (alive) { alive = false; bank?.destroy(); onLost(i); } }); dev.onuncapturederror = e => { errors.push(e.error.message); console.error('WebGPU: ' + e.error.message); };

  // ---- program shaders
  onCompile?.();
  const code = sections.wgsl;
  // AO and bilateral depth use two half-floats. A third channel is
  // needed only by scenes with volumetric shafts.
  const aoFormat=meta.shafts ? HDR : 'rg16float';
  const postCode=direct?null:`const SHAFTS=${!!meta.shafts}; const RAIN=${!!meta.rain};\n`+files.post.replace('/*display*/',mixed?'@group(0) @binding(8) var displayTex:texture_2d<f32>;':'')
    .replace('/*coverage*/',mixed?'let display=textureSampleLevel(displayTex,smp,i.uv,0.0);':'let display=vec4f(0.0);');
  const mod = dev.createShaderModule({ code }), post = postCode && dev.createShaderModule({ code:postCode });
  // Validation and pipeline compilation may overlap. Await both before
  // publishing a renderer so a broken program can never submit a frame.
  const validation = Promise.all([[mod,code],[post,postCode]].filter(([m])=>m).map(async ([m,src])=>{
    const e=(await m.getCompilationInfo()).messages.filter(x=>x.type==='error');
    if(e.length)throw new Error('WGSL: '+e.map(x=>`${x.message} @ ${src.split('\n')[x.lineNum-1]?.slice(0,200)}`).join('\n'));
  }));

  const patchJob = meta.patches && patchCache(dev,mod,meta,new Int32Array(mem.buffer,L.count.addr,L.count.words));
  // ---- buffers
  const G = GPUBufferUsage, buf = (size, usage) => dev.createBuffer({ size: Math.max(16, size), usage: usage | G.COPY_DST }), bytes = n => L[n].words * 4;
  const B = { frame: buf(bytes('frame'), G.UNIFORM), lights: buf(direct?16:bytes('lights') + 70*16, G.UNIFORM), uniforms: buf(bytes('uniforms'), G.UNIFORM), insts: buf(bytes('insts'), G.STORAGE), visible: buf(bytes('visible'), G.STORAGE), morph: buf(bytes('morph'), G.STORAGE) };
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
  if (meta.nStatic) dev.queue.writeBuffer(B.insts, 0, mem.buffer, L.insts.addr, meta.nStatic * 64);

  // ---- layouts and pipelines
  const S = GPUShaderStage, V = S.VERTEX | S.FRAGMENT, bgl = e => dev.createBindGroupLayout({ entries: e.map((x, binding) => ({ binding, ...x })) });
  const skin=meta.rigs&&poseBank(dev,meta,mem,sections.skin);
  const g0 = bgl([{ visibility: V, buffer: {} }, { visibility: S.FRAGMENT, buffer: {} }, { visibility: V, buffer: {} }, { visibility: S.VERTEX, buffer: { type: 'read-only-storage' } }, { visibility: S.VERTEX, buffer: { type: 'read-only-storage' } },
    { visibility: S.VERTEX, buffer: { type: 'read-only-storage' } },
    ...(meta.labels ? [{ visibility:S.FRAGMENT, texture:{viewDimension:'2d-array'} }, { visibility:S.FRAGMENT, sampler:{} }] : []),
    ...(meta.textures??[]).flatMap(()=>[{visibility:S.FRAGMENT,texture:{}},{visibility:S.FRAGMENT,sampler:{}}]),
    ...(skin?[skin.source,skin.motion].map(()=>({visibility:S.VERTEX,buffer:{type:'read-only-storage'}})):[])]);
  const litBindings = [{ visibility: S.FRAGMENT, texture: { sampleType: 'depth', viewDimension: '2d-array' } }, { visibility: S.FRAGMENT, sampler: { type: 'comparison' } }, { visibility: S.FRAGMENT, texture: {} }, { visibility: S.FRAGMENT, sampler: {} }];
  const indirect = [];
  for(const data of direct?[]:[sections.light,sections.transfer])if(data){
    const [w,h,d] = meta.lightGrid;
    const grid = dev.createTexture({dimension:'3d', size:[w,h,d], format:'rgba8unorm',
      usage:GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST});
    dev.queue.writeTexture({texture:grid},data,{bytesPerRow:w*4,rowsPerImage:h},[w,h,d]);
    indirect.push(grid.createView());
    litBindings.push({binding:5+indirect.length,visibility:S.FRAGMENT,texture:{viewDimension:'3d'}});
  }
  const g1 = !direct && bgl(litBindings);
  const gMain = meta.reflection ? bgl([...litBindings, {binding:4,visibility:S.FRAGMENT, texture:{}}, {binding:5,visibility:S.FRAGMENT, sampler:{}}]) : g1;
  const g2 = !direct && bgl([{ visibility: S.VERTEX, buffer: {} }]), empty = bgl([]), lay = (...l) => dev.createPipelineLayout({ bindGroupLayouts: l }), full = { module: mod, entryPoint: 'fullscreen' };
  // Two matching endpoints. Keep positions and UVs at full precision;
  // an octahedral unit normal fits in the fourth word of each endpoint.
  const vbl = [{ arrayStride: 48, attributes: [
    {shaderLocation:0,offset:0,format:'float32x3'}, {shaderLocation:1,offset:12,format:'snorm16x2'},
    {shaderLocation:2,offset:16,format:'float32x2'}, {shaderLocation:3,offset:24,format:'float32x3'},
    {shaderLocation:4,offset:36,format:'uint32'}, {shaderLocation:5,offset:40,format:'float32x2'}
  ] }], ms = { count: 4 };
  const target = (m,format) => m.blend ? {format, blend:{
    color:{srcFactor:'src-alpha',dstFactor:'one-minus-src-alpha'},
    alpha:{srcFactor:'one',dstFactor:'one-minus-src-alpha'}
  }} : {format};
  const outputs=m=>{
    if(direct)return [target(m,fmt)];
    if(!mixed)return [target(m,rgb)];
    const overlay=target(m,'rgba8unorm-srgb');
    // A translucent scene surface attenuates display light behind it.
    if(m.blend&&!m.display)overlay.blend.alpha.srcFactor='zero';
    return [target(m,rgb),overlay];
  };
  const P = d => dev.createRenderPipelineAsync(d);
  const depth = new Map(), shadowLayout = !direct && lay(g0, empty, g2), mainLayout = direct?lay(g0):lay(g0,gMain), reflectLayout = meta.reflection && lay(g0,g1);
  const needed = new Set(meta.batches.filter(b=>!direct||meta.materials[b.mat].display).map(b=>b.mat));
  for (const [i,m] of meta.materials.entries()) if (!direct && needed.has(i) && !m.blend && !depth.has(m.entry.sh)) {
    depth.set(m.entry.sh, P({ layout: shadowLayout, vertex: { module: mod, entryPoint: m.entry.sh, buffers: vbl }, primitive: { cullMode: 'none' }, depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less', depthBias: 1, depthBiasSlopeScale: 1.5 } }));
  }
  const surfaces = Promise.all(meta.materials.map((m,i) => !needed.has(i) ? null : Promise.all([
    meta.reflection && P({
      layout: reflectLayout, vertex: {module:mod, entryPoint:m.entry.mv, buffers:vbl},
      fragment: {module:mod, entryPoint:m.entry.mf, targets:[target(m,HDR)]},
      primitive: {cullMode:'front'}, depthStencil: {format:'depth32float', depthWriteEnabled:!m.blend, depthCompare:'greater'}
    }),
    P({ layout: mainLayout, vertex: { module: mod, entryPoint: m.entry.vs, buffers: vbl }, fragment: { module: mod, entryPoint: m.entry.fs, targets: outputs(m) }, primitive: { cullMode: 'back' }, depthStencil: { format: 'depth32float', depthWriteEnabled: !m.blend, depthCompare: 'greater' }, multisample: direct?undefined:ms }),
    depth.get(m.entry.sh)
  ]).then(([mirror,main,shadow])=>({mirror,main,shadow}))));

  const skyJob = !direct && P({ layout: mainLayout, vertex: full, fragment: { module: mod, entryPoint: 'sky_fs', targets: [{ format: rgb },...(mixed?[{format:'rgba8unorm-srgb',writeMask:0}]:[])] }, depthStencil: { format: 'depth32float', depthWriteEnabled: false, depthCompare: 'greater-equal' }, multisample: ms });
  const envJob = !direct && P({ layout: lay(g0), vertex: full, fragment: { module: mod, entryPoint: 'env_fs', targets: [{ format: HDR }] } });
  const pl = !direct && bgl([{ visibility: V, buffer: {} }, { visibility: S.FRAGMENT, sampler: {} }, { visibility: S.FRAGMENT, texture: {} }, { visibility: S.FRAGMENT, texture: {} }, { visibility: S.FRAGMENT, texture: {} }, { visibility: S.FRAGMENT, texture: { sampleType: 'unfilterable-float' } }, { visibility: S.FRAGMENT, texture: { sampleType: 'depth', viewDimension: '2d-array' } }, { visibility: S.FRAGMENT, sampler: { type: 'comparison' } },...(mixed?[{visibility:S.FRAGMENT,texture:{}}]:[])]), zl = !direct && bgl([{ visibility: S.FRAGMENT, texture: { sampleType: 'depth', multisampled: true } }]);
  const fx = (entryPoint, format, blend, ...more) => P({ layout: lay(pl, ...more), vertex: { module: post, entryPoint: 'fullscreen' }, fragment: { module: post, entryPoint, targets: [{ format, blend }] } }), add = { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'one', dstFactor: 'one' } };
  const postJob = direct?[]:Promise.all([fx('z_fs', 'r32float', undefined, zl), fx('half_fs', aoFormat), fx('blur_fs', aoFormat), fx('down_fs', rgb), fx('up_fs', rgb, add), fx('copy_fs', HDR), fx('grade_fs', fmt)]);

  // Issue every independent compilation before waiting for any one pipeline.
  const [pipes,skyPipe,envPipe,patches,[zP,halfP,blurP,downP,upP,copyP,gradeP]] =
    await Promise.all([surfaces, skyJob, envJob, patchJob, postJob, validation]).catch(async e=>{
      // Prefer the source diagnostic over a downstream invalid-module error.
      await validation;
      throw e;
    });

  // ---- targets
  const X = GPUTextureUsage, tex = (w, h, format, o = {}) => dev.createTexture({ size: [w, h, o.layers ?? 1], format, usage: X.RENDER_ATTACHMENT | (o.usage ?? X.TEXTURE_BINDING), sampleCount: o.ms ?? 1, mipLevelCount: o.mips ?? 1 });
  const shadow = !direct && tex(SHADOW, SHADOW, 'depth32float', { layers: 3 }), shadowArr = !direct && shadow.createView({ dimension: '2d-array' }), layers = (direct?[]:[0, 1, 2]).map(i => shadow.createView({ dimension: '2d', baseArrayLayer: i, arrayLayerCount: 1 })), ENV_MIPS = 7, env = !direct && tex(256, 128, HDR, { mips: ENV_MIPS }), envViews = direct?[]:Array.from({ length: ENV_MIPS }, (_, i) => env.createView({ baseMipLevel: i, mipLevelCount: 1 }));
  const cmp = !direct && dev.createSampler({ compare: 'less', magFilter: 'linear', minFilter: 'linear' }), smp = !direct && dev.createSampler({ magFilter: 'linear', minFilter: 'linear' }), envSmp = !direct && dev.createSampler({ addressModeU: 'repeat', magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
  const bg = (layout, ...r) => dev.createBindGroup({ layout, entries: r.map((resource, binding) => ({ binding, resource })) }), b = x => ({ buffer: x });
  const mirrorSmp = meta.reflection && dev.createSampler({magFilter:'linear',minFilter:'linear',mipmapFilter:'linear'});
  const lighting = (layout, ...mirror) => dev.createBindGroup({layout,entries:[
    ...[shadowArr,cmp,env.createView(),envSmp,...mirror].map((resource,binding)=>({binding,resource})),
    ...indirect.map((resource,i)=>({binding:6+i,resource}))]});
  bank=meta.textures && textureBank(dev,prog,canvas,mod);
  const common=[b(B.frame),b(B.lights),b(B.uniforms),b(B.insts),b(B.visible),b(B.morph),...(meta.labels?labelAtlas(dev,meta.labels):[])];
  const bind=()=>bg(g0,...common,...(bank?.resources??[]),...(skin?[b(skin.source),b(skin.motion)]:[]));
  let data;
  const lit = !direct && lighting(g1), none = bg(empty);
  const casc = (direct?[]:[0, 1, 2]).map(i => { const u = buf(16, G.UNIFORM); dev.queue.writeBuffer(u, 0, new Uint32Array([i, 0, 0, 0])); return bg(g2, b(u)); }), black = !direct && tex(1, 1, HDR).createView(), z1 = !direct && tex(1, 1, 'r32float').createView();
  const pg = (src, aux = black, bloom = black, z = z1, display=black) => bg(pl, b(B.frame), smp, src, aux, bloom, z, shadowArr, cmp,...(mixed?[display]:[]));
  // Every pass that does not depend on the frame is described once, here or per size in `targets`: [descriptor, pipeline, bind group, second group].
  const onto = (view, o) => ({ colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1], ...o }] });
  const envPasses = envViews.map((v, i) => i ? [onto(v), copyP, pg(envViews[i - 1])] : [onto(v), envPipe, data]), shadowPasses = layers.map(view => ({ colorAttachments: [], depthStencilAttachment: { view, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' } })); let T = null, shown = null;
  function targets(w, h) {
    if (T) for (const t of T.all) t.destroy();
    if(direct){
      const depth=tex(w,h,'depth32float');
      T={w,h,all:[depth],main:{...onto(null,{clearValue:[0,0,0,meta.transparent?0:1]}),
        depthStencilAttachment:{view:depth.createView(),depthClearValue:0,depthLoadOp:'clear',depthStoreOp:'discard'}}};
      return;
    }
    // the multisampled colour is resolved inside the pass, so it needs no memory outside the tiles where the browser can say so
    const color = tex(w, h, rgb, { ms: 4, usage: X.TRANSIENT_ATTACHMENT ?? X.TEXTURE_BINDING }), depth = tex(w, h, 'depth32float', { ms: 4 }), z = tex(w, h, 'r32float'), hdr = tex(w, h, rgb), hw = Math.max(1, w >> 1), hh = Math.max(1, h >> 1), half = tex(hw, hh, aoFormat), blur = tex(hw, hh, aoFormat), mips = Math.max(2, Math.min(6, Math.floor(Math.log2(hh)))), bloom = tex(hw, hh, rgb, { mips });
    const bv = Array.from({ length: mips }, (_, i) => bloom.createView({ baseMipLevel: i, mipLevelCount: 1 })), v = Object.fromEntries(Object.entries({ color, depth, z, hdr, half, blur }).map(([k, t]) => [k, t.createView()])), down = [v.hdr, ...bv].map(x => pg(x));
    const all = [color, depth, z, hdr, half, blur, bloom];
    let display;
    if(mixed){
      const msaa=tex(w,h,'rgba8unorm-srgb',{ms:4,usage:X.TRANSIENT_ATTACHMENT??X.TEXTURE_BINDING});
      const layer=tex(w,h,'rgba8unorm-srgb');
      all.push(msaa,layer);
      display={view:msaa.createView(),resolveTarget:layer.createView(),loadOp:'clear',storeOp:'discard',clearValue:[0,0,0,0]};
    }
    let primary = lit, reflected = null;
    if (meta.reflection) {
      const levels = Math.min(4, 1 + Math.floor(Math.log2(Math.max(hw, hh))));
      const image = tex(hw, hh, HDR, {mips:levels});
      const clip = tex(hw, hh, 'depth32float', {usage:X.TRANSIENT_ATTACHMENT ?? X.TEXTURE_BINDING});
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
    T = { w, h, all, primary, reflected, main: { ...onto(v.color, { resolveTarget: v.hdr, storeOp: 'discard' }), depthStencilAttachment: { view: v.depth, depthClearValue: 0, depthLoadOp: 'clear', depthStoreOp: 'store' } },
      post: [[onto(v.z), zP, pg(black), bg(zl, v.depth)], [onto(v.half), halfP, pg(black, black, black, v.z)], [onto(v.blur), blurP, pg(v.half)], ...bv.map((x, i) => [onto(x), downP, down[i]]), [onto(bv[0],{loadOp:'load'}), upP, pg(bloom.createView({baseMipLevel:1}))]], grade: [onto(null), gradeP, pg(v.hdr, v.blur, bv[0], v.z,display?.resolveTarget)] };
    if(display)T.main.colorAttachments.push(display);
  }

  // ---- GPU timing (a small ring of readback buffers)
  const qs = timing && dev.createQuerySet({ type: 'timestamp', count: 2 }), resolve = timing && dev.createBuffer({ size: 16, usage: G.QUERY_RESOLVE | G.COPY_SRC }), ring = timing ? Array.from({ length: 4 }, () => ({ b: dev.createBuffer({ size: 16, usage: G.COPY_DST | G.MAP_READ }), busy: false })) : [];
  const i32 = new Int32Array(mem.buffer), f32 = new Float32Array(mem.buffer), at = n => L[n].addr >> 2, LOD = meta.lodLevels, NB = Math.max(1, meta.batches.length), STEP = 3;
  const indexFormat = meta.indexFormat;
  const pool = geometryPages(dev,meta,sections,i32.subarray(at('count'),at('count')+L.count.words));
  // material, count/first slot, index count of everything that can be drawn, grouped by material
  // Thin, single-layer glazing follows opaque surfaces and sky. Keep
  // identical batch offsets for the indirect tables and the patch cache.
  const listFor = blend => Int32Array.from(meta.materials.flatMap((mat, m) => !!mat.blend !== blend ? [] : meta.batches.flatMap((x, i) => x.mat === m ? meta.meshes[x.mesh].lods.flatMap(([, n], l) => [m, i * LOD + l, n]) : [])));
  const opaque = listFor(false), glazed = listFor(true);
  function drawView(pass, view, kind, drawList = opaque) {
    const f = at('first') + view * NB * LOD, c = at('count') + view * NB * LOD; let bound = -1;
    let active;
    for (let d = 0; d < drawList.length; d += STEP) {
      const slot = drawList[d + 1], n = i32[c + slot];
      if (!n) continue;
      const pipeline = pipes[drawList[d]][kind];
      if (bound !== pipeline) pass.setPipeline(bound = pipeline);
      const grid = patches?.slots[slot];
      if (grid !== active) {
        active = grid;
        pass.setVertexBuffer(0, grid?.vb ?? B.vb);
        pass.setIndexBuffer(grid?.ib ?? B.ib, grid ? 'uint16' : indexFormat);
      }
      if (grid) patches.stats.draws++;
      const page = pool.slots[slot]?.resident;
      pass.drawIndexed(page?.length ?? drawList[d+2],n,page ? page.first : 0,page ? page.mesh.base : 0,i32[f+slot]);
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
  const verticesChanged=watch(meta.motion.slots,meta.motion.clock);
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
  // No tolerance. A one-bit change can move a silhouette by a pixel.
  // T owns both this key and the three textures, including on resize.
  function depthChanged(geometry) {
    let dirty = geometry || !T.depthKey;
    // AO alone reads the camera. Shafts additionally use the sun,
    // cascade projections, fog falloff, base and intensity.
    const key = T.depthKey ??= new Int32Array(meta.shafts ? 96 : 32), off = at('frame');
    for (let i=0; i<key.length; i++) {
      // Skip clock (displacement invalidates geometry), ambient, colours,
      // light count, density, rain, and tone mapping. Include cascade splits.
      if (i===19 || (i>=35 && i<44) || (i>=47 && i<56)) continue;
      if (key[i]!==i32[off+i]) { dirty=true; key[i]=i32[off+i]; }
    }
    return dirty;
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
  let detailVersion=-1;
  const r = {
    output:meta.output??'scene',
    textures:bank && {update:bank.update,clear:bank.clear,stats:bank.stats},
    joints:skin?.joints, geometry:pool.stats, patches: patches?.stats, errors, gpuTimes: [], device: dev, info: { vendor: adapter.info.vendor, architecture: adapter.info.architecture, description: adapter.info.description, fallback: !!adapter.info.isFallbackAdapter }, get alive() { return alive; }, redraw() { shown = null; }, destroy() { alive = false; bank?.destroy(); dev.destroy(); },
    frame(time, target, morph) {
      if (!alive) return; const w = canvas.width, h = canvas.height; if (!T || T.w !== w || T.h !== h) targets(w, h);
      f32[at('frame') + 19] = meta.clock || f32[at('frame')+47] > 0 ? time : 0;
      const pose = up(B.frame, 'frame');
      const lights = !direct && up(B.lights, 'lights', f32[at('frame') + 39] * 8);
      if (lights && sent.lights.words > 32) updateBins(sent.lights.words / 8);
      if(lights && bounce){
        diffuseBounce(bounce,meta,sections.transfer,f32,at('lights'),sent.lights.words/8);
        dev.queue.writeBuffer(B.lights,bytes('lights')+66*16,bounce);
      }
      const uniforms = up(B.uniforms, 'uniforms');
      const instances = up(B.insts, 'insts', i32[at('n_dyn')] * 16, meta.nStatic * 16);
      const visible = up(B.visible, 'visible', i32[at('n_visible')]);
      const shape = up(B.morph, 'morph', i32[at('n_visible')], 0, morph);
      const version=sections.detail?.stats.ready??0;
      const counts = up(null,'count') || version!==detailVersion;
      detailVersion=version;
      B.ib=B.vb=pool.prepare(counts);
      const geometry = skin?.update() || visible || counts || shape || (instances && (meta.motion.tint || sent.insts.significant));
      const painted=bank?.flush();
      if(!data || bank?.resized){
        data=bind();
        if(envPasses.length)envPasses[0][2]=data;
      }
      if (!(pose || lights || uniforms || instances || geometry || painted) && shown === T && !target) return;
      shown = target ? null : T;
      const displaced = !direct && verticesChanged();
      const shadows = !direct && dirtyShadows(geometry || displaced);
      const e = dev.createCommandEncoder(), slot = ring.find(x => !x.busy), sky = !direct && skyChanged();
      const reflect = T.reflected && f32[at('frame') + 97];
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
      patches?.prepare(e,track,shadows,reflect);
      const run = ([d, pipe, g, more]) => { const p = begin(d); p.setPipeline(pipe); p.setBindGroup(0, g); if (more) p.setBindGroup(1, more); p.draw(3); p.end(); };
      if (sky) envPasses.forEach(run);
      if (shadows) for (let k = 0; k < 3; k++) { const p = begin(shadowPasses[k]); p.setBindGroup(0, data); p.setBindGroup(1, none); p.setBindGroup(2, casc[k]); p.setVertexBuffer(0, B.vb); p.setIndexBuffer(B.ib, indexFormat); drawView(p, 1 + k, 'shadow'); p.end(); }
      if (reflect) {
        const mirror = begin(T.reflected.scene);
        mirror.setBindGroup(0,data); mirror.setBindGroup(1,lit);
        mirror.setVertexBuffer(0,B.vb); mirror.setIndexBuffer(B.ib,indexFormat);
        drawView(mirror,4,'mirror');
        if (glazed.length) { mirror.setVertexBuffer(0,B.vb); mirror.setIndexBuffer(B.ib,indexFormat); drawView(mirror,4,'mirror',glazed); }
        mirror.end();
        T.reflected.mips.forEach(run);
      }
      const updateDepth = !direct && depthChanged(geometry || displaced);
      // Keep the multisample attachment tile-local when the resolved
      // depth texture already matches the frame.
      T.main.depthStencilAttachment.depthStoreOp = updateDepth ? 'store' : 'discard';
      if(direct)T.main.colorAttachments[0].view=target??ctx.getCurrentTexture().createView();
      const p = begin(T.main);
      p.setBindGroup(0, data);
      if(!direct)p.setBindGroup(1, T.primary);
      p.setVertexBuffer(0, B.vb); p.setIndexBuffer(B.ib, indexFormat); drawView(p, 0, 'main'); if(!direct){p.setPipeline(skyPipe); p.draw(3);}
      if (glazed.length) { p.setVertexBuffer(0,B.vb); p.setIndexBuffer(B.ib,indexFormat); drawView(p,0,'main',glazed); }
      p.end();
      if(!direct){
        for(let i=updateDepth?0:3;i<T.post.length;i++) run(T.post[i]);
        T.grade[0].colorAttachments[0].view = target ?? ctx.getCurrentTexture().createView(); run(T.grade);
      }
      if (slot) { e.resolveQuerySet(qs, 0, 2, resolve, 0); e.copyBufferToBuffer(resolve, 0, slot.b, 0, 16); }
      dev.queue.submit([e.finish()]);
      if (slot) { slot.busy = true; slot.b.mapAsync(GPUMapMode.READ).then(() => { const t = new BigInt64Array(slot.b.getMappedRange()); r.gpuTimes.push(Number(t[1] - t[0]) / 1e6); if (r.gpuTimes.length > 2000) r.gpuTimes.shift(); slot.b.unmap(); slot.busy = false; }, () => {}); }
      return true;
    },
    async readback(time) { // renders one frame into a texture and returns tightly packed RGBA bytes
      const w = canvas.width, h = canvas.height, row = Math.ceil(w * 4 / 256) * 256, t = dev.createTexture({ size: [w, h], format: fmt, usage: X.RENDER_ATTACHMENT | X.COPY_SRC }), out = dev.createBuffer({ size: row * h, usage: G.COPY_DST | G.MAP_READ });
      r.frame(time, t.createView()); const e = dev.createCommandEncoder(); e.copyTextureToBuffer({ texture: t }, { buffer: out, bytesPerRow: row }, [w, h]); dev.queue.submit([e.finish()]); await out.mapAsync(GPUMapMode.READ);
      const src = new Uint8Array(out.getMappedRange()), px = new Uint8Array(w * h * 4), swap = fmt.startsWith('bgra'); for (let y = 0; y < h; y++) px.set(src.subarray(y * row, y * row + w * 4), y * w * 4); if (swap) for (let i = 0; i < px.length; i += 4) { const b = px[i]; px[i] = px[i + 2]; px[i + 2] = b; }
      out.destroy(); t.destroy(); return px;
    },
  };
  return r;
}

// Coverage is rasterized only once on load. Keep mip levels within a layer
// so small oblique labels cannot sample an unrelated neighbour.
function labelAtlas(dev, entries) {
  const W = 256, H = 128, canvas = new OffscreenCanvas(W,H);
  const ctx = canvas.getContext('2d', {willReadFrequently:true});
  const tex = dev.createTexture({size:[W,H,entries.length], format:'r8unorm', mipLevelCount:8,
    usage:GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING});
  ctx.font = '900 108px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillStyle = '#fff';
  entries.forEach((text, layer) => {
    ctx.resetTransform(); ctx.clearRect(0,0,W,H);
    const m = ctx.measureText(text);
    ctx.translate(6,5);
    ctx.scale((W-12)/Math.max(1,m.actualBoundingBoxLeft+m.actualBoundingBoxRight),
      (H-10)/Math.max(1,m.actualBoundingBoxAscent+m.actualBoundingBoxDescent));
    ctx.fillText(text, m.actualBoundingBoxLeft, m.actualBoundingBoxAscent);
    const rgba = ctx.getImageData(0,0,W,H).data, mask = new Uint8Array(W*H);
    for (let i=0;i<mask.length;i++) mask[i] = rgba[4*i+3];
    for (let w=W,h=H, level=0; h; w>>=1,h>>=1,level++) {
      dev.queue.writeTexture({texture:tex, origin:[0,0,layer], mipLevel:level},mask,{bytesPerRow:w},[w,h,1]);
      for (let y=0,j=0;y+1<h;y+=2) for (let x=0;x<w;x+=2) {
        const k = y*w+x;
        mask[j++] = (mask[k]+mask[k+1]+mask[k+w]+mask[k+w+1]+2)>>2;
      }
    }
  });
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
      const first=Math.max(0,Math.floor((p-r)*bins[4+axis])-1);
      const last=Math.min(63,Math.floor((p+r)*bins[4+axis])+1);
      for(let j=first;j<=last;j++) bits[8+4*j+axis]|=1<<i;
    }
  }
}

// Physical pages for indexed geometry. CPU sections remain the backing
// store. A frame pins the union of its camera, cascades and mirror views.
// Formula patches have their own generated GPU pages in patchCache.
export function geometryPages(dev,meta,sections,counts) {
  const width=meta.indexFormat==='uint16'?2:4, stride=meta.batches.length*meta.lodLevels;
  // Preserve the original vertex order on the wire (better byte deltas).
  // Remap a level once, on first demand, into the mesh's shared prefix.
  const slots=[], pages=[], meshes=[];
  const Index=width===2?Uint16Array:Uint32Array;
  const lookup=new Uint32Array(meta.vertices), packed=new Uint32Array(meta.vertices*12);
  const parents=new Uint32Array(sections.parents), normals=new Float32Array(sections.vertices);
  const vertices=new Uint32Array(sections.vertices), indices=new Index(sections.indices);
  // Individual uint16 ranges may start and end on odd indices.
  // A final 3-index range still needs a 4-byte-aligned queue write.
  const local=new Index(indices.length+(width===2?1:0));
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
  const stats={backing:sections.vertices.byteLength+sections.indices.byteLength+(sections.parents?.byteLength??0),active:0,capacity:0,uploaded:0,rebuilds:0};
  let arena,end=0,idle=0;
  function prepare(changed=true){
    // A camera cut can briefly hide most pages. Reclaim the reserve
    // after sustained low demand, even if visibility is then constant.
    const expired=idle && ++idle>=120;
    if(!changed&&!expired&&arena)return arena;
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
    for(const m of meshes)if(m) {
      live+=m.need;
      if(m.need>m.bytes)extra+=m.need;
    }
    stats.active=live;
    // Grow from the previous capacity on a miss. Growing from the
    // instantaneous working set alone can re-upload it at every LOD.
    const shrink=expired && live*3<arena.size;
    if(!arena || end+extra>arena.size || shrink) {
      const goal=Math.max(live,shrink?0:stats.capacity)*1.25;
      const reserve=Math.min(goal,live+4*1024*1024,stats.backing,Math.floor(dev.limits.maxBufferSize/48)*48);
      const size=Math.max(48,live,align(reserve));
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
    idle=arena.size>Math.max(262144,live*3)?idle||1:0;
    return arena;
  }
  return {slots,stats,prepare};
}

// Reuse disk-to-cell visibility in reverse. Only changes to the local
// lamps require work. A stationary frame never recomputes visibility.
export function diffuseBounce(out,meta,transfer,lights,start,count) {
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
      const gain=(f/255)**2*(1+r2/(radius*radius))*(1-q*q)**2/(r2+.35);
      for(let c=0;c<3;c++)out[4*k+c]+=albedo[c]*lights[i+4+c]*gain;
    }
  }
}
