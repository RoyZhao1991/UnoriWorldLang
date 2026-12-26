// The optimizer must not change behaviour: both programs, random play, every pass alone and together, bit for bit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../src/compile.mjs';
import { instantiate } from '../wl.mjs';
import { FILM, GAME, fuzzInput } from './util.mjs';
const PASSES = [['off', { opt: false }], ['all', {}], ['inline only', { passes: { inline: true } }], ['fold only', { passes: { fold: true } }], ['prove + dce', { passes: { prove: true, dce: true } }]];
const drawHash = p => { let h = 2166136261; const L = p.meta.layout, mix = (n, w) => { const a = L[n].addr >> 2; for (let i = a; i < a + w; i++) h = Math.imul(h ^ p.i32[i], 16777619); }; mix('frame', 96); mix('stats', 16); mix('n_visible', 1); mix('visible', p.i32[L.n_visible.addr >> 2]); return h >>> 0; };
for (const [name, file, ticks] of [['film', FILM, 1200], ['game', GAME, 3600]]) test(`${name}: optimized and unoptimized runs are bit-identical under random input`, () => {
  const seen = PASSES.map(([label, o]) => { const p = instantiate(compile(file, o)); p.init(); const marks = []; fuzzInput(p, 77, ticks, t => { if (t % 200 === 199) { p.view(0.37); p.drain(); marks.push(p.hash() + ':' + drawHash(p)); } }); return [label, marks]; });
  for (const [label, marks] of seen) assert.deepEqual(marks, seen[0][1], label); assert.ok(new Set(seen[0][1]).size > 3, 'the runs actually evolve');
});
test('the same seed replays exactly and different input diverges', () => { const c = compile(GAME), go = s => { const p = instantiate(c); p.init(); fuzzInput(p, s, 2400); return p.hash(); }; assert.equal(go(5), go(5)); assert.notEqual(go(5), go(6)); });
test('rendering never changes the simulation', () => { const c = compile(GAME), go = v => { const p = instantiate(c); p.init(); fuzzInput(p, 9, 900, () => { if (v) { p.view(0.5); p.drain(); } }); return p.hash(); }; assert.equal(go(true), go(false)); });
test('physics stays finite, above ground and inside limits for many random players', () => {
  const c = compile(GAME); for (let s = 1; s <= 6; s++) { const p = instantiate(c); p.init(); fuzzInput(p, s * 101, 3000, t => { if (t % 50) return; const b = p.state('main.body'); for (let i = 0; i < b.length; i += 15) { for (let k = 0; k < 14; k++) assert.ok(Number.isFinite(b[i + k])); assert.ok(Math.hypot(b[i + 6], b[i + 7], b[i + 8]) < 60, 'speed'); assert.ok(b[i + 1] > -2.5 && b[i + 1] < 60, 'height ' + b[i + 1]); } }); }
});
