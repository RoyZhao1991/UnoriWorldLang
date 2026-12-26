// Proves rewrite rules for all inputs. The optimizer's folder is treated as a black box: every operator is applied to variables and to boundary
// constants, and whatever it rewrites must be equivalent. Integer rules go to the solver (certificates checked by rup.mjs); rules over one float
// are tried on all 2^32 inputs with real Wasm instructions. A rejected rule comes with inputs that are replayed in sem.mjs and in Wasm.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { foldE } from '../src/opt.mjs';
import { encode } from '../src/wasm.mjs';
import { createLogic } from './logic.mjs';
import { SEM, TRAP, bitsOf, isNaN32, same, show } from './sem.mjs';

const C = (t, v) => ({ o: 'c', t, v }), X = (t, id = 0) => ({ o: 'l', t, id }), cmpOp = op => /\.(eqz|eq|ne|[lg][te])(_[su])?$/.test(op);
const argType = op => op === 'i32.reinterpret_f32' || op === 'i32.trunc_sat_f32_s' ? 'f32' : op === 'f32.convert_i32_s' || op === 'f32.reinterpret_i32' ? 'i32' : op.slice(0, 3), resType = op => cmpOp(op) ? 'i32' : op.slice(0, 3);
const B = (op, a, b) => ({ o: 'b', op, t: resType(op), a, b }), U = (op, a) => ({ o: 'u', op, t: resType(op), a }), sel = (c, a, b) => ({ o: 'sel', t: a.t, c, a, b });
const kids = e => ['a', 'b', 'c'].map(k => e[k]).filter(x => x?.o), typesOf = (e, m = []) => { if (e.o === 'l') m[e.id] = e.t; kids(e).forEach(k => typesOf(k, m)); return m; };
export const text = e => e.o === 'c' ? show(e.t, bitsOf(e.t, e.v)) : e.o === 'l' ? 'xyz'[e.id] : e.o === 'sel' ? `select(${text(e.c)}, ${text(e.a)}, ${text(e.b)})` : `${e.op}(${kids(e).map(text).join(', ')})`;
const run = (e, x) => { if (e.o === 'c') return bitsOf(e.t, e.v); if (e.o === 'l') return x[e.id]; const v = kids(e).map(k => run(k, x)); if (v.includes(TRAP)) return TRAP; return e.o === 'sel' ? (v[2] ? v[0] : v[1]) : SEM[e.op](...v); };

// x is the bit pattern of each argument; the result is the bit pattern or TRAP
function wasm(e, body) {
  const ts = typesOf(e), arg = id => ts[id] === 'f32' ? U('f32.reinterpret_i32', X('i32', id)) : X('i32', id), sub = x => x.o === 'l' ? arg(x.id) : { ...x, ...(x.a?.o && { a: sub(x.a) }), ...(x.b?.o && { b: sub(x.b) }), ...(x.c?.o && { c: sub(x.c) }) };
  const f = { name: 'f', params: 3, locals: ['i32', 'i32', 'i32'], results: ['i32'], body: [{ o: 'ret', es: [e.t === 'f32' ? U('i32.reinterpret_f32', sub(e)) : sub(e)] }] }, go = new WebAssembly.Instance(new WebAssembly.Module(encode({ funcs: [f], exports: { f } }, { memBytes: 16 }))).exports.f;
  return x => { try { return go(...x) >>> 0; } catch { return TRAP; } };
}
const differs = (t, p, q) => p === TRAP || q === TRAP ? p !== q : !same(t, p, q);
function confirm(before, after, x) { // the witness must separate the two sides in the definition and in the engine
  const sem = [run(before, x), run(after, x)], real = [wasm(before)(x), wasm(after)(x)], name = v => v === TRAP ? 'trap' : show(before.t, v), ts = [...typesOf(before), ...typesOf(after)];
  if (!differs(before.t, ...sem) || !differs(before.t, ...real)) return null; return { inputs: x.map((v, i) => `${'xyz'[i]} = ${show(typesOf(before)[i] ?? ts[i] ?? 'i32', v)}`).join(', '), before: name(real[0]), after: name(real[1]) };
}

