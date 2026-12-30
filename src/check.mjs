import {sceneBoundary} from './scene-link.mjs';
// Module loading, name resolution, type checking, effect checking. Annotates the AST in place (node.ty, node.ref, node.call ...).
import { dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { controls, mediumControls } from './surface.mjs';
import {initialArrays} from './initial-arrays.mjs';
import {planViewBindings} from './view-bindings.mjs';
import {hostPorts} from './host-ports.mjs';
import {expandLists} from './static-lists.mjs';
import {projectChoices} from './input-controls.mjs';
import {sampleDeclarations} from './sample-types.mjs';
import {SCENE} from './scene.mjs';
import {checkInverse} from './inverse-operator.mjs';
import { rankShape } from './rank.mjs';
import { sceneReflection, worldOptions } from './universe.mjs';
import { checkPresentation, checkVectorFont } from './presentation.mjs';
import {declareChartHistories} from './chart-history.mjs';
import {declareEquations,declareResponseSamples,lowerEquation} from './equation.mjs';
import {lowerNetworks} from './network.mjs';
import {bindResponses} from './network-response.mjs';
import {lowerOpticalModels} from './optical-model.mjs';
import {declareImprints,checkImprints} from './imprint.mjs';
import {checkChanges} from './on-change.mjs';
import { lowerRecipes } from './recipes.mjs';
import { parse, recordTypeName } from './parser.mjs';
import {declareDomains,domainText,domainScalar,scalarField} from './domains.mjs';
import {textCall,printCall} from './format-calls.mjs';
import {mathNames,genericNames,mathCall,LIBM} from './math-calls.mjs';
export {LIBM};
import { CompileError, suggest } from './diag.mjs';
import { T, BUILTIN_TYPES, vecOf, arrayOf, same, isNum, isFloaty, truncSatI32 } from './types.mjs';

export const LIB = resolve(dirname(fileURLToPath(import.meta.url)), '../lib');
const VALUE_MATH = new Set(mathNames);
const INTRINSICS = [...genericNames, 'len', 'key', 'require', 'sample_field', 'sample_pbr', 'with_solar', 'tangent_normal', 'sample2d', 'label_mask', '$tick_seconds', 'now', 'restart', 'print', 'text', ...mathNames.slice(genericNames.length)];
const KEYS = new Set(['Space', 'Enter', 'Escape', 'Tab', 'Backspace', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End',
  'Minus', 'Equal', 'Comma', 'Period', 'Slash', 'BracketLeft', 'BracketRight', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(c => 'Key' + c), ...'0123456789'.split('').map(c => 'Digit' + c)]);
const HANDLERS = { start: [], tick: ['f32'], view: ['f32'], key: [], 'pointer move': ['vec2', 'vec2'], 'pointer down': ['vec2', 'i32'], 'pointer up': ['vec2', 'i32'], 'pointer wheel': ['f32'],
  'touch down':['i32','vec2'], 'touch move':['i32','vec2','vec2'], 'touch up':['i32','vec2'], 'touch cancel':['i32','vec2'] };
const CTX = {
  pure: { what: 'a constant or initial value', ok: ['cpu'] },
  binding: { what: 'an @view binding', ok: ['cpu','state.read','uniform.read','sample.read','imprint.read'] },
  sim: { what: 'simulation code', ok: ['sample.read', 'cpu', 'state.read', 'state.write', 'print'] },
  view: { what: '`on view`', ok: ['imprint.read', 'sample.read', 'cpu', 'state.read', 'uniform.read', 'uniform.write', 'draw', 'ink', 'assemble', 'print'] },
  world: { what: 'a `world` block', ok: ['cpu', 'place', 'assemble', 'require', 'print'] },
  part: { what: 'a part', ok: ['cpu','assemble','require'] },
  patch: { what: 'a parametric surface', ok: [] },
  mesh: { what: 'a `mesh` block', ok: ['cpu', 'geom', 'require', 'print'] },
  paint: {what:'texture drawing',ok:['cpu','state.read','uniform.read','draw','ink']},
  surface: { what: 'GPU code', ok: ['solar','storage.read','uniform.read','sample_field', 'label_mask','sample2d'] },
  compute: { what: 'a compute kernel', ok: ['storage.read'] },
  gpu: { what: 'GPU code', ok: ['uniform.read','sample_field','storage.read'] },
};
const WHY = {
  assemble: 'mount parts from world, on view or another part',
  require: 'put build-time checks inside mesh or world',
  'imprint.read': 'read imprint geometry only in on view',
  'sample.read': 'read samples during simulation or view, or bind them to GPU storage with from',
  'storage.read': 'read GPU buffers in a compute kernel, a material stage or sky',
  'view.input': 'uniform storage needs a frame kernel, a material stage or sky',
  'state.write': '`on view` is read-only so rendering can never change the simulation; move the write to `on tick` or an input handler',
  'state.read': 'compile-time and GPU code cannot see simulation state; pass values through a `uniform` or a per-draw `tint`',
  'uniform.write': 'uniforms are set once per frame inside `on view`', 'uniform.read': 'uniforms only exist while rendering',
  ink: 'draw 2D shapes and text in `on view` or a texture',
  draw: 'drawing, cameras, lights and HUD calls belong in `on view`', place: '`place` belongs in the `world` block, which runs at compile time; use `draw` in `on view` for moving objects',
  geom: 'mesh-building calls belong in a `mesh` block', cpu: 'surface, displace and sky code runs on the GPU', print: 'move the `print` to CPU code',
};

export function check(entry, readFile, diags, overrides = {}, streams, assets, sceneSelector) {
  const modules = new Map(), order = [], fns = [], meshes = [], materials = [], textures=[], states = [], consts = [], uniforms = [], events = [], handlers = [], batches = new Map(), keys = new Map(), strings = [];
  const err = (code, sp, msg, help, notes) => { diags.error(code, sp, msg, help, notes); return T.err; };
  let core = null, rt = null, reflection = false, penumbra = false, shafts = false, rain = false, localFog = false;

  // ---- modules
  // Plain imports share one module. Each configured import owns its state.
  // Substitute literals in the declaration before the usual type and size checks.
  function load(path, sp, chain, options, instance, route) {
    if (chain.includes(path)) {
      err('E0201', sp, 'modules import each other in a cycle', `cycle: ${[...chain, path].map(p => relative(process.cwd(), p)).join(' -> ')}`);
      return null;
    }
    if (!options && modules.has(path)) return modules.get(path);
    let text; try { text = readFile(path); } catch { if (sp) err('E0200', sp, `cannot find module \`${relative(process.cwd(), path)}\``, 'use a path relative to this file ending in .wl, or a library module such as "std/noise"'); else throw new Error(`cannot read ${path}`); return null; }
    const file = diags.addFile(relative(process.cwd(), path) || path, text), lib = path.startsWith(LIB);
    const m = { path, file, id: modules.size, lib, name: options ? instance : path.split('/').at(-1).replace(/\.wl$/, ''), syms: new Map() };
    m.route = route ?? m.name;
    modules.set(options ?? path, m);
    m.decls = lowerRecipes(parse(text, file, diags, streams), text, diags);
    for(const d of m.decls)if(d.attrs?.on_change!==undefined&&d.k!=='fn')
      err('E0465',d.sp,'@on_change must annotate a CPU function');
    for (const d of m.decls) if (d.k==='type') {
      const t=d.tyx;
      if (t.k!=='tname'||t.mod||!Object.hasOwn(BUILTIN_TYPES,t.name))
        err('E0212',t.sp,'type aliases require a built-in scalar, vector or quaternion type');
      if (d.attrs.option!==undefined&&(!d.pub||d.attrs.option!==true))
        err('E0211',d.nsp,'a type option needs `@option pub type` without a numeric minimum');
    }
    if (options) {
      const params = new Map(m.decls.filter(d => (d.k === 'const'||d.k === 'type') && d.pub && d.attrs.option !== undefined).map(d => [d.name, d]));
      if (!params.size) { err('E0211', sp, 'this module exports no configurable constants'); return null; }
      const seen = new Set();
      for (const {name, value, sp} of options) {
        const d = params.get(name);
        if (!d) { err('E0211', sp, 'unknown module option ' + name, suggest(name, [...params.keys()])); continue; }
        if (seen.has(name)) { err('E0202', sp, 'duplicate module option ' + name); continue; }
        seen.add(name);
        if (d.k==='type') {
          if (value.k!=='name'||!Object.hasOwn(BUILTIN_TYPES,value.name))
            err('E0211',value.sp,name+' needs a built-in type, such as f32 or vec3');
          else {
            d.tyx={k:'tname',name:value.name,sp:value.sp};
            d.typeOrigin=[{msg:`${m.name} binds ${name} to ${value.name}`,sp:value.sp},...(value.typeOrigin??[])];
            (m.typeBindings??=[]).push(...d.typeOrigin);
          }
          continue;
        }
        const integer = d.tyx.name === 'i32', min = d.attrs.option === true ? 0 : d.attrs.option;
        const n = integer ? value.v | 0 : Math.fround(value.v);
        if (value.k !== (integer ? 'int' : 'float') || !Number.isFinite(n) || n < min)
          err('E0211', value.sp, name + ' needs a ' + d.tyx.name + ' literal >= ' + min);
        else d.e = value;
      }
    }
    m.decls = declareEquations(lowerOpticalModels(m.decls,diags),diags);
    for (const d of m.decls) if (d.k === 'use') {
      const target = d.path.startsWith('std/') ? resolve(LIB, d.path.slice(4) + '.wl') : resolve(dirname(path), d.path);
      // Forward only explicit type aliases and literal-valued @options.
      // No state reads or caller expressions enter the child's type environment.
      const args = d.options?.map(a => {
        if (a.value.k !== 'name') return a;
        const src = m.decls.find(x=>x.name===a.value.name&&
          (x.k==='type'||x.k==='const'&&x.pub&&x.attrs.option!==undefined));
        if(src&&streams?.captureBindings)a.forwarded=src.name;
        if(src?.k==='type')return {...a,value:{...a.value,name:src.tyx.name,typeOrigin:src.typeOrigin}};
        return src ? {...a, value:{...src.e, sp:a.value.sp}} : a;
      });
      const dep = load(target, d.psp, [...chain, path], args, m.name + '.' + d.name, m.route + '.' + d.name);
      define(m, { k: 'module', name: d.name, target: dep, sp: d.nsp });
    }
    // Network membership can depend on imported law signatures and on
    // whether two aliases denote the same configured module instance.
    m.decls=lowerNetworks(m.decls,diags,m);
    order.push(m); return m;
  }
  function define(m, s) {
    const prev = m.syms.get(s.name);
    if (prev) return err('E0202', s.sp, `\`${s.name}\` is already defined in this module`, null, [{ msg: 'first defined here', sp: prev.sp }]);
    if (!m.lib && (INTRINSICS.includes(s.name) || s.name in BUILTIN_TYPES)) err('E0202', s.sp, `\`${s.name}\` is built in and cannot be redefined`, 'pick another name');
    s.mod = m; m.syms.set(s.name, s);
  }
  const globalNames = m => [...m.syms.keys(), ...(core ? core.syms.keys() : []), ...(rt ? [...rt.syms].filter(([, s]) => s.pub).map(([n]) => n) : [])];
  const lookup = (m, n) => m.syms.get(n) ?? (core?.syms.get(n)?.pub ? core.syms.get(n) : null) ?? (rt?.syms.get(n)?.pub ? rt.syms.get(n) : null);

  // ---- types and constants
  function type(x, m) {
    if (!x) return T.void;
    if(x.k==='relationResult'){
      // Infer the probe record from the public law. A material library
      // can return another WL module's observation type directly.
      const owner=m.syms.get(x.mod);
      const fn=owner?.k==='module'&&owner.target?.syms.get(x.name);
      if(fn?.k!=='fn'||!fn.pub)return err('E0471',x.sp,'missing public relation '+x.mod+'.'+x.name);
      const returned=type(fn.decl.retx,fn.mod);
      if(returned.k!=='struct'||!returned.mod.syms.get(returned.name)?.pub)
        return err('E0471',x.sp,'a probe requires a public relation record');
      return returned;
    }
    if (x.k === 'tarray') {
      const el = type(x.el, m), start=diags.list.length, size=expr0(x.n, m);
      // Do not re-enter a cyclic or invalid size expression during folding.
      if(diags.list.length>start&&diags.list.slice(start).some(d=>d.sev==='error'))return T.err;
      const n = ceval(size);
      if (el.k === 'array') return err('E0210', x.sp, 'arrays of arrays are not supported', 'use one array and compute the index, e.g. `grid[y * W + x]`');
      if (!Number.isInteger(n) || n < 1) return err('E0211', x.n.sp, 'array length must be a positive i32 constant');
      return arrayOf(el, n);
    }
    if (!x.mod && BUILTIN_TYPES[x.name]) return BUILTIN_TYPES[x.name];
    let s;
    if (x.mod) { const a = m.syms.get(x.mod); if (a?.k !== 'module') return err('E0212', x.sp, `\`${x.mod}\` is not an imported module`); s = a.target?.syms.get(x.name); if (s && !s.pub) return err('E0204', x.sp, `\`${x.name}\` is private to module \`${x.mod}\``, 'mark it `pub` to export it'); }
    else s = lookup(m, x.name);
    if (s?.k==='type') return Object.hasOwn(BUILTIN_TYPES,s.decl.tyx.name)?BUILTIN_TYPES[s.decl.tyx.name]:T.err;
    if (s?.k !== 'struct') return err('E0212', x.sp, `unknown type \`${x.name}\``, suggest(x.name, [...Object.keys(BUILTIN_TYPES), ...globalNames(m)]));
    return struct(s);
  }
  function struct(s) {
    if (s.ty.fields) return s.ty;
    if (s.resolving) return err('E0213', s.sp, `struct \`${s.name}\` contains itself`);
    s.resolving = true;
    const fields = s.decl.fields.map(f => {
      let ty = type(f.tyx, s.mod);
      if (ty.k === 'array') ty = err('E0214', f.tyx.sp, 'struct fields cannot be arrays', 'keep a separate `state` array beside it');
      return { name: f.name, ty, def: f.def, sp: f.sp };
    });
    const seen = new Set(); for (const f of fields) { if (seen.has(f.name)) err('E0202', f.sp, `field \`${f.name}\` is declared twice`); seen.add(f.name); }
    s.ty.words = fields.reduce((a, f) => a + f.ty.words, 0); s.ty.fields = fields;
    for (const f of fields) if (f.def) expect(expr0(f.def, s.mod, f.ty), f.ty, f.def.sp);
    s.resolving = false; return s.ty;
  }
  // scalar compile-time evaluation over checked expressions
  function ceval(e) {
    if (!e) return; const f = Math.fround;
    switch (e.k) {
      case 'int': return e.v | 0; case 'float': return f(e.v); case 'bool': return e.v;
      case 'name': case 'member': return e.ref?.k === 'const' && e.ref.ty?.words === 1 ? ceval(e.ref.decl.e) : e.cv;
      case 'un': { const a = ceval(e.a); return a === undefined ? a : e.op === '-' ? (e.ty === T.i32 ? -a | 0 : -a) : !a; }
      case 'call': {
        if(e.call?.k==='intr'&&e.call.name==='len'&&hasRowsOf(e.args[0]?.ref))return e.cv;
        const a = ceval(e.args[0]); return e.call?.k === 'conv' && a !== undefined ? (e.ty === T.i32 ? truncSatI32(a) : f(a)) : undefined; }
      case 'bin': {
        const a = ceval(e.a), b = ceval(e.b); if (a === undefined || b === undefined || e.opfn) return;
        const int = e.ty === T.i32; // what would trap at run time has no constant value
        const r = { '+': () => a + b, '-': () => a - b, '*': () => int ? Math.imul(a, b) : a * b, '/': () => int ? (b && !(a === -2147483648 && b === -1) ? Math.trunc(a / b) : undefined) : a / b, '%': () => int ? (b ? a % b : undefined) : a - f(b * Math.trunc(f(a / b))), '<<': () => a << b, '>>': () => a >> b, '|': () => a | b, '&': () => a & b, '^': () => a ^ b,
          '<': () => a < b, '>': () => a > b, '<=': () => a <= b, '>=': () => a >= b, '==': () => a === b, '!=': () => a !== b, '&&': () => a && b, '||': () => a || b }[e.op]();
        return e.ty === T.i32 && r !== undefined ? r | 0 : e.ty === T.f32 && r !== undefined ? f(r) : r;
      }
    }
  }

  // ---- function bodies
  let cur = null, scopes = [], mod = null, loops = 0; // cur collects effects and calls of the function being checked
  const effect = (eff, sp, what, state) => cur?.direct.push({ eff, sp, what, state });
  const callee = (fn, sp) => { cur?.calls.push({ fn, sp }); };
  const local = n => { for (let i = scopes.length - 1; i >= 0; i--) if (scopes[i].has(n)) return scopes[i].get(n); };
  function declare(name, ty, mut, sp, extra = {}) {
    const prev = local(name);
    if (prev) err('E0205', sp, `\`${name}\` is already in scope`, 'UnoriWorldLang has no shadowing; pick another name', [{ msg: 'first declared here', sp: prev.sp }]);
    const v = { k: 'local', name, ty, mut, sp, used: false, ...extra }; scopes.at(-1).set(name, v); return v;
  }
  const popScope = () => { for (const v of scopes.pop().values()) if (!v.used && !v.param && v.name[0] !== '_' && !mod.lib) diags.warn('W0300', v.sp, `\`${v.name}\` is never used`, `remove it or rename it to \`_${v.name}\``); };
  function expect(e, ty, sp = e.sp) {
    if (same(e.ty, ty)) return e;
    let help;
    if (ty === T.f32 && e.ty === T.i32) help = e.k === 'int' ? `write \`${e.v}.0\`` : 'convert explicitly with `f32(...)`';
    else if (ty === T.i32 && e.ty === T.f32) help = 'convert explicitly with `i32(...)` (truncates toward zero)';
    else if (ty.k === 'vec' && e.ty === T.f32) help = `write \`${ty.name}(...)\` to use the same value for every component`;
    err('E0203', sp, `expected ${ty.name}, found ${e.ty.name}`, help); return e;
  }
  // check an expression outside any function (constants, sizes, defaults)
  const initializers=[];
  function checkInitial(fn){
    // Helper signatures can precede their bodies. Revisit the call edges
    // once the effects of every transitive dependency are known.
    if(fn.calls.length)initializers.push({...fn,direct:[]});
    checkContext({...fn,calls:[]},'pure');
  }
  function expr0(e, m, want) {
    if (e.ty) return e;
    const save = [cur, scopes, mod]; cur = { direct: [], calls: [], pureOnly: true }; scopes = [new Map()]; mod = m;
    ex(e, want); checkInitial({ name: 'constant', ...cur }); [cur, scopes, mod] = save; return e;
  }
  const ex = (e, want) => { e.ty = exInner(e, want) ?? T.err; return e; };

  function resolveMember(e,scope=mod) { // module.name and timeline.name; returns true when handled
    let s;
    if (e.a.k === 'name') s = local(e.a.name) ? null : lookup(scope, e.a.name);
    else if (e.a.k === 'member' && e.a.a.k === 'name' && !local(e.a.a.name)) { // module.timeline.track
      const m = lookup(mod, e.a.a.name), t = m?.k === 'module' ? m.target?.syms.get(e.a.name) : null; if (t?.k === 'timeline' && t.pub) s = t;
    }
    if (s?.k === 'module') {
      const t = s.target?.syms.get(e.name);
      if (!s.target) { e.ref = null; return true; }
      if (!t) err('E0206', e.nsp, `module \`${s.name}\` has no \`${e.name}\``, suggest(e.name, [...s.target.syms].filter(([, x]) => x.pub).map(([n]) => n)));
      else if (!t.pub) err('E0204', e.nsp, `\`${e.name}\` is private to module \`${s.name}\``, 'mark it `pub` to export it', [{ msg: 'defined here', sp: t.sp }]);
      e.ref = t?.pub ? t : null; return true;
    }
    if (s?.k === 'timeline') {
      const t = s.members.get(e.name);
      if (!t) err('E0206', e.nsp, `timeline \`${s.name}\` has no track or cue \`${e.name}\``, suggest(e.name, [...s.members.keys()]));
      e.ref = t ?? null; return true;
    }
    return false;
  }
  function useSym(e, s) { // a symbol used as a value
    if (!s) return T.err;
    if (s.k === 'const') {
      if(s.meshSample)effect('sample.read',e.sp,'reads baked samples '+s.name);
      return constType(s);
    }
    if(s.k==='imprint'){
      effect('imprint.read',e.sp,'reads presentation layout '+s.name);
      return s.ty??T.err;
    }
    if (s.k === 'storage') {
      const mirror=s.mod.syms.get(s.decl.source)?.k==='uniform';
      effect(mirror?'view.input':'storage.read',e.sp,'reads storage '+s.name);
      return s.ty??T.err;
    }
    if (s.k === 'cue') { e.cv = s.value; return T.f32; }
    if (s.k === 'state') { if (!s.rt) effect('state.read', e.sp, `reads state \`${s.name}\``,s); else if(cur)cur.rtAccess=true; return stateType(s,e.sp); }
    if (s.k === 'uniform') { effect('uniform.read', e.sp, `reads uniform \`${s.name}\``,s); return s.ty; }
    return err('E0207', e.sp, `\`${s.name}\` is a ${s.k}, not a value`, s.k === 'fn' ? `call it: \`${s.name}(...)\`` : s.k === 'track' ? `sample it at a time: \`${s.tl.name}.${s.name}(t)\`` : null);
  }
  const constType = s => {
    if (s.ty) return s.ty;
    if (s.busy) return s.ty=err('E0208', s.sp, `constant \`${s.name}\` depends on itself`);
    s.busy=true;
    const ty=type(s.decl.tyx,s.mod);
    // Forward array references need a shape here, not an array literal
    // checked in a scalar context. Check each storage initializer below.
    if(ty!==T.err&&ty.k!=='array'){
      if(Object.hasOwn(overrides,s.name)&&(s.mod===rt||
         s.name==='FIELD_BOXES'&&s.mod.path===resolve(LIB,'light.wl')))
        s.decl.e={k:ty===T.f32?'float':'int',v:overrides[s.name],sp:s.sp};
      expect(expr0(s.decl.e,s.mod,ty),ty);
    }
    return s.ty??=ty;
  };
  function stateType(s,reference=s.sp) {
    if(s.ty)return s.ty;
    if(s.resolving)return s.ty=err('E0208',reference,'the type of state `'+s.name+'` depends on itself',
      'derive the length from an independent array or infer it from the initializer',
      [{msg:'state declared here',sp:s.sp}]);
    s.resolving=true;
    const ty=type(s.decl.tyx,s.mod);
    s.resolving=false;
    return s.ty??=ty;
  }

  // A row is an ordinary constant value. Labels belong to the declaration,
  // never to the element type, a runtime string or a shader field.
  function hasRowsOf(s){
    return !!(s?.decl?.rowKeys||s?.decl?.rowLabels||s?.decl?.tyx?.inferredLength);
  }
  const rowArray=s=>s?.k==='const'&&hasRowsOf(s);
  function rowReference(s,kind,sp,key){
    if(s?.decl?.rowKeys)(s.decl.rowReferences??=[]).push({kind,sp,...(key===undefined?{}:{key})});
  }
  // A name belongs to one declaration, not to its structural array type.
  // Reading a row number or its label never reads mutable simulation data.
  function rowSource(root,property,scope=mod){
    if(root.k==='name'){
      if(local(root.name))return false;
      const s=lookup(scope,root.name);
      if(!s?.decl?.[property])return false;
      root.ref=s;
      return true;
    }
    if(root.k==='member'&&root.a.k==='name'&&!local(root.a.name)){
      const alias=lookup(scope,root.a.name);
      if(alias?.k!=='module'||!alias.target?.syms.get(root.name)?.decl?.[property])return false;
      return resolveMember(root,scope);
    }
    return false;
  }
  const rowPositions=new WeakMap();
  function metadata(e){
    const s=e.a.ref;
    if(!s)return T.err;
    const field=e.name,v=domainScalar(s.decl,field);
    if(v===undefined)return err('E0481',e.nsp,'no declared '+field+' for '+s.name,
      field==='count'?'use @choices or a finite input choice list':
      field==='initial'?'use a finite constant scalar initial value':'declare the bound on @range or the input itself',
      [{msg:'declared here',sp:s.sp}]);
    const ty=field==='count'?T.i32:s.ty;
    (cur.hints??=[]).push({state:s,sp:e.sp,field});
    e.k=ty===T.bool?'bool':ty===T.i32?'int':'float';
    e.v=v;
    e.domainField=field;
    delete e.a;delete e.name;delete e.nsp;
    return ty;
  }
  function rowIndex(e,root){
    const s=root.ref;
    if(!s)return T.err;
    let keys=rowPositions.get(s);
    if(!keys)rowPositions.set(s,keys=new Map(s.decl.rowKeys.map((k,i)=>[k.name,i])));
    if(!keys.has(e.name))return err('E0487',e.nsp,'unknown row '+e.name+' in '+s.name,
      suggest(e.name,[...keys.keys()])??'use a row name from this array',[{msg:'array declared here',sp:s.sp}]);
    rowReference(s,'index',e.sp,e.name);
    e.k='int';e.v=keys.get(e.name);
    e.rowIndex=streams?.captureBindings?{ref:s}:true;
    delete e.a;delete e.name;delete e.nsp;
    return T.i32;
  }
  // Shader indexing must be provably safe. No implicit clipping and no
  // assumptions about host inputs, state domains or mutable local values.
  // Keep the identity of the binding, never its spelling. The same immutable
  // definition can supply an array index and an exact numeric component.
  const integerBindings=new WeakMap();
  function indexBounds(e) {
    while(e?.ref&&integerBindings.has(e.ref)){
      const entry=integerBindings.get(e.ref);
      if(Array.isArray(entry))return entry;
      e=entry;
    }
    if(e.call?.k==='intr'&&e.call.name==='clamp')
      return [ceval(e.args[1]),ceval(e.args[2])];
    const n=ceval(e);
    // A range of possible values is still usable when the exact value
    // isn't a compile-time constant. Do not evaluate the condition here.
    if(n===undefined&&e.ty===T.i32)return exactIntegerRange(e)??[n,n];
    return [n,n];
  }
  function indexedRow(e) {
    const t=e.a.ty,[lo,hi]=indexBounds(e.i);
    if(Number.isInteger(lo)&&Number.isInteger(hi)&&lo>=0&&hi>=lo&&hi<t.n)return;
    e.openRow=true;
    effect('cpu',e.i.sp,'indexes '+e.a.ref.name+' without proven bounds; explicitly bound the index, for example clamp(i,0,len(array)-1)');
  }
  function exInner(e, want) {
    switch (e.k) {
      case 'int': return T.i32; case 'float': return T.f32; case 'bool': return T.bool; case 'color': return T.vec3;
      case 'str': return err('E0209', e.sp, 'strings can only be passed to `text`, `print` and `key`');
      case 'name': {
        const v = local(e.name); if (v) { v.used = true; e.ref = v; return v.ty; }
        const s = lookup(mod, e.name); e.ref = s;
        if (!s) return err('E0206', e.sp, `unknown name \`${e.name}\``, suggest(e.name, [...scopes.flatMap(s => [...s.keys()]), ...globalNames(mod), ...INTRINSICS]));
        return useSym(e, s);
      }
      case 'member': {
        if (resolveMember(e)) return useSym(e, e.ref);
        if(e.a.k==='member'&&e.a.name==='index'&&rowSource(e.a.a,'rowKeys'))
          return rowIndex(e,e.a.a);
        if(cur&&scalarField(e.name)){
          if(!cur.pureOnly&&rowSource(e.a,'domain'))return metadata(e);
          if(cur.pureOnly&&(rowSource(e.a,'domainAttrs')||rowSource(e.a,'control')))
            return e.a.ref?err('E0481',e.nsp,'domain fields are unavailable in declaration expressions',
              'read the field in a function body or share an independent constant',
              [{msg:'declared here',sp:e.a.ref.sp}]):T.err;
        }
        const t = ex(e.a).ty; if (t === T.err) return t;
        if (t.k === 'struct') { const f = t.fields.find(f => f.name === e.name); return f ? f.ty : err('E0206', e.nsp, `\`${t.name}\` has no field \`${e.name}\``, suggest(e.name, t.fields.map(f => f.name)) ?? `fields are ${t.fields.map(f => f.name).join(', ')}`); }
        if ((t.k === 'vec' || t.k === 'quat') && /^[xyzw]{1,4}$/.test(e.name)) {
          e.swz = [...e.name].map(c => 'xyzw'.indexOf(c));
          if (Math.max(...e.swz) < t.n) return vecOf(e.swz.length);
        }
        if(e.name==='labels'&&e.a.ref?.decl?.rowLabels)
          return err('E0485',e.nsp,'labels are compile-time text','use @choices(array.labels) or "{array.labels[i]}"');
        if(e.name==='labels'&&e.a.ref?.decl?.domain?.choices)
          return err('E0485',e.nsp,'choice labels are compile-time text','use "{selection.labels[i]}" in a format');
        return err('E0206', e.nsp, `${t.name} has no component \`${e.name}\``);
      }
      case 'index': {
        const s = e.a.k === 'name' && !local(e.a.name) ? lookup(mod, e.a.name) : null;
        if (s?.k === 'mesh') return err('E0207', e.sp, '`mesh` entries can only be used in `draw` and `place`');
        ex(e.a); expect(ex(e.i), T.i32); const t = e.a.ty; if (t === T.err) return t;
        if (t.k !== 'array') return err('E0215', e.sp, `${t.name} cannot be indexed`, t.k === 'vec' ? 'use .x .y .z .w' : null);
        const c = ceval(e.i); if (c !== undefined && (c < 0 || c >= t.n)) err('E0216', e.i.sp, `index ${c} is outside this array of ${t.n}`, `valid indices are 0..${t.n - 1}`);
        if(c===undefined&&rowArray(e.a.ref))indexedRow(e);
        return t.el;
      }
      case 'un': { const t = ex(e.a).ty; if (t === T.err) return t; if (e.op === '!') return t === T.bool ? t : err('E0217', e.sp, `\`!\` needs bool, found ${t.name}`); return isNum(t) ? t : err('E0217', e.sp, `\`-\` cannot be applied to ${t.name}`); }
      case 'bin': return bin(e, e.op, ex(e.a), ex(e.b));
      case 'ifx': {
        expect(ex(e.c), T.bool); ex(e.a, want); ex(e.b, want); expect(e.b, e.a.ty);
        if(e.a.ty.k==='array')return err('E0218',e.sp,'cannot select whole arrays','select individual elements instead');
        return e.a.ty;
      }
      case 'array': case 'repeat': {
        if (!cur.arrayOk) return err('E0218', e.sp, 'array literals are only allowed as the initial value of a const or state');
        cur.arrayOk = false; const el = want?.k === 'array' ? want.el : null;
        if (e.k === 'repeat') { ex(e.a, el); const n = ceval(expect(ex(e.n), T.i32)); if (!Number.isInteger(n) || n < 1) return err('E0211', e.n.sp, 'repeat count must be a positive i32 constant'); return arrayOf(e.a.ty, n); }
        e.items.forEach(x => ex(x, el)); e.items.slice(1).forEach(x => expect(x, e.items[0].ty)); return arrayOf(e.items[0].ty, e.items.length);
      }
      case 'vectorLiteral': return vectorLiteral(e,want);
      case 'recordRow': {
        if(want?.k==='vec')return vectorLiteral(e,want);
        if(want?.k!=='struct')return err('E0485',e.sp,'positional fields need a struct element type');
        if(e.values.length!==want.fields.length)return err('E0485',e.sp,
          'expected '+want.fields.length+' fields for '+want.name+', got '+e.values.length,
          'in order: '+want.fields.map(f=>f.name+': '+f.ty.name).join(', '));
        e.k='struct';
        e.fields=want.fields.map((f,i)=>({name:f.name,value:e.values[i],sp:e.values[i].sp}));
        delete e.values;
        return fieldsOf(e,want,e.sp);
      }
      case 'struct': {
        const nm=e.name,t=type(recordTypeName(nm),mod);
        if (t.k!=='struct') {
          e.fields.forEach(f=>ex(f.value));
          if(t===T.err)return t;
          return err('E0212',nm.sp,'a record initializer requires a struct, found '+t.name,
            'initialize the underlying value directly or use its constructor');
        }
        return fieldsOf(e, t, e.sp);
      }
      case 'call': return call(e);
    }
  }
  function checkSurface(t,name,value) {
    if(value.ty!==T.f32)return;
    const c=t===core?.syms.get('Surface')?.ty?controls[name]:
      t===core?.syms.get('Medium')?.ty?mediumControls[name]:undefined;
    if(c?.min===undefined)return;
    const v=ceval(value);
    // Prove full coverage from checked constant expressions as well as
    // literals. These writes go through the same f32 evaluator for both
    // constructors and direct assignments. Compound updates are excluded.
    if((name==='coverage'||name==='opacity')&&v===1)value.fullCoverage=true;
    if(name==='pixel_variance'&&Number.isFinite(v)&&v>=0)value.explicitVariance=true;
    if(v<c.min || v>c.max){
      const range=c.max===undefined?'at least '+c.min:c.min+' to '+c.max;
      diags.warn('W0303',value.sp,`${t.name}.${name} expects ${range}, got ${Number(v.toPrecision(7))}`,c.help);
    }
  }
  function fieldsOf(e, t, sp) { // e.vals becomes the field values in declaration order; omitted fields use defaults
    const given = new Map();
    for (const f of e.fields) {
      const d = t.fields.find(x => x.name === f.name);
      if (!d) { err('E0206', f.sp, `\`${t.name}\` has no field \`${f.name}\``, suggest(f.name, t.fields.map(x => x.name)) ?? `fields are ${t.fields.map(x => x.name).join(', ')}`); ex(f.value); continue; }
      if (given.has(f.name)) err('E0202', f.sp, `field \`${f.name}\` is set twice`);
      expect(ex(f.value, d.ty), d.ty); given.set(f.name, f.value);
      checkSurface(t,f.name,f.value);
    }
    const missing = t.fields.filter(f => !given.has(f.name) && !f.def).map(f => f.name);
    if (missing.length) err('E0219', sp, `missing field${missing.length > 1 ? 's' : ''} ${missing.map(m => `\`${m}\``).join(', ')} in \`${t.name}\``,
      e.k==='scene'?'run wl catalog view.'+e.name+' for required fields, defaults and an example':undefined);
    e.vals = t.fields.map(f => given.get(f.name) ?? f.def); return t;
  }
  function bin(e, op, a, b) {
    const x = a.ty, y = b.ty; if (x === T.err || y === T.err) return ['==', '!=', '<', '>', '<=', '>=', '&&', '||'].includes(op) ? T.bool : T.err;
    const bad = (help, sp = e.sp, suggestion) => {
      diags.error('E0217', sp, `\`${e.op}\` cannot be applied to ${x.name} and ${y.name}`, help, undefined, suggestion);
      return T.err;
    };
    const mixHelp = (x === T.f32 && y === T.i32) || (x === T.i32 && y === T.f32) ? 'there are no implicit conversions; use `f32(...)`, `i32(...)` or a literal like `2.0`' : null;
    if (op === '&&' || op === '||') return x === T.bool && y === T.bool ? T.bool : bad();
    if (op === '==' || op === '!=') return same(x, y) && [T.f32, T.i32, T.bool].includes(x) ? T.bool : bad(mixHelp ?? (x.k === 'vec' ? 'compare a distance instead' : null));
    if (['<', '>', '<=', '>='].includes(op)) return same(x, y) && (x === T.f32 || x === T.i32) ? T.bool : bad(mixHelp);
    if (['&', '|', '^', '<<', '>>'].includes(op)) return x === T.i32 && y === T.i32 ? T.i32 : bad();
    if (op === '*') {
      const tr = core.syms.get('Transform')?.ty;
      const f = x === T.quat && y === T.quat ? 'quat_mul' : x === T.quat && y === T.vec3 ? 'quat_rotate' : x === tr && y === tr ? 'transform_mul' : x === tr && y === T.vec3 ? 'transform_point' : null;
      if (f) { e.opfn = core.syms.get(f); callee(e.opfn, e.sp); return e.opfn.ret; }
    }
    if ((op === '/' || op === '%') && x === T.i32 && ceval(b) === 0) return err('E0220', b.sp, 'division by zero');
    if (op === '%') return same(x, y) && (x === T.f32 || x === T.i32) ? x : bad(mixHelp);
    if (same(x, y) && isNum(x)) return x;
    if ((op === '*' || op === '/') && x.k === 'vec' && y === T.f32) return x;
    if (op === '*' && x === T.f32 && y.k === 'vec') return y;
    // Explicit broadcast is one possible intent. Never wrap an assignment target.
    if ((op === '+' || op === '-') && ((x.k === 'vec' && y === T.f32) || (e.k === 'bin' && x === T.f32 && y.k === 'vec'))) {
      const [scalar, vector] = x === T.f32 ? [a, y] : [b, x];
      const sp = scalar.sourceSp ?? scalar.sp;
      const text = diags.files[sp[0]].text, original = text.slice(sp[1], sp[2]);
      // A grouped or negated left operand may abut a keyword: return(s)-v.
      const prefix = /[A-Za-z0-9_]/.test(text[sp[1] - 1] ?? '') ? ' ' : '';
      const replacement = `${prefix}${vector.name}(${original})`;
      const example = original.length > 80 || original.includes('\n') ? `${vector.name}(...)` : replacement.trimStart();
      return bad(`if the scalar should affect every component, use \`${example}\``, sp, { original, replacement });
    }
    return bad(mixHelp);
  }
  // Statements and direct setters write the same frame slots. These
  // channels default to zero in core.wl. An opaque argument may enable
  // any of them, including a camera medium returned by a helper.
  function mayEnable(value,field) {
    if(value.k==='ifx')return mayEnable(value.a,field)||mayEnable(value.b,field);
    if(value.k!=='scene'&&value.k!=='struct')return true;
    return value.fields.some(f=>f.name===field&&(field==='immersion'||ceval(f.value)!==0));
  }
  function viewChannels(kind,value){
    if(kind==='grade'&&mayChangeBalance(value))rt.dynamicBalance=true;
    if(kind==='sun'&&mayEnable(value,'source_angle'))penumbra=true;
    if(kind==='camera'&&mayEnable(value,'immersion'))rt.mayImmerse=true;
    if(kind==='grade'&&mayEnable(value,'blur'))rt.dof=true;
    if(kind==='fog'){
      if(mayEnable(value,'shafts'))shafts=true;
      if(mayEnable(value,'rain'))rain=true;
    }
  }
  // Keep the defaults only if every possible writer leaves the stock
  // exposure, tint, saturation and fade in place. Other controls may vary.
  function mayChangeBalance(e){
    if(e.k==='ifx')return mayChangeBalance(e.a)||mayChangeBalance(e.b);
    if(e.k!=='scene'&&e.k!=='struct')return true;
    return e.fields.some(f=>['exposure','tint','saturation','fade'].includes(f.name));
  }
  // Freeze defaults in the declaring module. Only literal values cross the
  // module boundary, never names, effects, or typed nodes shared with a caller.
  function defaultLiteral(e) {
    if (e.k === 'color') return { k:e.k, v:e.v, sp:e.sp };
    if (e.call?.k === 'ctor') {
      const args = e.args.map(defaultLiteral);
      if (args.every(Boolean)) return { k:'call', f:{ k:'name', name:e.ty.name, sp:e.sp }, args, sp:e.sp };
      return;
    }
    if (![T.bool,T.i32,T.f32].includes(e.ty)) return;
    const v = ceval(e);
    if (e.ty === T.bool ? typeof v === 'boolean' : Number.isFinite(v))
      return { k:e.ty === T.bool ? 'bool' : e.ty === T.i32 ? 'int' : 'float', v, sp:e.sp };
  }
  function checkedDefault(s,p) {
    if (Object.hasOwn(p,'fallback')) return p.fallback;
    const e = p.defaultValue;
    p.fallback = null;
    if (diags.errors.length) return;
    expect(expr0(e,s.mod,p.ty),p.ty);
    if (diags.errors.length) return;
    p.fallback = defaultLiteral(e);
    if (!p.fallback) err('E0233',e.sp,`default for \`${p.name}\` must be a finite compile-time scalar, colour or vector constructor`);
    return p.fallback;
  }
  function call(e) {
    const f = e.f, A = e.args, n = A.length;
    const arity = (k, sig) => { if (n === k) return true; A.forEach(a => a.ty || a.k === 'str' || ex(a)); err('E0221', e.sp, `\`${sig ?? f.name}\` takes ${k} argument${k === 1 ? '' : 's'}, found ${n}`); return false; };
    let s = null;
    // A nested material guard retains its original module binding when AD
    // expands a public law in another module. It still goes through ordinary
    // arity, type, call graph and effect checking below.
    if(e.predicate)s=e.predicate;
    else if (f.k === 'member') { if (!resolveMember(f)) { ex(f); return err('E0222', f.sp, 'only functions can be called', 'UnoriWorldLang has no methods; pass the value as an argument'); } s = f.ref; if (!s) { A.forEach(a => ex(a)); return T.err; } }
    else if (f.k !== 'name') { ex(f); return err('E0222', f.sp, 'only functions can be called'); }
    else {
      const nm = f.name;
      if (!e.mount && BUILTIN_TYPES[nm] && nm !== 'bool') return ctor(e, nm);
      s = lookup(mod, nm);
      // Layout queries are contextual. Existing modules can still declare
      // a function of the same name. As with imprints, simulation code
      // cannot observe browser geometry, even through another function.
      if (!s && !e.mount && nm === 'layout_fit') return intrinsic(e,nm,arity);
      if (!s || (mod.lib && INTRINSICS.includes(nm) && s.k !== 'fn')) {
        if (e.mount) return err('E0222', f.sp, 'expected the name of a declared part');
        if (INTRINSICS.includes(nm)) return intrinsic(e, nm, arity);
        A.forEach(a => a.k === 'str' || ex(a));
        return err('E0206', f.sp, `unknown function \`${nm}\``, suggest(nm, [...globalNames(mod), ...INTRINSICS, ...Object.keys(BUILTIN_TYPES)]));
      }
    }
    if (s.k==='type'&&!e.mount) {
      const target=s.decl.tyx.name;
      if(!Object.hasOwn(BUILTIN_TYPES,target)||target==='bool')
        return err('E0223',f.sp,'this type has no value constructor');
      return ctor(e,target);
    }
    if (!!e.mount !== !!s.decl?.part) return err('E0222',f.sp,e.mount ? 'only a part can be mounted' : 'use `mount` to position this part');
    if (e.mount) {
      effect('assemble',e.sp,'mounts a part');
      if (n!==s.params.length) return err('E0221',e.sp,`part ${s.name} takes ${s.params.length-1} argument${s.params.length===2?'':'s'}, found ${n-1}`);
    }
    if (s.k === 'track') { if (arity(1, `${s.tl.name}.${s.name}`)) expect(ex(A[0]), T.f32); e.call = { k: 'fn', fn: s.fn }; callee(s.fn, e.sp); return s.fn.ret; }
    if (s.k !== 'fn') { A.forEach(a => ex(a)); return err('E0222', f.sp, `\`${s.name}\` is a ${s.k}, not a function`, s.k === 'event' ? `raise it with \`emit ${s.name}(...)\`` : s.k === 'struct' ? `build it with \`${s.name} { field: value }\`` : null); }
    if (s.minimumArgs !== undefined && n !== s.params.length) {
      if (n < s.minimumArgs || n > s.params.length) {
        A.forEach(a => a.k === 'str' || ex(a));
        err('E0221', e.sp, `\`${s.name}\` takes ${s.minimumArgs} to ${s.params.length} arguments, found ${n}`);
        return s.ret;
      }
      for (const p of s.params.slice(n)) {
        const a = checkedDefault(s,p);
        if (!a) {
          if (!diags.errors.length) err('E0233',p.sp,'cyclic parameter default');
          return s.ret;
        }
        A.push(a.k === 'call' ? structuredClone(a) : { ...a });
      }
    } else if (!arity(s.params.length, s.name)) return s.ret;
    A.forEach((a, i) => { ex(a, s.params[i].ty); if (!same(a.ty, s.params[i].ty)) { expect(a, s.params[i].ty); } });
    // A direct runtime call selects a batch by number. Ordinary draw and
    // place statements have their own checked batch references below.
    if(s.mod===rt&&s.name.startsWith('set_'))viewChannels(s.name.slice(4),A[0]);
    if(s.mod===rt && (s.name==='draw_inst'||s.name==='place_inst'))rt.rawInstances=true;
    e.call = { k: 'fn', fn: s }; callee(s, e.sp); return s.ret;
  }
  // No tuple ABI. Resolve only a known vector, then use the ordinary
  // constructor so effects, evaluation order and both backends agree.
  function vectorLiteral(e,want){
    if(want===T.err)return T.err;
    if(want?.k!=='vec')return err('E0486',e.sp,'a component list needs an expected vector type',
      'declare the target as vec2, vec3 or vec4, or use an explicit vector constructor');
    const args=e.values;
    if(args.length!==want.n)return err('E0486',e.sp,
      'expected '+want.n+' components for '+want.name+', got '+args.length,
      'write one scalar per component or use '+want.name+'(...) to concatenate vectors or broadcast');
    for(const a of args){
      // Only literal magnitudes in the consecutive exact f32 range.
      // Keep unary minus in the tree, including for negative zero.
      const v=a.k==='un'&&a.op==='-'?a.a:a;
      if(v.k==='int'){
        if(v.v>16777216)return err('E0486',v.sp,'integer component is outside the exact literal range',
          'use a floating literal or an explicit conversion to specify rounding');
        v.k='float';
      }
    }
    e.k='call';e.args=args;delete e.values;
    e.f={k:'name',name:want.name,sp:[e.sp[0],e.sp[1],e.sp[1]+1]};
    return ctor(e,want.name,true);
  }
  // Closed integer intervals. No division, shifts, runtime domain
  // assumptions or reinterpretation of a typed operand. All products of
  // admitted endpoints fit in 48 bits and are exact in binary64. Reject
  // every intermediate outside [-2^24,2^24] before it can wrap in i32.
  // Compute on demand for a component or an unresolved row subscript.
  let exactRanges;
  function exactIntegerRange(root){
    const known=exactRanges??=new WeakMap(),pending=[root];
    while(pending.length){
      const e=pending.at(-1);
      if(known.has(e)){pending.pop();continue;}
      let range=null;
      if(e.k==='int')range=[e.v,e.v];
      else if(e.k==='name'||e.k==='un'&&e.op==='-'){
        const child=e.k==='name'?integerBindings.get(e.ref):e.a;
        // A loop induction range belongs to the indexing proof alone.
        if(child?.ty===T.i32){
          if(!known.has(child)){pending.push(child);continue;}
          const a=known.get(child);
          if(a)range=e.k==='name'?a:[-a[1],-a[0]];
        }
      }else if(e.k==='ifx'||e.k==='bin'&&(e.op==='+'||e.op==='-'||e.op==='*')){
        if(!known.has(e.a)){pending.push(e.a);continue;}
        if(!known.has(e.b)){pending.push(e.b);continue;}
        const a=known.get(e.a),b=known.get(e.b);
        if(a&&b){
          const [x,y]=a,[u,v]=b;
          if(e.k==='ifx')range=[Math.min(x,u),Math.max(y,v)];
          else if(e.op==='+')range=[x+u,y+v];
          else if(e.op==='-')range=[x-v,y-u];
          else range=[Math.min(x*u,x*v,y*u,y*v),Math.max(x*u,x*v,y*u,y*v)];
        }
      }
      if(range&&(range[0]<-16777216||range[1]>16777216))range=null;
      known.set(e,range);
      pending.pop();
    }
    return known.get(root);
  }
  function ctor(e, nm, componentsOnly=false) {
    const A = e.args, t = BUILTIN_TYPES[nm]; A.forEach(a => ex(a)); if (A.some(a => a.ty === T.err)) return t;
    if(componentsOnly){
      for(let i=0;i<A.length;i++){
        const a=A[i];
        if(a.ty!==T.i32||!exactIntegerRange(a))continue;
        // Retain integer evaluation (including conditions with effects).
        // Insert one checked conversion, identical to an explicit f32(a).
        A[i]={k:'call',f:{k:'name',name:'f32',sp:a.sp},args:[a],sp:a.sp,ty:T.f32,call:{k:'conv'}};
      }
      const i=A.findIndex(a=>a.ty!==T.f32);
      if(i>=0)return err('E0486',A[i].sp,'component '+(i+1)+' of '+nm+' needs f32, found '+A[i].ty.name,
        A[i].ty===T.i32?'convert the integer expression with f32(...)':
          'write one f32 per component, or use '+nm+'(...) to concatenate vectors');
    }
    if (nm === 'f32' || nm === 'i32') {
      if (A.length !== 1 || ![T.f32, T.i32, T.bool].includes(A[0].ty)) return err('E0223', e.sp, `\`${nm}(...)\` converts one f32, i32 or bool`);
      e.call = { k: 'conv' }; return t;
    }
    const total = A.reduce((s, a) => s + (isFloaty(a.ty) ? a.ty.words : NaN), 0);
    if (!(total === t.n || (A.length === 1 && A[0].ty === T.f32 && t !== T.quat))) return err('E0223', e.sp, `\`${nm}\` needs ${t.n} f32 components, found (${A.map(a => a.ty.name).join(', ')})`, A.some(a => a.ty === T.i32) ? 'integer literals are i32; write `1.0`' : null);
    e.call = { k: 'ctor' }; return t;
  }
  function literalId(value) {
    const id = strings.indexOf(value);
    return id < 0 ? strings.push(value) - 1 : id;
  }
  function labelSource(part) {
    const e=part.e,ref=e?.a;
    if(e?.k!=='index'||ref.k!=='member'||ref.name!=='labels')return;
    // Do not reserve "labels": an import may itself export an ordinary
    // array with that name. Respect lexical scope before module lookup.
    const root=ref.a;
    // A saved position can refer to the labels of a choice declaration
    // even when the live selection has moved. No read of that cell occurs.
    const rows=rowSource(root,'rowLabels');
    if(!rows&&!rowSource(root,'domainAttrs'))return;
    const source=root.ref;
    if(!source)return true; // name or visibility diagnostic already emitted
    const choices=rows?null:source.decl.domain?.choices;
    if(!rows&&!choices){
      err('E0481',ref.nsp,'state '+source.name+' has no @choices');
      return true;
    }
    if(rows)rowReference(source,'label',e.sp);
    else (cur.hints??=[]).push({state:source,sp:ref.sp,field:'labels'});
    if(part.labels||part.precision)err('E0485',e.sp,'a row label cannot take boolean alternatives or precision');
    const n=(choices??source.decl.rowLabels).length,index=expect(ex(e.i),T.i32),c=ceval(index);
    if(c!==undefined&&(c<0||c>=n))err('E0216',index.sp,'index '+c+' is outside this array of '+n);
    // Reserve one contiguous run per array even if other text was interned
    // earlier. Direct indexing can then use the normal bounds check + add.
    if(source.labelBase===undefined){
      const labels=choices??source.decl.rowLabels.map(label=>label.parts.map(x=>x.lit).join(''));
      const first=strings.indexOf(labels[0]);
      if(first>=0&&labels.every((x,i)=>x===strings[first+i]))source.labelBase=first;
      else{
        source.labelBase=strings.length;
        for(const label of labels)strings.push(label);
      }
    }
    part.row={base:source.labelBase,n,sp:e.sp};
    if(rows&&streams?.captureBindings)part.row.ref=source;
    part.e=index;
    return true;
  }
  function format(a) {
    // A format can branch, but strings never become general WL values.
    if (a.k === 'ifx') {
      expect(ex(a.c), T.bool);
      format(a.a); format(a.b);
      a.ty = T.str;
      return;
    }
    if (a.k !== 'str') { ex(a); err('E0209', a.sp, 'expected a string literal'); return; }
    a.ty = T.str;
    for (const p of a.parts) {
      if(labelSource(p))continue;
      if(p.e?.k==='member'&&p.e.a.k==='name'&&!local(p.e.a.name))
        domainText(p,lookup(mod,p.e.a.name),cur,err);
      if(p.options){
        expect(ex(p.e),T.i32);
        p.ids=p.options.map(literalId);p.fallback=literalId('?');
      }else if (p.labels) {
        expect(ex(p.e), T.bool);
        p.ids = p.labels.map(literalId);
      } else if (p.e) {
        const t = ex(p.e).ty;
        if (![T.f32, T.i32, T.bool, T.err].includes(t)) err('E0224', p.e.sp, `cannot format ${t.name}`, 'format its components separately');
      } else p.id = literalId(p.lit);
    }
  }
  function intrinsic(e, nm, arity) {
    const A = e.args; e.call = { k: 'intr', name: nm };
    const typed = (...ts) => { if (!arity(ts.length)) return false; ts.forEach((t, i) => expect(ex(A[i],t), t)); return true; };
    if(nm==='layout_fit'){
      effect('imprint.read',e.sp,'reads free presentation space');
      if(!arity(1))return T.err;
      const type=ex(A[0]).ty;
      if(type===T.err)return T.err;
      const ratio=type===T.f32?ceval(A[0]):undefined;
      if(!(ratio>0&&Number.isFinite(ratio)))
        return err('E0470',A[0].sp,'layout_fit needs a positive finite f32 constant aspect ratio',
          'use width divided by height, for example layout_fit(16.0/9.0)');
      const slots=options.layoutFits??=[];
      let index=slots.findIndex(v=>v.ratio===ratio);
      if(index<0)index=slots.push({ratio,sp:e.sp})-1;
      e.call.index=index;
      return T.vec4;
    }
    if (nm === 'require') {
      effect('require', e.sp, 'checks a build-time constraint');
      if (arity(2)) {
        expect(ex(A[0]), T.bool);
        if (A[1].k !== 'str' || !A[1].v.trim() || A[1].parts.some(p => p.e)) err('E0209', A[1].sp, 'require needs a literal diagnostic message');
      }
      return T.void;
    }
    if (nm === 'restart') { typed(); effect('state.write', e.sp, 'restarts the program'); return T.void; }
    if (nm === '$tick_seconds') { typed(); return T.f32; }
    if (nm === 'now') { typed(); effect('state.read', e.sp, 'reads the simulation clock'); return T.f32; }
    if(nm==='with_solar'){
      const surface=struct(core.syms.get('Surface'));
      effect('solar',e.sp,'sets the directional light response of a surface');
      typed(surface,T.vec3);
      options.resolvedSolar=true;
      return surface;
    }
    if(nm==='tangent_normal'){
      effect('sample2d',e.sp,'evaluates UV derivatives');
      typed(struct(core.syms.get('Fragment')),T.vec2,T.vec2,T.f32);
      return T.vec3;
    }
    if(nm==='sample_field'){
      effect('sample_field',e.sp,'samples a simulation field on the GPU');
      if(arity(3)){
        const candidate=A[0].k==='name'&&lookup(mod,A[0].name);
        const grid=candidate?.k==='imprint'?candidate:assetSym(A[0],'state');
        const t=grid && (grid.k==='imprint'?grid.ty:stateType(grid));
        const w=ceval(expect(ex(A[1]),T.i32));
        expect(ex(A[2],T.vec2),T.vec2);
        if(grid){
          if(grid.k==='imprint'&&!grid.inkField)
            err('E0233',A[0].sp,'sample_field requires a grid, use the generated name_field of an imprint with field N');
          else if(grid.inkField&&w!==grid.inkField)
            err('E0233',A[1].sp,'sample_field width must match the declared imprint field side '+grid.inkField);
          else if(!grid.inkField&&(grid.rt || grid.decl.attrs.trace || t.k!=='array' || t.el!==T.vec4))
            err('E0233',A[0].sp,'sample_field requires a persistent [vec4; N] state array');
          else if(!Number.isInteger(w)||w<2||t.n%w!==0||t.n/w<2)
            err('E0233',A[1].sp,'field width must be constant, divide the array length and give at least two rows and columns');
          else e.field={grid,w};
        }
      }
      return T.vec4;
    }
    if(nm==='sample_pbr'){
      effect('sample2d',e.sp,'samples a PBR texture set');
      if(arity(4)){
        e.image=assetSym(A[0],'texture');
        if(e.image && !e.image.decl.convention)err('E0233',A[0].sp,'sample_pbr requires a texture with normal_gl or normal_dx and orm');
        expect(ex(A[1]),struct(core.syms.get('Fragment')));
        expect(ex(A[2],T.vec2),T.vec2);
        expect(ex(A[3]),T.f32);
      }
      return struct(core.syms.get('Surface'));
    }
    if(nm==='sample2d'){
      effect('sample2d',e.sp,'samples a texture');
      if(arity(2)){
        e.image=assetSym(A[0],'texture');
        if(e.image?.decl.convention)err('E0233',A[0].sp,'use sample_pbr(set, f, uv, strength) for a PBR texture set');
        expect(ex(A[1],T.vec2),T.vec2);
      }
      return T.vec4;
    }
    if (nm === 'label_mask') {
      effect('label_mask', e.sp, 'samples a label_mask mask');
      if (!arity(4)) return T.f32;
      if (A[0].k !== 'str' || A[0].parts.some(p => p.labels) || A[0].v.split('|').some(t => !t.trim() || t.length > 64))
        err('E0209', A[0].sp, 'label_mask needs literal labels of 1–64 characters separated by |');
      expect(ex(A[1]), T.i32); expect(ex(A[2],T.vec2), T.vec2); expect(ex(A[3]), T.f32);
      return T.f32;
    }
    if (nm === 'key') {
      if (!arity(1)) return T.bool;
      if (A[0].k !== 'str') { err('E0209', A[0].sp, '`key` needs a literal key code such as "KeyW"'); return T.bool; }
      e.slot = keySlot(A[0].v, A[0].sp); effect('state.read', e.sp, 'reads the keyboard'); return T.bool;
    }
    if (nm === 'len') {
      if (!arity(1)) return T.i32;
      const t = ex(A[0]).ty;
      if (t !== T.err && t.k !== 'array') err('E0215', A[0].sp, `\`len\` needs an array, found ${t.name}`);
      rowReference(A[0].ref,'length',e.sp);
      e.cv = t.n;
      cur.direct = cur.direct.filter(d => d.sp !== A[0].sp);
      return T.i32;
    }
    if (nm === 'print') { effect('print', e.sp, 'prints'); if (arity(printCall.arity)) format(A[0]); useRt('cmd_print', 'cmd_lit', 'cmd_i32', 'cmd_f32', 'cmd_end'); return T.void; }
    if (nm === 'text') {
      effect('ink', e.sp, 'draws text'); if (!arity(textCall.arity,textCall.usage)) return T.void;
      textCall.args.forEach((t, i) => expect(ex(A[i],t), t));
      const value=A[textCall.args.length];format(value);
      if(options.vectorFont||sceneSelector?.parentFont)(cur.vectorLabels??=[]).push(value);
      useRt('cmd_text', 'cmd_lit', 'cmd_i32', 'cmd_f32', 'cmd_end'); return T.void;
    }
    const {params,driver,domain,result}=mathCall(nm);
    if(!domain){typed(...params);return result;}
    if(!arity(params.length))return A[0]?.ty??T.err;
    A.forEach(a=>ex(a));
    const t=A[driver].ty;
    if(A.some(a=>a.ty===T.err))return result??t;
    if(!domain.includes(t))return err('E0217',A[driver].sp,`\`${nm}\` cannot be applied to ${t.name}`, t === T.i32 ? 'convert with `f32(...)`' : null);
    if (LIBM.has(nm)) callee(core.syms.get('m_' + nm), e.sp);
    for(let i=0;i<params.length;i++){
      if(i===driver)continue;
      const role=params[i];
      if(role==='T|f32'&&A[i].ty===T.f32)continue;
      expect(A[i],typeof role==='string'?t:role);
    }
    return result??t;
  }
  const useRt = (...names) => names.forEach(n => cur.calls.push({ fn: rt.syms.get(n), sp: rt.syms.get(n)?.sp, internal: true }));
  function keySlot(code, sp) {
    if (!KEYS.has(code)) err('E0225', sp, `unknown key code \`${code}\``, suggest(code, [...KEYS]) ?? 'use KeyboardEvent.code names such as KeyW, ArrowUp or Space');
    if (!keys.has(code)) keys.set(code, keys.size); return keys.get(code);
  }

  // Labels, finite row data and restore are checked independently of the
  // Wasm initialization order. Only expand scalars and value constructors.
  function constant(e,records=false) {
    if (!e?.ty||e.ty===T.err) return false;
    if (e.k==='color') return e.v.every(Number.isFinite);
    if (records&&e.k==='struct')return e.vals.every(x=>constant(x,true));
    if (e.call?.k==='ctor') return e.args.every(x=>constant(x,records));
    if (e.ref?.k==='const'&&(e.ty.words>1||records&&e.ty.k==='struct')&&!e.ref.meshSample)
      return constant(e.ref.decl.e,records);
    if (![T.i32,T.bool,T.f32].includes(e.ty)) return false;
    const x=ceval(e);
    return e.ty===T.bool ? typeof x==='boolean' : Number.isFinite(x);
  }
  // Reuse the initializer's already resolved symbols, not names from the
  // calling scope. Only accept finite compile-time values. Never re-run
  // user functions, look up host state or introduce an implicit snapshot.
  function restoreValue(v,sp) {
    const fail=(msg,at=v.sp)=>err('E0484',sp,msg,'use an explicit assignment for a different value',
      [{msg:'declared here',sp:at}]);
    if (v.k!=='state'||v.rt||v.mod!==mod||v.decl.port==='input'||v.decl.observe||v.residentStatus)
      return fail('restore requires a writable state or output in this module');
    const init=v.decl.e;
    if (!constant(init)) return fail('restore needs a verified constant scalar, color or vector initializer',init?.sp);
    return {...init,sp};
  }
  // ---- statements; returns true when the block always returns
  function block(b) {
    scopes.push(new Map()); let done = false, warned = false;
    for (const s of b.body) { if (done && !warned) { diags.warn('W0301', s.sp, 'this code can never run'); warned = true; } done = stmt(s) || done; }
    popScope(); return done;
  }
  function stmt(s) {
    switch (s.k) {
      case 'let': { const want = s.tyx ? type(s.tyx, mod) : null; ex(s.e, want); if (want) expect(s.e, want); let ty = want ?? s.e.ty;
        if (ty === T.void) ty = err('E0203', s.e.sp, 'this call returns nothing');
        if (ty.k === 'array') ty = err('E0218', s.sp, 'arrays cannot be copied into locals', 'index the state or const array directly');
        s.v = declare(s.name, ty, s.mut, s.nsp);
        if(!s.mut&&ty===T.i32)integerBindings.set(s.v,s.e);
        return false; }
      case 'assign': {
        const t = ex(s.target).ty; let r = s.target;
        while ((r.k === 'member' && !r.ref) || r.k === 'index') { if (r.swz?.length > 1) err('E0226', r.sp, 'cannot assign to a swizzle', 'assign components one at a time'); r = r.a; }
        const v = r.ref;
        if (s.restore) {
          if (!v||t===T.err||!initializersValid) return false;
          s.e=restoreValue(v,r.sp);
          if (s.e===T.err) return false;
        } else if (v === null) { ex(s.e); return false; }
        if (r.k !== 'name' && r.k !== 'member') err('E0226', s.target.sp, 'cannot assign to this expression');
        else if (v?.k === 'local') { if (!v.mut) err('E0226', s.target.sp, `cannot assign to \`${v.name}\` because it is immutable`, v.loop ? 'loop variables cannot be changed' : v.param ? 'parameters are immutable; copy it into a `var`' : 'declare it with `var` instead of `let`', [{ msg: 'declared here', sp: v.sp }]); }
        else if (v?.k === 'state') { if(v.residentStatus)err('E0226',s.sp,'mesh residency is read-only'); if(v.decl.observe)err('E0226',s.sp,'frame statistics are read-only'); if(v.decl.port==='input')err('E0226',s.sp,'host inputs are read-only'); if (v.mod !== mod) err('E0226', s.target.sp, `state \`${v.name}\` can only be changed inside its own module`, 'export a function that changes it'); if (!v.rt) effect('state.write', s.sp, `writes state \`${v.name}\``,v); }
        else if (v?.k === 'uniform') {
          if(v.binding)err('E0226',s.target.sp,'cannot write a derived uniform '+v.name,
            'change its @view expression or use an ordinary uniform',[{sp:v.sp,msg:'bound here'}]);
          effect('uniform.write', s.sp, `sets uniform \`${v.name}\``);
        }
        else if (v) err('E0226', s.target.sp, `cannot assign to ${v.k} \`${v.name ?? ''}\``);
        if (!s.restore) ex(s.e, t);
        if (s.op === '=') expect(s.e, t); else { s.sp0 = s.sp; const r2 = bin(s, s.op[0], s.target, s.e); if (!same(r2, t)) err('E0203', s.sp, `\`${s.op}\` would change the type from ${t.name} to ${r2.name}`); }
        if (s.op==='=' && s.target.k==='member')checkSurface(s.target.a.ty,s.target.name,s.e);
        if (t.k === 'array') err('E0218', s.sp, 'arrays cannot be assigned as a whole', 'loop over the elements');
        return false;
      }
      case 'expr': { const t = ex(s.e).ty; if (t !== T.void && t !== T.err && !s.e.call?.fn?.attrs.discard) diags.warn('W0302', s.sp, `this ${t.name} result is ignored`); return false; }
      case 'if': { expect(ex(s.c), T.bool); const a = block(s.a), b = s.b ? block(s.b) : false; return a && b; }
      case 'while': { effect('cpu', s.sp, 'uses `while`'); expect(ex(s.c), T.bool); loops++; block(s.body); loops--; return false; }
      case 'for': { expect(ex(s.lo), T.i32); expect(ex(s.hi), T.i32); scopes.push(new Map()); s.v = declare(s.name, T.i32, false, s.nsp, { loop: true, param: true });
        if(hasRows)integerBindings.set(s.v,[ceval(s.lo),ceval(s.hi)-1]);
        loops++; block(s.body); loops--; popScope(); return false; }
      case 'break': case 'continue': if (!loops) err('E0227', s.sp, `\`${s.k}\` outside a loop`); return false;
      case 'return': { if (s.e) ex(s.e, cur.ret); const got = s.e ? s.e.ty : T.void; if (!same(got, cur.ret)) s.e ? (cur.ret === T.void ? err('E0203', s.sp, 'this block does not return a value') : expect(s.e, cur.ret)) : err('E0203', s.sp, `expected a ${cur.ret.name} return value`); return true; }
      case 'scene': {
        cur.scene=true;
        if (s.name === 'reflection') reflection = true;
        const sn = Object.hasOwn(SCENE,s.name)?SCENE[s.name]:null; if (!sn) { s.fields.forEach(f => ex(f.value)); err('E0228', s.nsp, `unknown scene statement \`${s.name}\``, suggest(s.name, Object.keys(SCENE)) ?? `use one of ${Object.keys(SCENE).join(', ')}`); return false; }
        effect('draw', s.sp, `sets the ${s.name}`); s.ty = fieldsOf(s, struct(core.syms.get(sn)), s.nsp);
        // A scene helper or a later branch can enable a channel. Only
        // remove it when every assignment is provably zero.
        viewChannels(s.name,s);
        if(s.name==='light' && s.fields.some(f=>f.name==='cone' && ceval(f.value)!==0))rt.spots=true;
        s.fn = rt.syms.get('set_' + s.name); callee(s.fn, s.sp); return false;
      }
      case 'draw': {
        s.part=!!cur.decl?.part;
        if (s.part && !s.bake) err('E0240',s.sp,'use `place` inside a part, then mount it from world or on view');
        effect(s.part ? 'assemble' : s.bake ? 'place' : 'draw', s.sp, s.part ? 'places a component' : s.bake ? 'places static objects' : 'draws objects');
        let me = s.mesh, idx = null; if (me.k === 'index') { idx = expect(ex(me.i), T.i32); me = me.a; }
        const mesh = assetSym(me, 'mesh'), mat = assetSym(s.mat, 'material');
        if (mesh && !!mesh.decl.count !== !!idx) err('E0229', s.mesh.sp, mesh.decl.count ? `\`${mesh.name}\` is a mesh array; pick one with \`${mesh.name}[i]\`` : `\`${mesh.name}\` is a single mesh, not an array`);
        expect(ex(s.at), struct(core.syms.get('Transform'))); if (s.tint) expect(ex(s.tint,T.vec4), T.vec4);
        if (mesh && mat) {
          const key = mesh.id + ':' + mat.id;
          if (!batches.has(key)) batches.set(key, { mesh, mat });
          s.batch = batches.get(key);
          // A shared batch can have implicit and explicit placements. Keep
          // the first implicit site local until this function is reachable.
          const draws=cur.draws??=new Map();
          const autoRay=!s.radiance&&options.cinema?.rayMaterials?s.sp:null;
          draws.set(s.batch,draws.get(s.batch)??autoRay);
          // Track possible formula variants at the same reachable draw
          // sites as the material. A dynamic subscript needs its full family.
          if(mesh.decl.patch&&(autoRay||s.radiance)){
            const id=idx?ceval(idx):0;
            (cur.patchRays??=[]).push({batch:s.batch,id});
          }
        }
        if(s.radiance){
          expect(ex(s.radiance,T.vec3),T.vec3);
          if(!options.cinema||options.cinema.rayTriangles===0)
            err('E0266',s.sp,'radiance needs cinema with nonzero rayTriangles capacity');
          if(mat?.fns.displace)
            err('E0266',s.sp,'radiance needs geometry without displacement');
          if(s.batch)s.batch.ray=true;
          options.rayGeometry=true;
        }
        s.idx = idx;
        if (!s.part) {s.fn=rt.syms.get(s.bake ? 'place_inst' : 'draw_inst'); callee(s.fn,s.sp);}
        return false;
      }
      case 'emit': {
        effect('state.write', s.sp, 'emits an event'); let ev; if (s.f.k === 'member') { resolveMember(s.f); ev = s.f.ref; } else ev = lookup(mod, s.f.name);
        if (ev?.k !== 'event') { s.args.forEach(a => ex(a)); if (ev !== null || s.f.k !== 'member') err('E0206', s.f.sp, `unknown event \`${s.f.name}\``, suggest(s.f.name ?? '', events.map(x => x.name))); return false; }
        if (ev.params.length !== s.args.length) err('E0221', s.sp, `event \`${ev.name}\` carries ${ev.params.length} values, found ${s.args.length}`);
        s.args.forEach((a, i) => { ex(a); if (ev.params[i]) expect(a, ev.params[i].ty); }); s.ev = ev; return false;
      }
    }
  }
  function assetSym(e, k) {
    let s; if (e.k === 'name') s = lookup(mod, e.name); else if (e.k === 'member' && resolveMember(e)) { s = e.ref; if (!s) return null; }
    if (s?.k === k) return s;
    err('E0207', e.sp, s ? `\`${e.name}\` is a ${s.k}, expected a ${k}` : `unknown ${k} \`${e.name ?? '?'}\``, suggest(e.name ?? '', (k === 'mesh' ? meshes : k==='texture'?textures:k==='state'?states:materials).map(m => m.name))); return null;
  }
  function body(fn) {
    cur = fn; mod = fn.mod; loops = 0; scopes = [new Map()];
    for (const p of fn.params) p.v = declare(p.name, p.ty, false, p.sp, { param: true });
    const done = block(fn.body); scopes = [];
    if (fn.ret !== T.void && !done) err('E0230', fn.sp, `\`${fn.name}\` must return ${fn.ret.name} on every path`, 'add a `return` at the end or in the missing branch');
    cur = null;
  }
  const mkFn = (m, name, sp, params, ret, b, attrs = {}) => { const fn = { k: 'fn', name, mod: m, sp, params, ret, body: b, attrs, direct: [], calls: [] }; if (attrs.eff) fn.fixed = [{ eff: attrs.eff, sp, what: `is a ${attrs.eff} operation` }]; fns.push(fn); return fn; };

  // ---- effects: walk the call graph from each entry point and report the first offending path
  function checkContext(fn, ctx) {
    const { what, ok } = CTX[ctx], seen = new Set(), shader = ctx === 'compute' || ctx === 'gpu' || ctx === 'surface';
    const walk = (f, path) => {
      if (ctx === 'part' && f === fn && path.length) {
        err('E0241',path.at(-1).sp,'a part cannot contain itself');
        return;
      }
      if (shader && path.slice(0, -1).some(p => p.fn === f)) { err('E0241', path.find(p => p.fn === f).sp, `\`${f.name}\` is recursive, which GPU code does not support`); return; }
      if(ctx==='pure'&&fn.decl?.network&&path.length&&(f===fn||path.slice(0,-1).some(p=>p.fn===f))){
        err('E0471',path.at(-1).sp,'recursive network coefficient through '+f.name,'supply an explicit boundary or declare a network link');
        return;
      }
      if (seen.has(f)) return; if(f!==fn)seen.add(f);
      // A part can be mounted both statically and by a per-frame caller.
      if(ctx==='paint' && (f.draws?.size || f.scene)) {
        err('E0240',path.at(-1)?.sp??f.sp,'texture drawing only accepts 2D commands');
        return;
      }
      if(ctx==='view' && f===rt.syms.get('emit_volume'))localFog=true;
      // Texture paint has its own rasterizer. Only labels reachable from
      // on view can use the program face, even in a shared helper.
      if(ctx==='view'&&f.vectorLabels){
        const labels=options.vectorLabels??=new Set();
        for(const value of f.vectorLabels)labels.add(value);
      }
      if(ctx==='view'||ctx==='world')for(const [b,autoRay] of f.draws??[]){
        b.reachable=true;
        if(autoRay)b.autoRay??=autoRay;
        if(ctx==='view')b.dynamic=true;
      }
      if(ctx==='view'||ctx==='world')for(const {batch,id} of f.patchRays??[]){
        if(Number.isInteger(id)&&id>=0&&id<batch.mesh.count)(batch.patchIds??=new Set()).add(id);
        else batch.allPatches=true;
      }
      // Ordinary functions have no implicit parent. A mount in such a
      // helper would silently put the child in global coordinates.
      if (ctx === 'part' && !f.decl?.part && f.direct.some(d=>d.eff==='assemble')) {
        err('E0240',path.at(-1).sp,'a helper mounting child parts must itself be a part');
        return;
      }
      const effects=f.fixed ?? f.direct;
      if(ctx==='binding')for(const d of effects)if(d.eff==='uniform.read'){
        const u=d.state;
        if(!u?.binding)err('E0490',path[0]?.sp??d.sp,'@view cannot depend on a manually assigned uniform',
          'read state, another @view binding, or assign both explicitly inside on view',
          [{sp:d.sp,msg:d.what}]);
        else if(!fn.reads.has(u))fn.reads.set(u,d.sp);
      }
      // The same walk visits imported helpers. Pure arithmetic and 2D
      // commands have no frame inputs. Camera queries are view-dependent.
      if(ctx==='paint'&&effects.some(d=>d.eff!=='ink'&&d.eff!=='cpu'))fn.dynamicPaint=true;
      const frame=ctx==='gpu'||ctx==='surface'||(ctx==='compute'&&fn.frame);
      for (const d of effects) if (!ok.includes(d.eff)&&!(frame&&d.eff==='view.input')) {
        const top = path[0], notes = path.slice(1).map(p => ({ msg: 'through this call', sp: p.sp })).concat(top ? [{ msg: `${d.what} here`, sp: d.sp }] : []);
        err('E0240', top?.sp ?? d.sp, top ? `${what} cannot call \`${top.fn.name}\`, which ${d.what}` : `${what} cannot do this: it ${d.what}`, WHY[d.eff], notes);
      }
      if (!f.fixed) for (const c of f.calls) if (c.fn && !c.internal && !(shader && c.fn.name.startsWith('m_') && c.fn.mod === core)) walk(c.fn, [...path, c]);
    };
    walk(fn, []);
  }

  // ---- driver
  core = load(resolve(LIB, 'core.wl'), null, []); rt = load(resolve(LIB, 'rt.wl'), null, []);
  const main = load(resolve(entry), null, []);
  // Keep short debug names unless modules collide. The first import path
  // identifies a shared module even when reached through several aliases.
  // Reserve every existing name first (a file may be named main.east.wl).
  const names = new Set(), duplicates = new Set();
  for (const m of order) {
    if (names.has(m.name)) duplicates.add(m.name);
    names.add(m.name);
  }
  for (const m of order) if (m !== main && duplicates.has(m.name)) {
    let key = m.route;
    while (names.has(key)) key = '@' + key;
    names.add(key);
    m.name = key;
  }
  const options={},storage=[],kernels=[],readbacks=[],residency=[];
  let scene,reflectedMedium;
  let presentation = null, program = null, sky = null; const world = [], entries = [];
  for (const m of order) for (const d of m.decls) if (d.nsp && d.name && !['use', 'on'].includes(d.k)) define(m, { k: d.k, name: d.name, pub: d.pub, decl: d, sp: d.nsp, ty: d.k === 'struct' ? { k: 'struct', name: d.name, mod: m, words: 0 } : null });
  declareResponseSamples(order,define);
  for (const m of order) for (const s of m.syms.values()) if (s.k === 'struct') struct(s);
  for (const m of order) for (const s of [...m.syms.values()]) {
    const d = s.decl;
    if (d && !m.lib && Object.keys(d.attrs).some(a => a !== 'option' && a !== 'on_change' && a !== 'view')) err('E0231', s.sp, 'attributes are reserved for the standard library');
    if (d?.attrs.option !== undefined && d.k!=='type' && !(d.k === 'const' && d.pub && ['f32','i32'].includes(d.tyx.name) && (d.attrs.option === true || Number.isFinite(d.attrs.option))))
      err('E0211', s.sp, '@option requires a public numeric constant and an optional numeric minimum');
    if (d?.network) (options.networks??=[]).push({module:m.name,...d.network});
    if (d?.opticalModel) (options.opticalModels??=[]).push({module:m.name,...d.opticalModel});
    if (s.k === 'fn') { Object.assign(s, mkFn(m, s.name, s.sp, d.params.map(p => ({ ...p, ty: type(p.tyx, m) })), type(d.retx, m), d.body, d.attrs)); fns[fns.length - 1] = s;
      if (s.ret.k==='array') err('E0218', d.retx.sp, 'functions cannot return arrays', 'pass an index and return the selected element');
      if (s.params.at(-1)?.defaultValue) s.minimumArgs = s.params.findIndex(p=>p.defaultValue);
      for (const p of s.params) if (p.ty.k === 'array') err('E0218', p.sp, 'arrays cannot be passed as parameters', 'pass an index into a `state` or `const` array'); }
    if (s.k === 'event') { s.params = d.params.map(p => ({ ...p, ty: type(p.tyx, m) })); s.id = events.push(s) - 1; s.handlers = []; for (const p of s.params) if (p.ty.k === 'array') err('E0218', p.sp, 'events cannot carry arrays'); }
    if(s.k==='storage'){
      if(m!==main||s.pub)err('E0260',d.sp,'storage belongs in the main module');
      s.ty=type(d.tyx,m);
      if(s.ty.k!=='array'||![T.i32,T.f32,T.vec2,T.vec4].includes(s.ty.el)||s.ty.n>4194240||s.ty.n*4*s.ty.el.words>67108864)
        err('E0260',d.sp,'expected [i32, f32, vec2 or vec4; count] with 1..4194240 elements and at most 64 MiB');
      else storage.push({name:s.name,type:s.ty.el.name,count:s.ty.n,width:s.ty.el.words});
    }
    if (s.k === 'state') { s.rt = !!d.attrs.rt; states.push(s); }
    if (s.k === 'uniform') { s.slot = uniforms.push(s) - 1; s.ty = type(d.tyx, m); if (s.ty.words > 4 || !s.ty.words) err('E0232', s.sp, 'uniforms must be a scalar, vector or quat'); }
    if (s.k === 'const') consts.push(s);
  }
  const historyCalls=declareChartHistories(main,diags,{define,mkFn,states,constant:e=>ceval(expr0(e,main,T.f32))});
  options.imprints=declareImprints(order,main,define,(n,m)=>{expr0(n,m,T.i32);expect(n,T.i32);return ceval(n);},err);
  const ports=options.ports=hostPorts(main,states,stateType,err);
  for(const d of main.decls)if(d.k==='reside'){
    const s=main.syms.get(d.status.v);
    if(s?.k==='state')s.residentStatus=true;
  }
  const hasRows=consts.some(rowArray);
  const sampled=sampleDeclarations(consts,type,err);
  const arrayInit = (s, ty) => { const e = s.decl.e; if (e.ty || s.decl.attrs.baked || ty===T.err) return; const save = [cur, scopes, mod]; cur = { direct: [], calls: [], arrayOk: ty.k === 'array' }; scopes = [new Map()]; mod = s.mod; ex(e, ty); expect(e, ty); checkInitial({ name: s.name, ...cur }); s.initFns = cur.calls; [cur, scopes, mod] = save; };
  for (const s of consts) {
    if(sampled.has(s))continue;
    const ty=constType(s);
    if(ty.k==='array'){
      arrayInit(s,ty);
      if(rowArray(s)&&!diags.errors.length)
        for(const item of s.decl.e.items)if(!constant(item,true))
          err('E0485',item.sp,'expected a finite compile-time row',
            'use scalar constants, colors, vectors or records; select other arrays outside the row');
    }
  }
  for (const f of fns) if (f.minimumArgs !== undefined)
    for (const p of f.params.slice(f.minimumArgs)) checkedDefault(f,p);
  const bindings=[];
  for (const s of [...states, ...uniforms]) {
    if(s.k!=='uniform'||!s.decl.attrs.view){arrayInit(s,s.k==='state'?stateType(s):s.ty);continue;}
    if(s.ty.k==='array'||s.ty.k==='struct')
      err('E0232',s.sp,'@view uniforms must be scalars, vectors or quaternions');
    bindings.push(s);
  }
  if(!diags.errors.length)for(const s of states){
    const projection=s.decl.control?.projections?.get('choices');
    if(!projection)continue;
    // An imported array can itself be named "indices". Respect its
    // qualified name before interpreting a final property as a projection.
    const indices=projection.k==='member'&&projection.name==='indices'&&
      !(projection.a.k==='name'&&lookup(s.mod,projection.a.name)?.k==='module');
    const source=expr0(indices?projection.a:projection,s.mod);
    if(source.ty!==T.err)projectChoices(s,source.ref,indices,ceval,err);
  }
  const initializersValid=!diags.errors.length;
  if(initializersValid&&states.some(s=>s.decl.domainAttrs||s.decl.control))
    options.domains=declareDomains(order,states,(e,s)=>{
      if(e!==s.decl.e){expr0(e,s.mod,s.ty);expect(e,s.ty);}
      return ceval(e);
    },err,(projection,state)=>{
      const root=projection.a;
      if(!rowSource(root,'rowLabels',state.mod))expr0(root,state.mod);
      else if(!root.ref)return;
      const labels=root.ref?.decl?.rowLabels;
      if(labels)rowReference(root.ref,'choices',projection.sp);
      if(!labels&&root.ty!==T.err)err('E0485',projection.sp,'expected the labels of a labelled constant array');
      return labels;
    });
  let meshId = 0;
  for (const m of order) for (const s of m.syms.values()) {
    const d = s.decl;
    if (s.k === 'mesh') { s.id = meshId; s.count = 1; meshes.push(s); if (d.count) { const n = ceval(expr0(d.count, m)); if (!Number.isInteger(n) || n < 1 || n > 4096) err('E0211', d.count.sp, 'mesh array length must be an i32 constant from 1 to 4096'); else s.count = n; if (!d.patch && d.params.length !== 1) err('E0221', s.sp, `mesh array \`${s.name}\` needs one index parameter: \`mesh ${s.name}[N](i)\``); }
      meshId += s.count;
      if (d.patch) {
        if (d.spans) s.spans = d.spans.map(e => {
          const n = ceval(expect(expr0(e, m), T.i32));
          if (!Number.isInteger(n) || n < 1 || n > 64) err('E0221', e.sp, 'patch spans must be constant integers between 1 and 64');
          return n;
        });
        const arity = d.count ? 3 : 2;
        if (d.params.length !== arity) err('E0221', s.sp, d.count ? 'a patch family takes (index, u, v)' : 'a patch takes (u, v)');
        const args = d.params.map((p,i)=>({...p,ty:d.count && !i ? T.i32 : T.f32}));
        s.patch = mkFn(m, 'patch_'+s.name, s.sp, args, T.vec3, d.body);
        entries.push([s.patch, 'patch']);
      } else if (d.body) { s.fn = mkFn(m, 'mesh_' + s.name, s.sp, d.params.map(p => ({ ...p, ty: T.i32 })), T.void, d.body); entries.push([s.fn, 'mesh']); } else s.file = resolve(dirname(m.path), d.file); }
    if(s.k==='texture'){
      if(textures.some(x=>x.name===s.name))err('E0202',s.sp,'duplicate host texture name');
      s.id=textures.push(s)-1;
      if(d.file!==undefined){
        if(!/\.png$/i.test(d.file))err('E0251',s.sp,'texture source must be a PNG file');
        s.file=resolve(dirname(m.path),d.file);
        if(d.convention){
          if(![d.normal,d.orm].every(path=>/\.png$/i.test(path)))err('E0251',s.sp,'PBR normal and ORM files must be PNG');
          d.space??='srgb'; d.filter??='mipmap'; d.address??='repeat';
          s.orm=resolve(dirname(m.path),d.orm);
          s.detail={id:textures.length,sp:s.sp,name:s.name+'.detail',file:resolve(dirname(m.path),d.normal),
            decl:{space:'linear',filter:d.filter,address:d.address},packed:true};
          textures.push(s.detail);
        }
      }
      else for(const axis of ['width','height']){
        const v=ceval(expect(expr0(d[axis],m),T.i32));
        if(!Number.isInteger(v)||v<1||v>4096)err('E0233',d[axis].sp,'texture dimensions must be constant integers 1..4096');
        s[axis]=v;
      }
      if(d.body){
        if(d.space==='linear')err('E0233',s.sp,'2D paint commands use sRGB');
        s.paint=mkFn(m,'paint_'+s.name,s.sp,[],T.void,d.body);
        entries.push([s.paint,'paint']);
      }
    }
    if (s.k === 'material') { s.id = materials.push(s) - 1; s.fns = {}; const S = n => struct(core.syms.get(n));
      for (const [st, x] of Object.entries(d.stages)) { if (x.params.length !== 1) err('E0221', x.sp, `\`${st}\` takes one parameter`); s.fns[st] = mkFn(m, `${st}_${s.name}`, x.sp, x.params.slice(0, 1).map(p => ({ ...p, ty: S(st === 'surface' ? 'Fragment' : 'Vertex') })), st === 'surface' ? S(d.medium?'Medium':'Surface') : st==='varying'?T.vec4:T.vec3, x.body); entries.push([s.fns[st], st === 'surface' ? 'surface' : 'gpu']); } }
    if (s.k === 'timeline') timeline(s, m);
  }
  function timeline(s, m) {
    const d = s.decl; s.members = new Map(); const num = e => { const v = ceval(expect(expr0(e, m), T.f32)); if (v === undefined) err('E0233', e.sp, 'timeline times must be compile-time constants'); return v ?? 0; };
    const dur = num(d.dur); s.members.set('duration', { k: 'cue', name: 'duration', value: dur });
    const add = (x, v) => { if (s.members.has(x.name)) err('E0202', x.sp, `\`${x.name}\` is already defined in this timeline`); s.members.set(x.name, v); };
    for (const c of d.cues) { const v = num(c.e); if (v < 0 || v > dur) err('E0234', c.e.sp, `cue at ${v}s is outside the ${dur}s timeline`); add(c, { k: 'cue', name: c.name, value: v }); }
    for (const t of d.tracks) {
      const ty = type(t.tyx, m); if (!['linear', 'smooth', 'spline', 'step'].includes(t.mode)) err('E0235', t.msp, `unknown interpolation \`${t.mode}\``, 'use linear, smooth, spline or step');
      if (t.mode !== 'step' && !(isFloaty(ty) || ty === T.quat)) err('E0235', t.tyx.sp, `${ty.name} tracks can only use \`step\``);
      if (!t.keys.length) err('E0236', t.sp, `track \`${t.name}\` has no keys`);
      let last = -1; const fn = mkFn(m, `${s.name}_${t.name}`, t.sp, [{ name: 't', ty: T.f32, sp: t.sp }], ty, null); fn.track = t; fn.direct = [{ eff: 'cpu', sp: t.sp, what: 'samples a timeline' }]; cur = fn; scopes = [new Map()]; mod = m;
      for (const k of t.keys) { k.t = num(k.at); expect(ex(k.v, ty), ty);
        if (k.t < last || (k.t === last && !k.cut)) err('E0237', k.at.sp, `key times must increase: ${k.t}s comes after ${last}s`, k.t === last ? 'write `cut` before the second key to jump at the same time' : null);
        if (k.t > dur) err('E0234', k.at.sp, `key at ${k.t}s is outside the ${dur}s timeline`); last = k.t; }
      cur = null; entries.push([fn, 'pure']); add(t, { k: 'track', name: t.name, tl: s, fn });
    }
  }
  for (const m of order) for (const d of m.decls) {
    const once = (prev, what) => { if (prev) err('E0202', d.sp, `only one \`${what}\` is allowed`); };
    if(['cinema','cloud','universe'].includes(d.k)){
      if(m!==main||d.pub||options[d.k])err('E0260',d.sp,d.k+' must occur once in the main module');
      // Validate scene reflection once the existing draw reachability pass
      // has identified the materials on the secondary path.
      const intent=sceneReflection(d);
      if(intent)scene=d;
      options[d.k]=intent??worldOptions(d,diags);
    }
    if(d.k==='reside'){
      const mesh=main.syms.get(d.mesh.v),want=main.syms.get(d.want.v),status=main.syms.get(d.status.v);
      if(m!==main||d.pub||mesh?.k!=='mesh'||mesh.decl.patch){
        err('E0265',d.sp,'reside needs an indexed mesh or mesh array in main');continue;
      }
      const valid=(s,el)=>{
        if(s?.k!=='state')return false;
        const t=stateType(s);
        return mesh.decl.count?t.k==='array'&&t.el===el&&t.n===mesh.count:t===el;
      };
      const shape=name=>mesh.decl.count?'['+name+';'+mesh.count+']':name;
      if(!valid(want,T.bool))err('E0265',d.want.sp,'expected '+shape('bool')+' state or input');
      else if(!valid(status,T.i32)||status.decl.port==='input')err('E0265',d.status.sp,'expected '+shape('i32')+' state or output');
      else if(residency.some(r=>r.mesh===mesh||r.status===status))err('E0265',d.sp,'only one residency owner per mesh and status');
      else residency.push({mesh,want,status});
    }
    if(d.observe){
      if(m!==main||d.pub||options.observe||m.syms.has('FrameStats'))
        err('E0264',d.sp,'observe binds one read-only core FrameStats in the main module');
      else options.observe=m.syms.get(d.name);
    }
    if(d.k==='checkpoint'){
      const save=m.syms.get(d.save.v),load=m.syms.get(d.load.v);
      if(m!==main||d.pub||options.checkpoint||save===load||
        [save,load].some(s=>s?.k!=='state'||s.decl.port||stateType(s)!==T.bool))
        err('E0264',d.sp,'checkpoint needs two distinct local bool states in the main module');
      else options.checkpoint={save,load};
    }
    if(d.k==='readback'){
      const {rate,target,source,offset,when}=d;
      const bad=(msg,where=d)=>err('E0263',where.sp,msg);
      if(m!==main||d.pub||!['start','tick'].includes(rate)){
        bad('readback belongs in main after start or tick computations');continue;
      }
      const src=storage.find(b=>b.name===source.v),dst=m.syms.get(target.v);
      if(!src){bad('expected a declared GPU storage buffer',source);continue;}
      if(dst?.k!=='state'||dst.decl.port==='input'||dst.residentStatus){
        bad('readback requires a writable state or output',target);continue;
      }
      const ty=stateType(dst),el=ty.k==='array'?ty.el:ty,count=ty.k==='array'?ty.n:1;
      if(el!==T[src.type]){bad('expected '+src.type+' or an array of '+src.type,target);continue;}
      const index=offset.k==='id'?m.syms.get(offset.v):undefined,flag=when&&m.syms.get(when.v);
      if(offset.k!=='int'&&(index?.k!=='state'||stateType(index)!==T.i32)){
        bad('readback index must be an i32 state or integer literal',offset);continue;
      }
      if(when&&(flag?.k!=='state'||stateType(flag)!==T.bool)){
        bad('readback condition must be a bool state',when);continue;
      }
      const start=index?0:offset.v;
      if(start+count>src.count){bad('readback exceeds '+src.name+' length '+src.count,offset);continue;}
      if(readbacks.some(r=>r.dst===dst&&r.rate===rate)){
        bad('a state may receive only one readback per phase',target);continue;
      }
      const writers=main.decls.filter(k=>k.k==='compute'&&k.target===source.v);
      if(writers.some(k=>k.rate==='frame'||k.rate==='manual')||
         (rate==='start'&&writers.length&&!writers.some(k=>k.rate==='start'))){
        bad('readback needs data available at the '+rate+' boundary, independent of display timing',source);continue;
      }
      readbacks.push({rate,source:src.name,dst,start,index,flag,count,words:count*src.width});
      continue;
    }
    if(d.k==='compute'){
      const dest=m.syms.get(d.target);
      if(m!==main||d.pub||dest?.k!=='storage'||!dest.ty.el){err('E0260',d.sp,'compute needs a storage output in the main module');continue;}
      if(dest.decl.source)err('E0260',d.sp,'CPU-backed storage cannot be a compute output');
      if(!['start','tick','frame','manual'].includes(d.rate))err('E0260',d.sp,'expected start, tick, frame or manual');
      if(d.inverse){
        const inverse=checkInverse(d,m,storage,err,stateType);
        if(inverse)kernels.push({name:d.name,rate:d.rate,target:d.target,sp:d.sp,inverse});
        continue;
      }
      if(d.rank){
        const {source,field,order}=d.rank;
        const input=storage.find(b=>b.name===source.v),out=storage.find(b=>b.name===d.target);
        if(!input||!out){err('E0261',source.sp,'argsort needs a declared storage buffer');continue;}
        if(input===out||out.type!=='i32'||out.count!==input.count){
          err('E0261',d.sp,'argsort needs a separate [i32; '+input.count+'] destination');continue;
        }
        const axis=field?'xyzw'.indexOf(field.v):0;
        if((input.width===1&&field)||(input.width>1&&(!field||field.v.length!==1||axis<0||axis>=input.width))){
          err('E0261',field?.sp??source.sp,input.width===1?'scalar keys take no component':'choose one vector component from '+'xyzw'.slice(0,input.width));continue;
        }
        if(order&&!['ascending','descending'].includes(order.v)){
          err('E0261',order.sp,'expected ascending or descending');continue;
        }
        const {capacity,stages}=rankShape(input.count);
        out.capacity=capacity;
        kernels.push({name:d.name,rate:d.rate,target:d.target,sp:d.sp,
          rank:{source:input.name,width:input.width,type:input.type,count:input.count,axis,
            descending:order?.v==='descending',passes:stages.length}});
        continue;
      }
      if(!d.params.length||d.params.length>3){err('E0260',d.sp,'compute takes (index[, step[, dt]])');continue;}
      const f=mkFn(m,'kernel_'+d.name,d.sp,d.params.map((p,i)=>({...p,ty:i===2?T.f32:T.i32})),dest.ty.el,d.body);
      if(d.rate==='frame')f.frame=true;
      kernels.push({name:d.name,rate:d.rate,target:d.target,fn:f});
      entries.push([f,'compute']);
    }
    if (d.k === 'presentation') {
      if(m!==main || d.pub)err('E0238',d.sp,'presentation belongs in the main file');
      once(presentation,'presentation');
      if(d.iterations){
        const uses=d.listRefs=[];
        const ok=!diags.errors.length&&expandLists(d,{
          source:root=>rowSource(root,'tyx',m)&&root.ref,
          scalar:e=>{
            if(expr0(e,m).ty!==T.i32)return;
            if(e.ref)uses.push({ref:e.ref,sp:e.sp});
            return ceval(e);
          },
          record(s,kind,sp){rowReference(s,kind,sp);uses.push({ref:s,sp});},
          ceval,ports,error:err
        });
        if(!ok||diags.errors.length)continue;
        options.staticLists=d.ranges;
      }
      presentation=checkPresentation(d,m,readFile,diags,ports,assets);
    }
    if (d.k === 'program') { if (m !== main) err('E0238', d.sp, '`program` belongs in the main file'); once(program, 'program'); program = { title: d.title }; const okF = { font:'font', transparent:'bool', aspect: 'f32', tick_rate: 'f32', frame_ms: 'f32', lod_px: 'f32', triangles: 'i32', draws: 'i32' };
      for(const f of d.fields){
        if(f.name==='font'){
          if('vectorFont' in options)err('E0202',f.sp,'only one program font is allowed');
          else options.vectorFont=checkVectorFont(f.value,m,assets,diags);
          continue;
        }
        const t = okF[f.name]; if (!t) { err('E0206', f.sp, `unknown program setting \`${f.name}\``, suggest(f.name, Object.keys(okF)) ?? `settings are ${Object.keys(okF).join(', ')}`); continue; } const v = ceval(expect(expr0(f.value, m), T[t])); if (t==='bool' ? v===undefined : !(v > 0)) err('E0233', f.value.sp, `\`${f.name}\` must be a positive constant`); program[f.name] = v; } }
    if (d.k === 'sky') {
      once(sky,'sky');
      if (d.params.length < 1 || d.params.length > 2) err('E0221',d.sp,'`sky` takes a view direction and optionally an environment flag');
      sky = mkFn(m,'sky',d.sp,d.params.slice(0,2).map((p,i)=>({...p, ty:i ? T.bool : T.vec3})),T.vec3,d.body);
      entries.push([sky,'gpu']);
    }
    if (d.k === 'world') { const f = mkFn(m, 'world', d.sp, [], T.void, d.body); world.push(f); entries.push([f, 'world']); }
    if (d.k === 'on') {
      const nm = (d.name === 'pointer' || d.name === 'touch' && d.sub) ? `${d.name} ${d.sub}` : d.name; let tys = d.mod ? null : HANDLERS[nm]?.map(n => T[n]), ev = null;
      if (!tys) { const src = d.mod ? m.syms.get(d.mod)?.target?.syms : m.syms; ev = src?.get(d.name); if (ev?.k !== 'event') { err('E0206', d.nsp, `unknown event \`${nm}\``, suggest(nm, [...Object.keys(HANDLERS), ...events.map(e => e.name)])); continue; } if (d.mod && !ev.pub) err('E0204', d.nsp, `event \`${d.name}\` is private to module \`${d.mod}\``); tys = ev.params.map(p => p.ty); }
      if (tys.length !== d.params.length) { err('E0221', d.nsp, `\`on ${nm}\` provides ${tys.length} value${tys.length === 1 ? '' : 's'}, found ${d.params.length} name${d.params.length === 1 ? '' : 's'}`, tys.length ? `types are (${tys.map(t => t.name).join(', ')}); prefix a name with _ if unused` : null); continue; }
      const fn = mkFn(m, 'on_' + nm.replace(' ', '_'), d.nsp, d.params.map((p, i) => ({ ...p, ty: tys[i] })), T.void, d.body);
      const h = { on: nm, fn, slot: d.arg !== null && d.arg !== undefined ? keySlot(d.arg, d.nsp) : 0, down: d.sub === 'down' }; ev ? ev.handlers.push(h) : handlers.push(h); entries.push([fn, d.name === 'view' ? 'view' : 'sim']);
    }
  }
  for(const s of sampled.keys()){
    const d=s.meshSample;
    if(d?.mesh&&d.index>=d.mesh.count)err('E0262',s.sp,'sample_mesh index exceeds mesh count '+d.mesh.count);
  }
  for(const b of storage){
    const d=main.syms.get(b.name)?.decl;
    if(!d?.source)continue;
    const a=main.syms.get(d.source);
    if(a?.k==='uniform'){
      if(b.count!==1||a.ty!==T[b.type]){
        err('E0260',d.sp,'uniform storage needs one matching scalar or vector');
        continue;
      }
      options.viewInputs=true;
      for(const k of kernels)if(k.rate!=='frame'&&(k.rank?.source===b.name||k.inverse?.src.name===b.name))
        err('E0260',k.sp,'uniform storage requires frame scheduling');
      for(const r of readbacks)if(r.source===b.name)
        err('E0263',d.sp,'a uniform mirror cannot feed a simulation readback');
      b.source=a.mod.name+'.'+a.name;
      continue;
    }
    const t=a?.k==='state'?stateType(a):a?.k==='const'?a.ty:null;
    if(a?.k==='const')b.immutable=true;
    if(!t||!((t.k==='array'&&t.el.name===b.type&&t.n===b.count)||(!b.immutable&&b.count===1&&t.name===b.type)))
      err('E0260',d.sp,'CPU storage source must be a state, input or immutable array with the same element type and count');
    else b.source=a.mod.name+'.'+a.name;
  }
  if(kernels.some(k=>k.inverse?.parameters.some(p=>main.syms.get(p.state)?.k==='uniform')))
    options.viewInputs=true;
  const channels={positions:'vec4',colors:'vec4',field:'vec4',rotations:'vec4',scales:'vec4',data:'i32',flags:'i32',radii:'f32'};
  for(const [key,kind] of Object.entries(channels))if(options.cloud?.[key]){
    const buf=storage.find(b=>b.name===options.cloud[key]);
    const count=key==='field'?(Array.isArray(options.cloud.dims)?options.cloud.dims.reduce((a,b)=>a*b,1):Infinity):(options.cloud.count??100000);
    if(!buf||buf.type!==kind||buf.count<count)err('E0260',main.decls.find(d=>d.k==='cloud').sp,'cloud.'+key+' needs a '+kind+' storage entry per point or field cell');
  }
  if(options.cinema?.rayCloud===true){
    const d=main.decls.find(d=>d.k==='cinema'),at=d.spans.get('rayCloud')??d.sp;
    if(!options.cloud)err('E0260',at,'cinema.rayCloud needs a cloud declaration in the main program');
    else if(options.cinema.rayCloudGaps&&(options.cloud.mesh||options.cloud.trail>0))
      err('E0260',d.spans.get('rayCloudGaps')??at,'cinema.rayCloudGaps needs a point cloud without mesh or trails');
    else if((options.cloud.count??100000)*((options.cloud.mesh?.length??9)/9)>1048576)
      err('E0260',at,'cinema.rayCloud supports up to 1048576 triangle instances in the cloud');
  }
  if(options.cinema?.lights||options.cinema?.lightCount){
    const {lights,lightCount}=options.cinema,d=main.decls.find(d=>d.k==='cinema');
    const data=main.syms.get(lights),count=main.syms.get(lightCount);
    const t=data?.k==='state'&&stateType(data);
    if(t?.k!=='array'||t.el!==T.vec4||t.n%2||t.n>8192)
      err('E0260',d.spans.get('lights')??d.sp,'cinema.lights needs a main [vec4; 2*N] state for 1..4096 point lights');
    else if(count?.k!=='state'||stateType(count)!==T.i32)
      err('E0260',d.spans.get('lightCount')??d.sp,'cinema.lightCount needs a main i32 state or input');
    else options.cinemaLights={data,count,capacity:t.n/2};
  }
  const stagingWords=Math.max(...['start','tick'].map(rate=>readbacks.reduce((n,r)=>n+(r.rate===rate?r.words:0),0)));
  // Minimum resident storage. WGSL lowering has the final, transitive
  // read sets needed to budget self-dependent outputs exactly once.
  const computeBytes=stagingWords*4+storage.reduce((n,b)=>n+b.width*(b.capacity??b.count)*4,0)+
    kernels.reduce((n,k)=>n+256*(k.rank?.passes??0),0);
  if(kernels.length)options.computeBytes=computeBytes;
  if(kernels.length>128||computeBytes>(options.universe?.budgetMB??512)*1048576)err('E0260',[main.file,0,1],'GPU plan exceeds the storage or kernel budget');
  const parts=fns.filter(f=>f.decl?.part);
  parts.forEach((f,i)=>{f.partId=i+1; entries.push([f,'part']);});
  for(const f of fns){
    if(f.decl?.responses)bindResponses(f,err);
    const accepts=f.decl?.equation?.accepts;
    if(accepts!==undefined&&!f.decl.generatedGradient){
      const p=f.mod.syms.get(accepts);
      if(p?.k!=='fn'||p.ret!==T.bool||f.pub&&!p.pub||p.params.length!==f.params.length-1||
         p.params.some((x,i)=>x.ty!==f.params[i+1].ty))
        err('E0460',f.sp,'@parameters requires a visible bool function taking all parameters after the unknown');
    }
  }
  // Register after the authored stages so equivalent manual assignments and
  // bindings keep identical shader IDs. The CPU expression is emitted inline.
  for(const s of bindings){
    const {e,sp}=s.decl;
    const block={k:'block',sp,body:[{k:'return',e,sp:e.sp}]};
    const arg=s.decl.attrs.view;
    const params=arg===true?[]:[{...arg,ty:T.f32}];
    s.binding=mkFn(s.mod,'$view_'+s.name,s.sp,params,s.ty,block);
    s.binding.reads=new Map();
  }
  for (const f of fns) if (f.body&&!f.decl?.generatedEquation&&!f.decl?.generatedGradient) {
    if (streams?.functions) streams.functions.check(f,diags,body,VALUE_MATH,core,lookup);
    else body(f);
  }
  // Bind every authored helper first, including forward references. Generated
  // companions have signatures before this pass so callers need no special ABI.
  if(!diags.errors.length){
    // A derivative is callable in another equation, including through an
    // ordinary helper. Materialize it before expanding the call, independent
    // of declaration order. Never differentiate an unchecked body.
    const active=new Set(),done=new Set();
    function prepare(f){
      if(done.has(f))return true;
      if(active.has(f)){
        err('E0461',f.sp,'cyclic dependence on a generated potential gradient');
        return false;
      }
      active.add(f);
      if(f.decl.generatedGradient){
        const original=f.mod.syms.get(f.decl.equation.derivativeOf);
        if(!prepare(original))return false;
        body(f);
        if(diags.errors.length)return false;
      }
      const plan=lowerEquation(f,diags,prepare);
      if(plan)(options.equations??=[]).push(plan);
      active.delete(f);done.add(f);
      return !diags.errors.length;
    }
    for(const f of fns)if(f.decl?.equation&&!diags.errors.length)prepare(f);
    if(options.equations&&!diags.errors.length){
      for(const f of fns)if(f.decl?.generatedEquation)body(f);
      for(const f of fns)for(const call of f.calls)if(call.fn?.decl?.unsupportedRoots)
        err('E0462',call.sp,'this expression cannot enumerate roots as a scalar polynomial of degree at most three',
          'use the local _solve function or factor the polynomial explicitly');
    }
  }
  for(const f of initializers)checkContext(f,'pure');
  for(const f of fns)if(f.decl?.network){
    if(f.ret.words>1000)err('E0471',f.sp,'network output exceeds 1000 scalar results','reduce the number of probes or split the queries');
    if(f.params.reduce((n,p)=>n+p.ty.words,0)>1000)
      err('E0471',f.sp,'network input exceeds 1000 scalars','pass only the required properties');
    for(const p of f.params)if(p.ty!==T.f32&&p.ty.k!=='struct'&&!(f.decl.network.dimension===2&&p.ty===T.vec2))
      err('E0471',p.sp,'network parameters must be f32, property structs or vec2 in a paired network');
    checkContext(f,'pure');
    if(f.decl.checked.length){
      // Check pruned coefficient calls in an isolated lexical context.
      // Attaching these call edges to f would retain dead dependencies.
      cur={name:f.name,mod:f.mod,ret:T.f32,direct:[],calls:[],decl:f.decl};mod=f.mod;scopes=[new Map()];
      for(const p of f.params)declare(p.name,p.ty,false,p.sp,{param:true});
      // Pruned spatial links still need their private, typed property
      // bindings here, but should never load operands or populate caches.
      for(const s of f.decl.checkedBindings)stmt(s);
      for(const e of f.decl.checked){const ty=e.expectedStatus?T.i32:e.expectedPair?T.vec2:T.f32;ex(e,ty);expect(e,ty);}
      checkContext(cur,'pure');cur=null;scopes=[];
    }
  }
  if(options.domains&&options.universe?.pauseKey){
    const code=options.universe.pauseKey;
    for(const m of order)for(const d of m.decls)if(d.derived&&d.arg===code)
      err('E0482',d.sp,'conflicting universe pauseKey '+code);
  }
  if((options.universe?.scenes||sceneSelector!==undefined)&&!diags.errors.length)
    sceneBoundary(main,options,sceneSelector,ports,diags,ceval,handlers);
  if(!diags.errors.length)checkImprints(options.imprints,main,presentation,err,ports);
  if(!diags.errors.length&&options.layoutFits&&!presentation)
    err('E0470',options.layoutFits[0].sp,'layout_fit requires a presentation to measure');
  if(!diags.errors.length)checkChanges(fns,options,readbacks,diags);
  for (const [f, c] of entries) checkContext(f, c);
  if(bindings.length&&!diags.errors.length){
    for(const u of bindings)checkContext(u.binding,'binding');
    if(!diags.errors.length)options.viewBindings=planViewBindings(bindings,err);
  }
  if(!diags.errors.length)historyCalls?.(handlers,events);
  for(const b of batches.values())if(b.reachable&&b.autoRay){
    if(b.mat.decl.medium)reflectedMedium??=b.mat;
    options.rayGeometry=b.ray=true;
  }
  if(scene)options.cinema=worldOptions(scene,diags,reflectedMedium);
  if(options.rayGeometry&&rt.rawInstances)err('E0266',[main.file,0,1],'use place and draw instead of numeric instance slots for secondary geometry');
  if(!presentation&&!handlers.some(h=>h.on==='view')&&!diags.errors.length){
    // A data-only program needs an observable result reachable from a
    // simulation entry point. An unused output declaration is insufficient.
    const seen=new Set();
    function writesOutput(f){
      if(!f||seen.has(f))return false;
      seen.add(f);
      return f.direct.some(e=>e.eff==='state.write'&&e.state?.mod===main&&e.state.decl.port==='output')
        ||f.calls.some(c=>!c.internal&&writesOutput(c.fn));
    }
    if(handlers.some(h=>(h.on==='tick'||h.on==='start')&&writesOutput(h.fn)))options.dataOnly=true;
    else err('E0239',[main.file,0,1],'this program has no view or observable simulation result',
      'assign an output in on tick or on start, or add `on view(a){camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}}`');
  }
  if(!diags.errors.length)options.initialArrays=initialArrays(consts,err);
  if (diags.errors.length) {
    // A generic body may be correct for only some element types. Keep the
    // failing operation as primary and show the caller's type argument too.
    const origins=new Map(order.filter(m=>m.typeBindings).map(m=>[m.file,m.typeBindings]));
    for (const d of diags.errors) {
      const notes=origins.get(d.sp[0]);
      if (notes) d.notes=[...(d.notes??[]),...notes];
    }
    throw new CompileError(diags);
  }
  return { main, ...options, storage, kernels, readbacks, residency, presentation, modules: order, core, rt, fns, parts, meshes, meshCount: meshId, materials, textures,states, consts, uniforms, events, handlers, batches: [...batches.values()], keys, strings, program: { title: main.name, tick_rate: 60, frame_ms: 16.6, lod_px: 1, triangles: 2000000, draws: 1000, ...program }, sky, world, reflection, penumbra, shafts, rain, localFog };
}
