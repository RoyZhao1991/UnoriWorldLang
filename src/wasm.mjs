// IR -> WebAssembly binary. No imports: the module is self-contained and exports its memory and entry points.
const OP = { 'i32.eqz': 0x45, 'i32.eq': 0x46, 'i32.ne': 0x47, 'i32.lt_s': 0x48, 'i32.lt_u': 0x49, 'i32.gt_s': 0x4a, 'i32.le_s': 0x4c, 'i32.ge_s': 0x4e, 'i32.ge_u': 0x4f, 'f32.eq': 0x5b, 'f32.ne': 0x5c, 'f32.lt': 0x5d, 'f32.gt': 0x5e, 'f32.le': 0x5f, 'f32.ge': 0x60,
  'i32.add': 0x6a, 'i32.sub': 0x6b, 'i32.mul': 0x6c, 'i32.div_s': 0x6d, 'i32.rem_s': 0x6f, 'i32.and': 0x71, 'i32.or': 0x72, 'i32.xor': 0x73, 'i32.shl': 0x74, 'i32.shr_s': 0x75,
  'f32.abs': 0x8b, 'f32.neg': 0x8c, 'f32.ceil': 0x8d, 'f32.floor': 0x8e, 'f32.trunc': 0x8f, 'f32.nearest': 0x90, 'f32.sqrt': 0x91, 'f32.add': 0x92, 'f32.sub': 0x93, 'f32.mul': 0x94, 'f32.div': 0x95, 'f32.min': 0x96, 'f32.max': 0x97,
  'f32.convert_i32_s': 0xb2, 'i32.reinterpret_f32': 0xbc, 'f32.reinterpret_i32': 0xbe };
Object.assign(OP,{
  'i32.ctz':0x68,
  'f64.gt':0x64,'f64.neg':0x9a,'f64.sqrt':0x9f,'f64.add':0xa0,'f64.sub':0xa1,
  'f64.mul':0xa2,'f64.div':0xa3,'f64.min':0xa4,'f32.demote_f64':0xb6,
  'f64.convert_i32_s':0xb7,'f64.promote_f32':0xbb
});
const VT = { f64:0x7c, i32: 0x7f, f32: 0x7d };
const u = n => { const b = []; do { let x = n & 127; n >>>= 7; if (n) x |= 128; b.push(x); } while (n); return b; };
const sl = n => { const b = []; for (;;) { const x = n & 127; n >>= 7; if ((n === 0 && !(x & 64)) || (n === -1 && x & 64)) { b.push(x); return b; } b.push(x | 128); } };
const fbuf = new DataView(new ArrayBuffer(4)), f4 = v => { fbuf.setFloat32(0, v, true); return [0, 1, 2, 3].map(i => fbuf.getUint8(i)); };
const enc = new TextEncoder(), str = s => { const b = enc.encode(s); return [...u(b.length), ...b]; };
const TRAP_ADDR = 0;

// A missing byte becomes 0x00 (unreachable) in Uint8Array.from. Such
// a module can validate even though the original operation was lost.
function opcode(name) {
  const code = OP[name];
  if (typeof code !== 'number') throw Error('unknown Wasm opcode: ' + name);
  return code;
}

// The standalone signer appends a custom section without re-encoding the module.
export function customSectionHeader(name, length) {
  const label = str(name);
  return Uint8Array.from([0, ...u(label.length + length), ...label]);
}

