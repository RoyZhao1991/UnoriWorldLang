// IR optimizer: inlining, constant folding, copy propagation, range proofs that discharge checks, dead code removal.
// Contract: expressions never trap or write, because every trap is an explicit statement (chk, nz, ovf, trap), so a pass may drop, fold
// or move an unused expression, but may drop a check only if it is proved or unreachable. docs/IR.md defines the semantics; verify/ checks the output.
import {truncSatI32} from './types.mjs';
import {splitCalls} from './loop-math.mjs';
const f32 = Math.fround;
const kids = ['a', 'b', 'c'];
const mapE = (e, f) => { let n = e; for (const k of kids) if (e[k]?.o) { const x = mapE(e[k], f); if (x !== e[k]) { if (n === e) n = { ...e }; n[k] = x; } } return f(n); };
const eachE = (e, f) => { f(e); for (const k of kids) if (e[k]?.o) eachE(e[k], f); };
const exprsOf = { set: ['e'], st: ['a', 'e'], if: ['c'], for: ['lo', 'hi'], chk: ['i'], nz: ['e'], ovf: ['a', 'b'] };
const CHECKS = ['chk', 'nz', 'ovf'], JUMPS = ['br', 'ret', 'trap'];
const mapS = (s, f) => { const n = { ...s }; for (const k of exprsOf[s.o] ?? []) n[k] = mapE(s[k], f); if (s.args) n.args = s.args.map(a => mapE(a, f)); if (s.es) n.es = s.es.map(a => mapE(a, f)); for (const k of ['th', 'el', 'body']) if (s[k]) n[k] = s[k].map(x => mapS(x, f)); return n; };
const eachS = (list, f) => { for (const s of list) { f(s); for (const k of ['th', 'el', 'body']) if (s[k]) eachS(s[k], f); } };
const eachExpr = (list, f) => eachS(list, s => { for (const k of exprsOf[s.o] ?? []) eachE(s[k], f); s.args?.forEach(a => eachE(a, f)); s.es?.forEach(a => eachE(a, f)); });
const size = list => { let n = 0; eachS(list, () => n++); eachExpr(list, () => n++); return n; };
export const irSize = m => m.funcs.reduce((n, f) => n + size(f.body), 0);

const C = (t, v) => ({ o: 'c', t, v });
export function foldE(e) {
  const c = x => x?.o === 'c', { a, b, op } = e;
  if (e.o === 'sel') return c(e.c) ? (e.c.v ? a : b) : e;
  if (e.o === 'u' && c(a)) switch (op) {
    case 'f32.neg': return C('f32', -a.v); case 'f32.abs': return C('f32', Math.abs(a.v)); case 'f32.sqrt': return C('f32', f32(Math.sqrt(a.v)));
    case 'f32.floor': return C('f32', Math.floor(a.v)); case 'f32.ceil': return C('f32', Math.ceil(a.v)); case 'f32.trunc': return C('f32', Math.trunc(a.v));
    case 'i32.eqz': return C('i32', +(a.v === 0)); case 'f32.convert_i32_s': return C('f32', f32(a.v));
    case 'i32.trunc_sat_f32_s': return C('i32', truncSatI32(a.v));
    default: return e;
  }
  if (e.o === 'u' && op === 'i32.eqz' && a.o === 'b' && a.op.startsWith('i32.')) { const inv = { eq: 'ne', ne: 'eq', lt_s: 'ge_s', ge_s: 'lt_s', gt_s: 'le_s', le_s: 'gt_s' }[a.op.slice(4)]; if (inv) return { ...a, op: 'i32.' + inv }; }
  if (e.o !== 'b') return e;
  if (c(a) && c(b)) {
    const x = a.v, y = b.v, k = op.slice(4);
    if (op.startsWith('f32')) {
      const r = { add: x + y, sub: x - y, mul: x * y, div: x / y, min: Math.min(x, y), max: Math.max(x, y) }[k]; if (r !== undefined) return C('f32', f32(r));
      return C('i32', +{ lt: x < y, gt: x > y, le: x <= y, ge: x >= y, eq: x === y, ne: x !== y }[k]);
    }
    if ((k === 'div_s' || k === 'rem_s') && (y === 0 || y === -1)) return e;
    const r = { add: x + y, sub: x - y, mul: Math.imul(x, y), div_s: Math.trunc(x / (y || 1)), rem_s: x % (y || 1), and: x & y, or: x | y, xor: x ^ y, shl: x << y, shr_s: x >> y, min: Math.min(x, y), max: Math.max(x, y), lt_s: +(x < y), gt_s: +(x > y), le_s: +(x <= y), ge_s: +(x >= y), eq: +(x === y), ne: +(x !== y) }[k];
    return r === undefined ? e : C('i32', r | 0);
  }
  // identities that hold for every IEEE value, including NaN and signed zero
  if (op === 'f32.mul' && c(b) && b.v === 1) return a; if (op === 'f32.mul' && c(a) && a.v === 1) return b;
  if (op === 'f32.div' && c(b) && b.v === 1) return a; if (op === 'f32.sub' && c(b) && Object.is(b.v, 0)) return a;
  if ((op === 'i32.add' || op === 'i32.sub' || op === 'i32.or' || op === 'i32.xor') && c(b) && b.v === 0) return a; if ((op === 'i32.add' || op === 'i32.or') && c(a) && a.v === 0) return b;
  if (op === 'i32.mul' && c(b) && b.v === 1) return a; if (op === 'i32.mul' && c(a) && a.v === 1) return b;
  if (op === 'i32.mul' && ((c(b) && b.v === 0) || (c(a) && a.v === 0))) return C('i32', 0);
  return e;
}
// IR sizes can exceed the host's argument limit. Preserve order without
// passing all local types or folded statements as arguments to push().
function append(target, items) {
  for (let i = 0, n = items.length; i < n; i++) target.push(items[i]);
}