// ---- all 2^32 inputs of a one-variable rule: float rounding, and constant multiplication, which defeats a small SAT solver
const loop = (before, after) => { // (first, count) -> index of the first difference or -1
  const L = i => X('i32', i), x = typesOf(before)[0] === 'f32' ? U('f32.reinterpret_i32', L(3)) : L(3), put = e => e.o === 'l' ? x : { ...e, ...(e.a?.o && { a: put(e.a) }), ...(e.b?.o && { b: put(e.b) }), ...(e.c?.o && { c: put(e.c) }) }, F = id => ({ o: 'l', t: 'f32', id }), bits = (e, id) => e.t === 'f32' ? U('i32.reinterpret_f32', F(id)) : L(id), T = before.t, base = T === 'f32' ? 5 : 7;
  const bothNaN = T === 'f32' ? B('i32.and', B('f32.ne', F(5), F(5)), B('f32.ne', F(6), F(6))) : C('i32', 0);
  return { name: 'f', params: 2, locals: ['i32', 'i32', 'i32', 'i32', 'i32', 'f32', 'f32', 'i32', 'i32'], results: ['i32'], body: [{ o: 'for', v: 2, lo: C('i32', 0), hi: L(1), brk: 0, cont: 1, body: [{ o: 'set', id: 3, e: B('i32.add', L(0), L(2)) }, { o: 'set', id: base, e: put(before) }, { o: 'set', id: base + 1, e: put(after) }, { o: 'if', c: B('i32.and', B('i32.ne', bits(before, base), bits(after, base + 1)), U('i32.eqz', bothNaN)), th: [{ o: 'ret', es: [L(2)] }], el: [] }] }, { o: 'ret', es: [C('i32', -1)] }] };
};
const CHUNK = 2 ** 30; // four chunks cover every bit pattern
if (!isMainThread && workerData?.exhaustive) { const { rules, part } = workerData; parentPort.postMessage(rules.map(([p, q]) => { const f = loop(p, q), r = new WebAssembly.Instance(new WebAssembly.Module(encode({ funcs: [f], exports: { f } }, { memBytes: 16 }))).exports.f((part * CHUNK) | 0, CHUNK); return r < 0 ? null : (part * CHUNK + r) >>> 0; })); }
const exhaustive = async rules => { const parts = await Promise.all([0, 1, 2, 3].map(part => new Promise((ok, no) => { const w = new Worker(new URL(import.meta.url), { workerData: { exhaustive: true, rules, part } }); w.once('message', ok); w.once('error', no); }))); return rules.map((_, i) => parts.map(p => p[i]).find(x => x !== null) ?? null); };

// Proves before == after for all inputs. `given` restricts the inputs. A division outside its domain traps, and a trap equals only a trap.
export async function checkRules(rules) {
  const out = [], floats = [];
  for (const [k, { name, before, after, given, scan }] of rules.entries()) {
    const ts = typesOf(before); if (scan || before.t === 'f32' || ts.includes('f32')) { if (ts.length !== 1 || given) throw new Error('scanned rules take one variable: ' + name); floats.push([k, before, after]); out[k] = { name, how: 'all 2^32 inputs' }; continue; }
    const L = createLogic(), v = ts.map(t => L.sym(t)), or = (a, b) => L.mk('i32.or', 'i32', a, b), and = (a, b) => L.mk('i32.and', 'i32', a, b), I = n => L.con('i32', n), traps = [];
    const term = (e, note) => { if (e.o === 'c') return I(bitsOf(e.t, e.v)); if (e.o === 'l') return v[e.id]; const a = kids(e).map(x => term(x, note)); if (e.o === 'sel') return L.raw('sel', e.t, a[2], a[0], a[1]); if (/div_s|rem_s/.test(e.op)) note.push(L.mk('i32.eq', 'i32', a[1], I(0)), ...(e.op === 'i32.div_s' ? [and(L.mk('i32.eq', 'i32', a[0], I(-2147483648)), L.mk('i32.eq', 'i32', a[1], I(-1)))] : [])); return L.raw(e.op, e.t, ...a); };
    const t1 = [], t2 = [], p = term(before, t1), q = term(after, t2), trap1 = t1.reduce(or, I(0)), trap2 = t2.reduce(or, I(0)), good = and(L.raw('i32.eq', 'i32', trap1, trap2), or(trap1, L.raw('i32.eq', 'i32', p, q)));
    const r = L.prove(good, given ? [term(given, [])] : []); out[k] = { name, how: 'solver', proved: r.proved, steps: L.stats.steps }; if (r.witness) out[k].witness = confirm(before, after, v.map(x => r.witness.get(x) ?? 0));
  }
  const todo = new Map(); // boundary values first, then every input; the same rule is scanned once
  for (const [k, p, q] of floats) { const t = typesOf(p)[0], bad = EDGE[t].map(v => bitsOf(t, v)).find(x => confirm(p, q, [x])); if (bad !== undefined) Object.assign(out[k], { proved: false, witness: confirm(p, q, [bad]) }); else { const n = `${text(p)} ${text(q)}`; todo.has(n) ? todo.get(n).push([k, p, q]) : todo.set(n, [[k, p, q]]); } }
  if (todo.size) (await exhaustive([...todo.values()].map(([[, p, q]]) => [p, q]))).forEach((bad, i) => { for (const [k, p, q] of [...todo.values()][i]) { out[k].proved = bad === null; if (bad !== null) out[k].witness = confirm(p, q, [bad]); } });
  return out;
}

