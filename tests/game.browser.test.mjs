// The game in real Chrome on WebGPU: real key, pointer and wheel events, reset, and visibility checked in pixels.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, stats, diff } from './browser.mjs';
import { serve, instantiate } from '../wl.mjs';
import { compile } from '../src/compile.mjs';
import { GAME, fuzzInput } from './util.mjs';
let s, b, p; const S = n => p.ev(`wl.state('main.${n}')`), tap = async k => { await p.key(k, true); await p.key(k, false); };
before(async () => { s = await serve(GAME); b = await launch(); p = await (await b.page(s.url + '?manual=1&size=1280x720')).ready(); }); after(async () => { await b?.close(); s?.stop(); });

test('keys roll the ball, dragging turns the camera, the wheel zooms, a click pulses', async () => {
  await p.ev('wl.start()'); await b.wait(400); const a = await S('body'); await p.key('KeyW', true); const moved = await p.until(`(()=>{const c=wl.state('main.body');return Math.hypot(c[0]-${a[0]},c[2]-${a[2]})>1.5})()`); await p.key('KeyW', false); assert.ok(moved, 'moved');
  const y = await S('yaw_'), z = await S('zoom'); await p.mouse('mouseMoved', 500, 300); await p.mouse('mousePressed', 500, 300, { button: 'left', buttons: 1 }); await p.mouse('mouseMoved', 760, 320, { button: 'left', buttons: 1 }); await p.mouse('mouseReleased', 760, 320, { button: 'left' }); await p.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 600, y: 300, deltaX: 0, deltaY: 300 }); await b.wait(150);
  assert.ok(Math.abs(await S('yaw_') - y) > 0.5, 'camera turned'); assert.ok(await S('zoom') > z, 'zoomed out'); assert.ok(await S('pulse_age') > 5); await p.mouse('mousePressed', 700, 420, { button: 'left', buttons: 1 }); await p.mouse('mouseReleased', 700, 420, { button: 'left' }); await b.wait(120); assert.ok(await S('pulse_age') < 1, 'pulse fired');
});
test('a player that steers toward whatever mote is nearest scores points', async () => {
  await tap('KeyR'); await b.wait(100); const held = new Set(), set = async want => { for (const k of ['KeyW', 'KeyA', 'KeyS', 'KeyD']) if (want.has(k) !== held.has(k)) { await p.key(k, want.has(k)); want.has(k) ? held.add(k) : held.delete(k); } };
  for (let i = 0; i < 250 && await S('score') < 30; i++) { // positions are random per round, so this reads the live state; no path is stored
    const [q, m, yaw] = await p.ev(`[wl.state('main.body').slice(0,9),wl.state('main.mote'),wl.state('main.yaw_')]`); let best = [1e9]; for (let k = 0; k < m.length; k += 3) { const d = Math.hypot(m[k] - q[0], m[k + 2] - q[2]); if (d < best[0]) best = [d, m[k] - q[0] - q[6] * 0.45, m[k + 2] - q[2] - q[8] * 0.45]; }
    const x = best[1] * Math.cos(yaw) - best[2] * Math.sin(yaw), z = best[1] * Math.sin(yaw) + best[2] * Math.cos(yaw), w = new Set(); if (z < -0.3) w.add('KeyW'); if (z > 0.3) w.add('KeyS'); if (x < -0.3) w.add('KeyA'); if (x > 0.3) w.add('KeyD'); await set(w); await b.wait(60);
  }
  await set(new Set()); assert.ok(await S('score') >= 10, 'score ' + await S('score')); await p.ev('wl.stop()'); assert.equal(await p.ev('wl.trap'), null);
});
test('R restores the opening state exactly', async () => { await p.ev('wl.restart()'); const h = await p.ev('wl.hash()'); await p.ev('wl.step(500)'); assert.notEqual(await p.ev('wl.hash()'), h); await p.ev(`wl.push('key', wl.prog.meta.keys.KeyR, 1); wl.step(1); wl.push('key', wl.prog.meta.keys.KeyR, 0)`); await p.ev('wl.step(0)'); assert.equal(await p.ev(`(()=>{wl.prog.X.key(wl.prog.meta.keys.KeyR,0);return wl.hash()})()`), h); });
test('sudden camera jumps: culled and unculled frames are pixel-identical in the very next frame', async () => {
  await p.ev('wl.restart()'); await p.ev('wl.step(120)'); await p.ev('wl.opts({lod:0})'); /* LOD off in both frames: without culling the triangle budget would pick coarser levels */ await p.settle(); const views = [[0, 3, 0, 0.6, 0.3], [40, 6, -30, 3.6, 0.1], [-50, 5, 20, -1.2, 1.2], [0, 25, 0, 2.2, -0.1], [70, 3, 60, 4.4, 0.4]], seen = [];
  for (const [x, y, z, yaw, pitch] of views) {
    await p.ev(`(()=>{const m=wl.prog.meta.state,f=wl.prog.f32,q=n=>m['main.'+n].addr>>2;const e=[${x}+Math.sin(${yaw})*9,${y}+9*Math.sin(${pitch})+1,${z}+Math.cos(${yaw})*9];for(let k=0;k<3;k++){f[q('eye')+k]=f[q('eye_prev')+k]=e[k];f[q('body')+k]=f[q('body')+3+k]=[${x},${y},${z}][k]}})()`);
    await p.ev('wl.opts({cull:1})'); const a = await p.pixels(), st = await p.ev('wl.stats()'); await p.ev('wl.opts({cull:0})'); const c = await p.pixels(), full = await p.ev('wl.stats()'); await p.ev('wl.opts({cull:1})'); seen.push(a);
    const d = diff(a, c); assert.ok(d.pctOver16 < 0.05, `culling changed ${d.pctOver16}% of pixels: ${JSON.stringify(d)}`); assert.ok(st.views[0].instances < full.views[0].instances * 0.7, 'culling removes work'); assert.ok(stats(a).colours > 60);
  }
  await p.ev('wl.opts({lod:1})'); for (let i = 1; i < seen.length; i++) assert.ok(diff(seen[i], seen[i - 1]).meanAbs > 5);
});
test('browser and headless runs agree bit for bit on the same input log', async () => {
  const log = [], q = { meta: { keys: await p.ev('wl.prog.meta.keys') }, key: (k, d) => log.push(['key', q.meta.keys[k], d]), pointer: (...a) => log.push(['pointer', ...a]), tick: () => log.push(['tick']) }; fuzzInput(q, 4242, 3000); await p.ev('wl.restart()');
  await p.ev(`(()=>{for(const [f,...a] of ${JSON.stringify(log)}) f==='tick'?wl.step(1):wl.push(f,...a)})()`); const n = instantiate(compile(GAME)); n.init(); for (const [f, ...a] of log) f === 'tick' ? n.tick() : n.X[f](...a); assert.equal(await p.ev('wl.hash()'), n.hash()); assert.deepEqual(p.errors(), []);
});