const fold = (list, env, dead) => { // folds, then removes branches with constant conditions and code after a jump; removed statements go to `dead`
  const outL = [];
  for (const [i, s0] of list.entries()) {
    if (JUMPS.includes(outL.at(-1)?.o)) { dead(list.slice(i)); break; }
    const f = e => foldE(e.o === 'l' && env.has(e.id) ? env.get(e.id) : e);
    const s = { ...s0 }; for (const k of exprsOf[s.o] ?? []) s[k] = mapE(s[k], f); if (s.args) s.args = s.args.map(a => mapE(a, f)); if (s.es) s.es = s.es.map(a => mapE(a, f));
    if (s.o === 'if') { if (s.c.o === 'c') { dead(s.c.v ? s.el : s.th); append(outL, fold(s.c.v ? s.th : s.el, env, dead)); continue; } s.th = fold(s.th, env, dead); s.el = fold(s.el, env, dead); if (!s.th.length && !s.el.length) continue; }
    if (s.o === 'st' && s.a.o === 'c' && s.a.v) { s.off += s.a.v; s.a = C('i32', 0); }
    if (s.o === 'for' && s.lo.o === 'c' && s.hi.o === 'c' && s.lo.v >= s.hi.v) { dead(s.body); continue; } if (s.body) s.body = fold(s.body, env, dead);
    outL.push(s);
  }
  return outL;
};
function propagate(f, dead) {
  const defs = new Map(), n = id => defs.get(id) ?? 0;
  for (let i = 0; i < f.params; i++) defs.set(i, 1);
  eachS(f.body, s => { if (s.o === 'set') defs.set(s.id, n(s.id) + 1); if (s.o === 'for') defs.set(s.v, n(s.v) + 2); s.outs?.forEach(o => defs.set(o, n(o) + 1)); });
  const env = new Map(); eachS(f.body, s => { if (s.o === 'set' && n(s.id) === 1 && (s.e.o === 'c' || (s.e.o === 'l' && n(s.e.id) === 1))) env.set(s.id, s.e); });
  for (const [k, v0] of env) { let v = v0; while (v.o === 'l' && env.has(v.id)) v = env.get(v.id); env.set(k, v); }
  f.body = fold(f.body, env, dead);
}
// Use the same scalar IR walk as DCE. Examine operands before any
// optimization, including checks, guards, call arguments and every exit.
// A new IR form needs a known traversal before we may omit a key word.
export function parameterReads(f, lookup = () => null, cache = new Map()) {
  if (!f) return null;
  if (cache.has(f)) return cache.get(f);
  cache.set(f, null); // recursive and unresolved calls retain every lane
  let known = true;
  const used = new Set();
  const read = e => {
    if (e.o === 'l') used.add(e.id);
    else if (!['c','u','b','ld','sel'].includes(e.o)) known = false;
  };
  eachS(f.body, s => {
    if (!Object.hasOwn(exprsOf, s.o) && !['call','ret','trap','br','loop','block'].includes(s.o)) known = false;
    for (const k of exprsOf[s.o] ?? []) eachE(s[k], read);
    s.es?.forEach(e => eachE(e, read));
    if (s.args) {
      const target = s.o === 'call' && lookup(s.fn);
      const lanes = target && target.params === s.args.length ? parameterReads(target, lookup, cache) : null;
      // Only a bare local can be forwarded unchanged. Inspect the whole
      // expression otherwise, including any checks on the way to the call.
      let next = 0;
      s.args.forEach((arg,i) => {
        const needed = lanes?.[next] === i;
        if (needed) next++;
        if (!lanes || arg.o !== 'l' || needed) eachE(arg, read);
      });
    }
  });
  const lanes = known ? Array.from({length:f.params}, (_,i)=>i).filter(i=>used.has(i)) : null;
  cache.set(f, lanes);
  return lanes;
}

