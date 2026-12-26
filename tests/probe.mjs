// Measurement code injected into the page by the benchmark. It wraps WebGPU itself, so old and new renderers are counted and timed the same way
// and nothing in runtime/ has to cooperate. `probe.frame()` renders one frame and returns its work and the GPU time of every pass.
// Passes overlap on tile-based GPUs, so a pass is charged the time from the previous pass's end to its own; the charges add up to the frame.
export const PROBE = `(() => {
  const dev = wl.renderer.device, Q = 64, qs = dev.createQuerySet({ type: 'timestamp', count: Q }), res = dev.createBuffer({ size: Q * 8, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC }), out = dev.createBuffer({ size: Q * 8, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  let c = null, passes = [], on = false; const wrap = (C, k, f) => { const o = C.prototype[k]; C.prototype[k] = function (...a) { return f.call(this, o, a); }; }, n = (k, v = 1) => { if (c) c[k] = (c[k] ?? 0) + v; };
  wrap(GPUCommandEncoder, 'beginRenderPass', function (o, [d]) { n('passes'); if (on) { const i = passes.length; const v = d.colorAttachments?.[0]?.view, t = v ?? d.depthStencilAttachment.view; passes.push({ label: d.label ?? '', depthOnly: !v, ms: 0 }); d = { ...d, timestampWrites: { querySet: qs, beginningOfPassWriteIndex: 2 * i, endOfPassWriteIndex: 2 * i + 1 } }; } return o.call(this, d); });
  wrap(GPUCommandEncoder, 'finish', function (o, a) { if (on && passes.length) { this.resolveQuerySet(qs, 0, passes.length * 2, res, 0); this.copyBufferToBuffer(res, 0, out, 0, Q * 8); } return o.apply(this, a); });
  wrap(GPUQueue, 'writeBuffer', function (o, a) { n('uploads'); n('uploadBytes', a[4] ?? a[2].byteLength); return o.apply(this, a); });
  wrap(GPURenderPassEncoder, 'drawIndexed', function (o, a) { n('draws'); n('triangles', a[0] / 3 * (a[1] ?? 1)); return o.apply(this, a); }); wrap(GPURenderPassEncoder, 'draw', function (o, a) { n('fullscreenDraws'); return o.apply(this, a); });
  for (const k of ['createView']) wrap(GPUTexture, k, function (o, a) { n('views'); return o.apply(this, a); }); wrap(GPUDevice, 'createBindGroup', function (o, a) { n('bindGroups'); return o.apply(this, a); });
  for (const k of ['setPipeline', 'setBindGroup']) wrap(GPURenderPassEncoder, k, function (o, a) { n('stateSets'); return o.apply(this, a); });
  window.probe = {
    async frame({ alpha = 0, timed = true } = {}) {
      c = {}; passes = []; on = timed; const t = performance.now(); wl.frame(alpha); const cpuMs = performance.now() - t; on = false; const work = c, P = passes; c = null; await dev.queue.onSubmittedWorkDone(); if (!timed) return { work, cpuMs };
      await out.mapAsync(GPUMapMode.READ); const v = new BigInt64Array(out.getMappedRange()); let lo = v[0], hi = v[0]; P.forEach((p, i) => { p.end = v[2 * i + 1]; if (v[2 * i] < lo) lo = v[2 * i]; if (v[2 * i + 1] > hi) hi = v[2 * i + 1]; }); let last = lo; for (const p of P) { p.ms = Math.max(0, Number(p.end - last) / 1e6); if (p.end > last) last = p.end; delete p.end; } out.unmap(); return { work, cpuMs, gpuMs: Number(hi - lo) / 1e6, passes: P };
    },
  };
})()`;
// Bytes of every live texture and buffer the renderer created; inject it, then restart the program. Tile-only attachments never reach memory on tile-based GPUs.
export const MEMORY = `(() => {
  const live = new Map(), size = { rgba16float: 8, depth32float: 4, r8unorm: 1, r32float: 4, rgba8unorm: 4, bgra8unorm: 4 }, hook = (C, k, f) => { const o = C.prototype[k]; C.prototype[k] = function (...a) { return f.call(this, o, a); }; };
  hook(GPUDevice, 'createTexture', function (o, [d]) { const t = o.call(this, d); let bytes = 0; if (!size[t.format]) throw new Error('unknown size of ' + t.format); for (let m = 0; m < t.mipLevelCount; m++) bytes += Math.max(1, t.width >> m) * Math.max(1, t.height >> m) * t.depthOrArrayLayers * t.sampleCount * size[t.format]; live.set(t, [d.usage & (GPUTextureUsage.TRANSIENT_ATTACHMENT ?? 0) ? 'tileOnlyBytes' : 'textureBytes', bytes]); return t; });
  hook(GPUDevice, 'createBuffer', function (o, [d]) { const b = o.call(this, d); live.set(b, ['bufferBytes', d.size]); return b; });
  for (const C of [GPUTexture, GPUBuffer]) hook(C, 'destroy', function (o) { live.delete(this); return o.call(this); });
  window.memory = () => { const r = { textureBytes: 0, bufferBytes: 0, tileOnlyBytes: 0 }; for (const [k, v] of live.values()) r[k] += v; return r; };
})()`;
