// WebGPU backend: copies the module's frame buffers to the GPU and issues the draws it selected. No per-program knowledge.
import { patchKernel, patchCache } from './patches.js';
const SHADOW = 2048, HDR = 'rgba16float';

export async function createRenderer(canvas, prog, files, onLost) {
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('WebGPU is not available in this browser');
  const timing = adapter.features.has('timestamp-query'), dev = await adapter.requestDevice({ requiredFeatures: timing ? ['timestamp-query'] : [] });
  const { meta, mem, sections } = prog, L = meta.layout, fmt = navigator.gpu.getPreferredCanvasFormat(), ctx = canvas.getContext('webgpu'); let alive = true;
  ctx.configure({ device: dev, format: fmt, alphaMode: 'opaque' });
  dev.lost.then(i => { if (alive) { alive = false; onLost(i); } }); dev.onuncapturederror = e => { r.errors.push(e.error.message); console.error('WebGPU: ' + e.error.message); };

  // ---- program shaders
  const name = (s, m) => `${s}_${m.name}`, frag = 'S_core_Fragment', vtx = 'S_core_Vertex';
  const moved = m => m.displace ? `o.world += ${m.displace}(${vtx}(o.world, v.pos, o.normal, o.tint, F[4].w));` : '';
  const surface = m => `${m.surface}(${frag}(o.world, o.local, normalize(o.normal), v, o.tint, o.uv, F[4].w, d))`;
  const mirrorStages = m => meta.reflection ? `
@vertex fn ${name('mv', m)}(v: VIn) -> VOut {
  var o = vertex_base(v); ${moved(m)} o.pos = project(mirrored(o.world)); return o;
}
@fragment fn ${name('mf', m)}(o: VOut) -> @location(0) vec4f {
  if (o.world.y <= F[24].x + 0.0001) { discard; }
  let eye = mirrored(F[4].xyz); let ray = eye - o.world;
  let d = length(ray); let v = ray / d;
  return shade(o, ${surface(m)}, v, eye);
}` : '';
  const labels = meta.labels ? `
@group(0) @binding(5) var labels: texture_2d_array<f32>;
@group(0) @binding(6) var labelSampler: sampler;
fn label_mask(p:vec2f, i:i32, lod:f32) -> f32 {
  return textureSampleLevel(labels, labelSampler, p, i, lod).r;
}
` : '';
  const code = labels + files.render.replace('U_COUNT', String(L.uniforms.words / 4)) + '\n' + sections.wgsl + patchKernel(meta.patches) + `\nfn user_sky(d: vec3f) -> vec3f { return ${meta.sky ? meta.sky + '(d)' : 'mix(vec3f(0.02), vec3f(0.08, 0.1, 0.14), clamp(d.y * 0.5 + 0.5, 0.0, 1.0))'}; }\n` + meta.materials.map(m => `
@vertex fn ${name('vs', m)}(v: VIn) -> VOut { var o = vertex_base(v); ${moved(m)} o.pos = project(o.world); return o; }
@vertex fn ${name('sh', m)}(v: VIn) -> @builtin(position) vec4f { var o = vertex_base(v); ${moved(m)} return project_shadow(o.world); }
@fragment fn ${name('fs', m)}(o: VOut) -> @location(0) vec4f { let ray = F[4].xyz - o.world; let d = length(ray); let v = ray / d; let s = ${surface(m)};
  let base = shade(o, s, v, F[4].xyz);
  return ${meta.reflection ? 'coat(o, s, v, base)' : 'base'};
}${mirrorStages(m)}`).join('');
  const mod = dev.createShaderModule({ code }), post = dev.createShaderModule({ code: files.post });
  for (const [m, src] of [[mod, code], [post, files.post]]) { const e = (await m.getCompilationInfo()).messages.filter(x => x.type === 'error'); if (e.length) throw new Error('WGSL: ' + e.map(x => `${x.message} @ ${src.split('\n')[x.lineNum - 1]?.slice(0, 200)}`).join('\n')); }

  const patches = meta.patches && await patchCache(dev,mod,meta,new Int32Array(mem.buffer,L.count.addr,L.count.words));
  // ---- buffers
  const G = GPUBufferUsage, buf = (size, usage) => dev.createBuffer({ size: Math.max(16, size), usage: usage | G.COPY_DST }), bytes = n => L[n].words * 4;
  const B = { frame: buf(bytes('frame'), G.UNIFORM), lights: buf(bytes('lights') + 66*16, G.UNIFORM), uniforms: buf(bytes('uniforms'), G.UNIFORM), insts: buf(bytes('insts'), G.STORAGE), visible: buf(bytes('visible'), G.STORAGE), vb: buf(sections.vertices.byteLength, G.VERTEX), ib: buf(sections.indices.byteLength, G.INDEX) };
  // What the GPU was last given, by name: unchanged data is not sent again, and a frame whose inputs are all unchanged is not drawn again.
  const sent = {};
  function changed(n, words = L[n].words, skip = 0) {
    const a = at(n) + skip, old = sent[n] ??= { words: -1, data: new Int32Array(L[n].words - skip) }; let i = 0; if (old.words === words) { while (i < words && old.data[i] === i32[a + i]) i++; if (i === words) return false; }
    old.words = words; old.data.set(i32.subarray(a + i, a + words), i); return true;
  }
  const up = (b, n, words, skip = 0) => { const c = changed(n, words, skip); if (c && sent[n].words) dev.queue.writeBuffer(b, skip * 4, mem.buffer, L[n].addr + skip * 4, sent[n].words * 4); return c; };
  dev.queue.writeBuffer(B.vb, 0, sections.vertices); dev.queue.writeBuffer(B.ib, 0, sections.indices); if (meta.nStatic) dev.queue.writeBuffer(B.insts, 0, mem.buffer, L.insts.addr, meta.nStatic * 64);

  // ---- layouts and pipelines
  const S = GPUShaderStage, V = S.VERTEX | S.FRAGMENT, bgl = e => dev.createBindGroupLayout({ entries: e.map((x, binding) => ({ binding, ...x })) });
  const g0 = bgl([{ visibility: V, buffer: {} }, { visibility: S.FRAGMENT, buffer: {} }, { visibility: V, buffer: {} }, { visibility: S.VERTEX, buffer: { type: 'read-only-storage' } }, { visibility: S.VERTEX, buffer: { type: 'read-only-storage' } },
    ...(labels ? [{ visibility:S.FRAGMENT, texture:{viewDimension:'2d-array'} }, { visibility:S.FRAGMENT, sampler:{} }] : [])]);
  const litBindings = [{ visibility: S.FRAGMENT, texture: { sampleType: 'depth', viewDimension: '2d-array' } }, { visibility: S.FRAGMENT, sampler: { type: 'comparison' } }, { visibility: S.FRAGMENT, texture: {} }, { visibility: S.FRAGMENT, sampler: {} }];
  const g1 = bgl(litBindings);
  const gMain = meta.reflection ? bgl([...litBindings, {visibility:S.FRAGMENT, texture:{}}, {visibility:S.FRAGMENT, sampler:{}}]) : g1;
  const g2 = bgl([{ visibility: S.VERTEX, buffer: {} }]), empty = bgl([]), lay = (...l) => dev.createPipelineLayout({ bindGroupLayouts: l }), full = { module: mod, entryPoint: 'fullscreen' };
  const vbl = [{ arrayStride: 32, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' }, { shaderLocation: 2, offset: 24, format: 'float32x2' }] }], ms = { count: 4 };
  const P = d => dev.createRenderPipelineAsync(d), pipes = await Promise.all(meta.materials.map(async m => ({
    mirror: meta.reflection && await P({
      layout: lay(g0, g1), vertex: {module:mod, entryPoint:name('mv',m), buffers:vbl},
      fragment: {module:mod, entryPoint:name('mf',m), targets:[{format:HDR}]},
      primitive: {cullMode:'front'}, depthStencil: {format:'depth32float', depthWriteEnabled:true, depthCompare:'greater'}
    }),
    main: await P({ layout: lay(g0, gMain), vertex: { module: mod, entryPoint: name('vs', m), buffers: vbl }, fragment: { module: mod, entryPoint: name('fs', m), targets: [{ format: HDR }] }, primitive: { cullMode: 'back' }, depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'greater' }, multisample: ms }),
    shadow: await P({ layout: lay(g0, empty, g2), vertex: { module: mod, entryPoint: name('sh', m), buffers: vbl }, primitive: { cullMode: 'none' }, depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less', depthBias: 1, depthBiasSlopeScale: 1.5 } }),
  })));
  const skyPipe = await P({ layout: lay(g0, gMain), vertex: full, fragment: { module: mod, entryPoint: 'sky_fs', targets: [{ format: HDR }] }, depthStencil: { format: 'depth32float', depthWriteEnabled: false, depthCompare: 'greater-equal' }, multisample: ms });
  const envPipe = await P({ layout: lay(g0), vertex: full, fragment: { module: mod, entryPoint: 'env_fs', targets: [{ format: HDR }] } });
  const pl = bgl([{ visibility: V, buffer: {} }, { visibility: S.FRAGMENT, sampler: {} }, { visibility: S.FRAGMENT, texture: {} }, { visibility: S.FRAGMENT, texture: {} }, { visibility: S.FRAGMENT, texture: {} }, { visibility: S.FRAGMENT, texture: { sampleType: 'unfilterable-float' } }, { visibility: S.FRAGMENT, texture: { sampleType: 'depth', viewDimension: '2d-array' } }, { visibility: S.FRAGMENT, sampler: { type: 'comparison' } }]), zl = bgl([{ visibility: S.FRAGMENT, texture: { sampleType: 'depth', multisampled: true } }]);
  const fx = (entryPoint, format, blend, ...more) => P({ layout: lay(pl, ...more), vertex: { module: post, entryPoint: 'fullscreen' }, fragment: { module: post, entryPoint, targets: [{ format, blend }] } }), add = { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'one', dstFactor: 'one' } };
  const [zP, halfP, blurP, downP, upP, copyP, gradeP] = await Promise.all([fx('z_fs', 'r32float', undefined, zl), fx('half_fs', HDR), fx('blur_fs', HDR), fx('down_fs', HDR), fx('up_fs', HDR, add), fx('copy_fs', HDR), fx('grade_fs', fmt)]);

  // ---- targets
  const X = GPUTextureUsage, tex = (w, h, format, o = {}) => dev.createTexture({ size: [w, h, o.layers ?? 1], format, usage: X.RENDER_ATTACHMENT | (o.usage ?? X.TEXTURE_BINDING), sampleCount: o.ms ?? 1, mipLevelCount: o.mips ?? 1 });
  const shadow = tex(SHADOW, SHADOW, 'depth32float', { layers: 3 }), shadowArr = shadow.createView({ dimension: '2d-array' }), layers = [0, 1, 2].map(i => shadow.createView({ dimension: '2d', baseArrayLayer: i, arrayLayerCount: 1 })), ENV_MIPS = 7, env = tex(256, 128, HDR, { mips: ENV_MIPS }), envViews = Array.from({ length: ENV_MIPS }, (_, i) => env.createView({ baseMipLevel: i, mipLevelCount: 1 }));
  const cmp = dev.createSampler({ compare: 'less', magFilter: 'linear', minFilter: 'linear' }), smp = dev.createSampler({ magFilter: 'linear', minFilter: 'linear' }), envSmp = dev.createSampler({ addressModeU: 'repeat', magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
  const bg = (layout, ...r) => dev.createBindGroup({ layout, entries: r.map((resource, binding) => ({ binding, resource })) }), b = x => ({ buffer: x });
  const mirrorSmp = meta.reflection && dev.createSampler({magFilter:'linear',minFilter:'linear',mipmapFilter:'linear'});
  const data = bg(g0, b(B.frame), b(B.lights), b(B.uniforms), b(B.insts), b(B.visible), ...(labels ? labelAtlas(dev, meta.labels) : [])), lit = bg(g1, shadowArr, cmp, env.createView(), envSmp), none = bg(empty);
  const casc = [0, 1, 2].map(i => { const u = buf(16, G.UNIFORM); dev.queue.writeBuffer(u, 0, new Uint32Array([i, 0, 0, 0])); return bg(g2, b(u)); }), black = tex(1, 1, HDR).createView(), z1 = tex(1, 1, 'r32float').createView();
  const pg = (src, aux = black, bloom = black, z = z1) => bg(pl, b(B.frame), smp, src, aux, bloom, z, shadowArr, cmp);
  // Every pass that does not depend on the frame is described once, here or per size in `targets`: [descriptor, pipeline, bind group, second group].
  const onto = (view, o) => ({ colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1], ...o }] });
  const envPasses = envViews.map((v, i) => i ? [onto(v), copyP, pg(envViews[i - 1])] : [onto(v), envPipe, data]), shadowPasses = layers.map(view => ({ colorAttachments: [], depthStencilAttachment: { view, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' } })); let T = null, shown = null;
  function targets(w, h) {
    if (T) for (const t of T.all) t.destroy();
    // the multisampled colour is resolved inside the pass, so it needs no memory outside the tiles where the browser can say so
    const color = tex(w, h, HDR, { ms: 4, usage: X.TRANSIENT_ATTACHMENT ?? X.TEXTURE_BINDING }), depth = tex(w, h, 'depth32float', { ms: 4 }), z = tex(w, h, 'r32float'), hdr = tex(w, h, HDR), hw = Math.max(1, w >> 1), hh = Math.max(1, h >> 1), half = tex(hw, hh, HDR), blur = tex(hw, hh, HDR), mips = Math.max(2, Math.min(6, Math.floor(Math.log2(hh)))), bloom = tex(hw, hh, HDR, { mips });
    const bv = Array.from({ length: mips }, (_, i) => bloom.createView({ baseMipLevel: i, mipLevelCount: 1 })), v = Object.fromEntries(Object.entries({ color, depth, z, hdr, half, blur }).map(([k, t]) => [k, t.createView()])), down = [v.hdr, ...bv].map(x => pg(x));
    const all = [color, depth, z, hdr, half, blur, bloom];
    let primary = lit, reflected = null;
    if (meta.reflection) {
      const levels = Math.min(4, 1 + Math.floor(Math.log2(Math.max(hw, hh))));
      const image = tex(hw, hh, HDR, {mips:levels});
      const clip = tex(hw, hh, 'depth32float', {usage:X.TRANSIENT_ATTACHMENT ?? X.TEXTURE_BINDING});
      all.push(image, clip);
      const views = Array.from({length:levels}, (_,i)=>image.createView({baseMipLevel:i,mipLevelCount:1}));
      primary = bg(gMain, shadowArr, cmp, env.createView(), envSmp, image.createView(), mirrorSmp);
      reflected = {
        scene: {...onto(views[0], {clearValue:[0,0,0,0]}), depthStencilAttachment: {
          view:clip.createView(), depthClearValue:0, depthLoadOp:'clear', depthStoreOp:'discard'
        }},
        mips: views.slice(1).map((v,i)=>[onto(v),copyP,pg(views[i])])
      };
    }
    T = { w, h, all, primary, reflected, main: { ...onto(v.color, { resolveTarget: v.hdr, storeOp: 'discard' }), depthStencilAttachment: { view: v.depth, depthClearValue: 0, depthLoadOp: 'clear', depthStoreOp: 'store' } },
      post: [[onto(v.z), zP, pg(black), bg(zl, v.depth)], [onto(v.half), halfP, pg(black, black, black, v.z)], [onto(v.blur), blurP, pg(v.half)], ...bv.map((x, i) => [onto(x), downP, down[i]]), ...bv.slice(0, -1).map((x, i) => [onto(x, { loadOp: 'load' }), upP, down[i + 2]]).reverse()], grade: [onto(null), gradeP, pg(v.hdr, v.blur, bv[0], v.z)] };
  }

  // ---- GPU timing (a small ring of readback buffers)
  const qs = timing && dev.createQuerySet({ type: 'timestamp', count: 2 }), resolve = timing && dev.createBuffer({ size: 16, usage: G.QUERY_RESOLVE | G.COPY_SRC }), ring = timing ? Array.from({ length: 4 }, () => ({ b: dev.createBuffer({ size: 16, usage: G.COPY_DST | G.MAP_READ }), busy: false })) : [];
  const i32 = new Int32Array(mem.buffer), f32 = new Float32Array(mem.buffer), at = n => L[n].addr >> 2, LOD = meta.lodLevels, NB = Math.max(1, meta.batches.length), STEP = 5;
  // material, count/first slot, index count, first index, base vertex of everything that can be drawn, grouped by material
  const drawList = Int32Array.from(meta.materials.flatMap((_, m) => meta.batches.flatMap((x, i) => x.mat === m ? meta.meshes[x.mesh].lods.flatMap(([first, n], l) => [m, i * LOD + l, n, first, meta.meshes[x.mesh].base]) : [])));
  function drawView(pass, view, kind) {
    const f = at('first') + view * NB * LOD, c = at('count') + view * NB * LOD; let bound = -1;
    let active;
    for (let d = 0; d < drawList.length; d += STEP) {
      const slot = drawList[d + 1], n = i32[c + slot];
      if (!n) continue;
      if (bound !== drawList[d]) pass.setPipeline(pipes[bound = drawList[d]][kind]);
      const grid = patches?.slots[slot];
      if (grid !== active) {
        active = grid;
        pass.setVertexBuffer(0, grid?.vb ?? B.vb);
        pass.setIndexBuffer(grid?.ib ?? B.ib, grid ? 'uint16' : 'uint32');
      }
      if (grid) patches.stats.draws++;
      pass.drawIndexed(drawList[d + 2], n, drawList[d + 3], drawList[d + 4], i32[f + slot]);
    }
  }
  // The environment map depends only on the uniforms the sky can read, which the compiler lists; it is redrawn when one of them changes.
  const skyNow = new Int32Array(meta.skySlots.length * 4 + 1); // the extra word is 0 until the first draw
  function skyChanged() { let changed = !skyNow[skyNow.length - 1]; meta.skySlots.forEach((s, i) => { for (let k = 0; k < 4; k++) { const w = i32[at('uniforms') + s * 4 + k]; if (skyNow[i * 4 + k] !== w) { skyNow[i * 4 + k] = w; changed = true; } } }); skyNow[skyNow.length - 1] = 1; return changed; }
  // Shadow depth depends on the projection, caster list and vertex positions.
  // A moving light colour, a rippling surface normal or a UI change alone
  // cannot displace a vertex. Compare the projection bits, not rounded poses.
  const casts = new Int32Array(36);
  const displaces = meta.materials.some(m => m.displace);
  let shadowsReady = false;
  function dirtyShadows(geometry, uniforms) {
    const off = at('frame') + 56;
    if (shadowsReady && !geometry && !(displaces && (uniforms || meta.clock))) {
      let i = 0;
      while (i < casts.length && casts[i] === i32[off+i]) i++;
      if (i === casts.length) return false;
    }
    casts.set(i32.subarray(off, off + casts.length));
    shadowsReady = true;
    return true;
  }
  // No tolerance. A one-bit change can move a silhouette by a pixel.
  // T owns both this key and the three textures, including on resize.
  function depthChanged(shadows) {
    let dirty = shadows || !T.depthKey;
    const key = T.depthKey ??= new Int32Array(96), off = at('frame');
    for (let i=0; i<key.length; i++) {
      // Skip clock (displacement invalidates shadows), ambient, colours,
      // light count, density, rain, and tone mapping. Include cascade splits.
      if (i===19 || (i>=35 && i<44) || (i>=47 && i<56)) continue;
      if (key[i]!==i32[off+i]) { dirty=true; key[i]=i32[off+i]; }
    }
    return dirty;
  }
  const bins = new Float32Array(66*4), bits = new Uint32Array(bins.buffer);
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
  const r = {
    patches: patches?.stats, errors: [], gpuTimes: [], device: dev, info: { vendor: adapter.info.vendor, architecture: adapter.info.architecture, description: adapter.info.description, fallback: !!adapter.info.isFallbackAdapter }, get alive() { return alive; }, redraw() { shown = null; }, destroy() { alive = false; dev.destroy(); },
    frame(time, target) {
      if (!alive) return; const w = canvas.width, h = canvas.height; if (!T || T.w !== w || T.h !== h) targets(w, h);
      f32[at('frame') + 19] = meta.clock || f32[at('frame')+47] > 0 ? time : 0;
      const pose = up(B.frame, 'frame');
      const lights = up(B.lights, 'lights', f32[at('frame') + 39] * 8);
      if (lights && sent.lights.words > 32) updateBins(sent.lights.words / 8);
      const uniforms = up(B.uniforms, 'uniforms');
      const instances = up(B.insts, 'insts', i32[at('n_dyn')] * 16, meta.nStatic * 16);
      const visible = up(B.visible, 'visible', i32[at('n_visible')]);
      const counts = changed('count');
      const geometry = instances || visible || counts;
      if (!(pose || lights || uniforms || geometry) && shown === T && !target) return;
      shown = target ? null : T;
      const shadows = dirtyShadows(geometry, uniforms);
      const e = dev.createCommandEncoder(), slot = ring.find(x => !x.busy), sky = skyChanged();
      const reflect = T.reflected && f32[at('frame') + 97];
      const firstPass = sky ? envPasses[0][0] : shadows ? shadowPasses[0] : reflect ? T.reflected.scene : T.main;
      const timed = (d, w) => slot ? { ...d, timestampWrites: { querySet: qs, ...w } } : d;
      const computed = patches?.prepare(e,timed({}, {beginningOfPassWriteIndex:0}),shadows,reflect);
      const begin = d => e.beginRenderPass(!computed && d === firstPass ? timed(d, { beginningOfPassWriteIndex: 0 }) : d);
      const run = ([d, pipe, g, more]) => { const p = begin(d); p.setPipeline(pipe); p.setBindGroup(0, g); if (more) p.setBindGroup(1, more); p.draw(3); p.end(); };
      if (sky) envPasses.forEach(run);
      if (shadows) for (let k = 0; k < 3; k++) { const p = begin(shadowPasses[k]); p.setBindGroup(0, data); p.setBindGroup(1, none); p.setBindGroup(2, casc[k]); p.setVertexBuffer(0, B.vb); p.setIndexBuffer(B.ib, 'uint32'); drawView(p, 1 + k, 'shadow'); p.end(); }
      if (reflect) {
        const mirror = begin(T.reflected.scene);
        mirror.setBindGroup(0,data); mirror.setBindGroup(1,lit);
        mirror.setVertexBuffer(0,B.vb); mirror.setIndexBuffer(B.ib,'uint32');
        drawView(mirror,4,'mirror'); mirror.end();
        T.reflected.mips.forEach(run);
      }
      const updateDepth = depthChanged(shadows);
      // Keep the multisample attachment tile-local when the resolved
      // depth texture already matches the frame.
      T.main.depthStencilAttachment.depthStoreOp = updateDepth ? 'store' : 'discard';
      const p = begin(T.main); p.setBindGroup(0, data); p.setBindGroup(1, T.primary); p.setVertexBuffer(0, B.vb); p.setIndexBuffer(B.ib, 'uint32'); drawView(p, 0, 'main'); p.setPipeline(skyPipe); p.draw(3); p.end();
      const start = updateDepth ? 0 : 3;
      for(let i=start;i<T.post.length;i++) run(T.post[i]);
      T.grade[0].colorAttachments[0].view = target ?? ctx.getCurrentTexture().createView(); run([timed(T.grade[0], { endOfPassWriteIndex: 1 }), T.grade[1], T.grade[2]]);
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