function dce(f) {
  for (;;) {
    const used = new Set(); eachExpr(f.body, e => { if (e.o === 'l') used.add(e.id); }); let hit = false;
    const pass = list => list.flatMap(s => {
      if (s.o === 'set' && !used.has(s.id)) { hit = true; return []; }
      if (s.o === 'call' && s.fn.pure && s.outs.every(o => !used.has(o))) { hit = true; return []; }
      const n = { ...s }; for (const k of ['th', 'el', 'body']) if (n[k]) n[k] = pass(n[k]);
      if (n.o === 'if' && !n.th.length && !n.el.length) { hit = true; return []; }
      if (n.o === 'for' && !n.body.length) { hit = true; return []; }
      return [n];
    });
    f.body = pass(f.body); if (!hit) return;
  }
}
function compact(f) { // renumber locals that survived
  const map = new Map(), locals = f.locals.slice(0, f.params); for (let i = 0; i < f.params; i++) map.set(i, i);
  const id = i => { if (!map.has(i)) map.set(i, locals.push(f.locals[i]) - 1); return map.get(i); };
  const re = e => e.o === 'l' ? { ...e, id: id(e.id) } : e;
  const go = list => list.map(s => { const n = { ...s }; if (s.o === 'set') n.id = id(s.id); if (s.o === 'for') n.v = id(s.v); if (s.outs) n.outs = s.outs.map(id); for (const k of exprsOf[s.o] ?? []) n[k] = mapE(s[k], re); if (s.args) n.args = s.args.map(a => mapE(a, re)); if (s.es) n.es = s.es.map(a => mapE(a, re)); for (const k of ['th', 'el', 'body']) if (s[k]) n[k] = go(s[k]); return n; });
  f.body = go(f.body); f.locals = locals;
}

