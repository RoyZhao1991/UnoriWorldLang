// WebGPU backend: copies the module's frame buffers to the GPU and issues the draws it selected. No per-program knowledge.
const SHADOW = 2048, HDR = 'rgba16float', VIEWS = 4;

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
  const code = files.render.replace('U_COUNT', String(L.uniforms.words / 4)) + '\n' + sections.wgsl + `\nfn user_sky(d: vec3f) -> vec3f { return ${meta.sky ? meta.sky + '(d)' : 'mix(vec3f(0.02), vec3f(0.08, 0.1, 0.14), clamp(d.y * 0.5 + 0.5, 0.0, 1.0))'}; }\n` + meta.materials.map(m => `
@vertex fn ${name('vs', m)}(v: VIn) -> VOut { var o = vertex_base(v); ${moved(m)} o.pos = project(o.world); return o; }
@vertex fn ${name('sh', m)}(v: VIn) -> @builtin(position) vec4f { var o = vertex_base(v); ${moved(m)} return project_shadow(o.world); }
@fragment fn ${name('fs', m)}(o: VOut) -> @location(0) vec4f { let ray = F[4].xyz - o.world; let d = length(ray); let v = ray / d; return shade(o, ${m.surface}(${frag}(o.world, o.local, normalize(o.normal), v, o.tint, o.uv, F[4].w, d)), v); }`).join('');
  const mod = dev.createShaderModule({ code }), post = dev.createShaderModule({ code: files.post });
  for (const [m, src] of [[mod, code], [post, files.post]]) { const e = (await m.getCompilationInfo()).messages.filter(x => x.type === 'error'); if (e.length) throw new Error('WGSL: ' + e.map(x => `${x.message} @ ${src.split('\n')[x.lineNum - 1]?.slice(0, 200)}`).join('\n')); }

  // ---- buffers
  const G = GPUBufferUsage, buf = (size, usage) => dev.createBuffer({ size: Math.max(16, size), usage: usage | G.COPY_DST }), bytes = n => L[n].words * 4;
  const B = { frame: buf(bytes('frame'), G.UNIFORM), lights: buf(bytes('lights'), G.UNIFORM), uniforms: buf(bytes('uniforms'), G.UNIFORM), insts: buf(bytes('insts'), G.STORAGE), visible: buf(bytes('visible'), G.STORAGE), vb: buf(sections.vertices.byteLength, G.VERTEX), ib: buf(sections.indices.byteLength, G.INDEX) };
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
  const g0 = bgl([{ visibility: V, buffer: {} }, { visibility: S.FRAGMENT, buffer: {} }, { visibility: V, buffer: {} }, { visibility: S.VERTEX, buffer: { type: 'read-only-storage' } }, { visibility: S.VERTEX, buffer: { type: 'read-only-storage' } }]);
  const g1 = bgl([{ visibility: S.FRAGMENT, texture: { sampleType: 'depth', viewDimension: '2d-array' } }, { visibility: S.FRAGMENT, sampler: { type: 'comparison' } }, { visibility: S.FRAGMENT, texture: {} }, { visibility: S.FRAGMENT, sampler: {} }]);
  const g2 = bgl([{ visibility: S.VERTEX, buffer: {} }]), empty = bgl([]), lay = (...l) => dev.createPipelineLayout({ bindGroupLayouts: l }), full = { module: mod, entryPoint: 'fullscreen' };
  const vbl = [{ arrayStride: 32, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' }, { shaderLocation: 2, offset: 24, format: 'float32x2' }] }], ms = { count: 4 };
  const P = d => dev.createRenderPipelineAsync(d), pipes = await Promise.all(meta.materials.map(async m => ({
    main: await P({ layout: lay(g0, g1), vertex: { module: mod, entryPoint: name('vs', m), buffers: vbl }, fragment: { module: mod, entryPoint: name('fs', m), targets: [{ format: HDR }] }, primitive: { cullMode: 'back' }, depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'greater' }, multisample: ms }),
    shadow: await P({ layout: lay(g0, empty, g2), vertex: { module: mod, entryPoint: name('sh', m), buffers: vbl }, primitive: { cullMode: 'none' }, depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less', depthBias: 1, depthBiasSlopeScale: 1.5 } }),
  })));
  const skyPipe = await P({ layout: lay(g0, g1), vertex: full, fragment: { module: mod, entryPoint: 'sky_fs', targets: [{ format: HDR }] }, depthStencil: { format: 'depth32float', depthWriteEnabled: false, depthCompare: 'greater-equal' }, multisample: ms });
  const envPipe = await P({ layout: lay(g0), vertex: full, fragment: { module: mod, entryPoint: 'env_fs', targets: [{ format: HDR }] } });
  const pl = bgl([{ visibility: V, buffer: {} }, { visibility: S.FRAGMENT, sampler: {} }, { visibility: S.FRAGMENT, texture: {} }, { visibility: S.FRAGMENT, texture: {} }, { visibility: S.FRAGMENT, texture: {} }, { visibility: S.FRAGMENT, texture: { sampleType: 'unfilterable-float' } }, { visibility: S.FRAGMENT, texture: { sampleType: 'depth', viewDimension: '2d-array' } }, { visibility: S.FRAGMENT, sampler: { type: 'comparison' } }]), zl = bgl([{ visibility: S.FRAGMENT, texture: { sampleType: 'depth', multisampled: true } }]);
  const fx = (entryPoint, format, blend, ...more) => P({ layout: lay(pl, ...more), vertex: { module: post, entryPoint: 'fullscreen' }, fragment: { module: post, entryPoint, targets: [{ format, blend }] } }), add = { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'one', dstFactor: 'one' } };
  const [zP, halfP, blurP, downP, upP, copyP, gradeP] = await Promise.all([fx('z_fs', 'r32float', undefined, zl), fx('half_fs', HDR), fx('blur_fs', HDR), fx('down_fs', HDR), fx('up_fs', HDR, add), fx('copy_fs', HDR), fx('grade_fs', fmt)]);

  // ---- targets
  const X = GPUTextureUsage, tex = (w, h, format, o = {}) => dev.createTexture({ size: [w, h, o.layers ?? 1], format, usage: X.RENDER_ATTACHMENT | (o.usage ?? X.TEXTURE_BINDING), sampleCount: o.ms ?? 1, mipLevelCount: o.mips ?? 1 });
  const shadow = tex(SHADOW, SHADOW, 'depth32float', { layers: 3 }), shadowArr = shadow.createView({ dimension: '2d-array' }), layers = [0, 1, 2].map(i => shadow.createView({ dimension: '2d', baseArrayLayer: i, arrayLayerCount: 1 })), ENV_MIPS = 7, env = tex(256, 128, HDR, { mips: ENV_MIPS }), envViews = Array.from({ length: ENV_MIPS }, (_, i) => env.createView({ baseMipLevel: i, mipLevelCount: 1 }));
  const cmp = dev.createSampler({ compare: 'less', magFilter: 'linear', minFilter: 'linear' }), smp = dev.createSampler({ magFilter: 'linear', minFilter: 'linear' }), envSmp = dev.createSampler({ addressModeU: 'repeat', magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
  const bg = (layout, ...r) => dev.createBindGroup({ layout, entries: r.map((resource, binding) => ({ binding, resource })) }), b = x => ({ buffer: x });
  const data = bg(g0, b(B.frame), b(B.lights), b(B.uniforms), b(B.insts), b(B.visible)), lit = bg(g1, shadowArr, cmp, env.createView(), envSmp), none = bg(empty);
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
    T = { w, h, all: [color, depth, z, hdr, half, blur, bloom], main: { ...onto(v.color, { resolveTarget: v.hdr, storeOp: 'discard' }), depthStencilAttachment: { view: v.depth, depthClearValue: 0, depthLoadOp: 'clear', depthStoreOp: 'store' } },
      post: [[onto(v.z), zP, pg(black), bg(zl, v.depth)], [onto(v.half), halfP, pg(black, black, black, v.z)], [onto(v.blur), blurP, pg(v.half)], ...bv.map((x, i) => [onto(x), downP, down[i]]), ...bv.slice(0, -1).map((x, i) => [onto(x, { loadOp: 'load' }), upP, down[i + 2]]).reverse()], grade: [onto(null), gradeP, pg(v.hdr, v.blur, bv[0], v.z)] };
  }

  // ---- GPU timing (a small ring of readback buffers)
  const qs = timing && dev.createQuerySet({ type: 'timestamp', count: 2 }), resolve = timing && dev.createBuffer({ size: 16, usage: G.QUERY_RESOLVE | G.COPY_SRC }), ring = timing ? Array.from({ length: 4 }, () => ({ b: dev.createBuffer({ size: 16, usage: G.COPY_DST | G.MAP_READ }), busy: false })) : [];
  const i32 = new Int32Array(mem.buffer), f32 = new Float32Array(mem.buffer), at = n => L[n].addr >> 2, LOD = meta.lodLevels, NB = Math.max(1, meta.batches.length), STEP = 5;
  // material, count/first slot, index count, first index, base vertex of everything that can be drawn, grouped by material
  const drawList = Int32Array.from(meta.materials.flatMap((_, m) => meta.batches.flatMap((x, i) => x.mat === m ? meta.meshes[x.mesh].lods.flatMap(([first, n], l) => [m, i * LOD + l, n, first, meta.meshes[x.mesh].base]) : [])));
  function drawView(pass, view, kind) {
    const f = at('first') + view * NB * LOD, c = at('count') + view * NB * LOD; let bound = -1;
    for (let d = 0; d < drawList.length; d += STEP) { const slot = drawList[d + 1], n = i32[c + slot]; if (!n) continue; if (bound !== drawList[d]) pass.setPipeline(pipes[bound = drawList[d]][kind]); pass.drawIndexed(drawList[d + 2], n, drawList[d + 3], drawList[d + 4], i32[f + slot]); }
  }
  // The environment map depends only on the uniforms the sky can read, which the compiler lists; it is redrawn when one of them changes.
  const skyNow = new Int32Array(meta.skySlots.length * 4 + 1); // the extra word is 0 until the first draw
  function skyChanged() { let changed = !skyNow[skyNow.length - 1]; meta.skySlots.forEach((s, i) => { for (let k = 0; k < 4; k++) { const w = i32[at('uniforms') + s * 4 + k]; if (skyNow[i * 4 + k] !== w) { skyNow[i * 4 + k] = w; changed = true; } } }); skyNow[skyNow.length - 1] = 1; return changed; }
  const r = {
    errors: [], gpuTimes: [], device: dev, info: { vendor: adapter.info.vendor, architecture: adapter.info.architecture, description: adapter.info.description, fallback: !!adapter.info.isFallbackAdapter }, get alive() { return alive; }, redraw() { shown = null; }, destroy() { alive = false; dev.destroy(); },
    frame(time, target) {
      if (!alive) return; const w = canvas.width, h = canvas.height; if (!T || T.w !== w || T.h !== h) targets(w, h);
      f32[at('frame') + 19] = meta.clock ? time : 0;
      const fresh = [up(B.frame, 'frame'), up(B.lights, 'lights', f32[at('frame') + 39] * 8), up(B.uniforms, 'uniforms'), up(B.insts, 'insts', i32[at('n_dyn')] * 16, meta.nStatic * 16), up(B.visible, 'visible', i32[at('n_visible')]), changed('count')].includes(true);
      if (!fresh && shown === T && !target) return; shown = target ? null : T; // the canvas keeps its picture
      const e = dev.createCommandEncoder(), slot = ring.find(x => !x.busy), sky = skyChanged(), firstPass = sky ? envPasses[0][0] : shadowPasses[0], timed = (d, w) => slot ? { ...d, timestampWrites: { querySet: qs, ...w } } : d, begin = d => e.beginRenderPass(d === firstPass ? timed(d, { beginningOfPassWriteIndex: 0 }) : d);
      const run = ([d, pipe, g, more]) => { const p = begin(d); p.setPipeline(pipe); p.setBindGroup(0, g); if (more) p.setBindGroup(1, more); p.draw(3); p.end(); };
      if (sky) envPasses.forEach(run);
      for (let k = 0; k < 3; k++) { const p = begin(shadowPasses[k]); p.setBindGroup(0, data); p.setBindGroup(1, none); p.setBindGroup(2, casc[k]); p.setVertexBuffer(0, B.vb); p.setIndexBuffer(B.ib, 'uint32'); drawView(p, 1 + k, 'shadow'); p.end(); }
      const p = begin(T.main); p.setBindGroup(0, data); p.setBindGroup(1, lit); p.setVertexBuffer(0, B.vb); p.setIndexBuffer(B.ib, 'uint32'); drawView(p, 0, 'main'); p.setPipeline(skyPipe); p.draw(3); p.end();
      T.post.forEach(run); T.grade[0].colorAttachments[0].view = target ?? ctx.getCurrentTexture().createView(); run([timed(T.grade[0], { endOfPassWriteIndex: 1 }), T.grade[1], T.grade[2]]);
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
