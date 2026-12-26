// Measures both programs and writes evidence/results.json. Parts run one after another so they do not disturb each other.
// usage: node tests/bench.mjs [verify] [cpu] [gpu] [compare] [software] [film] [game]   (default: all)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, loadavg, release, totalmem } from 'node:os';
import { resolve } from 'node:path';
import { compile } from '../src/compile.mjs';
import { instantiate, serve } from '../wl.mjs';
import { launch, diff } from './browser.mjs';
import { MEMORY, PROBE } from './probe.mjs';
import { FILM, GAME, ROOT, fuzzInput } from './util.mjs';
const out = resolve(ROOT, 'evidence'), file = resolve(out, 'results.json'), args = process.argv.slice(2), pick = o => { const k = Object.keys(o).filter(x => args.includes(x)); return Object.fromEntries((k.length ? k : Object.keys(o)).map(x => [x, o[x]])); }, parts = Object.keys(pick({ verify: 1, cpu: 1, gpu: 1, compare: 1, software: 1 })), programs = pick({ film: FILM, game: GAME });
const load0 = +loadavg()[0].toFixed(1); mkdirSync(out, { recursive: true }); const R = existsSync(file) ? JSON.parse(readFileSync(file)) : {};
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(3) : null; }, sum = a => ({ n: a.length, median: q(a, 0.5), p95: q(a, 0.95), max: q(a, 1) });
const save = (k, v) => { R[k] = { ...v, measured: new Date().toISOString() }; writeFileSync(file, JSON.stringify(R, null, 1)); console.log(k, JSON.stringify(v, null, 1)); };
// events per tick; the film needs none, the game gets the seeded random player
const script = (name, c, ticks) => { const log = Array.from({ length: ticks }, () => []); let t = 0; if (name === 'game') fuzzInput({ meta: c.meta, key: (k, d) => log[t].push(['key', c.meta.keys[k], d]), pointer: (...a) => log[t].push(['pointer', ...a]), tick: () => t++ }, 7, ticks); return log; };

if (parts.includes('verify')) {
  const { validate, verifyRules } = await import('../verify/index.mjs'), r = await verifyRules(), how = h => r.sound.filter(x => (x.how === 'solver') === h).length; if (!r.ok) throw new Error('a rule failed');
  save('verify', { programs: Object.fromEntries(Object.entries(programs).map(([name, entry]) => { const c = compile(entry, { verify: validate }); return [name, { ok: c.proof.ok, refused: c.proof.refusedSites.length + c.proof.errors.length, ...c.proof.stats }]; })),
    rules: { rewrites: r.rewrites, lemmas: r.lemmas, solver: how(true), scanned: how(false), constantFolds: r.constantFolds, unsound: r.unsound.map(({ name, witness }) => ({ name, witness })) } });
}