function inline(m, limit) {
  const callers = new Map(); for (const f of m.funcs) eachS(f.body, s => { if (s.o === 'call') callers.set(s.fn, (callers.get(s.fn) ?? 0) + 1); });
  // A recursive edge sees false while the callee is open. Once the
  // callee's complete body has been replaced, its eligibility is final.
  const eligible = new Map();
  const visit = f => {
    if (eligible.has(f)) return; eligible.set(f, false);
    // expand only edits copies. The caller's body remains unchanged
    // throughout this traversal, even in nested blocks and recursive calls.
    let fits;
    const expand = list => list.flatMap(s => {
      const n = { ...s }; for (const k of ['th', 'el', 'body']) if (s[k]) n[k] = expand(s[k]);
      if (s.o !== 'call') return [n];
      visit(s.fn); const g = s.fn;
      if (!eligible.get(g) || !(fits ??= size(f.body) <= 60000)) return [n];
      const base = f.locals.length; append(f.locals, g.locals); const lab = f.labels; f.labels += g.labels + 1; const end = lab + g.labels;
      const re = e => e.o === 'l' ? { ...e, id: e.id + base } : e;
      let jumps = 0;
      const copy = (l, tail) => l.flatMap((x, i) => {
        const last = tail && i === l.length - 1;
        if (x.o === 'ret') { const tmpIds = x.es.map(e => f.locals.push(e.t) - 1); const r = [...x.es.map((e, j) => ({ o: 'set', id: tmpIds[j], e: mapE(e, re) })), ...s.outs.map((o, j) => ({ o: 'set', id: o, e: { o: 'l', t: f.locals[o], id: tmpIds[j] } }))]; if (!last) { r.push({ o: 'br', lab: end }); jumps++; } return r; }
        const y = { ...x }; if (x.o === 'set') y.id += base; if (x.o === 'for') y.v += base; if (x.outs) y.outs = x.outs.map(o => o + base);
        for (const k of ['brk', 'cont', 'lab']) if (x[k] !== undefined) y[k] = x[k] + lab;
        for (const k of exprsOf[x.o] ?? []) y[k] = mapE(x[k], re); if (x.args) y.args = x.args.map(a => mapE(a, re));
        for (const k of ['th', 'el', 'body']) if (x[k]) y[k] = copy(x[k], last && x.o === 'if'); return [y];
      });
      // locals start at zero on every call, so only parameters need setting; callee temps are always set before use
      const body = copy(g.body, true), pre = s.args.map((a, i) => ({ o: 'set', id: base + i, e: a }));
      return jumps ? [...pre, { o: 'block', lab: end, body, inlinedFrom: g.name }] : [...pre, ...body];
    });
    f.body = expand(f.body);
    const uses = callers.get(f);
    eligible.set(f, uses === 1 || (uses > 1 && size(f.body) <= limit));
  };
  m.funcs.forEach(visit);
  prune(m, () => {}); // every call still has its callee, inlined or not
}
function prune(m, dead) { // drop functions that nothing calls
  const live = new Set(), mark = f => { if (live.has(f)) return; live.add(f); eachS(f.body, s => { if (s.o === 'call') mark(s.fn); }); };
  Object.values(m.exports).forEach(mark); for (const f of m.funcs) if (!live.has(f)) dead(f.body); m.funcs = m.funcs.filter(f => live.has(f));
}
function purity(m) { // pure: no stores, checks, traps, impure calls or recursion (which can exhaust the stack); loops are bounded
  const imp = new Set(); let more = true;
  const reach = (f, seen) => { eachS(f.body, s => { if (s.o === 'call' && !seen.has(s.fn)) { seen.add(s.fn); reach(s.fn, seen); } }); return seen; };
  for (const f of m.funcs) if (reach(f, new Set()).has(f)) imp.add(f);
  while (more) { more = false; for (const f of m.funcs) if (!imp.has(f)) eachS(f.body, s => { if (!imp.has(f) && (s.o === 'st' || s.o === 'trap' || CHECKS.includes(s.o) || (s.o === 'call' && imp.has(s.fn)))) { imp.add(f); more = true; } }); }
  for (const f of m.funcs) f.pure = !imp.has(f);
}

