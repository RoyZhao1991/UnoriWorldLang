// The verifier itself: its semantics against real Wasm, its proof checker against forged proofs, its rules, and its refusals.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { compile } from '../src/compile.mjs';
import { encode } from '../src/wasm.mjs';
import { instantiate } from '../wl.mjs';
import { SEM, TRAP, same } from '../verify/sem.mjs';
import { solve } from '../verify/sat.mjs';
import { checkRefutation } from '../verify/rup.mjs';
import { validate, siteReport } from '../verify/index.mjs';
import { build, rng, FILM, GAME, ROOT } from './util.mjs';

const EDGE = [0, 1, 2, 3, 31, 32, 0x7fffffff, 0x80000000, 0x80000001, 0xffffffff, 0x3f800000, 0xbf800000, 0x3f000000, 0x3effffff, 0x3fc00000, 0x40200000, 0x7f7fffff, 0x7f800000, 0xff800000, 0x7fc00000, 0x00800000, 0x007fffff, 0x4b000001, 0x4effffff, 0x4f000000, 0xcf000000, 0x33800000, 0x5f800000];
test('the written semantics of all operators match real Wasm instructions', () => {
  const r = rng(5), rand = () => Math.floor(r() * 2 ** 32) >>> 0; let n = 0;
  for (const op of Object.keys(SEM)) {
    const from = /reinterpret_f32|trunc_sat/.test(op) ? 'f32' : /convert|reinterpret_i32/.test(op) ? 'i32' : op.slice(0, 3), to = /\.([lg][te]|eq|ne|eqz)(_[su])?$/.test(op) ? 'i32' : op.slice(0, 3), two = SEM[op].length === 2;
    const L = id => from === 'f32' ? { o: 'u', op: 'f32.reinterpret_i32', t: 'f32', a: { o: 'l', t: 'i32', id } } : { o: 'l', t: 'i32', id }, e = two ? { o: 'b', op, t: to, a: L(0), b: L(1) } : { o: 'u', op, t: to, a: L(0) };
    const f = { name: 'f', params: 2, locals: ['i32', 'i32'], results: ['i32'], body: [{ o: 'ret', es: [to === 'f32' ? { o: 'u', op: 'i32.reinterpret_f32', t: 'i32', a: e } : e] }] }, go = new WebAssembly.Instance(new WebAssembly.Module(encode({ funcs: [f], exports: { f } }, { memBytes: 16 }))).exports.f;
    const inputs = EDGE.flatMap(x => two ? EDGE.map(y => [x, y]) : [[x, 0]]); for (let i = 0; i < 1500; i++) inputs.push([rand(), rand()]);
    for (const [x, y] of inputs) { let w; try { w = go(x, y) >>> 0; } catch { w = TRAP; } const s = SEM[op](x, y); n++; assert.ok(w === s || (w !== TRAP && s !== TRAP && same(to, w, s)), `${op}(${x}, ${y}): wasm ${String(w)}, spec ${String(s)}`); }
  }
  assert.ok(n > 50000);
});
test('the proof checker accepts the solver\'s refutations and no forged one', () => {
  const r = rng(9), int = n => Math.floor(r() * n); let sat = 0, unsat = 0;
  for (let t = 0; t < 1500; t++) {
    const n = 3 + int(8), cs = Array.from({ length: Math.round(n * (2 + int(4))) }, () => Array.from({ length: 1 + int(3) }, () => (1 + int(n)) * (int(2) ? 1 : -1))); let truth = false; for (let x = 0; x < 1 << n && !truth; x++) truth = cs.every(c => c.some(l => ((x >> (Math.abs(l) - 1)) & 1) === +(l > 0)));
    const s = solve(n, cs); assert.equal(s.sat, truth); if (s.sat) { sat++; assert.equal(checkRefutation(n, cs, [[]]), false); assert.equal(checkRefutation(n, cs, [[1], [-1], []]), false); } else { unsat++; assert.ok(checkRefutation(n, cs, s.proof)); }
  }
  assert.ok(sat > 100 && unsat > 100);
});