// two builds of one program take turns on the same input: ten ticks and one view at a time, in alternating order
function race(name, ps, TICKS = 3000) {
  const log = script(name, ps[0], TICKS), tick = [[], []], view = [[], []]; let same = true;
  for (let round = 0; round < 3; round++) { // round 0 warms up the JIT
    ps.forEach(p => p.init());
    for (let t = 0; t < TICKS; t += 10) for (const k of t % 20 ? [0, 1] : [1, 0]) {
      const p = ps[k]; let a = performance.now(); for (let i = t; i < t + 10; i++) { for (const [f, ...x] of log[i]) p.X[f](...x); p.X.tick(); } let b = performance.now(); if (round) tick[k].push((b - a) * 100);
      a = performance.now(); p.X.view(0, 1280, 720); b = performance.now(); if (round) view[k].push((b - a) * 1000); p.i32[p.meta.layout.cmd_n.addr >> 2] = 0;
    }
    same &&= ps[0].hash() === ps[1].hash();
  }
  return { tick, view, same };
}
if (parts.includes('cpu')) for (const [name, entry] of Object.entries(programs)) {
  const fresh = opt => Array.from({ length: 3 }, () => JSON.parse(execFileSync(process.execPath, [resolve(ROOT, 'wl.mjs'), 'inspect', entry, ...(opt ? [] : ['-O0'])], { maxBuffer: 1e8 }))), on = fresh(true), off = fresh(false), med = a => q(a.map(r => r.ms.total), 0.5), { tick, view, same } = race(name, [compile(entry), compile(entry, { opt: false })].map(instantiate));
  const row = (r, k) => ({ compileMs: med(k ? off : on), codeBytes: r.codeBytes, irNodes: r.ir.irAfter, sites: r.sites, tickUs: sum(tick[k]), viewUs: sum(view[k]) });
  save(`cpu.${name}`, { note: 'Node/V8, single thread; compile = fresh process, median of 3', stagesMs: on[1].ms, wasmBytes: on[0].wasmBytes, optimized: row(on[0], 0), unoptimized: row(off[0], 1), identicalStateAfter3000Ticks: same, meshes: on[0].meshes, vertices: on[0].vertices, lodTriangles: on[0].lodTriangles, staticInstances: on[0].staticInstances, bvhNodes: on[0].bvhNodes });
}