// ---- interval analysis: discharges `chk`, `nz` and `ovf` obligations
// `env` maps a local to its range and `~local` to the local it is a copy of, so a check on one copy also narrows the others.
const both = (a, b) => [Math.max(a[0], b[0]), Math.min(a[1], b[1])], known = (id, env) => both(env.get(id) ?? FULL, env.get(env.get('~' + id)) ?? FULL);
const learn = (id, r, env) => { env.set(id, r); const from = env.get('~' + id); if (from !== undefined) env.set(from, r); };
const forget = (id, env) => { env.delete(id); env.delete('~' + id); for (const [k, v] of env) if (v === id) env.delete(k); };
const FULL = [-2147483648, 2147483647], wrap = r => r[0] < FULL[0] || r[1] > FULL[1] || Number.isNaN(r[0] + r[1]) ? FULL : r;
function range(e, env) {
  if (e.t !== 'i32') return FULL; const R = x => range(x, env);
  if (e.o === 'c') return [e.v, e.v]; if (e.o === 'l') return known(e.id, env);
  if (e.o === 'sel') { const a = R(e.a), b = R(e.b); return [Math.min(a[0], b[0]), Math.max(a[1], b[1])]; }
  if (e.o === 'u') return e.op === 'i32.eqz' ? [0, 1] : FULL;
  if (e.o !== 'b') return FULL; const k = e.op.slice(4); if (e.op.startsWith('f32') || /^(lt|gt|le|ge|eq|ne)/.test(k)) return [0, 1];
  const a = R(e.a), b = R(e.b);
  switch (k) {
    case 'add': return wrap([a[0] + b[0], a[1] + b[1]]); case 'sub': return wrap([a[0] - b[1], a[1] - b[0]]);
    case 'mul': { const p = [a[0] * b[0], a[0] * b[1], a[1] * b[0], a[1] * b[1]]; return wrap([Math.min(...p), Math.max(...p)]); }
    case 'min': return [Math.min(a[0], b[0]), Math.min(a[1], b[1])]; case 'max': return [Math.max(a[0], b[0]), Math.max(a[1], b[1])];
    case 'and': return b[0] >= 0 ? [0, a[0] >= 0 ? Math.min(a[1], b[1]) : b[1]] : a[0] >= 0 ? [0, a[1]] : FULL;
    case 'rem_s': if (b[0] > 0) return [a[0] >= 0 ? 0 : 1 - b[1], a[1] <= 0 ? 0 : Math.min(a[1], b[1] - 1)]; return FULL;
    case 'div_s': return b[0] > 0 && a[0] >= 0 ? [Math.trunc(a[0] / b[1]), Math.trunc(a[1] / b[0])] : FULL;
    case 'shr_s': return b[0] === b[1] ? [a[0] >> b[0], a[1] >> b[0]] : FULL;
  }
  return FULL;
}
function refine(c, yes, env) { // narrow locals from a branch condition
  if (c.o === 'u' && c.op === 'i32.eqz') return refine(c.a, !yes, env);
  if (c.o !== 'b' || !c.op.startsWith('i32.')) return; const k = c.op.slice(4);
  if (k === 'and' && yes) { refine(c.a, true, env); refine(c.b, true, env); return; } if (k === 'or' && !yes) { refine(c.a, false, env); refine(c.b, false, env); return; }
  const neg = { lt_s: 'ge_s', ge_s: 'lt_s', gt_s: 'le_s', le_s: 'gt_s', eq: 'ne', ne: 'eq' }, flip = { lt_s: 'gt_s', gt_s: 'lt_s', le_s: 'ge_s', ge_s: 'le_s', eq: 'eq', ne: 'ne' };
  if (!neg[k]) return; const op = yes ? k : neg[k];
  const cut = (x, o, y) => { if (x.o !== 'l') return; const [l, h] = known(x.id, env), r = range(y, env); const n = { lt_s: [l, Math.min(h, r[1] - 1)], le_s: [l, Math.min(h, r[1])], gt_s: [Math.max(l, r[0] + 1), h], ge_s: [Math.max(l, r[0]), h], eq: [Math.max(l, r[0]), Math.min(h, r[1])], ne: r[0] === r[1] ? [l === r[0] ? l + 1 : l, h === r[0] ? h - 1 : h] : [l, h] }[o]; if (n[0] <= n[1]) learn(x.id, n, env); };
  cut(c.a, op, c.b); cut(c.b, flip[op], c.a);
}
function prove(f, proven, keep, assume) {
  const assigned = list => { const s = new Set(); eachS(list, x => { if (x.o === 'set') s.add(x.id); if (x.o === 'for') s.add(x.v); x.outs?.forEach(o => s.add(o)); }); return s; };
  const ends = l => JUMPS.includes(l.at(-1)?.o), ok = s => keep.has(s.site) ? false : (proven(s.site), true);
  const go = (list, env) => list.flatMap(s => {
    const n = { ...s }; if (assume?.has(s.site) && ok(s)) return [];
    if (s.o === 'set') { const r = range(s.e, env), from = s.e.o === 'l' && s.e.t === 'i32' ? env.get('~' + s.e.id) ?? s.e.id : s.id; forget(s.id, env); if (r[0] > FULL[0] || r[1] < FULL[1]) env.set(s.id, r); if (from !== s.id) env.set('~' + s.id, from); }
    else if (s.o === 'call') s.outs.forEach(o => forget(o, env));
    else if (s.o === 'chk') { const r = range(s.i, env); if (r[0] >= 0 && r[1] < s.n && ok(s)) return []; if (s.i.o === 'l') { const l = Math.max(0, r[0]), h = Math.min(s.n - 1, r[1]); if (l <= h) learn(s.i.id, [l, h], env); } }
    else if (s.o === 'nz') { const r = range(s.e, env); if ((r[0] > 0 || r[1] < 0) && ok(s)) return []; }
    else if (s.o === 'ovf') { const a = range(s.a, env), b = range(s.b, env); if ((a[0] > FULL[0] || b[0] > -1 || b[1] < -1) && ok(s)) return []; }
    else if (s.o === 'if') {
      const e1 = new Map(env), e2 = new Map(env); refine(s.c, true, e1); refine(s.c, false, e2); n.th = go(s.th, e1); n.el = go(s.el, e2);
      const x = ends(s.th) ? e2 : ends(s.el) ? e1 : null; const ids = new Set([...env.keys(), ...e1.keys(), ...e2.keys()]);
      for (const id of ids) { const a = (x ?? e1).get(id), b = (x ?? e2).get(id); a?.length && b?.length ? env.set(id, [Math.min(a[0], b[0]), Math.max(a[1], b[1])]) : a !== undefined && a === b ? env.set(id, a) : env.delete(id); }
    } else if (s.body) {
      const kill = assigned(s.body); if (s.o !== 'block') for (const id of kill) forget(id, env); const e = new Map(env);
      if (s.o === 'for') { const lo = range(s.lo, env), hi = range(s.hi, env); if (!kill.has(s.v) && hi[1] - 1 >= lo[0]) e.set(s.v, [lo[0], hi[1] - 1]); forget(s.v, env); }
      n.body = go(s.body, e); for (const id of kill) forget(id, env);
    }
    return [n];
  });
  f.body = go(f.body, new Map());
}

