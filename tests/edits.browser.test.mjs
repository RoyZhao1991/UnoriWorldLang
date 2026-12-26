// Editing only .wl source changes behaviour and image of both programs; the runtime files stay byte-identical.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { launch, diff } from './browser.mjs';
import { serve } from '../wl.mjs';
import { FILM, GAME, ROOT, overlay } from './util.mjs';
const runtimeHash = () => { const h = createHash('sha256'); for (const d of ['runtime', 'src', 'lib']) for (const f of readdirSync(resolve(ROOT, d)).sort()) h.update(readFileSync(resolve(ROOT, d, f))); return h.digest('hex'); };
const edit = (...pairs) => t => { for (const [a, b] of pairs) { assert.ok(t.includes(a), `source still contains ${a}`); t = t.replace(a, b); } return t; };
const cases = [
  ['film', FILM, { [FILM]: edit(['#ff9a45, 3.2 * flicker', '#58ff9a, 3.2 * flicker'], ['for i in 0..5 {\n    let r = 8.2', 'for i in 0..9 {\n    let r = 6.2']), [resolve(ROOT, 'examples/orrery/score.wl')]: edit(['23s => vec3(8.4, 5.2, 11.6)', '23s => vec3(-9.0, 3.0, 13.0)'], ['spline { 0s => 0.0\n    18.8s => 0.0', 'spline { 0s => 0.0\n    18.8s => 4.0']) }, 'wl.step(1380)', `wl.stats().dynamic`],
  ['game', GAME, { [GAME]: edit(['const JUMP: f32 = 9.5', 'const JUMP: f32 = 16.0'], ['const GRAVITY: f32 = 22.0', 'const GRAVITY: f32 = 9.0'], ['mix(#12303d, #2c6d78, g), #ffc35a', 'mix(#5a1020, #c0304a, g), #e8f4ff'], ['const TUMBLERS: i32 = 16', 'const TUMBLERS: i32 = 40']) }, `wl.step(240);wl.push('key',wl.prog.meta.keys.Space,1);wl.step(50)`, `wl.state('main.body')[1]`],
];
for (const [name, file, files, play, probe] of cases) test(`${name}: source edits alone change simulation and picture`, async () => {
  const before = runtimeHash(), servers = await Promise.all([serve(file), serve(file, { readFile: overlay(files) })]), b = await launch();
  try { const out = []; for (const s of servers) { const p = await (await b.page(s.url + '?manual=1&size=1280x720')).ready(); await p.ev(play); out.push({ px: await p.pixels(), v: await p.ev(probe) }); assert.deepEqual(p.errors(), []); await p.close(); } assert.ok(diff(out[0].px, out[1].px).meanAbs > 3); assert.ok(out[1].v > out[0].v, `${out[0].v} -> ${out[1].v}`); } finally { await b.close(); servers.forEach(s => s.stop()); }
  assert.equal(runtimeHash(), before);
});