const jpg = async (p, name) => writeFileSync(resolve(out, name), Buffer.from((await p.cdp('Page.captureScreenshot', { format: 'jpeg', quality: 86 })).data, 'base64'));
async function live(b, p, name) {
  await p.ev('wl.restart()'); await p.settle(); await p.ev('wl.cpu.length=wl.intervals.length=wl.renderer.gpuTimes.length=0;wl.start()'); const seen = []; let keys = ['KeyW', 'KeyD', 'Space', 'KeyA', 'KeyS'];
  for (let i = 0; i < 9; i++) { if (name === 'film') { await b.wait(850); await p.key('ArrowRight', true); await p.key('ArrowRight', false); } else { const k = keys[i % 5]; await p.key('KeyW', true); await p.key(k, true); await p.mouse('mousePressed', 600, 400, { button: 'left', buttons: 1 }); for (let j = 0; j < 8; j++) { await p.mouse('mouseMoved', 600 + (i % 2 ? -40 : 55) * j, 400 + 6 * j, { button: 'left', buttons: 1 }); await b.wait(95); } await p.mouse('mouseReleased', 900, 440, { button: 'left' }); await p.key(k, false); } seen.push(await p.ev('wl.stats()')); }
  const r = await p.ev('(wl.stop(),{cpu:wl.cpu.slice(5),iv:wl.intervals.slice(5),gpu:wl.renderer.gpuTimes.slice(5),err:wl.renderer.errors,trap:wl.trap,lost:wl.lost})');
  return { frameIntervalMs: sum(r.iv), cpuMs: sum(r.cpu), gpuMs: sum(r.gpu), triangles: sum(seen.map(x => x.triangles)), draws: sum(seen.map(x => x.draws)), errors: r.err, trap: r.trap, deviceLost: r.lost };
}
if (parts.includes('gpu')) {
  const b = await launch({ width: 1920, height: 1080 });
  for (const [name, entry] of Object.entries(programs)) for (const size of ['1280x720', '1920x1080']) {
    const s = await serve(entry), p = await (await b.page(`${s.url}?manual=1&size=${size}`)).ready(), info = await p.ev('({...wl.renderer.info,ua:navigator.userAgent})'), load = await p.ev('({coldLoadMs:wl.coldLoadMs,firstFrameMs:wl.firstFrameMs,stages:wl.load})'), budget = s.last.meta.budget; if (info.fallback) throw new Error('hardware adapter expected');
    // 1. matched: every configuration draws the same state and camera, back to back, in rotating order
    const FR = 75, STEP = 40, log = script(name, s.last, FR * STEP), cfg = { full: { cull: 1, lod: 1 }, noLod: { cull: 1, lod: 0 }, noCull: { cull: 0, lod: 1 }, neither: { cull: 0, lod: 0 } };
    const m = await p.ev(`(async()=>{const log=${JSON.stringify(log)},cfg=${JSON.stringify(cfg)},K=Object.keys(cfg),out=Object.fromEntries(K.map(k=>[k,{gpu:[],tris:[],draws:[],inst:[],px:[]}]));await wl.restart();for(let i=0;i<4;i++)wl.frame(0);await wl.renderer.device.queue.onSubmittedWorkDone();await new Promise(r=>setTimeout(r,50));
      for(let f=0;f<${FR};f++){for(let i=0;i<${STEP};i++){for(const e of log[f*${STEP}+i])wl.push(...e);wl.step(1)}for(let j=0;j<K.length;j++){const k=K[(j+f)%K.length],g=wl.renderer.gpuTimes,n=g.length;wl.opts(cfg[k]);wl.frame(0);while(g.length===n)await new Promise(r=>setTimeout(r,0));const s=wl.stats(),o=out[k];o.gpu.push(g.at(-1));o.tris.push(s.triangles);o.draws.push(s.draws);o.inst.push(s.views.reduce((a,v)=>a+v.instances,0));o.px.push(s.lodPx)}}wl.opts(cfg.full);return out})()`, 90000);
    const matched = Object.fromEntries(Object.entries(m).map(([k, v]) => [k, { gpuMs: sum(v.gpu), triangles: sum(v.tris), draws: sum(v.draws), instances: sum(v.inst), lodPxMax: Math.max(...v.px) }]));
    // 2. visual difference on matched frames
    const vis = { lodVsFull: [], cullVsNone: [] }; await p.ev('wl.restart()'); await p.settle();
    const hd = size !== '1280x720'; for (let f = 0, t = 0; f < 5; f++) {
      const n = 560; await p.ev(`(()=>{const log=${JSON.stringify(log.slice(t, t + n))};for(const l of log){for(const e of l)wl.push(...e);wl.step(1)}})()`); t += n; if (hd) { await p.pixels(); await p.ev('wl.frame(0)'); await jpg(p, `${name}-${f + 1}.jpg`); continue; } const px = {}; for (const k of ['full', 'noLod', 'neither']) { await p.ev(`wl.opts(${JSON.stringify(cfg[k])})`); px[k] = await p.pixels(); }
      vis.lodVsFull.push(diff(px.full, px.noLod)); vis.cullVsNone.push(diff(px.noLod, px.neither)); await p.ev(`wl.opts(${JSON.stringify(cfg.full)})`);
    }
    // 3. live: requestAnimationFrame loop with real key and mouse events
    const L = await live(b, p, name);
    const within = { gpuP95: Math.max(L.gpuMs.p95, matched.full.gpuMs.p95) <= budget.frame_ms, triangles: matched.full.triangles.max <= budget.triangles, draws: matched.full.draws.max <= budget.draws };
    save(`gpu.${name}.${size}`, { device: info, hardware: { cpu: cpus()[0].model, memGiB: totalmem() / 2 ** 30, os: `${process.platform} ${release()}`, loadAverageBefore: load0 }, load: { ...load, compileMs: s.last.ms.total, withoutCompileMs: +(load.coldLoadMs - s.last.ms.total).toFixed(0) }, budget, withinBudget: within, matched, visual: vis, live: L }); if (p.errors().length) throw new Error(JSON.stringify(p.errors())); await p.close(); s.stop();
  }
  await b.close();
}