export function encode(m, { data = [], custom = {}, memBytes, names = true, localPlans, customRanges, indexMath }) {
  const types = [], typeIds = new Map(), typeOf = (ps, rs) => { const k = ps.join() + '>' + rs.join(); if (!typeIds.has(k)) typeIds.set(k, types.push([0x60, ...u(ps.length), ...ps.map(t => VT[t]), ...u(rs.length), ...rs.map(t => VT[t])]) - 1); return typeIds.get(k); };
  const index = new Map(m.funcs.map((f, i) => [f, i])), tids = m.funcs.map(f => typeOf(f.locals.slice(0, f.params), f.results));
  const code = m.funcs.map(original => {
    const f=indexMath?.lowered.get(original)??original;
    const plan=f.locals.length>LOCAL_BUDGET?localPlan(f):null;
    if(plan&&localPlans)localPlans.push({name:f.name,index:index.get(original),parameters:f.params??0,
      logical:f.locals.length,physical:plan.locals.length,budget:LOCAL_BUDGET,
      fitsBudget:plan.locals.length<=LOCAL_BUDGET});
    const local=plan?id=>u(plan.slots[id]):u;
    const o = [], stack = [], w = (...b) => { for (const x of b) o.push(x); };
    const ex = e => {
      switch (e.o) {
        case 'c': e.t === 'f32' ? w(0x43, ...f4(e.v)) : w(0x41, ...sl(e.v)); return;
        case 'l': w(0x20, ...local(e.id)); return;
        case 'u': ex(e.a); e.op === 'i32.trunc_sat_f32_s' ? w(0xfc, 0) : w(opcode(e.op)); return;
        case 'b': if (e.op === 'i32.min' || e.op === 'i32.max') { ex(e.a); ex(e.b); ex(e.a); ex(e.b); w(e.op === 'i32.min' ? 0x48 : 0x4a, 0x1b); return; } ex(e.a); ex(e.b); w(opcode(e.op)); return;
        case 'ld': ex(e.a);
          if(e.t==='u8')w(0x2d,0,...u(e.off));
          else if(e.t==='u16')w(0x2f,1,...u(e.off));
          else if(e.t==='f64')w(0x2b,3,...u(e.off));
          else w(e.t === 'f32' ? 0x2a : 0x28, 2, ...u(e.off));
          return;
        case 'sel': ex(e.a); ex(e.b); ex(e.c); w(0x1b); return;
        default: throw Error('unknown Wasm expression: ' + e.o);
      }
    };
    const br = lab => w(0x0c, ...u(stack.length - 1 - stack.lastIndexOf(lab))), trap = site => w(0x41, 0, 0x41, ...sl(site), 0x36, 2, TRAP_ADDR, 0x00);
    const list = l => l.forEach(st);
    const st = s => {
      switch (s.o) {
        case 'seed':
          // memory.init reloads private scratch even if the host edited
          // the exported memory between two calls.
          w(0x41,...sl(s.offset),0x41,0,0x41,...sl(s.size),
            0xfc,8,...u(data.length+s.segment),0);return;
        case 'set': ex(s.e); w(0x21, ...local(s.id)); return;
        case 'st': ex(s.a); ex(s.e);
          if(s.t==='f64')w(0x39,3,...u(s.off));
          else w(s.t === 'f32' ? 0x38 : 0x36, 2, ...u(s.off));
          return;
        case 'if': ex(s.c); w(0x04, 0x40); stack.push('if'); list(s.th); if (s.el.length) { w(0x05); list(s.el); } w(0x0b); stack.pop(); return;
        case 'block': w(0x02, 0x40); stack.push(s.lab); list(s.body); w(0x0b); stack.pop(); return;
        case 'loop': w(0x02, 0x40); stack.push(s.brk); w(0x03, 0x40); stack.push('L' + s.cont); w(0x02, 0x40); stack.push(s.cont); list(s.body); w(0x0b); stack.pop(); w(0x0c, 0, 0x0b); stack.pop(); w(0x0b); stack.pop(); return;
        case 'for': ex(s.lo); w(0x21, ...local(s.v)); w(0x02, 0x40); stack.push(s.brk); w(0x03, 0x40); stack.push('L' + s.cont);
          w(0x20, ...local(s.v)); ex(s.hi); w(0x4e, 0x0d, 1); w(0x02, 0x40); stack.push(s.cont); list(s.body); w(0x0b); stack.pop();
          w(0x20, ...local(s.v), 0x41, 1, 0x6a, 0x21, ...local(s.v), 0x0c, 0, 0x0b); stack.pop(); w(0x0b); stack.pop(); return;
        case 'br': br(s.lab); return;
        case 'ret': s.es.forEach(ex); w(0x0f); return;
        case 'call': s.args.forEach(ex); w(0x10, ...u(index.get(s.fn))); for (let i = s.outs.length - 1; i >= 0; i--) w(0x21, ...local(s.outs[i])); return;
        case 'chk': ex(s.i); w(0x41, ...sl(s.n), 0x4f, 0x04, 0x40); trap(s.site); w(0x0b); return;
        case 'nz': ex(s.e); w(0x45, 0x04, 0x40); trap(s.site); w(0x0b); return;
        case 'ovf': ex(s.a); w(0x41, ...sl(-2147483648), 0x46); ex(s.b); w(0x41, ...sl(-1), 0x46, 0x71, 0x04, 0x40); trap(s.site); w(0x0b); return;
        case 'trap': trap(s.site); return;
        default: throw Error('unknown Wasm statement: ' + s.o);
      }
    };
    list(f.body); if (f.results.length) w(0x00); w(0x0b);
    const runs = []; for (const t of (plan?.locals??f.locals).slice(f.params)) runs.at(-1)?.[1] === t ? runs.at(-1)[0]++ : runs.push([1, t]);
    const head = [...u(runs.length), ...runs.flatMap(([n, t]) => [...u(n), VT[t]])];
    return Uint8Array.from([...u(head.length + o.length), ...head, ...o]);
  });
  const parts = [Uint8Array.of(0, 0x61, 0x73, 0x6d, 1, 0, 0, 0)];
  const section = (id, chunks) => { const n = chunks.reduce((s, c) => s + c.length, 0); parts.push(Uint8Array.from([id, ...u(n)]), ...chunks.map(c => c instanceof Uint8Array ? c : Uint8Array.from(c))); };
  section(1, [u(types.length), ...types]); section(3, [u(tids.length), ...tids.map(u)]);
  const pages = Math.ceil(memBytes / 65536); section(5, [[1, 1, ...u(pages), ...u(pages)]]);
  const ex = Object.entries(m.exports); section(7, [u(ex.length + 1), [...str('memory'), 2, 0], ...ex.map(([n, f]) => [...str(n), 0, ...u(index.get(f))])]);
  const passive=indexMath?.passive??[],segments=passive.length+data.length;
  if(passive.length)section(12,[u(segments)]); // DataCount precedes Code
  section(10, [u(code.length), ...code]);
  if (segments) section(11, [u(segments),
    ...data.flatMap(({ addr, bytes }) => [[0, 0x41, ...sl(addr), 0x0b, ...u(bytes.length)], bytes]),
    ...passive.flatMap(bytes=>[[1,...u(bytes.length)],bytes])]);
  // Optional wire offsets for externalizing complete custom sections.
  // Standalone emission is identical whether or not a linker is present.
  let offset=customRanges?parts.reduce((n,p)=>n+p.length,0):0;
  for(const [name,bytes] of Object.entries(custom)){
    const header=customSectionHeader(name,bytes.length);
    parts.push(header,bytes);
    if(customRanges){
      customRanges.set(name,{begin:offset,body:offset+header.length,length:bytes.length});
      offset+=header.length+bytes.length;
    }
  }
  if (names) {
    const sub = [...u(m.funcs.length), ...m.funcs.flatMap((f, i) => [...u(i), ...str(f.name)])];
    section(0, [str('name'), [1, ...u(sub.length), ...sub]]);
  }
  const total = parts.reduce((s, p) => s + p.length, 0), bin = new Uint8Array(total); let o = 0; for (const p of parts) { bin.set(p, o); o += p.length; } return bin;
}

