// Rules of the two example programs, checked headless through their real entry points.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../src/compile.mjs';
import { instantiate } from '../wl.mjs';
import { FILM, GAME } from './util.mjs';
const game = compile(GAME), film = compile(FILM), G = () => { const p = instantiate(game); p.init(); return p; }, F = () => { const p = instantiate(film); p.init(); return p; };
const S = (p, n) => p.state('main.' + n), poke = (p, n, i, v) => { p.f32[(p.meta.state['main.' + n].addr >> 2) + i] = v; }, steps = (p, n) => { for (let i = 0; i < n; i++) p.tick(); };
const hud = p => { p.view(0); return p.drain().hud.filter(h => h.text !== undefined).map(h => h.text); };

test('game: gathering motes scores in chains and the chain expires', () => {
  const p = G(); const grab = () => { const b = S(p, 'body'); for (let k = 0; k < 3; k++) poke(p, 'mote', k, b[k]); p.tick(); };
  grab(); assert.equal(S(p, 'score'), 10); grab(); assert.equal(S(p, 'score'), 30); grab(); assert.equal(S(p, 'score'), 60); assert.equal(S(p, 'chain'), 3); steps(p, 120 * 4); assert.equal(S(p, 'chain'), 0); assert.ok(hud(p).includes('60'));
});
test('game: only tumblers you moved score when they sink; falling in costs time', () => {
  const p = G(), sink = i => { poke(p, 'body', i * 15, 0); poke(p, 'body', i * 15 + 1, -3); poke(p, 'body', i * 15 + 2, 130); p.tick(); }; sink(3); assert.equal(S(p, 'score'), 0);
  p.i32[(p.meta.state['main.touched'].addr >> 2) + 4] = 1; sink(4); assert.equal(S(p, 'score'), 50); assert.equal(S(p, 'touched')[4], 0, 'respawned tumbler starts untouched'); const t = S(p, 'time_left'); sink(0); assert.ok(t - S(p, 'time_left') > 4.9); assert.ok(Math.hypot(S(p, 'body')[0], S(p, 'body')[2]) < 1);
});
test('game: jump needs ground, keys push relative to the camera, momentum decays', () => {
  const p = G(); steps(p, 240); p.key('Space', 1); p.tick(); const up = S(p, 'body')[7]; assert.ok(up > 8); p.key('Space', 0); p.key('Space', 1); p.tick(); assert.ok(S(p, 'body')[7] < up, 'no double jump'); p.key('Space', 0);
  const push = yaw => { const q = G(); steps(q, 120); poke(q, 'yaw_', 0, yaw); q.key('KeyW', 1); steps(q, 30); const b = S(q, 'body'); return [b[6], b[8]]; }, [x0, z0] = push(0), [x1, z1] = push(Math.PI / 2); assert.ok(z0 < -2 && Math.abs(x0) < 1.5 && x1 < -2 && Math.abs(z1) < 1.5, JSON.stringify([x0, z0, x1, z1]));
});
test('game: equal spheres exchange momentum on impact and never stay overlapped', () => {
  const p = G(); steps(p, 60); const b = (i, v) => v.forEach((x, k) => { if (x !== null) poke(p, 'body', i * 15 + k, x); }); // two bodies high in the air
  b(1, [0, 60, 0, 0, 60, 0, 5, 0, 0]); b(2, [1.5, 60, 0, 1.5, 60, 0, -5, 0, 0]); poke(p, 'body', 15 + 13, 0.8); poke(p, 'body', 30 + 13, 0.8); p.tick(); const s = S(p, 'body'); assert.ok(s[15 + 6] < -3 && s[30 + 6] > 3); assert.ok(Math.abs(s[15 + 6] + s[30 + 6]) < 1e-3, 'momentum'); assert.ok(Math.hypot(s[30] - s[15], s[31] - s[16], s[32] - s[17]) >= 1.599);
});
test('game: a click pulses where the pointer meets the ground, a drag only turns the camera', () => {
  const p = G(); steps(p, 120); p.pointer(1, 0, 0, 0, 0, 0); p.pointer(0, 0.3, 0, 0.3, 0, 0); p.pointer(2, 0.3, 0, 0, 0, 0); assert.ok(S(p, 'pulse_age') > 5); assert.ok(Math.abs(S(p, 'yaw_') - 0.6 + 0.57) < 1e-4);
  p.pointer(1, 0.1, -0.2, 0, 0, 0); p.pointer(2, 0.1, -0.2, 0, 0, 0); assert.equal(S(p, 'pulse_age'), 0); assert.ok(S(p, 'pulse_at').every(Number.isFinite) && Math.hypot(...S(p, 'pulse_at')) > 0.5);
});
test('game: the round ends, freezes and restarts to the exact opening state', () => {
  const p = G(), first = p.hash(); steps(p, 120 * 91); assert.equal(S(p, 'time_left'), 0); assert.ok(hud(p).includes('Round over')); const h = S(p, 'body'); steps(p, 60); assert.deepEqual(S(p, 'body').slice(0, 3), h.slice(0, 3)); p.key('KeyR', 1); p.tick(); p.key('KeyR', 0); assert.equal(p.hash(), first);
});
test('film: pause, seek, scrub, end and replay', () => {
  const p = F(), T = () => S(p, 't'); steps(p, 60); assert.ok(Math.abs(T() - 1) < 1e-4); p.key('Space', 1); steps(p, 60); assert.ok(Math.abs(T() - 1) < 1e-4); p.key('Space', 0); p.key('ArrowRight', 1); assert.ok(Math.abs(T() - 6) < 1e-4); p.key('ArrowLeft', 1); p.key('ArrowLeft', 0); p.key('ArrowLeft', 1); assert.equal(T(), 0);
  p.pointer(1, 0, -0.9, 0, 0, 0); assert.equal(T(), 25); p.pointer(0, 5, -0.9, 5, 0, 0); assert.equal(T(), 50); p.pointer(2, 5, -0.9, 0, 0, 0); p.key('Space', 0); p.key('Space', 1); assert.equal(T(), 0); steps(p, 30); assert.ok(Math.abs(T() - 0.5) < 1e-4); assert.ok(hud(p).some(t => t.startsWith('0.5 / 50')));
});