const checked = file => compile(file, { verify: validate });
for (const [name, file] of [['film', FILM], ['game', GAME]]) test(`${name}: the optimized IR is proved equivalent and the verifier agrees with every site label`, () => {
  const c = checked(file), plain = compile(file); assert.ok(c.proof.ok, JSON.stringify(c.proof.errors)); assert.deepEqual(c.proof.kept, []); assert.ok(c.proof.stats.certificates > 20); assert.equal(c.proof.stats.unknown, 0);
  assert.deepEqual(siteReport(c).filter(s => !s.agrees), []); assert.deepEqual(Buffer.from(c.wasm), Buffer.from(plain.wasm), 'verification changes nothing in the shipped module');
});
test('nothing that ships, and nothing in the compiler, imports the verifier', () => {
  for (const dir of ['src', 'runtime']) for (const f of readdirSync(`${ROOT}/${dir}`)) assert.doesNotMatch(readFileSync(`${ROOT}/${dir}/${f}`, 'utf8'), /(from|import)[^;\n]*verify\//, f);
  assert.doesNotMatch(readFileSync(`${ROOT}/wl.mjs`, 'utf8'), /^import[^;]*verify\//m);
});

const GUARD = 'state a: i32 = -2147483647 - 1\nstate b: i32 = -1\nstate i: i32 = 9\nstate t: [i32; 4] = [7; 4]\non start {\n  let unused = a / b\n}\non tick(_dt) {\n  a = t[i & 3]\n  b = t[i]\n}\non view(alpha) {}';
const ALL = { inline: true, fold: true, prove: true, dce: true };
test('an optimizer that wrongly claims a proof is refused with a witness, and the check stays', () => {
  const c = build(GUARD), at = line => c.obligations.filter(o => !o.lib && c.meta.sites[o.id - 1].line === line).map(o => o.id), [zero, overflow] = at(6), [index] = at(10);
  const run = c => { const p = instantiate(c); try { p.init(); p.tick(); return 'finished'; } catch (e) { return e.message; } };
  const bad = { ...ALL, assume: new Set([overflow, index]) }; assert.equal(run(build(GUARD, { passes: bad })), 'finished', 'the injected fault really loses the trap');
  let refusals = []; const v = build(GUARD, { passes: bad, verify: (x, y) => { const r = validate(x, y); refusals.push(...r.errors); return r; } });
  assert.deepEqual([...v.proof.kept].sort(), [overflow, index].sort()); assert.ok(v.proof.ok); assert.match(run(v), /division overflow/); assert.equal(v.obligations[overflow - 1].status, 'retained'); assert.equal(v.obligations[zero - 1].status, 'retained');
  assert.match(refusals.find(e => e.site === overflow).witness, /-2147483648/); assert.match(refusals.find(e => e.site === overflow).witness, /= -1\b/); assert.ok(refusals.find(e => e.site === index).witness);
});
test('any other refusal ships the unoptimized code', () => {
  const lose = l => l.flatMap(s => s.o === 'st' ? [] : [{ ...s, ...(s.th && { th: lose(s.th), el: lose(s.el) }), ...(s.body && { body: lose(s.body) }) }]);
  const c = build(GUARD, { verify: (x, y) => { y.exports.tick.body = lose(y.exports.tick.body); return validate(x, y); } }); assert.equal(c.proof.ok, false); assert.match(c.proof.errors[0].message, /store/); assert.deepEqual(Buffer.from(c.wasm), Buffer.from(build(GUARD, { opt: false }).wasm));
});
test('a refused optimizer also discards direct mesh welding and static packing',()=>{
  const code='use f from "std/form"\nmesh Box{f.box(vec3(0.0),vec3(1.0),NO_ROTATION)}\n'+
    'material Ink display{surface(f){return Surface{albedo:vec3(1.0),normal:f.normal}}}\n'+
    'world{for i in 0..8{place Box with Ink at Transform{pos:vec3(f32(i),0.0,0.0)}}}';
  const reference=build(code,{opt:false,portable:true,release:true});
  const fail=build(code,{portable:true,release:true,verify:()=>({ok:false,refusedSites:[],errors:[{message:'test refusal'}]})});
  assert.equal(fail.proof.ok,false);assert.deepEqual(fail.wasm,reference.wasm);
  assert.deepEqual(fail.wgsl,reference.wgsl);
});
test('sabotaged optimizer output is always refused', () => { // edits that change behaviour whatever the surrounding code is
  for (const file of [FILM, GAME]) compile(file, { verify: (a, b) => {
    const r = rng(31), spots = [], look = l => l.forEach((s, i) => { if (s.o === 'st') spots.push(['store removed', () => l.splice(i, 1), () => l.splice(i, 0, s)], ['store moved', () => { s.off += 4; }, () => { s.off -= 4; }]); if (s.o === 'ret' && s.es.length) spots.push(['return changed', () => { s.es = [{ o: 'c', t: s.es[0].t, v: 12345 }, ...s.es.slice(1)]; s.was = 1; }, null]); if (s.o === 'for') spots.push(['loop shortened', () => { s.keep = s.hi; s.hi = { o: 'b', op: 'i32.sub', t: 'i32', a: s.hi, b: { o: 'c', t: 'i32', v: 1 } }; }, () => { s.hi = s.keep; }]); if (s.o === 'trap') spots.push(['trap removed', () => l.splice(i, 1), () => l.splice(i, 0, s)]); if (s.o === 'if' && s.th.some(x => x.o === 'st')) spots.push(['branches swapped', () => { [s.th, s.el] = [s.el, s.th]; }, () => { [s.th, s.el] = [s.el, s.th]; }]); for (const k of ['th', 'el', 'body']) if (s[k]) look(s[k]); });
    b.funcs.forEach(f => look(f.body)); const use = spots.filter(s => s[2]); assert.ok(use.length > 100);
    for (let n = 0; n < 40; n++) { const [what, go, undo] = use[Math.floor(r() * use.length)]; go(); const v = validate(a, b, { budget: 1e7 }); undo(); assert.equal(v.ok, false, what); } const v = validate(a, b, { budget: 1e7 }); assert.ok(v.ok, "the same budget accepts the real code"); return v;
  } });
});

// Random integer programs with divisions, indices, branches and loops, many of which trap. INT_MIN and -1 are frequent on purpose: with
// uniform choices this test did not notice that an earlier compiler lost overflow traps; as written, it does (REPORT.md has the count).
function program(r) {
  const int = n => Math.floor(r() * n), pick = a => a[int(a.length)]; let names = ['a', 'b', 'c'], id = 0;
  const E = d => d <= 0 ? pick([...names, pick(['0', '1', '2', '3', '-1', '7', '100', '(-2147483647 - 1)'])]) : pick([() => `(${E(d - 1)} ${pick(['+', '-', '*', '/', '%', '&', '|', '^', '+', '*'])} ${E(d - 1)})`, () => `(if ${B(d - 1)} { ${E(d - 1)} } else { ${E(d - 1)} })`, () => `t[${E(d - 1)}${pick([' & 7', '', ' & 7', ' & 7', ' & 7'])}]`, () => `q(${E(d - 1)}, ${E(d - 1)})`, () => `min(${E(d - 1)}, ${E(d - 1)})`, () => `(${E(d - 1)} * 0)`, () => `(${pick(['a', 'b', 'c'])} / ${pick(['a', 'b', 'c'])})`])();
  const B = d => pick([() => `${E(d)} ${pick(['<', '>', '<=', '>=', '==', '!='])} ${E(d)}`, () => `(${E(0)} < ${E(0)} && ${E(d - 1)} > 0)`, () => `!(${E(0)} == ${E(d - 1)})`])();
  const S = (d, ind) => { const p = '  '.repeat(ind), scope = f => { const save = names; const x = f(); names = save; return x; }, body = (n = 1 + int(3)) => scope(() => Array.from({ length: n }, () => S(d - 1, ind + 1)).join('\n'));
    return pick([() => `${p}${pick(['a', 'b', 'c'])} = ${E(2)}`, () => { const e = E(2), n = `v${id++}`; names = [...names, n]; return `${p}let ${n} = ${e}`; }, () => `${p}t[${E(1)} & 7] = ${E(2)}`, () => `${p}let u${id++} = a / b`, ...(d > 0 ? [() => `${p}if ${B(1)} {\n${body()}\n${p}} else {\n${body()}\n${p}}`, () => { const v = `k${id++}`; return `${p}for ${v} in ${pick(['0', '-2', `(${E(0)} & 3)`])}..${pick(['4', '9', `(${E(0)} & 7)`])} {\n${scope(() => { names = [...names, v]; return body(); })}\n${p}}`; }, () => `${p}if ${B(1)} { }`] : [])])(); };
  const main = Array.from({ length: 5 }, () => S(2, 1)).join('\n');
  return `state a: i32 = ${pick(['5', '-2147483647 - 1', '-2147483647 - 1'])}\nstate b: i32 = ${pick(['-1', '-1', '3'])}\nstate c: i32 = ${pick(['1', '9', '-7'])}\nstate t: [i32; 8] = [3; 8]\nfn q(x: i32, y: i32) -> i32 {\n  if x > y { return x / y }\n  return x - y\n}\non start {\n${main}\n}\non view(alpha) {}`;
}
test('random programs: same outcome with and without optimization, and every optimized build validates', () => {
  let traps = 0, kept = 0, refused = 0; const seen = { proved: 0, eliminated: 0, unreachable: 0, retained: 0 };
  for (let seed = 1; seed <= 150; seed++) {
    const src = program(rng(seed * 7919)); let c, plain; try { plain = build(src, { opt: false }); c = build(src, { verify: (a, b) => validate(a, b, { budget: 2e7 }) }); } catch (e) { if (/E0216|E0220/.test(e.message)) { refused++; continue; } assert.fail(`seed ${seed}: ${e.message}\n${src}`); } // a constant bad index or divisor is a compile error
    const go = x => { const p = instantiate(x); try { p.init(); return 'finished ' + p.hash(); } catch (e) { return e.message; } }, want = go(plain); if (!want.startsWith('finished')) traps++; assert.equal(go(c), want, `seed ${seed}\n${src}`);
    assert.ok(c.proof.ok, `seed ${seed}: ${JSON.stringify(c.proof.errors)}\n${src}`); if (c.proof.kept.length) kept++; for (const o of c.obligations) if (!o.lib) seen[o.status]++;
  }
  assert.equal(kept, 0); assert.ok(refused < 60 && traps > 20 && traps < 130 - refused, `${traps} trap, ${refused} do not compile`); for (const [k, n] of Object.entries(seen)) assert.ok(n > 0, `no site is ${k}`);
});
