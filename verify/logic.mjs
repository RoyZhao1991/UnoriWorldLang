// Terms over 32-bit values, their translation to clauses, and `prove`, which only answers "proved" with a refutation that rup.mjs accepts.
// i32 operators, float comparisons, neg/abs/min/max are bit-precise. Rounding float arithmetic and memory loads are uninterpreted: equal
// arguments give equal results and nothing else is assumed, except on constants, which sem.mjs evaluates exactly.
import { SEM, TRAP, same } from './sem.mjs';
import { solve } from './sat.mjs';
import { checkRefutation } from './rup.mjs';

export function createLogic({ budget } = {}) {
  const table = new Map(), terms = []; let fresh = 0;
  const intern = (key, make) => { let x = table.get(key); if (!x) { x = make(); x.id = terms.push(x) - 1; table.set(key, x); } return x; };
  const con = (t, v) => { v >>>= 0; return intern(`c${t}${v}`, () => ({ op: 'c', t, v, args: [] })); };
  const sym = (t, name = '') => { const n = fresh++; return intern(`s${n}`, () => ({ op: 'sym', t, name, args: [] })); };
  const ld = (t, mem, a, off) => { if (a.op === 'c') { off += a.v; a = con('i32', 0); } return intern(`l${t},${mem},${a.id},${off}`, () => ({ op: 'ld', t, mem, off, args: [a] })); };
  const isC = (x, v) => x.op === 'c' && x.v === v >>> 0, INV = { eq: 'ne', ne: 'eq', lt_s: 'ge_s', ge_s: 'lt_s', gt_s: 'le_s', le_s: 'gt_s' };
  const plain = (op, t, ...args) => intern(op + t + args.map(a => ',' + a.id).join(''), () => ({ op, t, args }));
  // Normal forms. Each identity used here is itself proved for all inputs by verify/rules.mjs (LEMMAS).
  function mk(op, t, ...args) {
    const [a, b, c] = args;
    if (op === 'sel') return a.op === 'c' ? (a.v ? b : c) : b === c ? b : plain(op, t, ...args); // sel(cond, then, else)
    if (args.every(x => x.op === 'c')) { const v = SEM[op](...args.map(x => x.v)); return v === TRAP ? plain(op, t, ...args) : con(t, v); }
    if (op === 'i32.eqz' && a.op.startsWith('i32.') && INV[a.op.slice(4)]) return mk('i32.' + INV[a.op.slice(4)], 'i32', ...a.args);
    if (b) {
      if (['i32.add', 'i32.or', 'i32.xor'].includes(op)) { if (isC(b, 0)) return a; if (isC(a, 0)) return b; } if (op === 'i32.sub' && isC(b, 0)) return a;
      if (op === 'i32.mul') { if (isC(b, 1)) return a; if (isC(a, 1)) return b; if (isC(a, 0) || isC(b, 0)) return con('i32', 0); }
      const one = 0x3f800000; if (op === 'f32.mul') { if (isC(b, one)) return a; if (isC(a, one)) return b; } if (op === 'f32.div' && isC(b, one)) return a; if (op === 'f32.sub' && isC(b, 0)) return a;
    }
    return plain(op, t, ...args);
  }

  // ---- circuits. Literals are +-variable; variable 1 is true.
  function blast(goalFalse, hyps) {
    const T = 1, F = -1, clauses = [[T]], gates = new Map(), memo = new Map(), inputs = new Map(); let n = 1;
    const lit = () => ++n, gate = (k, f) => { let g = gates.get(k); if (!g) { g = lit(); gates.set(k, g); f(g); } return g; };
    const and = (a, b) => a === F || b === F || a === -b ? F : a === T || a === b ? b : b === T ? a : (a > b && ([a, b] = [b, a]), gate(`&${a},${b}`, g => clauses.push([-g, a], [-g, b], [g, -a, -b])));
    const or = (a, b) => -and(-a, -b), xor = (a, b) => { if (a === T) return -b; if (a === F) return b; if (b === T) return -a; if (b === F) return a; if (a === b) return F; if (a === -b) return T; let s = 1; if (a < 0) { a = -a; s = -s; } if (b < 0) { b = -b; s = -s; } if (a > b) [a, b] = [b, a]; return s * gate(`^${a},${b}`, g => clauses.push([-g, a, b], [-g, -a, -b], [g, -a, b], [g, a, -b])); };
    const mux = (c, a, b) => c === T || a === b ? a : c === F ? b : or(and(c, a), and(-c, b)), W = 32, bits = v => Array.from({ length: W }, (_, i) => (v >>> i) & 1 ? T : F), word = () => Array.from({ length: W }, lit);
    const flag = b => [b, ...Array(W - 1).fill(F)], any = x => x.reduce(or, F), not = x => x.map(b => -b);
    const plus = (a, b, c = F) => a.map((x, i) => { const y = b[i], p = xor(x, y), s = xor(p, c); c = or(and(x, y), and(c, p)); return s; });
    const eq = (a, b) => a.reduce((r, x, i) => and(r, -xor(x, b[i])), T), ltu = (a, b) => a.reduce((r, x, i) => mux(xor(x, b[i]), b[i], r), F), flip = a => [...a.slice(0, -1), -a.at(-1)], lts = (a, b) => ltu(flip(a), flip(b));
    const pick = (c, a, b) => a.map((x, i) => mux(c, x, b[i])), minus = a => plus(not(a), bits(0), T), zext = a => [...a, ...Array(W).fill(F)];
    const times = (a, b, width) => { let acc = Array(width).fill(F); for (let i = 0; i < b.length; i++) if (b[i] !== F) acc = plus(acc, Array.from({ length: width }, (_, k) => k < i || k - i >= a.length ? F : and(a[k - i], b[i]))); return acc; };
    const shift = (a, b, f) => { for (let k = 0; k < 5; k++) a = pick(b[k], f(a, 1 << k), a); return a; };
    const nan = a => and(a.slice(23, 31).reduce(and, T), any(a.slice(0, 23))), zero = a => -any(a.slice(0, 31));
    const flt = (a, b) => { const [x, y] = [a.slice(0, 31), b.slice(0, 31)], s = a[31], r = b[31]; return and(and(-nan(a), -nan(b)), and(-and(zero(a), zero(b)), mux(s, mux(r, ltu(y, x), T), mux(r, F, ltu(x, y))))); };
    const feq = (a, b) => and(and(-nan(a), -nan(b)), or(eq(a, b), and(zero(a), zero(b))));
    const divide = (a, b) => { // the unique q, r with |a| = q|b| + r and r < |b|; unconstrained when b = 0
      const x = pick(a[31], minus(a), a), y = pick(b[31], minus(b), b), q = word(), r = word(), sum = plus(times(q, y, 2 * W), zext(r)), def = any(b);
      const need = l => clauses.push([-def, l]); sum.forEach((l, i) => need(-xor(l, i < W ? x[i] : F))); need(ltu(r, y)); return [pick(xor(a[31], b[31]), minus(q), q), pick(a[31], minus(r), r)];
    };
    const go = x => { let r = memo.get(x.id); if (!r) { r = build(x); memo.set(x.id, r); } return r; };
    function build(x) {
      if (x.op === 'c') return bits(x.v); const input = () => { const w = word(); inputs.set(x, w); return w; };
      if (x.op === 'sym' || x.op === 'ld') return input();
      if (x.op === 'sel') { const c = any(go(x.args[0])); return pick(c, go(x.args[1]), go(x.args[2])); }
      const k = x.op; if (['f32.add', 'f32.sub', 'f32.mul', 'f32.div', 'f32.sqrt', 'f32.floor', 'f32.ceil', 'f32.trunc', 'f32.nearest', 'f32.convert_i32_s', 'i32.trunc_sat_f32_s'].includes(k)) return input();
      const [a, b] = x.args.map(go);
      switch (k) {
        case 'i32.eqz': return flag(-any(a)); case 'i32.eq': return flag(eq(a, b)); case 'i32.ne': return flag(-eq(a, b)); case 'i32.lt_s': return flag(lts(a, b)); case 'i32.gt_s': return flag(lts(b, a)); case 'i32.le_s': return flag(-lts(b, a)); case 'i32.ge_s': return flag(-lts(a, b)); case 'i32.lt_u': return flag(ltu(a, b)); case 'i32.ge_u': return flag(-ltu(a, b));
        case 'i32.add': return plus(a, b); case 'i32.sub': return plus(a, not(b), T); case 'i32.mul': return times(a, b, W); case 'i32.div_s': case 'i32.rem_s': { const id = `/${x.args[0].id},${x.args[1].id}`; if (!memo.has(id)) memo.set(id, divide(a, b)); return memo.get(id)[k === 'i32.div_s' ? 0 : 1]; }
        case 'i32.and': return a.map((p, i) => and(p, b[i])); case 'i32.or': return a.map((p, i) => or(p, b[i])); case 'i32.xor': return a.map((p, i) => xor(p, b[i]));
        case 'i32.shl': return shift(a, b, (v, n) => [...Array(n).fill(F), ...v.slice(0, W - n)]); case 'i32.shr_s': return shift(a, b, (v, n) => [...v.slice(n), ...Array(n).fill(v[W - 1])]);
        case 'i32.min': return pick(lts(a, b), a, b); case 'i32.max': return pick(lts(b, a), a, b);
        case 'f32.neg': return [...a.slice(0, 31), -a[31]]; case 'f32.abs': return [...a.slice(0, 31), F]; case 'i32.reinterpret_f32': case 'f32.reinterpret_i32': return a;
        case 'f32.lt': return flag(flt(a, b)); case 'f32.gt': return flag(flt(b, a)); case 'f32.eq': return flag(feq(a, b)); case 'f32.ne': return flag(-feq(a, b)); case 'f32.le': return flag(or(flt(a, b), feq(a, b))); case 'f32.ge': return flag(or(flt(b, a), feq(a, b)));
        case 'f32.min': case 'f32.max': { const less = k === 'f32.min' ? flt(a, b) : flt(b, a), both = and(zero(a), zero(b)), r = pick(less, a, b); r[31] = mux(both, k === 'f32.min' ? or(a[31], b[31]) : and(a[31], b[31]), r[31]); return pick(or(nan(a), nan(b)), bits(0x7fc00000), r); }
      }
      throw new Error('no circuit for ' + k);
    }
    for (const h of hyps) clauses.push([any(go(h))]); clauses.push([-any(go(goalFalse))]);
    return { n, clauses, inputs };
  }
  const evalTerm = (x, model, memo = new Map()) => { if (memo.has(x.id)) return memo.get(x.id); let v; if (x.op === 'c') v = x.v; else if (x.op === 'sym' || x.op === 'ld') v = model.get(x) ?? 0; else if (x.op === 'sel') v = evalTerm(evalTerm(x.args[0], model, memo) ? x.args[1] : x.args[2], model, memo); else { v = SEM[x.op](...x.args.map(y => evalTerm(y, model, memo))); if (v === TRAP) v = 0; } // outside its domain a division's value is arbitrary; whether it traps is always a separate term
    memo.set(x.id, v); return v; };
  const leaves = (() => { const memo = new Map(); return x => { let s = memo.get(x.id); if (!s) { s = new Set(x.op === 'sym' || x.op === 'ld' || x.op.startsWith('f32.') ? [x.id] : []); for (const a of x.args) for (const l of leaves(a)) s.add(l); memo.set(x.id, s); } return s; }; })();

  const stats = { queries: 0, certificates: 0, clauses: 0, steps: 0, refuted: 0, unknown: 0, ms: 0 }, cache = new Map();
  // Does `goal` (nonzero = true) follow from `hyps`? { proved: true } | { proved: false, witness } with a replayed counterexample | { proved: false }
  function prove(goal, hyps = [], all = false) {
    if (goal.op === 'c' && goal.v) return { proved: true }; if (hyps.includes(goal) || hyps.some(h => h.op === 'c' && !h.v)) return { proved: true };
    const want = new Set(leaves(goal)), used = new Set(all ? hyps : []); for (let more = !all; more;) { more = false; for (const h of hyps) if (!used.has(h) && [...leaves(h)].some(l => want.has(l))) { used.add(h); leaves(h).forEach(l => want.add(l)); more = true; } }
    const key = goal.id + ':' + [...used].map(h => h.id).sort((a, b) => a - b).join(); if (cache.has(key)) return cache.get(key);
    const t = performance.now(), { n, clauses, inputs } = blast(goal, used), r = solve(n, clauses, budget); let out = { proved: false }; stats.queries++;
    if (r === null) stats.unknown++;
    else if (!r.sat) { if (!checkRefutation(n, clauses, r.proof)) throw new Error('the solver produced an invalid certificate'); stats.certificates++; stats.clauses += clauses.length; stats.steps += r.proof.length; out = { proved: true }; }
    else { // replay the model in the executable semantics; opaque float results may make it spurious
      const model = new Map([...inputs].filter(([x]) => x.op === 'sym' || x.op === 'ld').map(([x, w]) => [x, w.reduce((v, l, i) => v | ((l > 0 ? r.model[l] : -r.model[-l]) === 1 ? 1 << i : 0), 0) >>> 0]));
      if ([...used].every(h => evalTerm(h, model)) && !evalTerm(goal, model)) { stats.refuted++; out.witness = model; } else stats.unknown++;
    }
    stats.ms += performance.now() - t; cache.set(key, out); return out;
  }
  const contradictory = hyps => hyps.length > 0 && prove(con('i32', 0), hyps, true).proved;
  return { con, sym, ld, mk, contradictory, raw: plain, prove, evalTerm, stats, blast, same };
}