// ---- what the optimizer's folder actually does
const EDGE = { i32: [0, 1, -1, 2, 3, 31, -2147483648, 2147483647], f32: [0, -0, 1, -1, 0.5, Infinity, -Infinity, NaN, 1.401298464324817e-45, 3.4028234663852886e38, 16777216, -2147483648, 2147483648] };
export function folderRewrites() {
  const rules = [], constants = [], seen = new Set(), add = e => { const r = foldE(e); if (r === e) return; if (!typesOf(e).length) { constants.push([e, r]); return; } const name = `${text(e)} -> ${text(r)}`; if (!seen.has(name)) { seen.add(name); rules.push({ name, before: e, after: r }); } };
  for (const op of Object.keys(SEM)) {
    const t = argType(op), x = X(t), y = X(t, 1), c = EDGE[t].map(v => C(t, v));
    if (SEM[op].length === 1) { [x, ...c].forEach(a => add(U(op, a))); for (const q of Object.keys(SEM)) if (SEM[q].length === 2 && resType(q) === t && argType(q) === 'i32') add(U(op, B(q, X('i32'), X('i32', 1)))); continue; }
    for (const [a, b] of [[x, y], [x, x], ...c.flatMap(k => [[x, k], [k, x]]), ...c.flatMap(k => c.map(m => [k, m]))]) add(B(op, a, b));
  }
  for (const c of EDGE.i32) add(sel(C('i32', c), X('i32'), X('i32', 1))); add(sel(X('i32', 2), X('i32'), X('i32')));
  const wrong = constants.filter(([e, r]) => differs(e.t, run(e, []), run(r, []))); return { rules, constants: constants.length, wrong: wrong.map(([e, r]) => `${text(e)} -> ${text(r)}`) };
}

// ---- identities the validator itself relies on when it normalizes terms (logic.mjs, mk)
const i = X('i32'), j = X('i32', 1), f = X('f32'), k0 = C('i32', 0), k1 = C('i32', 1), rule = (before, after, extra) => ({ name: `${text(before)} -> ${text(after)}`, before, after, ...extra });
// lib/noise.wl hashes the corners of a lattice cell by stepping one product: (n + d) * k = n * k + d * k in wrapping arithmetic.
export const NOISE = { k: 374761393, STEP_X: 1619, STEP_Y: 31337, STEP_Z: 6971 };
const step = (d, k) => rule(B('i32.mul', B('i32.add', i, C('i32', d)), C('i32', k)), B('i32.add', B('i32.mul', i, C('i32', k)), C('i32', Math.imul(d, k))), { scan: true });
export const LEMMAS = [...[NOISE.STEP_X, NOISE.STEP_Y, NOISE.STEP_Z].flatMap(d => [step(1, d), step(d, NOISE.k)]), ...['i32.add', 'i32.or', 'i32.xor'].flatMap(op => [rule(B(op, i, k0), i), rule(B(op, k0, i), i)]), rule(B('i32.sub', i, k0), i), rule(B('i32.mul', i, k1), i), rule(B('i32.mul', k1, i), i), rule(B('i32.mul', i, k0), k0), rule(B('i32.mul', k0, i), k0), rule(sel(X('i32', 2), i, i), i),
  ...Object.entries({ eq: 'ne', ne: 'eq', lt_s: 'ge_s', ge_s: 'lt_s', gt_s: 'le_s', le_s: 'gt_s' }).map(([a, b]) => rule(U('i32.eqz', B('i32.' + a, i, j)), B('i32.' + b, i, j))), rule(B('f32.mul', f, C('f32', 1)), f), rule(B('f32.mul', C('f32', 1), f), f), rule(B('f32.div', f, C('f32', 1)), f), rule(B('f32.sub', f, C('f32', 0)), f)];

// ---- deliberately wrong rules. Every one must be rejected with a witness; the first three are the bug this checker was built for.
const div = B('i32.div_s', i, j);
export const UNSOUND = [{ ...rule(B('i32.mul', div, k0), k0), given: B('i32.ne', j, k0) }, { ...rule(B('i32.mul', div, k0), k0), name: 'the same without knowing y != 0' }, rule(sel(k1, k0, div), k0), rule(B('i32.div_s', i, C('i32', -1)), B('i32.sub', k0, i)), rule(B('i32.div_s', i, C('i32', 2)), B('i32.shr_s', i, k1)), rule(B('i32.gt_s', B('i32.add', i, k1), i), k1),
  { name: 'drop `check x in 0..16` when only x < 16 is known', before: B('i32.lt_u', i, C('i32', 16)), after: k1, given: B('i32.lt_s', i, C('i32', 16)) }, rule(B('f32.add', f, C('f32', 0)), f), rule(B('f32.mul', f, C('f32', 0)), C('f32', 0)), rule(B('f32.eq', f, f), k1), rule(B('f32.max', f, C('f32', 0)), sel(B('f32.gt', f, C('f32', 0)), f, C('f32', 0)))];
