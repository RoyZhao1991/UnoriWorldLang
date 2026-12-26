// Front end: accepted programs, rejected programs with exact code and position, recovery, JSON output.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { checkOnly, compile } from '../src/compile.mjs';
import { instantiate } from '../wl.mjs';
import { diagnose, VIEW, FILM, GAME, ROOT, build, mem, src } from './util.mjs';

test('both example programs check without errors or warnings', () => { for (const f of [FILM, GAME]) assert.deepEqual(checkOnly(f).json(), []); });

// [name, source, code, line, column, text the message or help must contain]
const bad = [
  ['int to float needs a conversion', 'fn f() -> f32 { return 1 }', 'E0203', 1, 24, 'write `1.0`'],
  ['mixed arithmetic', 'fn f(a: f32, b: i32) -> f32 { return a * b }', 'E0217', 1, 38, 'no implicit conversions'],
  ['unknown name with suggestion', 'const speed: f32 = 1.0\nfn f() -> f32 { return sped }', 'E0206', 2, 24, 'did you mean `speed`?'],
  ['unknown function', 'fn f() -> f32 { return sqroot(2.0) }', 'E0206', 1, 24, 'unknown function'],
  ['unknown field', 'struct P { pos: vec3 }\nfn f(p: P) -> vec3 { return p.pso }', 'E0206', 2, 31, 'pos'],
  ['missing struct field', 'struct P { a: f32, b: f32 }\nfn f() -> P { return P { a: 1.0 } }', 'E0219', 2, 22, '`b`'],
  ['assign to let', 'fn f() { let x = 1.0; x = 2.0 }', 'E0226', 1, 23, 'var'],
  ['assign to parameter', 'fn f(x: f32) { x = 2.0 }', 'E0226', 1, 16, 'parameters are immutable'],
  ['shadowing', 'fn f(x: f32) { let x = 2.0 }', 'E0205', 1, 20, 'no shadowing'],
  ['missing return', 'fn f(x: f32) -> f32 { if x > 0.0 { return 1.0 } }', 'E0230', 1, 4, 'every path'],
  ['uninitialized variable', 'fn f() { let x: f32 }', 'E0110', 1, 21, 'needs an initial value'],
  ['constant index out of range', 'state a: [f32; 4] = [0.0; 4]\nfn f() -> f32 { return a[4] }', 'E0216', 2, 26, '0..3'],
  ['array length mismatch', 'const a: [f32; 3] = [1.0, 2.0]', 'E0203', 1, 21, '[f32; 3]'],
  ['constant division by zero', 'fn f(x: i32) -> i32 { return x / 0 }', 'E0220', 1, 34, 'division by zero'],
  ['view cannot write state', 'state s: i32 = 0\non view(_a) { s = 1 }', 'E0240', 2, 15, '`on view` is read-only'],
  ['view cannot write state through a call', 'state s: i32 = 0\nfn bump_it() { s += 1 }\non view(_a) { bump_it() }', 'E0240', 3, 15, 'cannot call `bump_it`'],
  ['simulation cannot draw', 'on tick(_dt) { light { at: vec3(0.0), color: vec3(1.0) } }', 'E0240', 1, 16, '`on view`'],
  ['GPU code cannot read state', 'state s: f32 = 0.0\nmaterial M { surface(f) { return Surface { albedo: vec3(s), normal: f.normal } } }', 'E0240', 2, 57, 'uniform'],
  ['GPU code cannot use while', 'fn w(x: f32) -> f32 { var y = x; while y > 1.0 { y = y * 0.5 }; return y }\nsky(d) { return vec3(w(d.y)) }', 'E0240', 2, 22, 'uses `while`'],
  ['GPU code cannot recurse', 'fn w(x: f32) -> f32 { if x < 0.0 { return x }; return w(x - 1.0) }\nsky(d) { return vec3(w(d.y)) }', 'E0241', 2, 22, 'recursive'],
  ['world cannot read state', 'state n: i32 = 3\nworld { for _i in 0..n { } }', 'E0240', 2, 22, 'simulation state'],
  ['constants are pure', 'state n: i32 = 3\nconst c: i32 = n', 'E0240', 2, 16, ''],
  ['constant cycle', 'const a: i32 = b\nconst b: i32 = a', 'E0208', 1, 7, 'depends on itself'],
  ['struct contains itself', 'struct A { a: A }', 'E0213', 1, 8, 'contains itself'],
  ['timeline keys must increase', 'timeline t: 5s { track x: f32 { 0s => 1.0, 3s => 2.0, 2s => 3.0 } }', 'E0237', 1, 55, 'must increase'],
  ['timeline key past the end', 'timeline t: 5s { track x: f32 { 0s => 1.0, 6s => 2.0 } }', 'E0234', 1, 44, 'outside the 5s timeline'],
  ['unknown key code', 'on key "Spce" down { }', 'E0225', 1, 4, 'did you mean `Space`?'],
  ['unknown unit', 'const x: f32 = 4px', 'E0102', 1, 16, 'units are'],
  ['wrong argument count', 'fn f(a: f32) -> f32 { return a }\nfn g() -> f32 { return f(1.0, 2.0) }', 'E0221', 2, 24, 'takes 1 argument'],
  ['mesh used as a value', 'mesh Q { tri(0, 0, 0) }\nfn f() { let q = Q }', 'E0207', 2, 18, 'is a mesh'],
  ['unknown material', 'mesh Q { let a = vert(vec3(0.0)); tri(a, a, a) }\non view(_a) { draw Q with Mt at translate(vec3(0.0)) }', 'E0207', 2, 27, 'unknown material'],
  ['break outside loop', 'fn f() { break }', 'E0227', 1, 10, 'outside a loop'],
  ['chained comparison', 'fn f(a: f32) -> bool { return 0.0 < a < 1.0 }', 'E0110', 1, 39, 'a < b && b < c'],
  ['unterminated string', 'on view(_a) { print("abc) }', 'E0101', 1, 21, 'unterminated'],
  ['event payload mismatch', 'event E(x: i32)\non tick(_dt) { emit E(1.0) }', 'E0203', 2, 23, 'i32(...)'],
  ['unknown program setting', 'program "x" { tickrate: 60hz }', 'E0206', 1, 15, 'tick_rate'],
  ['duplicate definition', 'fn f() { }\nfn f() { }', 'E0202', 2, 4, 'already defined'],
  ['builtin redefinition', 'fn clamp() { }', 'E0202', 1, 4, 'built in'],
  ['missing module', 'use a from "nope.wl"', 'E0200', 1, 12, 'cannot find module'],
  ['arrays cannot be parameters', 'fn f(a: [f32; 2]) { }', 'E0218', 1, 6, 'pass an index'],
  ['library attributes are closed', '@eff(draw) fn f() { }', 'E0231', 1, 15, 'reserved'],
];
for (const [name, code, id, line, col, text] of bad) test('rejects: ' + name, () => {
  const all = diagnose(code + (code.includes('on view') ? '' : VIEW)), d = all.find(x => x.code === id && x.line === line);
  assert.ok(d, `expected ${id} on line ${line}, got ${JSON.stringify(all.map(x => [x.code, x.line, x.col, x.message]))}`);
  assert.equal(d.col, col, `column of ${d.message}`); assert.ok(`${d.message} ${d.help}`.includes(text), `"${d.message} | ${d.help}" should mention "${text}"`);
});

