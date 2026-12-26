// Meaning of programs: language rules, traps, events, time, maths accuracy, and optimizer equivalence.
import test from 'node:test';
import assert from 'node:assert/strict';
import { run, build } from './util.mjs';
import { instantiate } from '../wl.mjs';
const near = (a, b, e, m) => assert.ok(Math.abs(a - b) <= e, `${m ?? ''} ${a} vs ${b}`);

test('evaluation order, integers, branches, loops and recursion', () => {
  const p = run(`state trace: i32 = 0\nstate a: i32 = 0\nstate b: i32 = 0\nstate c: i32 = 0\nstate d: i32 = 0\nstate e: bool = false\nstate g: i32 = 0\nstate h: i32 = 0
fn mark(d_: i32) -> i32 { trace = trace * 10 + d_; return d_ }
fn fib(n: i32) -> i32 { if n < 2 { return n }; return fib(n - 1) + fib(n - 2) }
fn yes(v: i32) -> bool { mark(v); return true }
on tick(_dt) {
  a = mark(1) - mark(2) * mark(3)
  b = -7 / 2 * 100 + -7 % 3
  c = 2147483647 + 1
  d = fib(15)
  e = false && yes(9) || yes(4)
  for i in 0..10 { if i == 3 { continue }; if i == 6 { break }; g += i }
  h = trace + (mark(5) - mark(5))
}`); assert.deepEqual(['trace', 'a', 'b', 'c', 'd', 'e', 'g', 'h'].map(n => p.state('main.' + n)), [123455, -5, -301, -2147483648, 610, 1, 12, 1234]);
});
test('struct values copy, swizzles read, components assign, aliasing is safe', () => {
  const p = run(`struct S { v: vec3, k: i32 = 7 }\nstate s: [S; 3] = [S { v: vec3(1.0, 2.0, 3.0) }; 3]\nstate out: vec3 = vec3(0.0)
on tick(_dt) { var c = s[0]; c.v.x = 9.0; s[1] = c; s[2].v = s[2].v.zxy; s[2].v.y *= 10.0; out = vec3(s[0].v.x, f32(s[1].k), 0.0) }`);
  assert.deepEqual(p.state('main.out'), [1, 7, 0]); const v = p.state('main.s'); assert.deepEqual([v[4], v[8], v[9], v[10]], [9, 3, 10, 2]);
});
test('float formatting, conversions and defined edge cases', () => {
  const p = run(`state a: i32 = 0\nstate b: i32 = 0\nstate n: vec3 = vec3(1.0)\non tick(_dt) { a = i32(1.0e20); b = i32(0.0 / 0.0); n = normalize(vec3(0.0)); print("v {1.25:.1} {a} {{ok}}") }`);
  assert.equal(p.state('main.a'), 2147483647); assert.equal(p.state('main.b'), 0); assert.deepEqual(p.state('main.n'), [0, 0, 0]); assert.deepEqual(p.drain().prints, ['v 1.3 2147483647 {ok}']);
});
test('events queue in order, may cascade, and are delivered before the tick ends', () => {
  const p = run(`event A(i: i32)\nevent B(i: i32, w: vec2)\nstate trace: i32 = 0\non tick(_dt) { emit A(1); emit A(2); trace = trace * 10 + 9 }\non A(i) { trace = trace * 10 + i; if i == 1 { emit B(5, vec2(1.0, 2.0)) } }\non B(i, w) { trace = trace * 10 + i + i32(w.y) }`);
  assert.equal(p.state('main.trace'), 9127);
});
test('restart resets state, clock and generator, then runs `on start`', () => {
  const code = `use random from "std/random"\nstate x: f32 = 1.0\nstate started: i32 = 0\nstate clock: f32 = 0.0\non start { started += 1; x = random.next() }\non tick(_dt) { clock = now(); x += random.next() }\non key "KeyR" down { restart() }`;
  const p = run(code, 50), h = p.hash(); p.key('KeyR', 1); p.tick(); p.key('KeyR', 0); for (let i = 0; i < 50; i++) p.tick(); assert.equal(p.hash(), h); assert.equal(p.state('main.started'), 1); near(p.state('main.clock'), 49 / 60, 1e-5);
});
test('timelines: linear, smooth, spline, step, cut and quaternion tracks', () => {
  const c = build(`timeline f: 10s { track a: f32 { 0s => 0.0, 4s => 8.0, cut 4s => 100.0, 10s => 106.0 }\n track b: f32 smooth { 2s => 1.0, 4s => 3.0 }\n track c: i32 step { 0s => 1, 5s => 2 }\n track d: f32 spline { 0s => 0.0, 1s => 1.0, 3s => 3.0, 4s => 4.0 }\n track q: quat { 0s => NO_ROTATION, 10s => yaw(90deg) }\n cue mid at 5s }
state t: f32 = 0.0\nstate r: [f32; 6] = [0.0; 6]\non tick(_dt) { r[0] = f.a(t); r[1] = f.b(t); r[2] = f32(f.c(t)); r[3] = f.d(t); r[4] = (f.q(t) * vec3(0.0, 0.0, 1.0)).x; r[5] = f.mid + f.duration }`), p = instantiate(c); p.init();
  const at = t => { p.f32[c.meta.state['main.t'].addr >> 2] = t; p.tick(); return p.state('main.r'); };
  assert.equal(at(1)[0], 2); near(at(3.999)[0], 7.998, 1e-3); assert.equal(at(4)[0], 100); assert.equal(at(99)[0], 106); assert.equal(at(-1)[0], 0); assert.equal(at(3)[1], 2); near(at(2.5)[1], 1 + 2 * 0.15625, 1e-5); assert.equal(at(4.99)[2], 1); assert.equal(at(5)[2], 2); for (const t of [0.3, 1.7, 3.6]) near(at(t)[3], t, 1e-5, 'spline through a line'); near(at(5)[4], Math.SQRT1_2, 1e-5); assert.equal(at(0)[5], 15);
});
test('maths library accuracy against f64 references', () => {
  const fns = { sin: [-30, 30, Math.sin, 2e-6], cos: [-30, 30, Math.cos, 4e-6], exp: [-10, 10, Math.exp, 0, 3e-6], log: [0.001, 1000, Math.log, 2e-6, 1e-6], atan: [-50, 50, Math.atan, 4e-7], acos: [-1, 1, Math.acos, 5e-6], asin: [-1, 1, Math.asin, 5e-6], sqrt: [0, 100, Math.sqrt, 1e-6, 1e-7] };
  const c = build(`state x: f32 = 0.0\nstate r: [f32; 9] = [0.0; 9]\non tick(_dt) { ${Object.keys(fns).map((n, i) => `r[${i}] = ${n}(x)`).join('; ')}; r[8] = pow(abs(x), 1.7) }`), p = instantiate(c), a = c.meta.state['main.x'].addr >> 2; p.init();
  for (const [i, [n, [lo, hi, f, abs, rel = 0]]] of Object.entries(fns).entries()) for (let k = 0; k <= 400; k++) { p.f32[a] = lo + (hi - lo) * k / 400; const x = p.f32[a]; p.tick(); const want = f(x); near(p.state('main.r')[i], want, abs + rel * Math.abs(want), `${n}(${x})`); }
});
test('traps carry a source position and a fresh instance recovers', () => {
  const c = build(`state a: [i32; 4] = [0; 4]\nstate i: i32 = 0\nstate z: i32 = 1\non key "KeyZ" down { z = 0 }\non tick(_dt) {\n  a[i] = 10 / z\n  i += 1\n}`), p = instantiate(c); p.init(); for (let k = 0; k < 4; k++) p.tick(); assert.throws(() => p.tick(), /index out of range for \[i32; 4\] at .*main\.wl:6:3/);
  const q = instantiate(c); q.init(); q.tick(); q.key('KeyZ', 1); assert.throws(() => q.tick(), /division by zero at .*main\.wl:6:10/);
  const r = instantiate(c); r.init(); r.tick(); assert.deepEqual(r.state('main.a'), [10, 0, 0, 0]);
});
test('runaway `while` loops and event storms stop with a message instead of hanging', () => {
  assert.throws(() => run('state x: i32 = 0\non tick(_dt) { while x == x { x += 0 } }'), /ran more than 16777216 times at .*main\.wl:2:16/);
  assert.throws(() => run('event E()\non tick(_dt) { emit E() }\non E() { emit E() }'), /more than 256 events/);
});
test('range proofs remove exactly the checks they can justify', () => {
  const c = build(`const N: i32 = 16\nstate a: [i32; N] = [0; N]\nstate j: i32 = 0\non tick(_dt) {\n  for i in 0..N { a[i] = i }\n  for i in 0..N / 2 { a[i * 2 + 1] = i }\n  a[j & 15] = 1\n  a[clamp(j, 0, N - 1)] = 2\n  let k = j\n  if k >= 0 && k < N { a[k] = 3 }\n  a[k] = 4\n  a[k] = a[k] + 1\n  a[k * 2] = 5\n}`);
  const line = o => c.meta.sites[o.id - 1].line, mine = c.obligations.filter(o => !o.lib), left = mine.filter(o => o.status === 'retained').map(line).sort((a, b) => a - b); assert.deepEqual(left, [11, 13]); assert.equal(mine.length, 11); // ten and `N / 2`'s overflow check
});

