// Checked AST -> WGSL for the functions reachable from material stages and the sky.
import { link } from './link.mjs';
import { T } from './types.mjs';
const num = v => { const s = String(Math.fround(v)); return Number.isFinite(v) ? (/[.e]/.test(s) ? s + 'f' : s + '.0f') : '0.0f'; };
const TY = { f32: 'f32', i32: 'i32', bool: 'bool', vec2: 'vec2f', vec3: 'vec3f', vec4: 'vec4f', quat: 'vec4f' };

export function emitWgsl(prog, diags, light) {
  const labels = [], runs = new Map();
  const structs = new Map(), fns = new Map(), consts = new Map(), out = [], uses = new Map(); let now = null;
  const bad = (sp, msg, help) => { diags.error('E0242', sp, msg, help); return '0'; };
  const ty = t => { if (TY[t.name] && t.k !== 'struct') return TY[t.name]; if (t.k === 'array') return `array<${ty(t.el)}, ${t.n}>`; const n = `S_${t.mod===prog.core?'core':t.mod.id}_${t.name}`; if (!structs.has(n)) { structs.set(n, null); structs.set(n, `struct ${n} { ${t.fields.map(f => `${f.name}_: ${ty(f.ty)}`).join(', ')} }`); } return n; };
  const ids = new Map(prog.fns.map((f,i)=>[f,i]));
  const fname = f => { const n = `f_${ids.get(f)}_${f.name}`; now?.calls.add(f); if (!fns.has(f)) { const outer = now; now = { slots: new Set(), calls: new Set(), textures:new Set() }; uses.set(f, now); fns.set(f, null); fns.set(f, fnText(f, n)); now = outer; } return n; };
  const V = n => 'v_' + n;
  function ex(e) {
    switch (e.k) {
      case 'int': return e.v > 2147483647 ? `bitcast<i32>(${e.v >>> 0}u)` : `${e.v}i`; case 'float': return num(e.v); case 'bool': return String(e.v); case 'color': return `vec3f(${e.v.map(num).join(', ')})`;
      case 'name': case 'member': {
        if (e.cv !== undefined) return num(e.cv); const s = e.ref;
        if (s?.k === 'local') return V(s.name);
        if (s?.k === 'const') { if (s.ty.k !== 'array') return `(${ex(s.decl.e)})`; const n = `c_${s.mod.id}_${s.name}`; if (!consts.has(n)) { consts.set(n, null); consts.set(n, `var<private> ${n}: ${ty(s.ty)} = ${arr(s.decl.e, s.ty)};`); } return n; }
        if (s?.k === 'uniform') { now?.slots.add(s.slot); const w = s.ty.words, b = `U[${s.slot}]${['', '.x', '.xy', '.xyz', ''][w]}`; return s.ty === T.i32 ? `bitcast<i32>(${b})` : s.ty === T.bool ? `(bitcast<i32>(${b}) != 0)` : b; }
        if (e.name === 'time' && e.a.ty.mod === prog.core) now.clock = true;
        if (e.name === 'tint' && e.a.ty.mod === prog.core) now.tint = true;
        return e.swz ? `${ex(e.a)}.${e.name}` : `${ex(e.a)}.${e.name}_`;
      }
      case 'index': return `${ex(e.a)}[${ex(e.i)}]`;
      case 'un': return `(${e.op}${ex(e.a)})`;
      case 'bin': if (e.opfn) return `${fname(e.opfn)}(${ex(e.a)}, ${ex(e.b)})`; return `(${ex(e.a)} ${e.op} ${e.op === '<<' || e.op === '>>' ? `u32(${ex(e.b)})` : ex(e.b)})`;
      case 'ifx': return e.ty.k === 'struct' ? bad(e.sp, 'GPU `if` expressions cannot produce structs', 'use an `if` statement') : `select(${ex(e.b)}, ${ex(e.a)}, ${ex(e.c)})`;
      case 'struct': return `${ty(e.ty)}(${e.vals.map(ex).join(', ')})`;
      case 'call': {
        if(e.image) {
          const i=e.image.id;
          now.textures.add(i);
          // Derivatives must be evaluated in uniform control flow for mipmapping.
          if(e.image.decl.filter==='mipmap')return `textureSample(image_${i}, smp_${i}, ${ex(e.args[1])})`;
          return `textureSampleLevel(image_${i}, smp_${i}, ${ex(e.args[1])}, 0.0)`;
        }
        const c = e.call, A = e.args.map(a => a.k === 'str' ? '' : ex(a)); if (c.k === 'fn') return `${fname(c.fn)}(${A.join(', ')})`; if (c.k === 'conv' || c.k === 'ctor') return `${ty(e.ty)}(${A.join(', ')})`;
        if (c.name === 'label_mask') {
          const literal = e.args[0].v, parts = literal.split('|');
          if (!runs.has(literal)) { runs.set(literal, labels.length); labels.push(...parts); }
          if (labels.length > 128) return bad(e.sp, 'more than 128 label layers');
          return `label_mask(${A[2]}, ${runs.get(literal)}i + clamp(${A[1]}, 0i, ${parts.length-1}i), ${A[3]})`;
        }
        if (c.name === 'len') return `${e.cv}i`; if (c.name === 'bits') return `bitcast<i32>(${A[0]})`; if (c.name === 'from_bits') return `bitcast<f32>(${A[0]})`;
        if (c.name === 'normalize') return `safe_normalize${e.ty.n}(${A[0]})`;
        if (c.name === 'smoothstep' && e.ty !== T.f32) return `smoothstep(${ty(e.ty)}(${A[0]}), ${ty(e.ty)}(${A[1]}), ${A[2]})`;
        if (c.name === 'pow') return `pow(max(${A[0]}, ${ty(e.ty)}(0.0)), ${A[1]})`;
        return `${c.name}(${A.join(', ')})`;
      }
    }
    return bad(e.sp, `\`${e.k}\` is not supported in GPU code`);
  }
  const arr = (e, t) => `${ty(t)}(${(e.k === 'repeat' ? Array(t.n).fill(e.a) : e.items).map(x => { const w = x2 => { if (x2.call?.k === 'fn') bad(x2.sp, 'constant arrays used by GPU code cannot call functions', 'write the values out'); x2.args?.forEach(w); if (x2.a) w(x2.a); if (x2.b) w(x2.b); }; w(x); return ex(x); }).join(', ')})`;
  const block = (b, d) => `{\n${b.body.map(s => stmt(s, d + 1)).join('')}${'  '.repeat(d)}}`;
  let loopId = 0;
  function stmt(s, d) {
    const I = '  '.repeat(d);
    switch (s.k) {
      case 'let': return `${I}${s.mut ? 'var' : 'let'} ${V(s.name)}: ${ty(s.v.ty)} = ${ex(s.e)};\n`;
      case 'assign': return `${I}${ex(s.target)} ${s.op} ${ex(s.e)};\n`;
      case 'expr': return `${I}_ = ${ex(s.e)};\n`;
      case 'if': return `${I}if (${ex(s.c)}) ${block(s.a, d)}${s.b ? ' else ' + block(s.b, d) : ''}\n`;
      case 'for': { const h = `h_${loopId++}`; return `${I}let ${h} = ${ex(s.hi)};\n${I}for (var ${V(s.name)}: i32 = ${ex(s.lo)}; ${V(s.name)} < ${h}; ${V(s.name)}++) ${block(s.body, d)}\n`; }
      case 'return': return `${I}return${s.e ? ' ' + ex(s.e) : ''};\n`; case 'break': case 'continue': return `${I}${s.k};\n`;
    }
    bad(s.sp, `\`${s.k}\` is not supported in GPU code`); return '';
  }
  const fnText = (f, n) => `fn ${n}(${f.params.map(p => `${V(p.name)}: ${ty(p.ty)}`).join(', ')}) -> ${ty(f.ret)} ${block(f.body, 0)}`;
  const core = n => ty(prog.core.syms.get(n).ty); core('Fragment'); core('Surface'); core('Vertex');
  const mats = prog.materials.map(m => ({ name: m.name, ...(m.decl.display ? {display:true}:{}), ...(m.fns.varying?{varying:fname(m.fns.varying)}:{}), ...(m.decl.blend ? {blend:true} : {}), surface: fname(m.fns.surface), displace: m.fns.displace ? fname(m.fns.displace) : null }));
  const patches = prog.meshes.filter(m=>m.patch).map(m=>({id:m.id, fn:fname(m.patch), indexed:!!m.decl.count}));
  const sky = prog.sky ? fname(prog.sky) : null;
  out.push(...structs.values(), ...consts.values(), ...fns.values());
  const reach = (f, seen = new Set()) => { if (!seen.has(f)) { seen.add(f); uses.get(f).calls.forEach(g => reach(g, seen)); } return seen; };
  // Collect dependencies by shader stage. A material can animate its colour
  // every tick while leaving the displacement, shadows and depth unchanged.
  const slots = deps => [...new Set([...deps].flatMap(f => [...uses.get(f).slots]))].sort((a, b) => a - b);
  const skySlots = prog.sky ? slots(reach(prog.sky)) : [];
  const clock = [...uses.values()].some(u => u.clock);
  const movement = new Set();
  for (const m of prog.materials) if (m.fns.displace) reach(m.fns.displace, movement);
  const motion = {slots: slots(movement), clock: [...movement].some(f => uses.get(f).clock)};
  if ([...movement].some(f => uses.get(f).tint)) motion.tint = true;
  mats.forEach((m,i)=>{
    const refs=[...new Set([...reach(prog.materials[i].fns.surface)].flatMap(f=>[...uses.get(f).textures]))];
    if(refs.length)m.textures=refs;
  });
  const shown=prog.batches.filter(b=>b.reachable).map(b=>b.mat.decl.display);
  const output=shown.some(Boolean) ? (!prog.sky&&!prog.reflection&&shown.every(Boolean)?'direct':'mixed') : 'scene';
  if(prog.program.transparent && output!=='direct' && (shown.length||prog.sky))
    diags.error('E0242',[prog.main.file,0,1],'transparent output requires display materials without sky or reflection');
  const module = { output, code: out.join('\n'), patches, mats, sky, skySlots, motion, clock, labels };
  module.code = link(prog,module,diags,light);
  return module;
}
