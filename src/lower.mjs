// Checked AST -> scalar typed IR. Every UnoriWorldLang value is flattened to 32-bit scalars; control flow stays structured.
// Expressions: {o:'c',t,v} const, {o:'l',t,id} local, {o:'u',op,t,a}, {o:'b',op,t,a,b}, {o:'ld',t,a,off} load, {o:'sel',t,c,a,b}.
// Statements: set, st(ore), if, for, loop, block, br, ret, call, chk (index obligation), nz (non-zero obligation), trap.
import { T, scalars, fieldOffset } from './types.mjs';
import {parameterReads} from './opt.mjs';
import {planKeySharing,emitKeySharing} from './shared-keys.mjs';

const I = v => ({ o: 'c', t: 'i32', v: v | 0 }), F = v => ({ o: 'c', t: 'f32', v: Math.fround(v) });
const U = (op, t, a) => ({ o: 'u', op, t, a }), B = (op, t, a, b) => ({ o: 'b', op, t, a, b });
const fadd = (a, b) => B('f32.add', 'f32', a, b), fsub = (a, b) => B('f32.sub', 'f32', a, b), fmul = (a, b) => B('f32.mul', 'f32', a, b), fdiv = (a, b) => B('f32.div', 'f32', a, b);
const iadd = (a, b) => B('i32.add', 'i32', a, b), imul = (a, b) => B('i32.mul', 'i32', a, b), eq = (a, b) => B('i32.eq', 'i32', a, b);
const cmp = (op, a, b) => B(op, 'i32', a, b);
const LOOP_LIMIT = 1 << 24, EVQ = 256;
const hasLoad = e => e.o === 'ld' || ['a', 'b', 'c'].some(k => e[k]?.o && hasLoad(e[k]));