// ---- traps survive optimization. Each program traps with -O0; no pass may lose that, whatever happens to the value.
const MIN = 'state a: i32 = -2147483647 - 1\nstate b: i32 = -1\nstate z: i32 = 0\nstate i: i32 = 9\nstate t: [i32; 4] = [7; 4]\n';
const TRAPS = {
  'times zero': 'on start { a = (a / b) * 0 }', 'unused': 'on start { let unused = a / b }', 'zero times': 'on start { a = 0 * (a / b) }',
  'unused by zero': 'on start { let unused = a / z }', 'unused remainder by zero': 'on start { let unused = a % z }', 'unused load': 'on start { let unused = t[i] }',
  'constant operands': 'on start {\n let m = -2147483647 - 1\n let n = 0 - 1\n a = m / n\n }', 'pure call, result unused': 'fn q(x: i32, y: i32) -> i32 { return x / y }\non start { let unused = q(a, b) }',
  'inlined call times zero': 'fn q(x: i32, y: i32) -> i32 { return x / y }\non start { a = q(a, b) * 0 }', 'empty if': 'on start { if a / b > 0 { } }', 'empty for': 'on start { for k in 0..a / b { } }',
  'unused if-expression': 'on start { let unused = if z == 0 { a / b } else { 1 } }', 'short circuit': 'on start { let unused = z == 0 && a / b > 0 }', 'argument of min': 'on start { a = min(a / b, a) * 0 }',
  'inside a loop': 'on start { for k in 0..3 { let unused = a / (b * k) } }', 'unbounded recursion': 'fn f(n: i32) -> i32 { return f(n + 1) + 1 }\non start { let unused = f(a) }',
};
const outcome = (src, o) => { const p = build(MIN + src + '\non view(alpha) {}', o); const r = instantiate(p); try { r.init(); return 'finished ' + r.hash(); } catch (e) { return e.message; } };
for (const [name, src] of Object.entries(TRAPS)) test(`a trap is an effect: ${name}`, () => {
  const plain = outcome(src, { opt: false }); assert.match(plain, /trap|stack/i); for (const passes of [undefined, { fold: true }, { dce: true }, { inline: true, dce: true }, { prove: true, dce: true }]) assert.equal(outcome(src, { passes }), plain);
});
test('INT_MIN % -1 is 0 and does not trap; an earlier trap wins over a later one', () => {
  for (const opt of [true, false]) { assert.match(outcome('on start { a = a % b }', { opt }), /finished/); assert.match(outcome('on start {\n let u = a / b\n let v = t[i]\n }', { opt }), /division overflow/); assert.match(outcome('on start {\n let v = t[i]\n let u = a / b\n }', { opt }), /index out of range/); }
});
test('sites are proved, eliminated, unreachable or retained, and each has a reason', () => {
  const c = build(MIN + 'const NO: bool = false\non start {\n  a = t[i & 3]\n  let unused = t[i & 1]\n  if NO { a = t[i] }\n  a = t[i]\n  a = a / 2\n}\non view(alpha) {}');
  const at = l => c.obligations.filter(o => !o.lib && c.meta.sites[o.id - 1].line === l).map(o => o.status);
  assert.deepEqual([at(8), at(9), at(10), at(11), at(12)], [['proved'], ['eliminated'], ['unreachable'], ['retained'], ['proved', 'proved']]);
  assert.equal(Object.values(c.report.sites).reduce((a, b) => a + b), c.obligations.length);
});
test('a check on one copy of an index covers the others until one of them changes', () => {
  const c = build(`state a: [i32; 16] = [0; 16]\nstate j: i32 = 0\non tick(_dt) {\n  var k = j\n  let q = k\n  a[q] = 1\n  a[k] = 2\n  k += 1\n  a[q] = 3\n  a[k] = 4\n  var m = j\n  if a[0] == 1 { m = k }\n  a[m] = 5\n  a[k] = 6\n}`), at = n => c.obligations.filter(o => !o.lib && c.meta.sites[o.id - 1].line === n).map(o => o.status);
  assert.deepEqual([6, 7, 9, 10, 12, 13, 14].map(at), [['retained'], ['proved'], ['proved'], ['retained'], ['proved'], ['retained'], ['proved']]);
});
