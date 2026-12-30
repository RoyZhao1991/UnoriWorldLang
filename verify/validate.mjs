// Translation validation: walks the unoptimized IR `A` and the optimized IR `B` of one program together and proves that B does what A does:
// the same stores, calls, traps and returns in the same order with equal operands, and every check missing from B can never fail in A.
// It knows nothing about how the optimizer works and ignores its labels. Anything it cannot show is an error: missing knowledge refuses
// good code. That it accepts no bad code rests on this file being right; it is tested, not itself proved. Scope and assumptions: docs/IR.md.
import { createLogic } from './logic.mjs';
import { bitsOf } from './sem.mjs';

class Mismatch extends Error { constructor(msg, site, witness) { super(msg); this.site = site; this.witness = witness; } }
const CHECKS = ['chk', 'nz', 'ovf'], LISTS = ['th', 'el', 'body'];
const each = (list, f) => { for (const s of list) { f(s); for (const k of LISTS) if (s[k]) each(s[k], f); } };

export function validate(A, B, { budget } = {}) {
  const L = createLogic({ budget }), { con, sym, ld, mk, prove } = L, I = v => con('i32', v), rec = new Map(); let mems = 0, log = [];
  const note = (site, what) => log.push([site, what]), i32 = (op, a, b) => mk('i32.' + op, 'i32', a, ...(b ? [b] : [])), not = c => i32('eqz', c), both = (a, b) => i32('and', truth(a), truth(b)), truth = c => /^i32\.(eqz|eq|ne|[lg][te]_[su])$|^f32\.([lg][te]|eq|ne)$/.test(c.op) || (c.op === 'c' && c.v < 2) ? c : i32('ne', c, I(0));
  const must = (s, goal, msg, site) => { const r = prove(goal, s.pc); if (!r.proved) throw new Mismatch(msg, site, r.witness && [...r.witness].map(([x, v]) => `${x.op === 'ld' ? `load@${x.args[0].op === 'c' ? x.off : '?+' + x.off}` : x.name || 'v' + x.id} = ${x.t === 'i32' ? v | 0 : '0x' + v.toString(16)}`).join(', ')); };

  // ---- facts about A's code
  const memo = (f, pending = false, m = new Map()) => x => { if (!m.has(x)) { m.set(x, pending); m.set(x, f(x)); } return m.get(x); };
  const some = (list, p) => { let r = false; each(list, s => { r ||= p(s); }); return r; };
  // A back edge to an unfinished summary must not hide a later store.
  const writes = memo(f => some(f.body, writesS),true), writesS = s => s.o === 'st' || (s.o === 'call' && writes(s.fn));
  const quiet = memo(f => !some(f.body, loud)), loud = s => ['st', 'trap', 'loop'].includes(s.o) || (s.o === 'call' && !quiet(s.fn));
  const assigned = list => { const s = new Set(); each(list, x => { if (x.o === 'set') s.add(x.id); if (x.o === 'for') s.add(x.v); x.outs?.forEach(o => s.add(o)); }); return s; };
  const skip = memo(f => { skipList(f.body); return true; }), skipList = list => each(list, s => { if (CHECKS.includes(s.o) || s.o === 'trap') note(s.site, 'unreachable'); });

  // ---- a call in A whose callee was inlined in B: the callee's body with fresh locals, all starting at zero
  let typesA; const expansions = new Map();
  function expand(c, labels) {
    if (expansions.has(c)) return expansions.get(c); const f = c.fn, base = typesA.length, end = labels.next++; f.locals.forEach(t => typesA.push(t)); let jumps = 0; const lab = new Map(), relabel = l => { if (!lab.has(l)) lab.set(l, labels.next++); return lab.get(l); };
    const re = e => e.o === 'l' ? { ...e, id: e.id + base } : { ...e, ...(e.a?.o && { a: re(e.a) }), ...(e.b?.o && { b: re(e.b) }), ...(e.c?.o && { c: re(e.c) }) };
    const copy = (list, tail) => list.flatMap((s, i) => {
      const last = tail && i === list.length - 1;
      if (s.o === 'ret') { if (!last) jumps++; return [{ o: 'multi', ids: c.outs, es: s.es.map(re) }, ...(last ? [] : [{ o: 'br', lab: end }])]; }
      const n = { ...s }; for (const k of ['e', 'a', 'c', 'lo', 'hi', 'i', 'b']) if (n[k]?.o) n[k] = re(n[k]); if (n.args) { n.args = n.args.map(re); n.depth = (c.depth ?? 0) + 1; }
      if (s.o === 'set') n.id += base; if (s.o === 'for') n.v += base; if (n.outs) n.outs = n.outs.map(o => o + base); for (const k of ['brk', 'cont', 'lab']) if (n[k] !== undefined) n[k] = relabel(n[k]);
      for (const k of LISTS) if (n[k]) n[k] = copy(n[k], last && s.o === 'if'); return [n];
    });
    const body = copy(f.body, true), pre = { o: 'enter', ids: f.locals.map((_, i) => base + i), es: c.args, n: f.params }, r = jumps ? [pre, { o: 'block', lab: end, body }] : [pre, ...body]; expansions.set(c, r); return r;
  }

  // ---- symbolic states: s.a and s.b hold the value of every local, s.pc what is known to be true, s.mem the version of memory
  // For the duration of a loop, a direct word below every possible store
  // still has its entry version. Derive this only from A, including callees.
  // Wasm adds its unsigned address and immediate offset without wrapping.
  let prefix;
  const unchangedBytes=memo(list=>{
    const pending=[list],seen=new Set();
    let end=A.memBytes??0;
    while(pending.length)each(pending.pop(),x=>{
      if(x.o==='st')end=Math.min(end,x.off);
      if(x.o==='call'&&!seen.has(x.fn)){
        seen.add(x.fn);
        pending.push(x.fn.body);
      }
    });
    return end;
  });
  const zero = t => con(t, 0), copyS = s => ({ a: s.a.slice(), b: s.b.slice(), pc: s.pc.slice(), mem: s.mem }), withPc = (s, c) => { const n = copyS(s); n.pc.push(truth(c)); return n; };
  function value(e, s, env, types) {
    const go = x => value(x, s, env, types);
    switch (e.o) {
      case 'c': return con(e.t, bitsOf(e.t, e.v));
      case 'l': {
        let r=env[e.id]??zero(types[e.id]);
        // Interned predicates only. Never infer a condition from e.g.
        // equal-looking comparisons on different versions of memory.
        while(r.op==='sel'){
          const [c,y,n]=r.args;
          if(s.pc.includes(truth(c)))r=y;
          else if(s.pc.includes(not(c)))r=n;
          else break;
        }
        return r;
      }
      case 'ld': {
        const addr=go(e.a);
        let version=s.mem;
        if(addr.op==='c'&&addr.v===0&&(e.t==='i32'||e.t==='f32')&&e.off>=0){
          // An inner loop may leave more bytes unchanged than its parent.
          // Use the oldest entry that covers the complete word.
          for(let p=prefix;p&&e.off+4<=p.end;p=p.outer)version=p.mem;
        }
        return ld(e.t,version,addr,e.off);
      }
      case 'sel': return mk('sel', e.t, go(e.c), go(e.a), go(e.b)); case 'u': return mk(e.op, e.t, go(e.a));
      case 'b': { const a = go(e.a), b = go(e.b); if (e.op === 'i32.div_s' || e.op === 'i32.rem_s') { must(s, nonzero(b), 'a division is evaluated where its divisor may be zero', e.g?.[0]); if (e.op === 'i32.div_s') must(s, fits(a, b), 'a division is evaluated where it may overflow', e.g?.[1]); } return mk(e.op, e.t, a, b); }
    }
    throw new Mismatch('unknown expression ' + e.o);
  }
  const nonzero = b => i32('ne', b, I(0)), fits = (a, b) => i32('or', i32('ne', a, I(0x80000000)), i32('ne', b, I(-1)));
  const condition = (c, v) => c.o === 'chk' ? i32('lt_u', v(c.i), I(c.n)) : c.o === 'nz' ? nonzero(v(c.e)) : fits(v(c.a), v(c.b));
  function equal(x, y, s) { if (x === y) return true; if (x.t !== y.t) return false; if (x.t === 'i32' && prove(i32('eq', x, y), s.pc).proved) return true; return x.op === y.op && x.op !== 'sym' && x.op !== 'c' && x.args.length === y.args.length && x.mem === y.mem && x.off === y.off && x.args.every((p, i) => equal(p, y.args[i], s)); }
  const address = (a, off) => a.op === 'c' ? [I(0), off + a.v] : [a, off];
  const sameAddr = (p, q, s) => p[1] === q[1] ? equal(p[0], q[0], s) : false;

  function merge(c, x, y, n0) { // after an if on c
    if (!x || !y) return x ?? y; const m = { a: [], b: [], pc: x.pc.slice(0, n0), mem: x.mem === y.mem ? x.mem : ++mems }, sel = (p, q, t) => p === q ? p : mk('sel', (p ?? q).t, c, p ?? zero(t((p ?? q).t)), q ?? zero(t((p ?? q).t)));
    for (const k of ['a', 'b']) for (let i = 0; i < Math.max(x[k].length, y[k].length); i++) m[k][i] = sel(x[k][i], y[k][i], t => t);
    x.pc.slice(n0 + 1).forEach(p => m.pc.push(i32('or', truth(not(c)), p))); y.pc.slice(n0 + 1).forEach(p => m.pc.push(i32('or', truth(c), p))); return m;
  }
  const slots = (la, lb) => [...[...la].map(i => ['a', i]), ...[...lb].map(i => ['b', i])], typeAt = ([k, i], tb) => (k === 'a' ? typesA : tb)[i], at = (s, [k, i], tb) => s[k][i] ?? zero(typeAt([k, i], tb));
  const group = (vars, key) => { const m = new Map(); for (const v of vars) { const k = key(v); m.has(k) ? m.get(k).push(v) : m.set(k, [v]); } return [...m.values()]; };
  function havoc(s, classes, tb) { for (const c of classes) { const v = sym(typeAt(c[0], tb)); for (const [k, i] of c) s[k][i] = v; } return s; }
  function gather(s, exits, vars, tb, wrote) { // join several exits: locals that agree in every exit get one unknown value
    if (!exits.length) return null; if (exits.length === 1) return { ...copyS(exits[0]), pc: exits[0].pc.slice() }; const m = copyS(s); if (wrote) m.mem = ++mems; return havoc(m, group(vars, v => typeAt(v, tb) + exits.map(e => at(e, v, tb).id).join()), tb);
  }

  // A pure conditional preparation can be represented as a sequence of
  // local selects. Admit no stores, calls, checks or control flow other
  // than ifs. Check both arms without assuming a particular input.
  function total(e){
    if(!['l','c','u','b','sel'].includes(e.o)||e.g?.length||e.op==='i32.div_s'||e.op==='i32.rem_s')
      throw new Mismatch('nonlocal or guarded conditional preparation');
    for(const arg of [e.a,e.b,e.c])if(arg?.o)total(arg);
  }
  function beforeLoop(q,s,tb) {
    const t=copyS(s), el=copyS(s);
    total(q.c);
    const c=value(q.c,s,s.b,tb);
    for(const [body,branch] of [[q.th,t],[q.el,el]]){
      for(const x of body){
        if(x.o==='set'){
          total(x.e);
          branch.b[x.id]=value(x.e,branch,branch.b,tb);
        }
        else if(x.o==='if')beforeLoop(x,branch,tb);
        else throw new Mismatch('effectful conditional preparation');
      }
    }
    for(let i=0;i<Math.max(t.b.length,el.b.length);i++){
      if(t.b[i]!==el.b[i])s.b[i]=mk('sel',tb[i],c,t.b[i]??zero(tb[i]),el.b[i]??zero(tb[i]));
    }
  }
  // Runs both lists from s; `b === null` means B has no counterpart, so A may not do anything observable. Returns the state at the end, or null.
  function walk(a0, b0, s, ctx) {
    const a = a0.slice(), b = b0?.slice(), tb = ctx.tb; let i = 0, j = 0; const VA = e => value(e, s, s.a, typesA), VB = e => value(e, s, s.b, tb), here = x => `${ctx.name}: ${x}`;
    for (;;) {
      for (let q; (q = b?.[j]);) {
        if (q.o === 'set') { s.b[q.id] = VB(q.e); j++; continue; } // constant branches and loops that never run disappear on both sides alike
        if(q.o==='if'&&a[i]?.o==='for'&&b[j+1]?.o==='for'){
          beforeLoop(q,s,tb);j++;continue;
        }
        if (q.o === 'for') { const none = i32('ge_s', VB(q.lo), VB(q.hi)); if (none.op !== 'c' || !none.v) break; j++; continue; }
        const c = q.o === 'if' ? VB(q.c) : null; if (c?.op !== 'c') break; b.splice(j, 1, ...(c.v ? q.th : q.el));
      }
      const x = a[i], y = b?.[j]; if (!x) { if (y) throw new Mismatch(here(`the optimized code has an extra \`${y.o}\``), y.site); return s; }
      const twin = y?.o === x.o;
      try { switch (x.o) {
        case 'set': s.a[x.id] = VA(x.e); break;
        case 'multi': { const v = x.es.map(VA); x.ids.forEach((d, k) => { s.a[d] = v[k]; }); break; }
        case 'enter': { const v = x.es.map(VA); x.ids.forEach((d, k) => { s.a[d] = k < x.n ? v[k] : zero(typesA[d]); }); break; }
        case 'chk': case 'nz': case 'ovf': {
          const ok = condition(x, VA); if (twin && y.site === x.site && (x.o !== 'chk' || x.n === y.n) && equal(ok, condition(y, VB), s)) { note(x.site, 'retained'); j++; } else { must(s, ok, here('a check was removed but it can fail'), x.site); note(x.site, 'proved'); }
          if (ok.op === 'c' && !ok.v) return null; // always traps here, so nothing after it runs
          s.pc.push(truth(ok)); break;
        }
        case 'st': {
          if (!twin || x.t !== y.t) throw new Mismatch(here(`a store is missing or out of order (found \`${y?.o ?? 'end'}\`)`)); const p = address(VA(x.a), x.off), q = address(VB(y.a), y.off);
          if (!sameAddr(p, q, s)) throw new Mismatch(here('a store goes to a different address')); if (!equal(VA(x.e), VB(y.e), s)) throw new Mismatch(here('a store writes a different value')); s.mem = ++mems; j++; break;
        }
        case 'trap': if (!twin || x.site !== y.site) throw new Mismatch(here('a trap was lost'), x.site); note(x.site, 'retained'); return null;
        case 'ret': if (!twin || x.es.length !== y.es.length || !x.es.every((e, k) => equal(VA(e), VB(y.es[k]), s))) throw new Mismatch(here('a different value is returned')); return null;
        case 'br': { const l = ctx.labels.get(x.lab); if (b ? !twin || l.b !== y.lab : l.b !== null) throw new Mismatch(here('a jump was lost')); l.exits.push(s); return null; }
        case 'if': {
          const c = VA(x.c), pick = v => { skipList(v ? x.el : x.th); a.splice(i, 1, ...(v ? x.th : x.el)); i--; };
          if (c.op === 'c') { pick(c.v !== 0); break; } const n0 = s.pc.length;
          const run = (bt, be) => merge(c, walk(x.th, bt, withPc(s, c), ctx), walk(x.el, be, withPc(s, not(c)), ctx), n0);
          const same = twin && equal(truth(c), truth(VB(y.c)), s); let r, done = false;
          if (same) { const mark = log.length; try { r = run(y.th, y.el); j++; done = true; } catch (e) { if (!(e instanceof Mismatch) || some([x], loud)) throw e; log.length = mark; } }
          if (!done) { if (some([x], loud)) { const v = prove(truth(c), s.pc).proved ? true : prove(not(c), s.pc).proved ? false : null; if (v !== null) { pick(v); break; } } r = run(null, null); }
          if (!r) return null; s = r; break;
        }
        case 'block': {
          const matched = twin, l = { b: matched ? y.lab : null, exits: [] }; if (!matched && b && some(x.body, loud)) throw new Mismatch(here('a block was lost'));
          const start = copyS(s), end = walk(x.body, matched ? y.body : null, copyS(s), { ...ctx, labels: new Map(ctx.labels).set(x.lab, l) }); if (end) l.exits.push(end);
          s = gather(start, l.exits, slots(assignedDeep(x.body), matched ? assigned(y.body) : []), tb, matched && some(x.body, writesS)); if (!s) return null; if (matched) j++; break;
        }
        case 'for': case 'loop': {
          if (x.o === 'for') { const lo = VA(x.lo), hi = VA(x.hi), none = i32('ge_s', lo, hi); if (none.op === 'c' && none.v) { skipList(x.body); break; } }
          let r, done = false; if (twin && (x.o === 'loop' || equal(VA(x.lo), VB(y.lo), s))) { const mark = log.length; try { r = loop(x, y, s, ctx); j++; done = true; } catch (e) { if (!(e instanceof Mismatch) || some([x], loud)) throw e; log.length = mark; } }
          if (!done) r = loop(x, null, s, ctx); if (!r) return null; s = r; break;
        }
        case 'call': {
          if (twin && x.fn.name === y.fn.name && x.args.length === y.args.length && x.args.every((e, k) => equal(VA(e), VB(y.args[k]), s))) {
            pairs.push([x.fn, y.fn]); x.outs.forEach((o, k) => { const v = sym(typesA[o]); s.a[o] = v; s.b[y.outs[k]] = v; }); if (writes(x.fn)) s.mem = ++mems; j++; break;
          }
          if (x.depth > 40) throw new Mismatch(here(`a call to the recursive function ${x.fn.name} was lost`)); a.splice(i, 1, ...expand(x, ctx.next)); i--; break;
        }
        default: throw new Mismatch(here('unknown statement ' + x.o));
      } } catch (e) { if (e instanceof Mismatch && L.contradictory(s.pc)) return null; throw e; } // the difference is in code that cannot run
      i++;
    }
  }
  const assignedDeep = list => { const s = assigned(list); each(list, x => { if (x.o === 'multi' || x.o === 'enter') x.ids.forEach(d => s.add(d)); }); return s; };

  // Both loops run in lockstep. The invariant is a partition of the locals they assign into classes of equal value; it starts from the values at
  // entry and is split until every back edge preserves it.
  function loop(x, y, s, ctx) {
    const { tb } = ctx, isFor = x.o === 'for', wrote = !!y && some(x.body, writesS); // without a counterpart in B a store is refused, so memory cannot change
    if (!y && !isFor) throw new Mismatch(`${ctx.name}: a loop was lost`);
    const la = assignedDeep(x.body), lb = y ? assigned(y.body) : new Set(); if (isFor && (la.has(x.v) || (y && lb.has(y.v)))) throw new Mismatch(`${ctx.name}: the loop variable is assigned`);
    const vars = slots(la, lb), start = isFor ? value(x.lo, s, s.a, typesA) : null; let classes = group(vars, v => typeAt(v, tb) + at(s, v, tb).id);
    for (let round = 0; ; round++) {
      const mark = log.length, head = havoc(copyS(s), classes, tb); if (wrote) head.mem = ++mems; const brk = { b: y ? y.brk : null, exits: [] }, cont = { b: y ? y.cont : null, exits: [] };
      const body = copyS(head); let v; if (isFor) {
        v = sym('i32', 'loop variable'); head.a[x.v] = body.a[x.v] = v; if (y) head.b[y.v] = body.b[y.v] = v;
        const hi = value(x.hi, head, head.a, typesA); if (y && !equal(hi, value(y.hi, head, head.b, tb), head)) throw new Mismatch(`${ctx.name}: a loop has a different bound`); body.pc.push(i32('ge_s', v, start), i32('lt_s', v, hi));
      }
      const outer=prefix;
      let end;
      try{
        if(isFor&&wrote){
          const end=unchangedBytes(x.body);
          if(end>(outer?.end??0))prefix={mem:s.mem,end,outer};
        }
        end=walk(x.body,y?y.body:null,body,{...ctx,labels:new Map(ctx.labels).set(x.brk,brk).set(x.cont,cont)});
      }finally{prefix=outer;}
      const back = [...cont.exits, ...(end ? [end] : [])];
      const next = classes.flatMap(c => group(c, w => back.map(e => at(e, w, tb).id).join()));
      if (next.length > classes.length) { classes = next; log.length = mark; continue; }
      if (isFor && !brk.exits.length) { head.pc = s.pc.slice(); return head; }
      return gather(s, isFor ? [head, ...brk.exits] : brk.exits, isFor ? [...vars, ['a', x.v], ...(y ? [['b', y.v]] : [])] : vars, tb, wrote);
    }
  }

  // ---- every exported function, then every function still called from a matched call
  const pairs = [], done = new Set(), errors = []; let functions = 0;
  for (const n of Object.keys(A.exports)) B.exports[n] ? pairs.push([A.exports[n], B.exports[n]]) : errors.push(new Mismatch(`export ${n} is missing`));
  for (let p; (p = pairs.pop());) {
    const [f, g] = p; if (done.has(g)) continue; done.add(g); functions++;
    try {
      if (f.params !== g.params || f.results.join() !== g.results.join() || f.locals.slice(0, f.params).join() !== g.locals.slice(0, g.params).join()) throw new Mismatch(`${f.name}: different signature`);
      typesA = f.locals.slice(); const args = f.locals.slice(0, f.params).map((t, k) => sym(t, 'argument ' + k)), end = walk(f.body, g.body, { a: args.slice(), b: args.slice(), pc: [], mem: ++mems }, { name: f.name, tb: g.locals, labels: new Map(), next: { next: 1e6 } });
      if (end && f.results.length) throw new Mismatch(`${f.name}: no value is returned`);
    } catch (e) { if (!(e instanceof Mismatch)) throw e; errors.push(e); }
  }
  const sites = new Map(A.sites.map((_, i) => [i + 1, { retained: 0, proved: 0, unreachable: 0 }])); for (const [s, w] of log) sites.get(s)[w]++;
  return { ok: !errors.length, errors: errors.map(e => ({ message: e.message, site: e.site, witness: e.witness })), refusedSites: errors.filter(e => e.site).map(e => e.site), sites, stats: { functions, ...L.stats } };
}