// Physical allocation only. No IR edits, memory spills, branch motion,
// reassociation, omitted stores or extra evaluations. The baseline budget
// includes parameters and is an encoding strategy, not a source limit.
const LOCAL_BUDGET=50000;

// A statement list is entered at its beginning. If a local first
// appears as a set/call destination or for index, its first write dominates
// every later use inside that list. A new entry writes it again.
// A read before a definite write, or a use outside the owning list,
// must see the original zero-initialized slot until the first assignment.
// Such values reserve an interval starting at function entry.
function localPlan(f){
  const n=f.locals.length, fixed=f.params??0;
  const begin=new Int32Array(n).fill(-1), end=new Int32Array(n), owner=new Int32Array(n);
  const order=[],region=[],statement=[],close=[0];
  let pc=0;
  function touch(id,write=false){
    if(!Number.isInteger(id)||id<0||id>=n)
      throw Error('invalid local in '+f.name+': '+id);
    if(id<fixed)return;
    if(begin[id]===-1){
      order.push(id);
      begin[id]=write?pc:0;
      owner[id]=write?region.length-1:0;
    }
    const level=owner[id];
    if(level>=region.length||begin[id]<region[level]){
      begin[id]=0;
      owner[id]=0;
    }
    // A statement encloses its branches and any repeated body. A value
    // owned by an outer list cannot die halfway through a nested loop.
    end[id]=statement[owner[id]];
  }
  function ex(e){
    switch(e.o){
      case 'l':touch(e.id);break;
      case 'c':break;
      case 'u':case 'ld':ex(e.a);break;
      case 'b':ex(e.a);ex(e.b);break;
      case 'sel':ex(e.a);ex(e.b);ex(e.c);break;
      default:throw Error('unknown Wasm expression: '+e.o);
    }
  }
  function walk(list){
    const depth=region.push(pc+1)-1;
    for(const s of list){
      const at=statement[depth]=++pc;
      switch(s.o){
        case 'set':ex(s.e);touch(s.id,true);break;
        case 'st':ex(s.a);ex(s.e);break;
        case 'ovf':ex(s.a);ex(s.b);break;
        case 'if':ex(s.c);walk(s.th);walk(s.el);break;
        case 'block':case 'loop':walk(s.body);break;
        case 'for':ex(s.lo);touch(s.v,true);ex(s.hi);walk(s.body);break;
        case 'call':s.args.forEach(ex);for(const id of s.outs)touch(id,true);break;
        case 'ret':s.es.forEach(ex);break;
        case 'chk':ex(s.i);break;
        case 'nz':ex(s.e);break;
        case 'br':case 'trap':case 'seed':break;
        default:throw Error('unknown Wasm statement: '+s.o);
      }
      close[at]=pc;
    }
    region.pop();
  }
  walk(f.body);
  const locals=f.locals.slice(0,fixed),slots=new Int32Array(n).fill(-1);
  for(let i=0;i<fixed;i++)slots[i]=i;
  const free=Object.create(null);
  const release=new Int32Array(pc+1).fill(-1),next=new Int32Array(n);
  function bind(id){
    const t=f.locals[id],pool=free[t]??=[];
    slots[id]=pool.pop()??(locals.push(t)-1);
    const last=close[end[id]];
    next[id]=release[last];release[last]=id;
  }
  // Allocate all potentially zero-initialized intervals first. Others
  // are already sorted by their first lexical occurrence. Endpoints
  // are inclusive, so destinations never alias their operation's inputs.
  for(const id of order)if(!begin[id])bind(id);
  let old=0;
  for(const id of order)if(begin[id]){
    while(old<begin[id]){
      for(let v=release[old];v!==-1;v=next[v])free[f.locals[v]].push(slots[v]);
      old++;
    }
    bind(id);
  }
  return {locals,slots};
}
