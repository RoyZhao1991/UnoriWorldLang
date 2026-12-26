// Thin host: loads one compiled .wasm, feeds input and time, copies buffers out. All behaviour lives in the module.
import { createRenderer } from './render.js';
const $ = id => document.getElementById(id), q = new URLSearchParams(location.search), canvas = $('gpu'), hud = $('hud'), g2 = hud.getContext('2d');
const t0 = performance.now(), dec = new TextDecoder(), manual = q.has('manual'); let prog, R, queue = [], acc = 0, last = 0, stopped = null, clock = 0, running = false;

async function load() {
  const [bin, render, post] = await Promise.all(['program.wasm', 'render.wgsl', 'post.wgsl'].map(async f => { const r = await fetch(f, { cache: 'no-store' }); if (!r.ok) throw new Error(`${f}: ${await r.text()}`); return f.endsWith('wasm') ? r.arrayBuffer() : r.text(); }));
  const mod = await WebAssembly.compile(bin), sec = n => WebAssembly.Module.customSections(mod, 'world.' + n)[0];
  prog = { mod, meta: JSON.parse(dec.decode(sec('meta'))), sections: { wgsl: dec.decode(sec('wgsl')), vertices: sec('vertices'), indices: sec('indices') }, files: { render, post } };
  document.title = prog.meta.title; const t1 = performance.now(); await boot(); size(); const t2 = performance.now(); await gpu(); wl.load = { fetchCompile: t1 - t0, boot: t2 - t1, gpu: performance.now() - t2 };
  wl.coldLoadMs = performance.now() - t0; frame(0); await R.device.queue.onSubmittedWorkDone(); wl.firstFrameMs = performance.now() - t0; wl.ready = true; $('boot').remove(); if (!manual) start();
}
async function boot() { // fresh memory; also the recovery path after a trap
  const inst = await WebAssembly.instantiate(prog.mod); prog.X = inst.exports; prog.mem = inst.exports.memory; prog.i32 = new Int32Array(prog.mem.buffer); prog.f32 = new Float32Array(prog.mem.buffer);
  if (q.has('lod')) prog.f32[(prog.meta.layout.opts.addr >> 2) + 2] = +q.get('lod'); stopped = null; $('trap').hidden = true; queue = []; acc = 0; clock = 0; guard(() => prog.X.init());
}
async function gpu() { R = await createRenderer(canvas, prog, prog.files, async info => { console.warn('GPU device lost, rebuilding:', info.message); wl.lost++; await gpu(); wl.recovered++; }); wl.renderer = R; }
function guard(f) {
  if (stopped) return false;
  try { f(); return true; } catch (e) {
    const s = prog.meta.sites[prog.i32[0] - 1]; stopped = s ? `${s.msg}\n${s.path}:${s.line}:${s.col}` : String(e.message ?? e); console.error('WorldLang trap: ' + stopped);
    $('trap').hidden = false; $('trapmsg').textContent = stopped; return false;
  }
}
const deliver = () => { for (const [f, ...a] of queue) guard(() => prog.X[f](...a)); queue = []; };
const tick = () => { deliver(); if (guard(() => prog.X.tick())) clock += prog.meta.tick; drain(); };
function frame(alpha) { if (guard(() => prog.X.view(alpha, canvas.width, canvas.height))) R.frame(clock + alpha * prog.meta.tick); drain(true); }

// ---- HUD and print stream
let lastHud = null;
function drain(draw) {
  const L = prog.meta.layout, { i32, f32 } = prog, a = L.cmd.addr >> 2, n = i32[L.cmd_n.addr >> 2]; i32[L.cmd_n.addr >> 2] = 0;
  const now = i32.slice(a, a + n), k = hud.height / 720; if (draw) { if (lastHud?.k === k && lastHud.now.length === n && lastHud.now.every((x, i) => x === now[i])) return; lastHud = { now, k }; g2.clearRect(0, 0, hud.width, hud.height); }
  const css = p => `rgba(${f32[p] * 255},${f32[p + 1] * 255},${f32[p + 2] * 255},${f32[p + 3]})`; let cur = null;
  for (let p = a, e = a + n; p < e;) switch (f32[p++]) {
    case 1: g2.fillStyle = css(p + 4); g2.beginPath(); g2.roundRect(f32[p] * k, f32[p + 1] * k, f32[p + 2] * k, f32[p + 3] * k, f32[p + 8] * k); g2.fill(); p += 9; break;
    case 2: cur = { s: '', p }; p += 8; break; case 7: cur = { s: '' }; break; case 3: cur.s += prog.meta.strings[f32[p++]]; break; case 4: cur.s += i32[p++]; break; case 5: cur.s += f32[p].toFixed(f32[p + 1]); p += 2; break;
    case 6: if (cur.p === undefined) console.log(cur.s); else { const o = cur.p; g2.font = `500 ${f32[o + 2] * k}px ui-sans-serif, system-ui, sans-serif`; g2.textAlign = ['left', 'center', 'right'][f32[o + 7] * 2]; g2.textBaseline = 'top'; g2.fillStyle = css(o + 3); g2.fillText(cur.s, f32[o] * k, f32[o + 1] * k); } break;
    default: return;
  }
}