// What became of each site: retained (still a runtime check), proved (check gone, operation still there), eliminated (proved, and the
// operation itself was folded or unused) or unreachable (no copy of it can run). A site with several inlined copies takes the first that applies.
export function classify(m, proven = new Set(), guarded = new Set()) {
  const kept = new Set(), ops = guardedOps(m); for (const f of m.funcs) eachS(f.body, s => { if (CHECKS.includes(s.o) || s.o === 'trap') kept.add(s.site); });
  m.status = new Map(m.sites.map((_, i) => [i + 1, kept.has(i + 1) ? 'retained' : !proven.has(i + 1) ? 'unreachable' : guarded.has(i + 1) && !ops.has(i + 1) ? 'eliminated' : 'proved']));
}
const guardedOps = m => { const g = new Set(), add = x => x.g?.forEach(id => g.add(id)); for (const f of m.funcs) { eachS(f.body, add); eachExpr(f.body, add); } return g; };

// `keep` lists sites whose checks must stay even if this file believes it can prove them (used when independent verification refuses one).
// `passes.assume` lists sites to drop without proof: fault injection for the verifier's tests.
export function optimize(m, passes = { inline: true, fold: true, prove: true, dce: true }, keep = new Set(), loopMath=false) {
  const before = irSize(m), count = list => { let n = 0; eachS(list, s => { if (CHECKS.includes(s.o)) n++; }); return n; }, total = () => m.funcs.reduce((n, f) => n + count(f.body), 0);
  const checksBefore = total(), proven = new Set(); let gone = 0;
  if (passes.inline) inline(m, 90);
  purity(m); const copies = total(), guarded = guardedOps(m), dead = list => { gone += count(list); };
  for (let i = 0; i < 3; i++) for (const f of m.funcs) { if (passes.fold) propagate(f, dead); if (passes.prove) prove(f, id => { gone++; proven.add(id); }, keep, passes.assume); if (passes.dce) dce(f); }
  prune(m, dead); if (copies !== gone + total()) throw new Error(`optimizer lost ${copies - gone - total()} checks without a reason`);
  for (const f of m.funcs) compact(f);
  const sites=loopMath&&passes.inline&&passes.fold?splitCalls(m):[];
  classify(m, proven, guarded);
  m.stats = { irBefore: before, irAfter: irSize(m), checksBefore, checksAfter: total(), funcsAfter: m.funcs.length,
    ...(sites.length?{loopMath:sites}:{}) };
  return m;
}