// This version against the frozen first version in baseline/: same source programs, same inputs and states, same quality, taking turns.
if (parts.includes('compare')) {
  const now = { compile, instantiate, serve }, was = { ...(await import('../baseline/wl.mjs')), compile: (await import('../baseline/src/compile.mjs')).compile }, both = [now, was], named = a => ({ current: a[0], baseline: a[1] }), GROUPS = ['sky map', 'shadows', 'main', 'depth copy', 'occlusion and shafts', 'blur', 'bloom', 'grade'];
  const group = ps => { const n = ps.length, s = ps.findIndex(p => p.depthOnly), post = s + (n - s === 19 ? 4 : 3); return i => GROUPS[i < s ? 0 : i < s + 3 ? 1 : i === s + 3 ? 2 : i === n - 1 ? 7 : Math.min(3 + i - post, 6)]; }; // the baseline has no depth copy
  const b = await launch({ width: 1920, height: 1080, flags: ['--disable-dawn-features=timestamp_quantization'] }); // exact GPU timestamps, on both sides
  for (const [name, entry] of Object.entries(programs)) {
    const cs = both.map(t => t.compile(entry)), { tick, view, same } = race(name, cs.map((c, k) => both[k].instantiate(c))); if (!same) throw new Error('builds disagree on program state');
    const out = { note: 'same states, inputs, triangles and settings on both sides; the two builds take turns; CPU frame = view, uploads and encoding on the main thread, averaged over 8 frames per state', wasm: named(cs.map((c, k) => ({ codeBytes: c.report.codeBytes, memoryBytes: c.report.memoryBytes, tickUs: sum(tick[k]), viewUs: sum(view[k]) }))), sizes: {} };
    for (const size of ['1280x720', '1920x1080']) {
      const FR = 48, STEP = 50, ss = [], ps = [], log = script(name, cs[0], FR * STEP), M = [0, 1].map(() => ({ gpu: [], cpu: [], heap: 0, work: [], passes: {}, tris: [] })); for (const t of both) { const s = await t.serve(entry); ss.push(s); ps.push(await (await b.page(`${s.url}?manual=1&size=${size}`)).ready()); }
      const advance = f => Promise.all(ps.map(p => p.ev(`(()=>{const log=${JSON.stringify(log.slice(f * STEP, f * STEP + STEP))};for(const l of log){for(const e of l)wl.push(...e);wl.step(1)}})()`))), turn = f => f % 2 ? [0, 1] : [1, 0];
      for (const p of ps) { await p.ev(MEMORY); await p.ev('wl.restart()'); await p.settle(); }
      for (let f = 0; f < FR; f++) { // timing with the renderer's own timer: first pass start to last pass end
        await advance(f); for (const rep of [0, 1]) for (const k of turn(f + rep)) { const r = await ps[k].ev(`(async()=>{const R=wl.renderer,q=R.device.queue,g=R.gpuTimes,gpu=[];await q.onSubmittedWorkDone();for(let j=0;j<3;j++){const n=g.length;wl.frame((j+${rep * 3})/6);while(g.length===n)await new Promise(r=>setTimeout(r,0));gpu.push(g.at(-1))}const t=performance.now();for(let j=0;j<8;j++)wl.frame((j+.5)/8);const cpu=(performance.now()-t)/8;await q.onSubmittedWorkDone();await new Promise(r=>setTimeout(r,5));return{gpu:gpu.slice(1),cpu,tris:wl.stats().triangles}})()`); M[k].gpu.push(...r.gpu); M[k].cpu.push(r.cpu); M[k].tris.push(r.tris); }
      }
      const h = await Promise.all(ps.map(p => p.ev('wl.hash()'))); if (h[0] !== h[1] || String(M[0].tris) !== String(M[1].tris)) throw new Error('builds disagree on state or triangles');
      const mem = await Promise.all(ps.map(p => p.ev('memory()'))), img = [];
      for (const [k, p] of ps.entries()) { await p.cdp('HeapProfiler.collectGarbage'); const u = async () => (await p.cdp('Runtime.getHeapUsage')).usedSize, grown = []; for (let j = 0; j < 7; j++) { const u0 = await u(); await p.ev('(()=>{for(let i=0;i<20;i++)wl.frame(i/20)})()'); grown.push((await u() - u0) / 20); } M[k].heap = Math.round(q(grown, 0.5)); await p.ev('wl.restart()'); await p.settle(); await p.ev(PROBE); }
      for (let f = 0; f < 12; f++) { // work counts and the time of each pass
        for (let i = 0; i < 4; i++) await advance(f * 4 + i); for (const k of turn(f)) { const r = await ps[k].ev('probe.frame().then(()=>probe.frame({alpha:.5}))'); M[k].work.push(r.work); const g = group(r.passes), t = {}; r.passes.forEach((x, i) => { t[g(i)] = (t[g(i)] ?? 0) + x.ms; }); for (const x of GROUPS) (M[k].passes[x] ??= []).push(t[x] ?? 0); }
        if (f % 3 === 0) img.push(diff(...await Promise.all(ps.map(p => p.pixels()))));
      }
      const keys = [...new Set(M.flatMap(m => m.work.flatMap(Object.keys)))];
      out.sizes[size] = { gpuMs: named(M.map(m => sum(m.gpu))), cpuFrameMs: named(M.map(m => sum(m.cpu))), passMsMedian: named(M.map(m => Object.fromEntries(GROUPS.map(g => [g, q(m.passes[g], 0.5)])))), workPerFrameMedian: named(M.map(m => Object.fromEntries(keys.map(x => [x, q(m.work.map(w => w[x] ?? 0), 0.5)])))), gpuMemory: named(mem), jsHeapBytesPerFrame: named(M.map(m => m.heap)), imageDifference: { states: img.length, maxLevel: Math.max(...img.map(x => x.max)), minPsnr: Math.min(...img.map(x => x.psnr ?? 999)), meanAbs: Math.max(...img.map(x => x.meanAbs)) } };
      for (const p of ps) { if (p.errors().length) throw new Error(JSON.stringify(p.errors())); await p.close(); } ss.forEach(s => s.stop());
    }
    const L = [[], []]; for (const k of [0, 1]) { const s = await both[k].serve(entry), p = await (await b.page(`${s.url}?manual=1&size=1920x1080`)).ready(); L[k] = await live(b, p, name); if (name === 'film') { await p.ev(`(()=>{const m=wl.prog.meta.state;wl.prog.f32[m['main.t'].addr>>2]=20;wl.prog.i32[m['main.playing'].addr>>2]=0;wl.frame(0)})()`); await p.ev('wl.start()'); await b.wait(500); const n = 'wl.renderer.gpuTimes.length', a = await p.ev(n); await b.wait(1000); L[k].pausedFramesDrawnPerSecond = await p.ev(n) - a; await p.ev('wl.stop()'); } await p.close(); s.stop(); }
    out.live1080p = named(L); save(`compare.${name}`, out);
  }
  await b.close();
}

// Software fallback: correctness only. One small frame per program, compared with the hardware frame of the same state.
if (parts.includes('software')) await Promise.all(Object.entries(programs).map(async ([name, entry]) => {
  const frame = async software => { const s = await serve(entry), b = await launch({ width: 640, height: 360, software }); try { const p = await (await b.page(`${s.url}?manual=1&size=640x360`)).ready(60000); await p.ev('wl.step(1380)'); await p.settle(); const t = performance.now(), px = await p.pixels(); return { px, ms: performance.now() - t, info: await p.ev('wl.renderer.info'), errors: await p.ev('wl.renderer.errors') }; } finally { await b.close(); s.stop(); } };
  const hw = await frame(false), sw = await frame(true); if (!sw.info.fallback) throw new Error('software adapter expected');
  save(`software.${name}`, { label: 'SOFTWARE FALLBACK (SwiftShader on CPU), not GPU performance', size: '640x360', adapter: sw.info, frameAndReadbackMs: +sw.ms.toFixed(0), errors: sw.errors, againstHardware: diff(hw.px, sw.px) });
}));