export function lower(prog, { bake = false, inspectParts = false, staticCount = 0, compact = false, columns = false, streamTint = false } = {}) {
  const { core, rt } = prog, DT = Math.fround(1 / prog.program.tick_rate);
  const out = { funcs: [], sites: [], layout: {}, exports: {}, stateRange: null };
  // ---- memory layout (bytes)
  let top = 64;
  const alloc = (words, align = 16) => { top = Math.ceil(top / align) * align; const a = top; top += words * 4; return a; };
  const nk = Math.max(1, prog.keys.size), evWords = 1 + Math.max(0, ...prog.events.map(e => e.params.reduce((s, p) => s + p.ty.words, 0)));
  const isRt = s => s.rt;
  const states = prog.states.filter(s => inspectParts || !s.decl.attrs.trace);
  for (const s of states) if (isRt(s)) { s.addr = alloc(s.ty.words); out.layout[s.name] = { addr: s.addr, words: s.ty.words }; }
  if(prog.rayGeometry){
    const words=(bake?out.layout.placed:out.layout.insts).words/4;
    out.layout.ray_colors={addr:alloc(words),words};
  }
  for (const s of prog.consts) if (s.ty.k === 'array' && !(bake && s.meshSample)) s.addr = alloc(s.ty.words);
  // Host-owned layout inputs are ephemeral, outside state hashing and rewind.
  for(const b of prog.imprints??[])for(const name of Object.values(b.slots)){
    const s=prog.main.syms.get(name);
    s.addr=alloc(s.ty.words,4);
    out.layout['imprint:'+name]={addr:s.addr,words:s.ty.words};
  }
  // Measured in CSS pixels and normalized by the host before the view.
  // Separate from user state, asset data and all rewindable memory.
  for(const [i] of (prog.layoutFits??[]).entries())
    out.layout['fit:'+i]={addr:alloc(4,16),words:4};
  const uniBase = alloc(4 * Math.max(1, prog.uniforms.length)); prog.uniforms.forEach((u, i) => { u.addr = uniBase + i * 16; });
  out.layout.uniforms = { addr: uniBase, words: 4 * Math.max(1, prog.uniforms.length) };
  const stateBase = alloc(0, 16), TICKS = alloc(1, 4), RESTART = alloc(1, 4), HEAD = alloc(1, 4), TAIL = alloc(1, 4), KEYS = alloc(nk, 4), QUEUE = alloc(EVQ * evWords, 4);
  for (const s of states) if (!isRt(s)) { s.addr = alloc(s.ty.words, 4); out.layout['state:' + s.mod.name + '.' + s.name] = { addr: s.addr, words: s.ty.words, type: s.ty.name }; }
  // The validity bit and the exact last input words travel with rewind,
  // restart and state hashing, but are not author-visible storage or ports.
  const changes=new Map();
  if(prog.onChange)for(const f of prog.fns)if(f.changeInputs){
    const words=f.changeInputs.flatMap(s=>Array.from({length:s.ty.words},(_,i)=>s.addr+4*i));
    changes.set(f,{words,base:alloc(words.length+1,4)});
  }
  out.stateRange = [stateBase, top]; out.memBytes = top;
  // One-use input to init, never a second copy in the rewindable world.
  // All entries share the checked public order, not their internal offsets.
  const carry=!bake&&prog.sceneCarry;
  if(carry?.length){
    const words=1+carry.reduce((n,p)=>n+p.words,0);
    out.sceneCarry={addr:alloc(words,4),words,
      fields:carry.map(({name,type,words})=>({name,type,words}))};
  }

  // ---- function lowering
  let fn, cur, labels;
  const done = new Map(), queue = [];
  const newLocal = t => { fn.locals.push(t); return fn.locals.length - 1; };
  const L = id => ({ o: 'l', t: fn.locals[id], id });
  const emit = s => { cur.push(s); };
  const tmp = e => { if (e.o === 'c' || (e.o === 'l' && e.tmp)) return e; const id = newLocal(e.t); emit({ o: 'set', id, e }); return { ...L(id), tmp: true }; };
  const into = f => { const save = cur, body = []; cur = body; f(); cur = save; return body; };
  const site = (sp, msg) => out.sites.push({ sp, msg });      // 1-based id
  const label = () => fn.labels++;
  const ref = f => { if (!done.has(f)) { done.set(f, null); queue.push(f); } return f; };
  const callFn = (f, args) => { ref(f); const outs = scalars(f.ret).map(newLocal); emit({ o: 'call', fn: f, args, outs }); return outs.map(id => ({ ...L(id), tmp: true })); };
  // The queue can lower a caller before its callee. Defer only scratch
  // layout and the key comparison until every original function is known.
  // Argument evaluation and cold calls keep their original order.
  const pendingKeys=[],readMasks=new Map();
  function match(input,key){
    const bit=a=>a.t==='f32'?U('i32.reinterpret_f32','i32',a):a;
    function same(from,to){
      if(to-from===1)return eq(bit(input[from]),ld0(key(from)));
      const mid=(from+to)>>1;
      return B('i32.and','i32',same(from,mid),same(mid,to));
    }
    return same(0,input.length);
  }
  function memoize(e,callee,values){
    const args=values.map(tmp),ts=scalars(callee.ret);
    const table=e.relation?(out.relations??=[]):(out.solutions??=[]);
    const record={...(e.relation??e.memo),owner:fn.name};
    table.push(record);
    const slots=ts.map(t=>({o:'ld',t,a:I(0),off:0}));
    // Only compiler-generated straight-line kernels can request inlining.
    // Keep immutable scalar arguments pinned. Both branches then assign
    // the same result locals, avoiding a many-result call and an immediate
    // read-back of each newly cached value on the cold path.
    const list=e.memo?.inline&&callee.body?.body;
    const inline=list&&args.length===callee.params.length&&callee.params.every(p=>p.ty.words===1&&p.v)&&
      list.at(-1)?.k==='return'&&list.slice(0,-1).every(s=>s.k==='let'&&!s.mut);
    const ids=inline&&ts.map(newLocal);
    const bind=vs=>vs.forEach((e,i)=>emit({o:'set',id:ids[i],e}));
    function evaluate(){
      if(!inline)return callFn(callee,args);
      for(let i=0;i<args.length;i++){
        const arg=args[i],id=arg.o==='l'?arg.id:newLocal(arg.t);
        if(arg.o!=='l')emit({o:'set',id,e:arg});
        callee.params[i].v.ids=[id];
      }
      for(let i=0;i<list.length-1;i++)stmt(list[i]);
      return val(list.at(-1).e);
    }
    let result;
    const miss=into(()=>{
      result=evaluate();
      if(inline)bind(result);
    });
    const branch={o:'if',c:I(0),th:inline?into(()=>bind(slots)):[],el:miss};
    emit(branch);
    const results=inline?ids.map(L):result;
    const site={record,owner:fn,branch,callee,args,exprs:e.relation&&cur===fn.body?e.args:null,relation:e.relation};
    pendingKeys.push(site);
    site.finish=()=>{
      const input=site.compressed?site.input.filter(Boolean):site.input;
      const words=1+input.length+ts.length+(record.sharedWords??0),base=alloc(words,4);
      Object.assign(record,{base,words,inputs:input.length});
      const key=i=>base+4*(1+i);
      slots.forEach((s,i)=>{s.off=key(input.length+i);});
      const valid=cmp('i32.ne',ld0(base),I(0));
      branch.c=input.length?B('i32.and','i32',valid,match(input,key)):valid;
      // Only successful calls publish new results. Write the
      // generation last. On wrap, zero simply causes one extra miss.
      input.forEach((a,i)=>miss.push({o:'st',t:a.t,a:I(0),off:key(i),e:a}));
      results.forEach((v,i)=>miss.push({...slots[i],o:'st',e:v}));
      miss.push({o:'st',t:'i32',a:I(0),off:base,e:iadd(ld0(base),I(1))});
    };
    return inline?ids.map(id=>({...L(id),tmp:true})):slots.map(tmp);
  }
  const coreFn = n => core.syms.get(n), rtFn = n => rt.syms.get(n);
  const hasCall = list => list.some(s => s.o === 'call' || ['th', 'el', 'body'].some(k => s[k] && hasCall(s[k])));

  // operands evaluate left to right; earlier loads are pinned before a later operand's call can change state
  function multi(exprs) {
    const vals = [];
    for (const e of exprs) {
      const mark = cur.length, v = val(e);
      if (cur.length > mark && hasCall(cur.slice(mark))) {
        const pins = [];
        for (const w of vals) w.forEach((x, i) => { if (hasLoad(x)) { const id = newLocal(x.t); pins.push({ o: 'set', id, e: x }); w[i] = { ...L(id), tmp: true }; } });
        cur.splice(mark, 0, ...pins);
      }
      vals.push(v);
    }
    return vals;
  }
  function place(e) { // memory or local storage behind a name/member/index chain, or null for plain values
    if (e.k === 'name' || (e.k === 'member' && e.ref !== undefined)) {
      const s = e.ref; if (!s) return null;
      if (s.k === 'local') return { ids: s.ids, ty: s.ty };
      if (s.k === 'state' || s.k === 'imprint' || s.k === 'uniform' || (s.k === 'const' && s.ty.k === 'array')) return { a: I(0), off: s.addr, ty: s.ty };
      return null;
    }
    if (e.k === 'member') {
      if (e.swz && e.swz.length > 1) return null;
      const p = place(e.a); if (!p) return null;
      const o = e.swz ? e.swz[0] : fieldOffset(p.ty, e.name), n = e.ty.words;
      return p.ids ? { ids: p.ids.slice(o, o + n), ty: e.ty } : { a: p.a, off: p.off + o * 4, ty: e.ty, g: p.g };
    }
    if (e.k === 'index') {
      const p = place(e.a), i = tmp(val(e.i)[0]);
      const g = [...(p.g ?? []), site(e.sp, `index out of range for ${p.ty.name}`)]; emit({ o: 'chk', i, n: p.ty.n, site: g.at(-1) });
      const bytes = p.ty.el.words * 4;
      if (i.o === 'c') return { a: I(0), off: p.off + i.v * bytes, ty: e.ty, g };
      return { a: tmp(imul(i, I(bytes))), off: p.off, ty: e.ty, g };
    }
    return null;
  }
  const load = p => p.ids ? p.ids.map(L) : scalars(p.ty).map((t, i) => ({ o: 'ld', t, a: p.a, off: p.off + i * 4, g: p.g }));
  const isPlace = e => ['name', 'member', 'index'].includes(e.k);

  function val(e) {
    switch (e.k) {
      case 'int': return [I(e.v)]; case 'float': return [F(e.v)]; case 'bool': return [I(e.v ? 1 : 0)]; case 'color': return e.v.map(F);
      case 'name': case 'member': case 'index': {
        if (e.cv !== undefined) return [F(e.cv)];
        if (e.ref?.k === 'const' && e.ref.ty.k !== 'array') return val(e.ref.decl.e);
        const p = place(e); if (p) return load(p);
        const b = val(e.a); if (e.swz) return e.swz.map(i => b[i]);
        const o = fieldOffset(e.a.ty, e.name); return b.slice(o, o + e.ty.words);
      }
      case 'un': { const a = val(e.a); return a.map(x => e.op === '!' ? U('i32.eqz', 'i32', x) : x.t === 'f32' ? U('f32.neg', 'f32', x) : B('i32.sub', 'i32', I(0), x)); }
      case 'bin': return binary(e);
      case 'ifx': {
        const c = val(e.c)[0]; let va, vb; const sa = into(() => { va = val(e.a); }), sb = into(() => { vb = val(e.b); });
        if (!e.equationChoice && !sa.length && !sb.length && va.length <= 4) { const k = va.length > 1 ? tmp(c) : c; return va.map((x, i) => ({ o: 'sel', t: x.t, c: k, a: x, b: vb[i] })); }
        const ids = va.map(x => newLocal(x.t)); va.forEach((x, i) => sa.push({ o: 'set', id: ids[i], e: x })); vb.forEach((x, i) => sb.push({ o: 'set', id: ids[i], e: x }));
        emit({ o: 'if', c, th: sa, el: sb }); return ids.map(L);
      }
      case 'struct': return multi(e.vals).flat();
      case 'call': return call(e);
    }
    throw new Error('lower: ' + e.k);
  }
  function arith(op, ty, a, b, sp) { // op on flattened operands; ty is the result type
    if (a.length === 1 && b.length > 1) { const s = tmp(a[0]); a = b.map(() => s); }
    if (b.length === 1 && a.length > 1) { const s = tmp(b[0]); b = a.map(() => s); }
    return a.map((x, i) => {
      const y = b[i], f = x.t === 'f32', name = { '+': 'add', '-': 'sub', '*': 'mul', '/': f ? 'div' : 'div_s' }[op];
      if (op === '%' && f) { const p = tmp(x), q = tmp(y); return fsub(p, fmul(q, U('f32.trunc', 'f32', fdiv(p, q)))); }
      if ((op === '/' || op === '%') && !f) { // both ways a Wasm division can trap are explicit checks, so no expression can trap by itself
        const p = tmp(x), q = tmp(y), g = [site(sp, 'division by zero')]; emit({ o: 'nz', e: q, site: g[0] });
        if (op === '/') { g.push(site(sp, 'division overflow')); emit({ o: 'ovf', a: p, b: q, site: g[1] }); }
        return { ...B(op === '%' ? 'i32.rem_s' : 'i32.div_s', 'i32', p, q), g };
      }
      return B(`${x.t}.${name}`, x.t, x, y);
    });
  }
  function binary(e) {
    if (e.opfn) return callFn(e.opfn, multi([e.a, e.b]).flat());
    if (e.op === '&&' || e.op === '||') {
      const a = val(e.a)[0]; let b; const sb = into(() => { b = val(e.b)[0]; });
      if (!sb.length) return [B(e.op === '&&' ? 'i32.and' : 'i32.or', 'i32', a, b)];
      const id = newLocal('i32'); emit({ o: 'set', id, e: a }); sb.push({ o: 'set', id, e: b });
      emit(e.op === '&&' ? { o: 'if', c: L(id), th: sb, el: [] } : { o: 'if', c: L(id), th: [], el: sb }); return [L(id)];
    }
    const [a, b] = multi([e.a, e.b]), f = a[0].t === 'f32';
    const c = { '==': 'eq', '!=': 'ne', '<': f ? 'lt' : 'lt_s', '>': f ? 'gt' : 'gt_s', '<=': f ? 'le' : 'le_s', '>=': f ? 'ge' : 'ge_s' }[e.op];
    if (c) return [cmp(`${a[0].t}.${c}`, a[0], b[0])];
    const bit = { '&': 'and', '|': 'or', '^': 'xor', '<<': 'shl', '>>': 'shr_s' }[e.op];
    if (bit) return [B('i32.' + bit, 'i32', a[0], b[0])];
    return arith(e.op, e.ty, a, b, e.sp);
  }
  const sum = xs => xs.reduce((a, b) => fadd(a, b));
  const dot = (a, b) => sum(a.map((x, i) => fmul(x, b[i])));
  const fmin = (a, b) => B(a.t + '.min', a.t, a, b), fmax = (a, b) => B(a.t + '.max', a.t, a, b);
  const len = a => { const s = a.map(tmp); return U('f32.sqrt', 'f32', dot(s, s)); };
  function call(e) {
    const c = e.call;
    if (c.k === 'fn') {
      const args = multi(e.args).flat();
      if((e.relation||e.memo)&&!bake&&!inspectParts)return memoize(e,c.fn,args);
      // One dynamic batch and a single LOD in a camera-only program.
      if (compact && c.fn===rtFn('cull')) return callFn(rtFn('compact_visible'),args);
      if (compact && c.fn===rtFn('sphere_of')) return callFn(rtFn('compact_sphere'),args);
      if (!bake || !c.fn.partId) return callFn(c.fn, args);
      // Validate once at the mount site. Component-wise scales are still
      // allowed on leaves, where a descendant cannot introduce shear.
      const frame = args.slice(-10).map(tmp);
      const [x,y,z] = frame.slice(7), rotation = frame.slice(3,7);
      const valid = [cmp('f32.gt',x,F(0)), cmp('f32.eq',x,y), cmp('f32.eq',y,z),
        cmp('f32.lt',x,F(Infinity)), cmp('f32.lt',U('f32.abs','f32',fsub(dot(rotation,rotation),F(1))),F(0.0001)),
        ...frame.slice(0,3).map(v=>cmp('f32.lt',U('f32.abs','f32',v),F(Infinity)))].reduce((a,b)=>B('i32.and','i32',a,b));
      const msg = 'mount '+c.fn.name+' needs a finite position, unit rotation and uniform positive scale';
      emit({o:'if',c:valid,th:[],el:[{o:'trap',site:site(e.sp,msg)}]});
      const index = inspectParts && callFn(rtFn('begin_part'), [I(c.fn.partId), ...frame]);
      callFn(c.fn, [...args.slice(0,-10), ...frame]);
      if (inspectParts) callFn(rtFn('end_part'), index);
      return [];
    }
    if (c.k === 'conv') { const a = val(e.args[0])[0], from = e.args[0].ty; return [e.ty === T.i32 ? (from === T.f32 ? U('i32.trunc_sat_f32_s', 'i32', a) : a) : from === T.f32 ? a : U('f32.convert_i32_s', 'f32', a)]; }
    if (c.k === 'ctor') { const v = multi(e.args).flat(); if (v.length === 1 && e.ty.words > 1) { const s = tmp(v[0]); return Array(e.ty.words).fill(s); } return v; }
    const n = c.name;
    if(n==='layout_fit')return load({a:I(0),off:out.layout['fit:'+c.index].addr,ty:T.vec4});
    if (n === 'require') {
      emit({ o:'if', c:U('i32.eqz','i32',val(e.args[0])[0]), th:[{o:'trap',site:site(e.sp,e.args[1].v)}], el:[] });
      return [];
    }
    if (n === 'restart') { emit({ o: 'st', t: 'i32', a: I(0), off: RESTART, e: I(1) }); return []; }
    if (n === '$tick_seconds') return [F(DT)];
    if (n === 'now') return [fmul(U('f32.convert_i32_s', 'f32', { o: 'ld', t: 'i32', a: I(0), off: TICKS }), F(DT))];
    if (n === 'key') return [{ o: 'ld', t: 'i32', a: I(0), off: KEYS + e.slot * 4 }];
    if (n === 'len') return [I(e.cv)];
    if (n === 'print' || n === 'text') {
      const fmt = e.args.at(-1);
      const conditional = fmt.k === 'ifx' || fmt.parts.some(p => p.ids);
      const args = multi(e.args.slice(0, -1)).flat();
      const header = conditional ? args.map(tmp) : args;
      const start = () => callFn(rtFn(n === 'print' ? 'cmd_print' : 'cmd_text'), header);
      function write(f) {
        if (f.k === 'ifx') {
          emit({o:'if', c:val(f.c)[0], th:into(() => write(f.a)), el:into(() => write(f.b))});
          return;
        }
        // Evaluate only the selected format, in source order. A predicate
        // may emit a command itself. Stage scalar operands in Wasm locals
        // before opening the outer command. Keep old straight-line IR intact.
        const pending = conditional ? [] : null;
        const send = (op, values) => {
          if (pending) pending.push([op,values.map(tmp)]);
          else callFn(rtFn(op),values);
        };
        if (!pending) start();
        for (const p of f.parts) {
          if(p.row){
            const i=tmp(val(p.e)[0]);
            emit({o:'chk',i,n:p.row.n,site:site(p.row.sp,'index out of range for row labels')});
            send('cmd_lit',[iadd(i,I(p.row.base))]);
          }else if(p.options){
            const i=tmp(val(p.e)[0]);
            let id=I(p.fallback);
            // Fresh labels normally occupy a contiguous run. A single checked
            // offset then works for any number of choices. Interned, shared
            // strings can break this invariant and require the general map.
            if(p.ids.every((v,j)=>v===p.ids[0]+j)){
              const valid=B('i32.and','i32',B('i32.ge_s','i32',i,I(0)),B('i32.lt_s','i32',i,I(p.ids.length)));
              id={o:'sel',t:'i32',c:valid,a:iadd(i,I(p.ids[0])),b:id};
            }else for(let j=p.ids.length-1;j>=0;j--)id={o:'sel',t:'i32',c:eq(i,I(j)),a:I(p.ids[j]),b:id};
            send('cmd_lit',[id]);
          }else if (p.ids) send('cmd_lit',[{o:'sel',t:'i32',c:val(p.e)[0],a:I(p.ids[0]),b:I(p.ids[1])}]);
          else if (p.e) {
            const v = val(p.e);
            if (p.e.ty === T.f32) send('cmd_f32',[v[0],I(p.digits)]);
            else send('cmd_i32',v);
          } else send('cmd_lit',[I(p.id)]);
        }
        if (pending) {
          start();
          for (const [op,values] of pending) callFn(rtFn(op),values);
        }
        callFn(rtFn('cmd_end'),[]);
      }
      write(fmt);
      return [];
    }
    const A = multi(e.args), a = A[0], f = a[0].t === 'f32';
    const map1 = g => a.map(x => g(x)), zip = g => a.map((x, i) => g(x, A[1][i]));
    switch (n) {
      case 'bits': return [U('i32.reinterpret_f32', 'i32', a[0])]; case 'from_bits': return [U('f32.reinterpret_i32', 'f32', a[0])];
      case 'abs': return f ? map1(x => U('f32.abs', 'f32', x)) : [(x => fmax(x, B('i32.sub', 'i32', I(0), x)))(tmp(a[0]))];
      case 'floor': case 'ceil': case 'trunc': case 'sqrt': return map1(x => U('f32.' + n, 'f32', x));
      case 'round': return map1(x => U('f32.nearest', 'f32', x));
      case 'fract': return map1(x => { const t = tmp(x); return fsub(t, U('f32.floor', 'f32', t)); });
      case 'sign': return map1(x => { const t = tmp(x); return f ? fsub(U('f32.convert_i32_s', 'f32', cmp('f32.gt', t, F(0))), U('f32.convert_i32_s', 'f32', cmp('f32.lt', t, F(0)))) : B('i32.sub', 'i32', cmp('i32.gt_s', t, I(0)), cmp('i32.lt_s', t, I(0))); });
      case 'saturate': return map1(x => fmin(fmax(x, F(0)), F(1)));
      case 'min': return zip((x, y) => f ? fmin(x, y) : fmin(tmp(x), tmp(y))); case 'max': return zip((x, y) => f ? fmax(x, y) : fmax(tmp(x), tmp(y)));
      case 'step': return zip((edge, x) => U('f32.convert_i32_s', 'f32', cmp('f32.ge', x, edge)));
      case 'clamp': return a.map((x, i) => f ? fmin(fmax(x, A[1][i]), A[2][i]) : fmin(tmp(fmax(tmp(x), tmp(A[1][i]))), tmp(A[2][i])));
      case 'mix': { const t = A[2].map(tmp); return a.map((x, i) => { const p = tmp(x); return fadd(p, fmul(fsub(A[1][i], p), t[i] ?? t[0])); }); }
      case 'smoothstep': { const lo = tmp(a[0]), hi = tmp(A[1][0]); return A[2].map(x => { const t = tmp(fmin(fmax(fdiv(fsub(x, lo), fsub(hi, lo)), F(0)), F(1))); return fmul(fmul(t, t), fsub(F(3), fmul(F(2), t))); }); }
      case 'dot': return [dot(a.map(tmp), A[1].map(tmp))];
      case 'length': return [len(a)]; case 'distance': return [len(zip(fsub))];
      case 'normalize': { const v = a.map(tmp), l = tmp(len(v)), k = tmp({ o: 'sel', t: 'f32', c: cmp('f32.gt', l, F(0)), a: fdiv(F(1), l), b: F(0) }); return v.map(x => fmul(x, k)); }
      case 'cross': { const p = a.map(tmp), q = A[1].map(tmp); return [0, 1, 2].map(i => { const j = (i + 1) % 3, k = (i + 2) % 3; return fsub(fmul(p[j], q[k]), fmul(p[k], q[j])); }); }
      case 'reflect': { const v = a.map(tmp), m = A[1].map(tmp), d = tmp(fmul(F(2), dot(v, m))); return v.map((x, i) => fsub(x, fmul(d, m[i]))); }
    }
    return a.map((x, i) => callFn(coreFn('m_' + n), A.length > 1 ? [x, A[1][i]] : [x])[0]); // sin, cos, pow ...
  }

  function store(p, vs) {
    if (vs.length > 1 && vs.some(v => v.o !== 'c')) vs = vs.map(tmp); // the value is complete before any word is written
    vs.forEach((v, i) => emit(p.ids ? { o: 'set', id: p.ids[i], e: v } : { o: 'st', t: v.t, a: p.a, off: p.off + i * 4, e: v, g: p.g }));
  }
  const block = b => b.body.forEach(stmt);
  function stmt(s) {
    switch (s.k) {
      case 'let': { const v = val(s.e); s.v.ids = v.map(x => newLocal(x.t)); v.forEach((e, i) => emit({ o: 'set', id: s.v.ids[i], e })); return; }
      case 'assign': {
        if (s.op === '=') { const v = val(s.e).map(x => hasLoad(x) ? tmp(x) : x), p = place(s.target); return store(p, v); }
        const v = val(s.e).map(tmp), p = place(s.target); return store(p, arith(s.op[0], s.target.ty, load(p), v, s.sp));
      }
      case 'expr': val(s.e); return;
      case 'if': { const c = val(s.c)[0]; emit({ o: 'if', c, th: into(() => block(s.a)), el: s.b ? into(() => block(s.b)) : [] }); return; }
      case 'while': {
        const brk = label(), cont = label(), n = newLocal('i32'), id = site(s.sp, `\`while\` ran more than ${LOOP_LIMIT} times`); emit({ o: 'set', id: n, e: I(0) }); labels.push([brk, cont]);
        emit({ o: 'loop', brk, cont, body: into(() => { const c = val(s.c)[0]; emit({ o: 'if', c: U('i32.eqz', 'i32', c), th: [{ o: 'br', lab: brk }], el: [] }); emit({ o: 'set', id: n, e: iadd(L(n), I(1)) }); emit({ o: 'if', c: cmp('i32.gt_s', L(n), I(LOOP_LIMIT)), th: [{ o: 'trap', site: id }], el: [] }); block(s.body); }) });
        labels.pop(); return;
      }
      case 'for': {
        const [lo, hi] = multi([s.lo, s.hi]).map(x => tmp(x[0])), v = newLocal('i32'), brk = label(), cont = label(); s.v.ids = [v]; labels.push([brk, cont]);
        emit({ o: 'for', v, lo, hi, brk, cont, body: into(() => block(s.body)) }); labels.pop(); return;
      }
      case 'break': emit({ o: 'br', lab: labels.at(-1)[0] }); return; case 'continue': emit({ o: 'br', lab: labels.at(-1)[1] }); return;
      case 'return': emit({ o: 'ret', es: s.e ? val(s.e) : [] }); return;
      case 'scene': callFn(s.fn, multi(s.vals).flat()); return;
      case 'draw': {
        const idx = s.idx ? tmp(val(s.idx)[0]) : I(0); if (s.idx) emit({ o: 'chk', i: idx, n: s.batch.mesh.count, site: site(s.sp, `mesh index out of range for ${s.batch.mesh.name}[${s.batch.mesh.count}]`) });
        const xf = val(s.at), tint = s.tint ? val(s.tint) : [1, 1, 1, 1].map(F); callFn(s.part ? rtFn(bake ? 'place_inst' : 'draw_inst') : s.fn, [iadd(I(s.batch.base), idx), ...xf, ...tint]);
        if(prog.rayGeometry){
          // The draw succeeded. Update this exact slot even when unmarked,
          // since last frame a different placement may have occupied it.
          const count=bake?out.layout.n_placed:out.layout.n_dyn, dst=out.layout.ray_colors;
          const j=tmp(iadd({o:'ld',t:'i32',a:I(0),off:count.addr},I((bake?0:staticCount)-1)));
          const id=site(s.sp,'secondary ray instance outside the draw table');
          emit({o:'chk',i:j,n:dst.words/4,site:id});
          // Automatic colour slots carry no authored RGB. Preserve the
          // source placement there before expansion, sorting and refits.
          const owner=prog.cinema?.rayMediumDepth&&s.batch.mat.decl.medium
            ? U('f32.convert_i32_s','f32',iadd(j,I(1))) : F(0);
          store({a:tmp(imul(j,I(16))),off:dst.addr,g:[id]},s.radiance?[...val(s.radiance),F(1)]:[owner,F(0),F(0),F(prog.cinema?.rayMaterials?2:0)]);
        }
        return;
      }
      case 'emit': {
        const v = multi(s.args).flat().map(tmp), i = tmp({ o: 'ld', t: 'i32', a: I(0), off: TAIL }); emit({ o: 'chk', i, n: EVQ, site: site(s.sp, `more than ${EVQ} events queued in one tick`) });
        const a = tmp(imul(i, I(evWords * 4))); emit({ o: 'st', t: 'i32', a, off: QUEUE, e: I(s.ev.id) }); v.forEach((x, k) => emit({ o: 'st', t: x.t, a, off: QUEUE + 4 + k * 4, e: x }));
        emit({ o: 'st', t: 'i32', a: I(0), off: TAIL, e: iadd(i, I(1)) }); return;
      }
    }
  }
  function track(f) { // piecewise function of t; keys inside one cut group interpolate, `cut` starts a new group
    const ks = f.track.keys, mode = f.track.mode, t = L(0), V = k => val(k.v).map(tmp);
    const leaf = i => { // key i is the last key at or before t
      const a = ks[i], b = ks[i + 1]; if (!b || b.cut || mode === 'step') return emit({ o: 'ret', es: val(a.v) });
      let u = tmp(fdiv(fsub(t, F(a.t)), F(b.t - a.t))); if (!i) u = tmp(fmax(u, F(0))); const p = V(a), q = V(b);
      if (mode === 'smooth') u = tmp(fmul(fmul(u, u), fsub(F(3), fmul(F(2), u))));
      if (f.ret === T.quat) return emit({ o: 'ret', es: callFn(coreFn('slerp'), [...p, ...q, u]) });
      if (mode !== 'spline') return emit({ o: 'ret', es: p.map((x, k) => fadd(x, fmul(fsub(q[k], x), u))) });
      const prev = !a.cut && ks[i - 1], nxt = ks[i + 2] && !ks[i + 2].cut && ks[i + 2], h = b.t - a.t, P = prev && V(prev), N = nxt && V(nxt); // Catmull-Rom with uneven key spacing
      const u2 = tmp(fmul(u, u)), u3 = tmp(fmul(u2, u)), h01 = tmp(fsub(fmul(F(3), u2), fmul(F(2), u3))), h10 = tmp(fadd(fsub(u3, fmul(F(2), u2)), u)), h11 = tmp(fsub(u3, u2));
      emit({ o: 'ret', es: p.map((x, k) => {
        const d = tmp(fsub(q[k], x)), m0 = P ? fmul(fsub(q[k], P[k]), F(h / (b.t - prev.t))) : d, m1 = N ? fmul(fsub(N[k], x), F(h / (nxt.t - a.t))) : d;
        return sum([x, fmul(d, h01), fmul(m0, h10), fmul(m1, h11)]);
      }) });
    };
    const tree = (lo, hi) => { if (lo === hi) return leaf(lo); const m = (lo + hi + 1) >> 1; emit({ o: 'if', c: cmp('f32.lt', t, F(ks[m].t)), th: into(() => tree(lo, m - 1)), el: into(() => tree(m, hi)) }); };
    tree(0, ks.length - 1);
  }
  function func(name, params, results, f) {
    fn = { name, params: params.length, locals: [...params], results, body: [], labels: 0 }; labels = []; cur = fn.body; f(params.map((_, i) => L(i))); out.funcs.push(fn); return fn;
  }
  function user(f) {
    const ps = f.params.flatMap(p => scalars(p.ty));
    const g = func(`${f.mod.name}.${f.name}`, ps, scalars(f.ret), () => {
      let k = 0; for (const p of f.params) { const n = p.ty.words; if (p.v) p.v.ids = Array.from({ length: n }, (_, i) => k + i); k += n; }
      if(changes.has(f)){
        const {words,base}=changes.get(f);
        // Equality here is equality of representations, including signed
        // zero and NaN payloads. A balanced tree bounds expression depth.
        const old=i=>base+4*(i+1);
        function same(lo,hi){
          if(hi-lo===1)return eq(ld0(words[lo]),ld0(old(lo)));
          const mid=(lo+hi)>>1;
          return B('i32.and','i32',same(lo,mid),same(mid,hi));
        }
        const clean=B('i32.and','i32',ld0(base),same(0,words.length));
        emit({o:'if',c:clean,th:[{o:'ret',es:[]}],el:[]});
        // The wrapper commits on normal completion, even for early returns.
        // A trapped body cannot publish a successful observation.
        st0(base,0);
        callFn({...f,name:f.name+'$update',changeInputs:null},[]);
        words.forEach((off,i)=>emit({o:'st',t:'i32',a:I(0),off:old(i),e:ld0(off)}));
        st0(base,1);
      }else f.track ? track(f) : block(f.body);
    });
    g.src = f; done.set(f, g);
  }
  function initStorage(s) {
    if (s.decl.attrs.baked) return;
    const e = s.decl.e, el = s.ty.k === 'array' ? s.ty.el.words * 4 : 0;
    if (s.ty.k==='array' && e.ref?.k==='const') {
      // The allocations never overlap. Copy words so even signed zero and
      // packed vector fields survive unchanged, without unrolling a table.
      const i=newLocal('i32');
      emit({o:'for',v:i,lo:I(0),hi:I(s.ty.words),brk:label(),cont:label(),body:into(()=>{
        const a=tmp(imul(L(i),I(4)));
        emit({o:'st',t:'i32',a,off:s.addr,e:{o:'ld',t:'i32',a,off:e.ref.addr}});
      })});
    } else if (e.k === 'repeat') {
      const v = val(e.a).map(tmp); if (v.every(x => x.o === 'c' && Object.is(x.v, 0)) && s.rt) return; // wasm memory starts zeroed
      const i = newLocal('i32'); emit({ o: 'for', v: i, lo: I(0), hi: I(s.ty.n), brk: label(), cont: label(), body: into(() => { const a = tmp(imul(L(i), I(el))); v.forEach((x, k) => emit({ o: 'st', t: x.t, a, off: s.addr + k * 4, e: x })); }) });
    } else if (e.k === 'array') e.items.forEach((x, i) => store({ a: I(0), off: s.addr + i * el }, val(x)));
    else store({ a: I(0), off: s.addr }, val(e));
  }
  const exp = (name, params, f) => { out.exports[name] = func(name, params, [], f); };
  const internal = (name, params, f) => { const g = { name, params: [], ret: T.void }; done.set(g, func(name, params, [], f)); return g; };
  const invoke = (g, args = []) => emit({ o: 'call', fn: g, args, outs: [] });
  const on = n => prog.handlers.filter(h => h.on === n), st0 = (off, v) => emit({ o: 'st', t: 'i32', a: I(0), off, e: I(v) }), ld0 = off => ({ o: 'ld', t: 'i32', a: I(0), off });

  // batch bases must exist before any draw/place is lowered
  let nb = 0; for (const b of prog.batches) { b.base = nb; nb += b.mesh.count; } out.batchCount = nb;

  const reset = internal('reset', [], () => { [TICKS, RESTART, HEAD, TAIL].forEach(a => st0(a, 0));
    if (prog.events.length) { const i = newLocal('i32'); emit({ o: 'for', v: i, lo: I(0), hi: I(EVQ * evWords), brk: label(), cont: label(), body: into(() => emit({ o: 'st', t: 'i32', a: tmp(imul(L(i), I(4))), off: QUEUE, e: I(0) })) }); } // so a restart restores the state byte for byte
    for(const {words,base} of changes.values())for(let i=0;i<=words.length;i++)st0(base+4*i,0);
    for (const s of states) if (!isRt(s)) initStorage(s);
    if(out.sceneCarry){
      // Apply at the entry boundary, after defaults and before author code.
      // Raw word transfer preserves signed zero, bool and all 32 integer bits.
      const base=out.sceneCarry.addr;
      emit({o:'if',c:ld0(base),th:into(()=>{
        let src=base+4;
        st0(base,0);
        for(const {state,index=0,words} of carry)for(let k=0;k<words;k++){
          const off=state.addr+4*(index*words+k);
          emit({o:'st',t:'i32',a:I(0),off,e:ld0(src)});
          st0(src,0);
          src+=4;
        }
      }),el:[]});
    }
    for (const h of on('start')) callFn(h.fn, []); });
  exp('init', [], () => {
    for (const s of states) if (isRt(s)) initStorage(s);
    for (const s of prog.initialArrays) initStorage(s);
    // The view has not run yet. Never read simulation inputs during bake.
    for (const u of prog.uniforms) store({ a:I(0),off:u.addr },
      u.binding ? scalars(u.ty).map(t=>t==='f32'?F(0):I(0)) : val(u.decl.e));
    if (!bake) invoke(reset);
  });
  if (bake) {
    exp('bake_mesh', ['i32'], ([id]) => { callFn(rtFn('mesh_begin'), []); for (const m of prog.meshes) if (m.fn) emit({ o: 'if', c: B('i32.and', 'i32', cmp('i32.ge_s', id, I(m.id)), cmp('i32.lt_s', id, I(m.id + m.count))), th: into(() => callFn(m.fn, m.fn.params.length ? [B('i32.sub', 'i32', id, I(m.id))] : [])), el: [] }); });
    // The first 64 bytes are reserved. Return three scalars in scratch
    // words 1..3, leaving the failure-site word untouched.
    for (const m of prog.meshes) if (m.patch) {
      exp('sample_'+m.id, ['i32','f32','f32'], ([id,u,v]) => {
        const args = m.decl.count ? [id,u,v] : [u,v];
        store({a:I(0),off:4},callFn(m.patch,args));
      });
    }
    exp('bake_world', [], () => prog.world.forEach(w => callFn(w, [])));
  } else {
    const drain = internal('drain_events', [], () => { // FIFO; handlers may emit further events
      const brk = label(), cont = label();
      emit({ o: 'loop', brk, cont, body: into(() => {
        const h = tmp(ld0(HEAD)); emit({ o: 'if', c: eq(h, ld0(TAIL)), th: [{ o: 'br', lab: brk }], el: [] });
        const a = tmp(imul(h, I(evWords * 4))), id = tmp({ o: 'ld', t: 'i32', a, off: QUEUE }); emit({ o: 'st', t: 'i32', a: I(0), off: HEAD, e: iadd(h, I(1)) });
        for (const ev of prog.events) if (ev.handlers.length) emit({ o: 'if', c: eq(id, I(ev.id)), th: into(() => { const ts = ev.params.flatMap(p => scalars(p.ty)), v = ts.map((t, k) => tmp({ o: 'ld', t, a, off: QUEUE + 4 + k * 4 })); ev.handlers.forEach(x => callFn(x.fn, v)); }), el: [] });
      }) }); st0(HEAD, 0); st0(TAIL, 0);
    });
    // Report a language-level restart to the owner of any native captures.
    // The transient signal is outside rewindable simulation memory.
    if(prog.handlers.some(h=>h.on.startsWith('touch ')))out.touch={reset:alloc(1,4)};
    exp('tick', [], () => { for (const h of on('tick')) callFn(h.fn, [F(DT)]); if (prog.events.length) invoke(drain); emit({ o: 'st', t: 'i32', a: I(0), off: TICKS, e: iadd(ld0(TICKS), I(1)) }); emit({ o: 'if', c: ld0(RESTART), th: into(() => { if(out.touch)st0(out.touch.reset,1);invoke(reset); }), el: [] }); });
    exp('key', ['i32', 'i32'], ([k, d]) => { emit({ o: 'chk', i: k, n: nk, site: site([0, 0, 1], 'key slot') }); const a = tmp(imul(k, I(4))); emit({ o: 'if', c: eq({ o: 'ld', t: 'i32', a, off: KEYS }, d), th: [{ o: 'ret', es: [] }], el: [] }); emit({ o: 'st', t: 'i32', a, off: KEYS, e: d }); for (const h of on('key')) emit({ o: 'if', c: B('i32.and', 'i32', eq(k, I(h.slot)), eq(d, I(+h.down))), th: into(() => callFn(h.fn, [])), el: [] }); });
    exp('pointer', ['i32', 'f32', 'f32', 'f32', 'f32', 'i32'], ([k, x, y, dx, dy, b]) => ['move', 'down', 'up', 'wheel'].forEach((n, i) => { for (const h of on('pointer ' + n)) emit({ o: 'if', c: eq(k, I(i)), th: into(() => callFn(h.fn, i === 0 ? [x, y, dx, dy] : i === 3 ? [dy] : [x, y, b])), el: [] }); }));
    if(out.touch)exp('touch',['i32','i32','f32','f32','f32','f32'],([k,id,x,y,dx,dy])=>{
      ['move','down','up','cancel'].forEach((phase,i)=>{
        for(const h of on('touch '+phase))
          emit({o:'if',c:eq(k,I(i)),th:into(()=>callFn(h.fn,i===0?[id,x,y,dx,dy]:[id,x,y])),el:[]});
      });
    });
    for(const t of prog.textures)if(t.paint)exp('paint_'+t.id,[],()=>callFn(t.paint,[]));
    exp('view', ['f32', 'f32', 'f32'], ([alpha, w, h]) => {
      callFn(rtFn('view_begin'), [w, h]);
      for(const u of prog.viewBindings??[]){
        const [param]=u.binding.params;
        if(param)param.v.ids=[alpha.id];
        store({a:I(0),off:u.addr},val(u.decl.e));
      }
      for (const v of on('view')) callFn(v.fn, [alpha]);
      callFn(rtFn('view_end'), []);
    });
  }
  while (queue.length) user(queue.shift());
  // Meet all draw sites before inlining. A single disagreement (including
  // the sign of zero) requires a full-precision lane. Always retain the
  // canonical instance records for diagnostics, visibility and replay.
  if(columns){
    const draw=done.get(rtFn('draw_inst'));
    let values,aliases;
    function gather(list){
      for(const s of list){
        if(s.o==='call'&&s.fn===rtFn('draw_inst')){
          const xs=s.args.slice(1,streamTint?15:11);
          // A tint component can reuse a transform lane only if both
          // read the very same local at every call site, before inlining.
          if(streamTint)aliases=xs.map((x,i)=>{
            if(i<10||x.o!=='l')return i;
            const j=xs.findIndex(y=>y.o==='l'&&y.id===x.id);
            return j<10&&(!aliases||aliases[i]===j)?j:i;
          });
          values=xs.map((e,i)=>e.o==='c'&&Number.isFinite(e.v)&&
            (!values||Object.is(values[i],e.v))?e.v:null);
        }
        for(const k of ['th','el','body'])if(s[k])gather(s[k]);
      }
    }
    for(const f of out.funcs)gather(f.body);
    const lanes=values?.flatMap((v,i)=>v===null&&(!aliases||aliases[i]===i)?[i]:[]);
    if(draw&&lanes?.length&&lanes.length<=columns){
      out.stream={values,lanes,aliases,stride:out.layout.insts.words/16};
      fn=draw;cur=fn.body;
      lanes.forEach((i,j)=>callFn(rtFn('stream_lane'),[I(j),L(i+1)]));
      while(queue.length)user(queue.shift());
    }
  }
  for(const site of pendingKeys){
    const {args,callee,relation,record}=site;
    site.input=args;
    if(relation){
      const f=done.get(callee);
      if(f&&f.params===args.length){
        const mask=parameterReads(f,target=>done.get(target),readMasks);
        if(!mask)site.exprs=null;
        site.mask=mask;
        if(mask&&mask.length<args.length){
          site.input=mask.map(i=>args[i]);
          record.operands=args.length;
          record.keyLanes=mask;
        }else site.input=args.slice();
      }else site.exprs=null;
    }
  }
  const groups=out.relations&&planKeySharing(pendingKeys);
  for(const site of pendingKeys)site.finish();
  if(groups?.length)emitKeySharing(groups,{I,ld0,match,B,eq,iadd});
  out.memBytes=top;
  const walk = list => { for (const s of list) { if (s.o === 'call') s.fn = done.get(s.fn); for (const k of ['th', 'el', 'body']) if (s[k]) walk(s[k]); } };
  for (const f of out.funcs) walk(f.body);
  out.tickSeconds = DT; return out;
}