// ---- input: queued and delivered at the start of the next tick, in arrival order
const pt = e => { const b = canvas.getBoundingClientRect(), k = 2 / b.height; return [(e.clientX - b.left - b.width / 2) * k, -(e.clientY - b.top - b.height / 2) * k, k]; }; let prev = null;
const point = (kind, e, dy = 0) => { const [x, y] = pt(e), d = kind === 0 && prev ? [x - prev[0], y - prev[1]] : [0, dy]; prev = [x, y]; queue.push(['pointer', kind, x, y, d[0], d[1], e.button ?? 0]); };
addEventListener('pointermove', e => point(0, e)); canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); point(1, e); }); addEventListener('pointerup', e => point(2, e));
canvas.addEventListener('wheel', e => { e.preventDefault(); point(3, e, e.deltaY / 100); }, { passive: false }); canvas.addEventListener('contextmenu', e => e.preventDefault());
const key = down => e => { if (stopped && down && e.code === 'Enter') return restart(); const s = prog?.meta.keys[e.code]; if (s === undefined) return; e.preventDefault(); queue.push(['key', s, down]); };
addEventListener('keydown', key(1)); addEventListener('keyup', key(0)); addEventListener('blur', () => { for (const s of Object.values(prog?.meta.keys ?? {})) queue.push(['key', s, 0]); }); $('restart').onclick = () => restart();
const restart = async () => { R.destroy(); await boot(); await gpu(); };

function size() { const s = q.get('size')?.split('x').map(Number), d = Math.min(devicePixelRatio, 2), [w, h] = s ?? [Math.round(innerWidth * d), Math.round(innerHeight * d)]; canvas.width = hud.width = Math.max(1, w); canvas.height = hud.height = Math.max(1, h); lastHud = null; }
addEventListener('resize', size);
function start() { running = true; last = performance.now(); requestAnimationFrame(loop); }
function loop(now) {
  if (!running) return; const t = performance.now(), dt = (now - last) / 1000; last = now; acc += Math.min(Math.max(dt, 0), 0.1); // a long stall slows the clock instead of spiralling
  while (acc >= prog.meta.tick) { tick(); acc -= prog.meta.tick; }
  if (!stopped && R.alive) frame(acc / prog.meta.tick); wl.cpu.push(performance.now() - t); wl.intervals.push(dt * 1000); if (wl.cpu.length > 4000) { wl.cpu.shift(); wl.intervals.shift(); }
  requestAnimationFrame(loop);
}
// Inspection hook for the test and benchmark tools. It can step, sample and read; it cannot change program logic.
const wl = window.wl = {
  ready: false, lost: 0, recovered: 0, cpu: [], intervals: [], get prog() { return prog; }, get trap() { return stopped; }, start, stop() { running = false; }, step(n) { for (let i = 0; i < n; i++) tick(); }, frame, push: (...e) => queue.push(e), restart,
  opts(o) { const p = prog.meta.layout.opts.addr >> 2; if ('px' in o) prog.f32[p] = o.px; if ('cull' in o) prog.f32[p + 1] = o.cull; if ('lod' in o) prog.f32[p + 2] = o.lod; },
  async pixels(alpha = 0) { guard(() => prog.X.view(alpha, canvas.width, canvas.height)); drain(true); return R.readback(clock + alpha * prog.meta.tick); },
  state(n) { const s = prog.meta.state[n], A = /i32|bool/.test(s.type) ? prog.i32 : prog.f32, v = Array.from(A.subarray(s.addr >> 2, (s.addr >> 2) + s.words)); return v.length === 1 ? v[0] : v; },
  hash() { const [a, b] = prog.meta.stateRange; let h = 2166136261; for (let i = a >> 2; i < b >> 2; i++) h = Math.imul(h ^ prog.i32[i], 16777619); return (h >>> 0).toString(16); },
  stats() { const p = prog.meta.layout.stats.addr >> 2, s = Array.from(prog.i32.subarray(p, p + 16)), v = k => ({ instances: s[k * 4], triangles: s[k * 4 + 1], draws: s[k * 4 + 2], nodes: s[k * 4 + 3] }); return { views: [0, 1, 2, 3].map(v), triangles: s[1] + s[5] + s[9] + s[13], draws: s[2] + s[6] + s[10] + s[14], dynamic: prog.i32[prog.meta.layout.n_dyn.addr >> 2], lodPx: prog.f32[(prog.meta.layout.opts.addr >> 2) + 3] }; },
};
load().catch(e => { console.error(e); $('boot').textContent = e.message; $('boot').className = 'err'; });