test('modules: private names, foreign state and import cycles', () => {
  const lib = { 'lib.wl': 'const hidden: i32 = 1\npub state n: i32 = 0\npub fn one() -> i32 { return hidden }' };
  assert.equal(diagnose('use lib from "lib.wl"\nfn f() -> i32 { return lib.hidden }' + VIEW, lib)[0].code, 'E0204');
  assert.match(diagnose('use lib from "lib.wl"\non tick(_dt) { lib.n = 2 }' + VIEW, lib)[0].message, /inside its own module/);
  assert.deepEqual(diagnose('use lib from "lib.wl"\nstate x: i32 = 0\non tick(_dt) { x = lib.one() + lib.n }' + VIEW, lib), []);
  assert.ok(diagnose('use a from "a.wl"' + VIEW, { 'a.wl': 'use b from "b.wl"', 'b.wl': 'use a from "a.wl"' }).some(d => d.code === 'E0201'));
});
test('the parser recovers and reports several independent errors', () => { const d = diagnose('fn a() { let = 1 }\nfn b() -> f32 { return 1 }\nconst c f32 = 1.0\nfn d() { nope() }' + VIEW).map(x => x.line); assert.deepEqual([...new Set(d)].sort(), [1, 2, 3, 4]); });
test('effect errors name the whole call path', () => { const d = diagnose('state s: i32 = 0\nfn a() { s = 1 }\nfn b() { a() }\non view(_a) { b() }')[0]; assert.deepEqual(d.notes.map(n => n.line), [3, 2]); });
test('warnings: unused locals, unreachable code, ignored results', () => assert.deepEqual(diagnose('fn f() -> i32 { let a = 1; return 2; print("x") }\non tick(_dt) { f() }' + VIEW).map(d => d.code).sort(), ['W0300', 'W0301', 'W0302']));
test('the program in docs/LANGUAGE.md compiles without warnings and behaves as described', () => {
  const code = /```wl\n([\s\S]*?)```/.exec(readFileSync(resolve(ROOT, 'docs/LANGUAGE.md'), 'utf8'))[1], c = compile(mem, src(code)), p = instantiate(c); assert.deepEqual(c.diags.list, []);
  p.init(); for (let i = 0; i < 600; i++) p.tick(); p.view(0); assert.ok(p.state('main.hits') >= 2 && p.state('main.height') >= 0.5, `${p.state('main.hits')} hits`);
});
test('a displaced mesh must state its bound', () => {
  const code = body => `state _s: i32 = 0\nmesh M { let a = vert(vec3(0.0)); vert(vec3(1.0, 0.0, 0.0)); vert(vec3(0.0, 0.0, 1.0)); tri(a, a + 1, a + 2)${body} }\nmaterial K { displace(v) { return v.normal * 0.1 } surface(f) { return Surface { albedo: vec3(1.0), normal: f.normal } } }\nworld { place M with K at translate(vec3(0.0)) }`;
  assert.throws(() => build(code('')), /E0254.*displaced by material `K`.*main\.wl:2/s); build(code('; displaced(0.1, 0.1)'));
});
test('compile-time failures in mesh and world blocks point at the source', () => {
  assert.throws(() => build('state _s: i32 = 0\nmesh M { let a = vert(vec3(0.0)); tri(a, a + 1, a + 9) }\nmaterial K { surface(f) { return Surface { albedo: vec3(1.0), normal: f.normal } } }\nworld { place M with K at translate(vec3(0.0)) }'), /E0253.*vertex 1/s);
  assert.throws(() => build('const T: [i32; 3] = [1, 2, 3]\nfn pick(i: i32) -> i32 { return T[i] }\nworld { for i in 0..5 { print("{pick(i)}") } }'), /E0252.*index out of range.*main\.wl:2/s);
});
test('the compiler reports what the sky and the shaders can read, through helper functions', () => {
  const meta = (sky, mat) => build(`uniform a: f32 = 0.0\nuniform b: vec3 = vec3(0.0)\nuniform c: f32 = 0.0\nfn deep(d: vec3) -> f32 { return dot(d, b) }\nfn mid(d: vec3) -> f32 { return deep(d) + 1.0 }\nstruct Own { time: f32 }\nmaterial M { surface(f) { let o = Own { time: c }; return Surface { albedo: vec3(${mat}), normal: f.normal } } }\nmesh Q { quad(vert(vec3(0.0)), vert(vec3(1.0, 0.0, 0.0)), vert(vec3(1.0, 1.0, 0.0)), vert(vec3(0.0, 1.0, 0.0))) }\nworld { place Q with M at translate(vec3(0.0)) }\nsky(d) { return vec3(${sky}) }`).meta;
  const still = meta('mid(d)', 'o.time + a'); assert.deepEqual(still.skySlots, [1]); assert.equal(still.clock, false); const moving = meta('a + mid(d)', 'f.time + o.time'); assert.deepEqual(moving.skySlots, [0, 1]); assert.equal(moving.clock, true);
});
