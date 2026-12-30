import {recordPlan,emitRecords} from './compute-records.mjs';
import {rowDependencies} from './frame-math.mjs';
import {pixelBindings} from './pixel-share.mjs';
import {pixelLifts} from './pixel-lift.mjs';
import {primalBindings} from './primal-bindings.mjs';
import {emitRayShader} from './ray-shading.mjs';
// Checked AST -> WGSL for the functions reachable from material stages and the sky.
import {inverseJob} from './inverse-operator.mjs';
import {rankJob} from './rank.mjs';
import {solidOutputs} from './direct.mjs';
import { link,usesWorld } from './link.mjs';
import { T } from './types.mjs';
const num = v => {
  const x=Math.fround(v);
  // String(-0) loses the sign, observable through bits() even in a literal.
  if(Object.is(x,-0))return 'bitcast<f32>(2147483648u)';
  const s=String(x);
  return Number.isFinite(x) ? (/[.e]/.test(s) ? s + 'f' : s + '.0f') : '0.0f';
};
const TY = { f32: 'f32', i32: 'i32', bool: 'bool', vec2: 'vec2f', vec3: 'vec3f', vec4: 'vec4f', quat: 'vec4f' };

// Only the raster buffer is eligible. Other stages can consume the same CPU
// values through storage mirrors, secondary shaders or custom optical code.
// The plan comes from typed reads. A final guard rejects unexpected users of
// the binding in the linked library, including untracked or indirect indices.
export function rasterUniformSlots(module,prog){
  const reads=module.uniformReads;
  if(!reads||reads.size>=prog.uniforms.length||prog.cinema||prog.storage?.length||
    module.jobs||module.cells||module.rayShader||module.rayDeform||module.interfaceWGSL)return;
  for(const slot of reads)if(!Number.isInteger(slot)||prog.uniforms[slot]?.slot!==slot)return;
  let declaration=false;
  for(const [,slot,count] of module.code.matchAll(/\bU\b(?:\[(\d+)\]|:\s*array<vec4f,\s*(\d+)>)?/g)){
    if(count){
      if(declaration||Number(count)!==prog.uniforms.length)return;
      declaration=true;
    }else if(!reads.has(Number(slot)))return;
  }
  if(declaration)return [...reads].sort((a,b)=>a-b);
}

export function emitWgsl(prog, diags, light, kernel=null, {stableShaderNames=false,inferVariance=false,terminalDeep=true,forkMode='auto',interfaceWGSL,generalFocus,solar,carryEye,groupRecords=false,shareSurfaces=false,pixelShare=shareSurfaces,pixelLift=false,rows,pair}={}) {
  const reads=new Map();
  let consumer=false;
  const records=kernel&&groupRecords&&recordPlan(kernel.fn,prog.storage.find(s=>s.name===kernel.target).count,groupRecords);
  // Filtering and addressing are fixed by the declaration. Share a
  // sampler across pages and images, including non-colour channels.
  const samplers=[];
  const sampler=prog.textures.map(({decl:{filter='smooth',address='clamp'}})=>{
    const existing=samplers.findIndex(t=>t.filter===filter && t.address===address);
    return existing<0?samplers.push({filter,address})-1:existing;
  });
  const optical=new Set();
  const gradients=new Set(['height','coat_height','grain']);
  const medium=prog.core.syms.get('Medium').ty;
  const surface=prog.core.syms.get('Surface').ty;
  const pixelStages=pixelShare&&!kernel?new Set(prog.materials.map(m=>m.fns.surface)):null;
  const lifts=pixelLift&&!kernel?pixelLifts(prog):null;
  const vertexMath=lifts&&new Map();
  // Collect explicit writes while the typed expressions still have source
  // spans. The ray stage decides which of these closures are actually used.
  const mediaLets=prog.cinema?.rayMedia&&!kernel&&
    prog.batches.some(b=>b.reachable&&b.autoRay&&b.mat.decl.medium)?new Map():null;
  // Only flag a direct, partial rebuild from a known Surface. A channel
  // read in isolation (for a mask, for instance) is not a copy.
  const originals=new Map();
  function inspectCopy(e){
    const written=new Set(e.fields.map(f=>f.name)),sources=new Map();
    for(const {value} of e.fields){
      const v=value.k==='member' && value.a.ref;
      if(!originals.has(v))continue;
      if(!sources.has(v))sources.set(v,new Set());
      sources.get(v).add(value.name);
    }
    for(const [v,read] of sources)if(read.size>=2){
      const omitted=originals.get(v).filter(n=>!written.has(n));
      if(omitted.length)diags.warn('W0304',e.sp,`rebuilding Surface from ${v.name} resets ${omitted.join(', ')}`,
        `copy the whole value with \`var layer=${v.name}\`, edit individual fields, then return layer`);
    }
  }
  const labels = [], runs = new Map();
  const structs = new Map(), fns = new Map(), consts = new Map(), out = [], uses = new Map(); let now = null;
  const angles=new Map();
  const bad = (sp, msg, help) => { diags.error('E0242', sp, msg, help); return '0'; };
  // A resolved response travels with this value through branches and helper
  // calls. Omit it from the GPU ABI entirely when no closure can define one.
  const resolved=prog.resolvedSolar&&!kernel;
  // Compiler-only identifiers may contain '$'. Keep them in a separate
  // namespace and escape both '$' and '_' so distinct names never alias.
  const identifier=(prefix,name)=>name.includes('$')?
    'generated_'+prefix+name.replaceAll('_','_u').replaceAll('$','_d'):prefix+name;
  const structFields=t=>[...t.fields.map(f=>`${f.name}_: ${ty(f.ty)}`),
    ...(resolved&&t===surface?['solarResponse: vec4f']:[])];
  const ty = t => { if (TY[t.name] && t.k !== 'struct') return TY[t.name]; if (t.k === 'array') return `array<${ty(t.el)}, ${t.n}>`; const n = identifier(`S_${t.mod===prog.core?'core':ordinal(moduleIds,t.mod)}_`,t.name); if (!structs.has(n)) { structs.set(n, null); structs.set(n, `struct ${n} { ${structFields(t).join(', ')} }`); } return n; };
  // Assign names in shader dependency order. Adding a CPU helper or a
  // simulation-only import must not rename any GPU function, struct or array.
  // Maps are private to this shader. Runtime resource IDs stay unchanged.
  const ids=stableShaderNames?new Map():new Map(prog.fns.map((f,i)=>[f,i]));
  const moduleIds=stableShaderNames?new Map():null;
  function ordinal(map,symbol){
    if(!map)return symbol.id;
    if(!map.has(symbol))map.set(symbol,map.size);
    return map.get(symbol);
  }
  const dependencies = () => ({ slots:new Set(), calls:new Set(), textures:new Set() });
  const fname = f => { const n = identifier(`f_${ordinal(ids,f)}_`,f.name); now?.calls.add(f); if (!fns.has(f)) { const outer = now; now = dependencies(); uses.set(f, now); fns.set(f, null); fns.set(f, fnText(f, n)); now = outer; } return n; };
  const sets=new Set(), fields=new Map();
  let fieldCells=0;
  let mapped=false;
  const V = n => identifier('v_',n);
  // WGSL select has no record overload. Materialize a typed join in
  // the enclosing statement and evaluate only the selected arm. Keep
  // nested record choices inside their original boolean/branch guards.
  const cases=new WeakMap();
  function hasChoice(e){
    if(!e||typeof e!=='object')return false;
    if(cases.has(e))return cases.get(e);
    cases.set(e,false);
    const found=e.k==='ifx'&&(e.ty.k==='struct'||e.equationChoice)||
      ['a','b','c','i'].some(k=>hasChoice(e[k]))||
      (e.args??e.vals??[]).some(hasChoice)||
      (e.ref?.k==='const'&&e.ref.ty.k!=='array'&&hasChoice(e.ref.decl.e));
    cases.set(e,!!found);
    return !!found;
  }
  let prelude,choiceId=0;
  function collect(d,render){
    const saved=prelude;
    prelude={d,lines:[]};
    try{
      const result=render();
      return prelude.lines.join('')+result;
    }finally{prelude=saved;}
  }
  function choose(e,condition,yes,no){
    if(!prelude||initializingArray)
      return bad(e.sp,'a conditional record requires a function body','move the choice into a pure function');
    const name='wl_choice_'+choiceId++,{d,lines}=prelude,I='  '.repeat(d);
    const render=()=>{
      const test=ex(condition);
      const arm=x=>collect(d+1,()=>I+'  '+name+' = '+(typeof x==='string'?x:ex(x))+';\n');
      lines.push(I+'var '+name+': '+ty(e.ty)+';\n'+I+'if ('+test+') {\n'+
        arm(yes)+I+'} else {\n'+arm(no)+I+'}\n');
      return name;
    };
    return now?.bindings?now.bindings.guarded(render):render();
  }
  // Bind at first use, after normal intrinsic lowering and dependency
  // tracking. Reuse the author's own immutable local when available.
  function bindPixel(slot,value){
    if(!slot)return value;
    if(slot.alias){slot.name=V(slot.alias);return value;}
    slot.name='wl_pixel_'+slot.id;
    prelude.lines.push('  '.repeat(prelude.d)+'let '+slot.name+': f32 = '+value+';\n');
    return slot.name;
  }
  function ex(e) {
    rows?.visit(e);
    if(now?.lift?.has(e))return 'bitcast<f32>(wl_flat)';
    if(consumer&&pair.projection.has(e))return 'wl_forward.'+pair.projection.get(e).component;
    // Validate at the actual point of expansion. A struct default, an
    // index or a scalar alias may hide a function several levels down.
    if(initializingArray&&(e.call?.k==='fn'||e.opfn))
      return bad(e.sp,'constant arrays used by GPU code cannot call functions','write the values out');
    if(e.call?.k==='intr'&&e.call.name==='len')return `${e.cv}i`;
    if(now?.recordNames?.has(e))return now.recordNames.get(e);
    if(now?.recordIndex&&e.ref===now.recordIndex.index)return now.recordIndex.name;
    if(e.fullCoverage)return num(1);
    switch (e.k) {
      case 'int': return e.v > 2147483647 || e.v===-2147483648 ? `bitcast<i32>(${e.v >>> 0}u)` : `${e.v}i`;
      case 'float': return num(e.v); case 'bool': return String(e.v); case 'color': return `vec3f(${e.v.map(num).join(', ')})`;
      case 'name': case 'member': {
        if (e.cv !== undefined) return num(e.cv); const s = e.ref;
        if (s?.k==='storage') {
          if(!reads.has(s))reads.set(s,'wl_cell_'+reads.size);
          (now.cells??=new Set()).add(reads.get(s));
          return reads.get(s);
        }
        if (s?.k === 'local') return now?.bindings?.local(s)??V(s.name);
        if (s?.k === 'const') return s.ty.k === 'array' ? arrayRef(s) : `(${ex(s.decl.e)})`;
        if (s?.k === 'uniform') { now?.slots.add(s.slot); const w = s.ty.words, b = `U[${s.slot}]${['', '.x', '.xy', '.xyz', ''][w]}`; return s.ty === T.i32 ? `bitcast<i32>(${b})` : s.ty === T.bool ? `(bitcast<i32>(${b}) != 0)` : b; }
        if(e.name==='attr'&&e.a?.ty===prog.core.syms.get('Fragment').ty)now.rayAttribute=true;
        if(['pixelSpan','worldDx','worldDy'].includes(e.name)&&e.a?.ty===prog.core.syms.get('Fragment').ty)now.rayFootprint=true;
        if((e.name==='normal'||e.name==='uv') && e.a?.ty===prog.core.syms.get('Vertex').ty)now.vertexDetail=true;
        if (e.name === 'time' && e.a.ty.mod === prog.core) now.clock = true;
        if (e.name === 'tint' && e.a.ty.mod === prog.core) now.tint = true;
        return e.swz ? `${ex(e.a)}.${e.name}` : `${ex(e.a)}.${e.name}_`;
      }
      case 'index':
        if(e.openRow)return bad(e.i.sp,'GPU indices need explicit bounds, for example clamp(i,0,len(array)-1)');
        if(consumer&&e.a.ref?.k==='storage'&&e.a.ref.name===kernel.target)return 'wl_forward';
        if(e.a.ref?.k==='storage')return ex(e.a)+'[clamp('+ex(e.i)+',0i,'+(e.a.ty.n-1)+'i)]';
        return `${ex(e.a)}[${ex(e.i)}]`;
      case 'un': {
        const a=ex(e.a);
        // A folded negative operand must not form a decrement token.
        return `(${e.op}${e.op==='-'&&a[0]==='-'?' ':''}${a})`;
      }
      case 'bin':
        if(!e.opfn&&(e.op==='&&'||e.op==='||')&&hasChoice(e.b))
          return e.op==='&&'?choose(e,e.a,e.b,'false'):choose(e,e.a,'true',e.b);
        if(now?.bindings&&!e.opfn&&(e.op==='&&'||e.op==='||'))
          return '('+ex(e.a)+' '+e.op+' '+now.bindings.guarded(()=>ex(e.b))+')';
        if (e.opfn) return `${fname(e.opfn)}(${ex(e.a)}, ${ex(e.b)})`; return `(${ex(e.a)} ${e.op} ${e.op === '<<' || e.op === '>>' ? `u32(${ex(e.b)})` : ex(e.b)})`;
      case 'ifx': return hasChoice(e) ? choose(e,e.c,e.a,e.b) : `select(${ex(e.b)}, ${ex(e.a)}, ${ex(e.c)})`;
      case 'struct':
        if(e.ty===surface && e.fields.some(f=>f.name==='particle' && f.value.v!==false))now.rayParticle=true;
        if(e.ty===surface && e.fields.some(f=>f.name==='opacity' && !f.value.fullCoverage))now.cutout=true;
        if(e.ty===medium && e.fields.some(f=>f.name==='coverage' && !f.value.fullCoverage))now.mask=true;
        if(mediaLets&&e.ty===medium){
          (now.mediumWrites??=[]).push(...e.fields);
          // An omitted variance defaults to -1 and needs neighbouring normals.
          if(!inferVariance||!e.fields.some(f=>f.name==='pixel_variance'&&f.value.explicitVariance))now.autoVariance=true;
        }
        if(e.ty===surface){
          if(e.fields.some(f=>f.name==='anisotropy'&&f.value.v!==0))now.rayBrushed=true;
          if(!now?.raySample)inspectCopy(e);
          // A declared, optically sharp mirror needs a sample per output pixel.
          if(e.fields.some(f=>f.name==='mirror' && f.value.v===1) &&
             e.fields.some(f=>f.name==='rough' && f.value.v===0))now.sharpMirror=true;
          for(const f of e.fields)if(f.value.v!==0)optical.add(f.name);
          if(e.fields.some(f=>f.name==='scene_reflection' && f.value.v!==0))now.reflect=true;
          if(e.fields.some(f=>gradients.has(f.name) && f.value.v!==0))now.bump=true;
        }
        return `${ty(e.ty)}(${e.vals.map(ex).join(', ')}${resolved&&e.ty===surface?', vec4f(0.)':''})`;
      case 'call': {
        const slot=prelude&&now?.pixel?.get(e);
        if(slot?.name)return slot.name;
        if(e.field){
          const {grid,w}=e.field;
          if(!fields.has(grid)){
            fields.set(grid,{moduleId:grid.mod.id,name:grid.name,base:fieldCells});
            fieldCells+=grid.ty.n;
          }
          (now.field??=new Set()).add(fields.get(grid).base);
          return `grid_sample(${fields.get(grid).base}u,${w}u,${grid.ty.n/w}u,${ex(e.args[2])})`;
        }
        if(e.image) {
          const i=e.image.id;
          now.textures.add(i);
          if(e.image.detail){
            mapped=true;
            const j=e.image.detail.id;
            now.textures.add(j);
            const k=e.image.mask?.id;
            const split=k!==undefined;
            if(split)now.textures.add(k);
            sets.add(split);
            (now.pbrSets??=new Set()).add(split);
            const [,f,uv,strength]=e.args;
            const args=[ex(f),ex(uv),ex(strength),...Array.from(split?[i,j,k]:[i,j],id=>'image_'+id+', filter_'+sampler[id])];
            return `sample_set_${split?3:2}(${args.join(', ')})`;
          }
          // Derivatives must be evaluated in uniform control flow for mipmapping.
          if(e.image.decl.filter==='mipmap'){
            now.mipRead=true;
            const sample=now.raySample?.()??'textureSample(';
            return `${sample}image_${i}, filter_${sampler[i]}, ${ex(e.args[1])})`;
          }
          return `textureSampleLevel(image_${i}, filter_${sampler[i]}, ${ex(e.args[1])}, 0.0)`;
        }
        if(now?.bindings&&e.call.k==='fn'){
          const value=now.bindings.invoke(e);
          if(value!==undefined)return value;
        }
        const c = e.call, A = e.args.map(a => a.k === 'str' ? '' : ex(a)); if (c.k === 'fn') {
          let callee=c.fn;
          if(now?.firstJet?.site===e)callee=now.firstJet.specialized;
          else if(now?.seed?.step?.sites.has(e))callee=now.seed.step.specialized;
          else if(pair?.seed&&callee.decl?.generatedEquation&&e.args[0]?.k==='float')
            callee=pair.seed(callee,Math.fround(e.args[0].v),e.args[1]?.k==='float'?Math.fround(e.args[1].v):undefined);
          const name=fname(callee);
          // Texture handles are function parameters so a shared helper can
          // run at different binding slots in different material batches.
          for(const id of uses.get(callee).textures){
            now.textures.add(id);
            A.push('image_'+id);
          }
          return `${name}(${A.join(', ')})`;
        } if (c.k === 'conv' || c.k === 'ctor') return `${ty(e.ty)}(${A.join(', ')})`;
        if(c.name==='with_solar'){
          structs.set('wl_with_solar',`fn wl_with_solar(s:S_core_Surface, unitLight:vec3f)->S_core_Surface{
  var result=s;
  result.solarResponse=vec4f(max(vec3f(0.),unitLight),1.);
  return result;
}`);
          return `wl_with_solar(${A.join(', ')})`;
        }
        if(c.name==='tangent_normal'){
          mapped=true;
          now.tangentNormal=true;
          return `map_normal(${A.join(', ')})`;
        }
        if (c.name === 'label_mask') {
          now.rayLabels=true;
          const literal = e.args[0].v, parts = literal.split('|');
          if (!runs.has(literal)) { runs.set(literal, labels.length); labels.push(...parts); }
          if (labels.length > 128) return bad(e.sp, 'more than 128 label layers');
          return `label_mask(${A[2]}, ${runs.get(literal)}i + clamp(${A[1]}, 0i, ${parts.length-1}i), ${A[3]})`;
        }
        if (c.name === 'bits') return `bitcast<i32>(${A[0]})`; if (c.name === 'from_bits') return `bitcast<f32>(${A[0]})`;
        if (c.name === 'normalize') return `safe_normalize${e.ty.n}(${A[0]})`;
        if(c.name==='atan2'&&!initializingArray){
          // Some GPU implementations invert atan2(y,-0) for nonzero y.
          // Match core.m_atan2 on the vertical axis. Use a defined
          // second operand for the unselected branch, including (0,0).
          const t=ty(e.ty),name='wl_angle_'+t;
          if(!angles.has(t))angles.set(t,`fn ${name}(y:${t},x:${t})->${t}{
  let vertical=x==${t}(0.0);
  let angle=atan2(y,select(x,${t}(1.0),vertical));
  return select(angle,sign(y)*1.57079633,vertical);
}`);
          return bindPixel(slot,name+'('+A.join(', ')+')');
        }
        if (c.name === 'smoothstep' && e.ty !== T.f32) return `smoothstep(${ty(e.ty)}(${A[0]}), ${ty(e.ty)}(${A[1]}), ${A[2]})`;
        if (c.name === 'pow') return `pow(max(${A[0]}, ${ty(e.ty)}(0.0)), ${A[1]})`;
        return bindPixel(slot,`${c.name}(${A.join(', ')})`);
      }
    }
    return bad(e.sp, `\`${e.k}\` is not supported in GPU code`);
  }
  function arr(e,t){
    if(e.k==='repeat')return `${ty(t)}(${Array(t.n).fill(ex(e.a)).join(', ')})`;
    if(e.k==='array')return `${ty(t)}(${e.items.map(ex).join(', ')})`;
    if(e.ref?.k==='const')return ex(e);
    return bad(e.sp,'GPU arrays need a literal, repeat or constant array reference');
  }
  // A declaration is shared by all readers, but its material flags and
  // Medium field writes belong to each reader's closure. Record direct
  // dependencies in isolation, including links to other constant arrays.
  const arrays = new Map();
  let initializingArray = false;
  function arrayRef(s) {
    const n = 'c_' + ordinal(moduleIds,s.mod) + '_' + s.name;
    let decl = arrays.get(n);
    if (!decl) {
      const outer = now, nested = initializingArray;
      decl = { uses:dependencies(), type:ty(s.ty) };
      arrays.set(n, decl);
      consts.set(n, null);
      now = decl.uses;
      initializingArray = true;
      decl.init = arr(s.decl.e, s.ty);
      initializingArray = nested;
      now = outer;
      consts.set(n, 'var<private> '+n+': '+decl.type+' = '+decl.init+';');
    }
    if (now) (now.arrays ??= new Set()).add(decl.uses);
    if (!initializingArray) return n;
    // A module initializer cannot read a private variable. Share its
    // constant expression while retaining the private array for runtime
    // indices. Independent arrays keep their original declaration bytes.
    if (decl.init===undefined)return bad(s.sp,'recursive GPU array initializer');
    if (!decl.alias) {
      decl.alias = 'init_' + n;
      consts.set(n, 'const '+decl.alias+': '+decl.type+' = '+decl.init+';\n'+
        'var<private> '+n+': '+decl.type+' = '+decl.alias+';');
    }
    return decl.alias;
  }
  function inheritArrayUses(target) {
    // Set iteration visits newly added dependencies once, including a
    // shared child reached through two different initializers.
    for (const deps of target.arrays) {
      for (const [key, value] of Object.entries(deps)) {
        if (value instanceof Set) {
          const values=target[key]??=new Set();
          for (const item of value) values.add(item);
        } else if (key === 'mediumWrites') {
          const writes = target.mediumWrites ??= [];
          for (const field of value) writes.push(field);
        } else if (value === true) target[key] = true;
      }
    }
  }
  const block = (b, d) => `{\n${b.body.map(s => stmt(s, d + 1)).join('')}${'  '.repeat(d)}}`;
  const loopIds=new Map();
  function stmt(s,d){
    return collect(d,()=>now?.bindings?now.bindings.statement(()=>emitStatement(s,d),'  '.repeat(d)):emitStatement(s,d));
  }
  function emitStatement(s, d) {
    const I = '  '.repeat(d);
    switch (s.k) {
      case 'let': {
        // Keep runtime operands as let bindings. In particular, a zero
        // seed must not turn a later 1/x into a WGSL constant error.
        if(now?.constants?.has(s.v))return I+'let '+V(s.name)+': f32 = '+num(now.constants.get(s.v))+';\n';
        if(mediaLets&&!s.mut)mediaLets.set(s.v,s.e);
        if(s.v.ty===surface && !s.mut){
          const init=s.e.call?.fn?.body?.body?.at(-1)?.e ?? s.e;
          if(init.k==='struct' && init.ty===surface) originals.set(s.v,init.fields.filter(
            f=>(gradients.has(f.name)||['tangent','anisotropy','coat_normal','scene_reflection','coat_depth','film_weight','film_rough','film_normal','film_depth'].includes(f.name)) && f.value.v!==0
          ).map(f=>f.name));
        }
        // A backend may reassociate (reference + rise) - reference
        // before the independent residual check. Inspect the f32 bits at
        // solved potentials. All finite bit patterns are unchanged, even
        // signed zero. Negative NaNs map to -infinity and remain invalid.
        const rhs=ex(s.e);
        const value=s.roundPotential?'bitcast<f32>(min(bitcast<u32>('+rhs+'), 0xff800000u))':rhs;
        return `${I}${s.mut ? 'var' : 'let'} ${V(s.name)}: ${ty(s.v.ty)} = ${value};\n`;
      }
      case 'assign':
        // A single component, e.g. m.scattering.x, also writes the field.
        if(mediaLets)for(let a=s.target;a.k==='member';a=a.a)if(a.a.ty===medium){
          if(a.name==='pixel_variance'&&(s.op!=='='||!s.e.explicitVariance))now.autoVariance=true;
          (now.mediumWrites??=[]).push({name:a.name,sp:a.nsp,value:s.op==='='?s.e:null});
          break;
        }
        if(s.target.k==='member' && s.target.name==='particle' && s.target.a.ty===surface)now.rayParticle=true;
        if(s.target.k==='member' && s.target.name==='opacity' && s.target.a.ty===surface && (s.op!=='='||!s.e.fullCoverage))now.cutout=true;
        if(s.target.k==='member' && s.target.name==='coverage' && s.target.a.ty===medium && (s.op!=='='||!s.e.fullCoverage))now.mask=true;
        if(s.target.k==='member' && s.target.a.ty===surface){
          optical.add(s.target.name);
          if(s.target.name==='anisotropy')now.rayBrushed=true;
        }
        if(s.target.k==='member' && s.target.name==='scene_reflection' && s.target.a.ty===surface)now.reflect=true;
        if(s.target.k==='member' && gradients.has(s.target.name) && s.target.a.ty===surface)now.bump=true;
        return `${I}${ex(s.target)} ${s.op} ${ex(s.e)};\n`;
      case 'expr': return `${I}_ = ${ex(s.e)};\n`;
      case 'if': return `${I}if (${ex(s.c)}) ${block(s.a, d)}${s.b ? ' else ' + block(s.b, d) : ''}\n`;
      case 'for': { if(!loopIds.has(s))loopIds.set(s,loopIds.size);
        if(s.equationLoop&&now.seed?.loop===s){
          // Preserve the early exit and point assignment in the first
          // iteration. The seed can now propagate into the initial jet.
          now.firstJet=now.seed;
          const first=s.body.body.map(child=>stmt(child,d+1)).join('');
          delete now.firstJet;
          return I+'{\n'+I+'  let '+V(s.name)+' = 0i;\n'+first+I+'}\n'+
            emitStatement({...s,equationLoop:false,lo:{k:'int',v:1}},d);
        }
        const h = `h_${loopIds.get(s)}`; return `${I}let ${h} = ${ex(s.hi)};\n${I}for (var ${V(s.name)}: i32 = ${ex(s.lo)}; ${V(s.name)} < ${h}; ${V(s.name)}++) ${block(s.body, d)}\n`; }
      case 'return':
        // Record every return, including early exits inside ifs and loops.
        // Indirect, conditional or mutable results stay on the general path.
        if(s.e?.ty===surface){
          const unlit=s.e.k==='struct'&&s.e.fields.some(f=>
            f.name==='unlit'&&f.value.k==='bool'&&f.value.v===true);
          now.onlyGlow=(now.onlyGlow??true)&&unlit;
          const particle=s.e.k==='struct'&&s.e.fields.some(f=>
            f.name==='particle'&&f.value.k==='bool'&&f.value.v===true);
          now.skipsBRDF=(now.skipsBRDF??true)&&(unlit||particle);
          if(unlit&&prog.cinema?.reflection>0){
            const reflection=s.e.fields.find(f=>(f.name==='metal'||f.name==='scene_reflection')&&f.value.v>0);
            if(reflection)(now.unlitMirrors??=[]).push({
              sp:s.e.fields.find(f=>f.name==='unlit').sp,field:reflection.name
            });
          }
        }
        return `${I}return${s.e ? ' ' + ex(s.e) : ''};\n`; case 'break': case 'continue': return `${I}${s.k};\n`;
    }
    bad(s.sp, `\`${s.k}\` is not supported in GPU code`); return '';
  }
  const fnText = (f, n) => {
    const lift=lifts?.get(f);
    if(lift){
      // Record uniform dependencies even when their only use moves to
      // the vertex entry. Keep the fragment-local CSE table out of scope.
      vertexMath.set(n,ex(lift.expr));
      now.lift=lift.sites;
    }
    if((lift||pixelStages?.has(f))&&f.ret===surface&&!now.bindings){
      const plan=pixelBindings(f,lift?.sites);
      if(pixelShare)now.pixel=plan;
    }
    if(f.firstJet)now.seed=f.firstJet;
    if(f.jetConstants)now.constants=f.jetConstants;
    const args=f.params.map(p=>V(p.name)+': '+ty(p.ty));
    const grouped=records&&f===kernel.fn;
    const result=ty(f.ret),body=grouped?emitRecords(records,now,{ex,ty,local:V}):block(f.body,0);
    if(grouped){
      if(now.arrays)inheritArrayUses(now);
      return 'fn '+n+'('+args.join(', ')+') '+body;
    }
    if (now.arrays) inheritArrayUses(now);
    for(const id of now.textures)args.push('image_'+id+': texture_2d<f32>');
    if(lift)args.push('wl_flat: u32');
    const signature=`(${args.join(', ')}) -> ${result} ${body}`;
    if(shareSurfaces&&f.ret===surface)now.signature=signature;
    return 'fn '+n+signature;
  };
  if(kernel){
    const {fn,name,target,rate}=kernel;
    const call=fname(fn),dst=prog.storage.find(s=>s.name===target);
    const bridge=[];
    let linked;
    if(pair){
      consumer=true;
      const next=fname(pair.next.fn);
      // The intermediate remains a public buffer and is also available
      // to this lane without a second dispatch or another storage read.
      bridge.push(
        '@group(0) @binding('+(reads.size+2)+') var<storage,read_write> wl_next:array<'+ty(pair.next.fn.ret)+'>;',
        'var<private> wl_forward:'+ty(fn.ret)+';'
      );
      linked=' if(id.x<'+dst.count+'u){wl_forward='+call+'(i32(id.x));dst[id.x]=wl_forward;wl_next[id.x]='+next+'(i32(id.x));}}';
    }
    if(rows)rows.result=rows.plan(reads,dst.count);
    if(reads.size>7)bad(fn.sp,'a compute stage accepts at most seven read buffers');
    const code=[
      ...[2,3,4].map(i=>'fn safe_normalize'+i+'(v:vec'+i+'f)->vec'+i+'f{return v*inverseSqrt(max(dot(v,v),1e-37));}'),
      'struct Stamp { step:i32, dt:f32 }',
      '@group(0) @binding(0) var<uniform> stamp:Stamp;',
      '@group(0) @binding(1) var<storage,read_write> dst:array<'+ty(fn.ret)+'>;',
      ...[...reads].map(([s,id],i)=>'@group(0) @binding('+(2+i)+') var<storage,read> '+id+':array<'+ty(s.ty.el)+'>;'),
      ...structs.values(), ...consts.values(), ...bridge, ...angles.values(), ...fns.values(),
      '@compute @workgroup_size(64) fn run(@builtin(global_invocation_id) id:vec3u){',
      linked??(records?
      ' if(id.x<'+records.invocations+'u){'+call+'('+['i32(id.x)*'+records.records+'i','stamp.step','stamp.dt'].slice(0,fn.params.length).join(',')+');}}':
      ' if(id.x<'+dst.count+'u){dst[id.x]='+call+'('+['i32(id.x)','stamp.step','stamp.dt'].slice(0,fn.params.length).join(',')+');}}')
    ].join('\n');
    return {name,target,rate,reads:[...reads.keys()].map(s=>s.name),code,
      ...(records?{records:records.records,groups:records.groups}:{})};
  }
  const core = n => ty(prog.core.syms.get(n).ty); core('Fragment'); core('Surface'); core('Vertex');
  const mats = prog.materials.map(m => ({ name: m.name, ...(m.decl.layer?{layer:m.decl.layer}:{}), ...(m.decl.medium ? {medium:m.decl.deep?'deep':'layer'}:{}), ...(m.decl.display ? {display:true}:{}), ...(m.fns.varying?{varying:fname(m.fns.varying)}:{}), ...(m.decl.blend ? {blend:true} : {}), ...(m.decl.twoSided ? {twoSided:true} : {}), surface: fname(m.fns.surface), displace: m.fns.displace ? fname(m.fns.displace) : null }));
  // Only diagnose a final material return. A helper may be edited by
  // its caller, and the same material can occur in many draw batches.
  for(const mat of new Set(prog.batches.filter(b=>b.reachable).map(b=>b.mat))){
    if(mat.decl.blend||mat.decl.display)continue;
    for(const {sp,field} of uses.get(mat.fns.surface)?.unlitMirrors??[]){
      diags.warn('W0310',sp,'Surface.unlit disables reflection in '+mat.name+' despite Surface.'+field,
        'For a mirror remove unlit:true. For an emissive surface keep unlit and omit '+field+'.');
    }
  }
  const patches = prog.meshes.filter(m=>m.patch).map(m=>({id:m.id, fn:fname(m.patch), indexed:!!m.decl.count}));
  const sky = prog.sky ? fname(prog.sky) : null;
  const pbrModules=new Map();
  for(const split of sets){
    // Follow the canonical Surface defaults, including future optional fields.
    const values={albedo:'base.rgb',normal:'n',ao:'base.a',rough:'micro.b',metal:'micro.a'};
    if(split)Object.assign(values,{ao:'mask.r',rough:'mask.g',metal:'mask.b',opacity:'base.a'});
    const args=surface.fields.map(f=>values[f.name]??ex(f.def));
    if(resolved)args.push('vec4f(0.)');
    const helper=sample=>`fn sample_set_${split?3:2}(f:S_core_Fragment, uv:vec2f, strength:f32,
        colorMap:texture_2d<f32>, colorSmp:sampler, dataMap:texture_2d<f32>, dataSmp:sampler${split?', maskMap:texture_2d<f32>, maskSmp:sampler':''}) -> S_core_Surface {
      let base=${sample()}colorMap,colorSmp,uv);
      let micro=${sample()}dataMap,dataSmp,uv);
      ${split?`let mask=${sample()}maskMap,maskSmp,uv);`:''}
      let n=map_normal(f,uv,micro.rg,strength);
      return S_core_Surface(${args.join(', ')});
    }`;
    pbrModules.set(split,helper);
    out.push(helper(()=>'textureSample('));
  }
  // Emit sampling operations directly from checked calls. Reuse the
  // raster body whenever the function has no implicit mipmap reads.
  // The original typed dependency map and loop IDs stay immutable.
  function rayFunctions(deps,primalRoots){
    // Re-emit once for both stages. Retain the original conservative
    // dependency graph, including uniforms read by the expanded calls.
    for(const f of primalRoots??[]){
      const outer=now;
      now={...dependencies(),bindings:primalBindings(ex,ty)};
      try{fns.set(f,fnText(f,fname(f)));}
      finally{now=outer;}
    }
    const ordered=[...deps];
    const imports=new Set(ordered.flatMap(f=>[...(uses.get(f).pbrSets??[])]));
    let sites=0;
    const sample=()=>`rayFiltered(${++sites}u,`;
    const parts=[];
    for(const [split,emit] of pbrModules)if(imports.has(split))parts.push(emit(sample));
    for(const f of ordered){
      if(!uses.get(f).mipRead||diags.errors.length){parts.push(fns.get(f));continue;}
      const outer=now;
      now={...dependencies(),raySample:sample};
      try{parts.push(fnText(f,fname(f)));}
      finally{now=outer;}
    }
    return {stage:parts.join('\n'),normal:imports.size>0||ordered.some(f=>uses.get(f).tangentNormal)};
  }
  const reach = (f, seen = new Set()) => { if (!seen.has(f)) { seen.add(f); uses.get(f).calls.forEach(g => reach(g, seen)); } return seen; };
  // Collect dependencies by shader stage. A material can animate its colour
  // every tick while leaving the displacement, shadows and depth unchanged.
  const slots = deps => [...new Set([...deps].flatMap(f => [...uses.get(f).slots]))].sort((a, b) => a - b);
  const skySlots = prog.sky ? slots(reach(prog.sky)) : [];
  const clock = [...uses.values()].some(u => u.clock);
  const movement = new Set(), casters = new Set();
  for (const m of prog.materials) if (m.fns.displace) {
    reach(m.fns.displace, movement);
    if (!m.decl.blend && !m.decl.medium) reach(m.fns.displace, casters);
  }
  const changes = deps => ({slots: slots(deps), clock: [...deps].some(f => uses.get(f).clock)});
  const motion = changes(movement);
  const readsField=deps=>[...deps].some(f=>uses.get(f).field);
  if(readsField(movement))motion.field=true;
  if(readsField(casters))motion.casterField=true;
  // Water and thin glazing can move without invalidating static shadow maps.
  if (casters.size !== movement.size) motion.casters = changes(casters);
  if ([...movement].some(f => uses.get(f).tint)) motion.tint = true;
  // Coverage controls which samples supply resolved view distance. Keep
  // these dependencies separate from displacement and shadow casters.
  const maskDeps=new Set(),maskSlots=new Set();
  function coverageReads(stages,channel){
    // A direct final constructor with no other return can prove this
    // field independent of animated colour. Otherwise retain the entire
    // typed call graph, including branches, mutable results and varyings.
    const body=stages.surface.body.body,last=body.at(-1);
    if(last?.k==='return'&&last.e?.k==='struct'&&body.slice(0,-1).every(s=>s.k==='let')){
      const value=last.e.fields.find(f=>f.name===channel)?.value;
      if(!value||value.fullCoverage||value.cv!==undefined||value.k==='float')return;
      if(value.ref?.k==='uniform'){maskSlots.add(value.ref.slot);return;}
    }
    reach(stages.surface,maskDeps);
    if(stages.varying)reach(stages.varying,maskDeps);
  }
  mats.forEach((m,i)=>{
    const deps=[...reach(prog.materials[i].fns.surface)].map(f=>uses.get(f));
    if(m.medium && deps.some(d=>d.mask))m.mask=true;
    if(!m.medium && !m.blend && m.twoSided && !m.display && deps.some(d=>d.cutout))m.mask=true;
    if(m.mask)coverageReads(prog.materials[i].fns,m.medium?'coverage':'opacity');
    if(!m.medium && !m.display && deps.some(d=>d.reflect))m.reflect=true;
    if(!m.medium && !m.display && deps.some(d=>d.bump))m.bump=true;
    if(prog.reflection && !m.display && deps.some(d=>d.sharpMirror))m.sharpMirror=true;
    const refs=[...uses.get(prog.materials[i].fns.surface).textures];
    if(refs.length)m.textures=refs;
  });
  // Only media can be absent from the reflection camera. Their footprint
  // is also a safe redraw bound if no other material samples the clock.
  const cellMask=deps=>{
    let mask=0;
    for(const f of deps)for(const id of uses.get(f).cells??[])mask|=1<<cellIndices.get(id);
    return mask;
  };
  const cellIndices=new Map([...reads.values()].map((id,i)=>[id,i]));
  let maskMotion;
  if(mats.some(m=>m.mask)){
    const c=maskMotion=changes(maskDeps);
    if(maskSlots.size)c.slots=[...new Set([...c.slots,...maskSlots])].sort((a,b)=>a-b);
    if(readsField(maskDeps))c.field=true;
    for(const f of maskDeps){
      const u=uses.get(f);
      if(u.tint)c.tint=true;
      if(u.textures.size)c.textures=true;
    }
  }
  let mirrorCells=0;
  if(prog.reflection || motion.casters){
    const deps=new Set();
    for(const m of prog.materials)if(!m.decl.medium)for(const f of Object.values(m.fns))reach(f,deps);
    const other=changes(deps);
    if(readsField(deps))other.field=true;
    if(prog.reflection){motion.mirror=other;mirrorCells=cellMask(deps);}
    else if(!other.clock && !other.field && mats.every(m=>!m.medium || (m.displace && m.medium==='deep')))
      motion.local=other.slots;
  }
  const shown=prog.batches.filter(b=>b.reachable).map(b=>b.mat.decl.display);
  const output=shown.some(Boolean) ? (!prog.cloud&&!prog.cinema&&!prog.sky&&!prog.reflection&&!prog.localFog&&shown.every(Boolean)?'direct':'mixed') : 'scene';
  if(prog.program.transparent && output!=='direct' && (shown.length||prog.sky||prog.localFog))
    diags.error('E0242',[prog.main.file,0,1],'transparent output requires display materials without sky or reflection or local fog');
  const module = { interfaceWGSL, optical, output, mapped, samplers, patches, mats, sky, skySlots, motion, clock, labels };
  // Include even unselected variants. A later view or a mirror may use them.
  if(prog.uniforms.length&&!prog.cinema&&!prog.storage?.length){
    const used=new Set();
    for(const fn of uses.values())for(const s of fn.slots)used.add(s);
    if(used.size<prog.uniforms.length)module.uniformReads=used;
  }
  if(maskMotion)module.maskMotion=maskMotion;
  if(reads.size){
    module.cells=[...reads].map(([s,id])=>({id,name:s.name,type:ty(s.ty.el)}));
    const vertex=new Set(movement);
    for(const m of prog.materials)if(m.fns.varying)reach(m.fns.varying,vertex);
    const inputs={vertex:cellMask(vertex),displaced:cellMask(movement),casters:cellMask(casters),
      sky:prog.sky?cellMask(reach(prog.sky)):0,mirror:mirrorCells};
    const coverage=cellMask(maskDeps);
    if(coverage)maskMotion.cells=coverage;
    if(inputs.vertex||inputs.sky||inputs.mirror)motion.cells=inputs;
  }
  if(prog.cinema?.rayMaterials)
    emitRayShader(prog,module,diags,{uses,reach,fns,structs,consts,rayFunctions,sampler,changes,mediaLets,terminalDeep,forkMode,generalFocus,solar,ex,ty});
  if(prog.cinema?.rayCloud&&!module.rayShader){
    const d=prog.main.decls.find(d=>d.k==='cinema');
    diags.error('E0266',d.spans.get('rayCloud')??d.sp,'cinema.rayCloud needs a reachable indexed surface with automatic ray materials',
      'place or draw a reflective mesh without a radiance override');
  }
  if(prog.cinema?.rayHitCache===true){
    const d=prog.main.decls.find(d=>d.k==='cinema');
    const at=d.spans.get('rayHitCache')??d.sp;
    if(!module.rayShader&&!prog.cinema.rayCloud)
      diags.error('E0266',at,'cinema.rayHitCache needs a reachable indexed surface with automatic ray materials',
        'place or draw an indexed mesh without a radiance override');
    if(module.rayDeform)
      diags.error('E0266',at,'cinema.rayHitCache cannot reuse hits with secondary vertex programs',
        'omit rayHitCache for reflected displace or varying programs');
  }
  if(fields.size){
    module.fields=[...fields.values()];
    if(prog.sky && readsField(reach(prog.sky)))module.fieldSky=true;
  }
  if(prog.kernels?.length){
    const pool={tables:new Map(),remaining:(prog.universe?.budgetMB??512)*1048576-(prog.computeBytes??0)};
    // Inverse and rank require separate source and destination. Ordinary
    // kernels may feed back through a helper or a different rate. Charge
    // the extra slot before allocating any shared inverse tables.
    module.jobs=prog.kernels.map((k,i)=>{
      if(k.rank)return rankJob(k);
      if(k.inverse)return null;
      const rows=k.rate==='frame'&&k.fn.params.length===1&&k.fn.params[0].v?
        rowDependencies(k.fn.params[0].v):null;
      const job=emitWgsl(prog,diags,light,k,{groupRecords,stableShaderNames,rows});
      if(rows?.result&&!job.records)(module.frameRanges??={})[i]=rows.result;
      return job;
    });
    const feedback=new Set(module.jobs.filter(j=>j?.reads.includes(j.target)).map(j=>j.target));
    for(const b of prog.storage)if(feedback.has(b.name))
      pool.remaining-=b.width*(b.capacity??b.count)*4;
    if(pool.remaining<0)diags.error('E0260',[prog.main.file,0,1],'GPU plan exceeds the storage or kernel budget');
    for(const [i,k] of prog.kernels.entries())if(k.inverse)
      module.jobs[i]=inverseJob(k,pool,bad);
    if(pool.tables.size)module.inverseTables=Array.from(pool.tables.values());
    // Only index, step and dt are passed to the entry point. The merge
    // rank primitive uses its own parameter buffer instead of the clock.
    module.clockFree=prog.kernels.flatMap((k,i)=>k.rank||k.inverse||k.fn.params.length<2?[i]:[]);
    const byRate=new Map();
    for(const [i,j] of module.jobs.entries()){
      const r=byRate.get(j.target);
      if(r&&r!==j.rate&&[r,j.rate].includes('frame')&&[r,j.rate].includes('tick'))
        bad(prog.kernels[i].sp??prog.kernels[i].fn.sp,'simulation and render clocks cannot share an output');
      if(j.rate==='tick'||j.rate==='frame')byRate.set(j.target,j.rate);
    }
    for(const [i,j] of module.jobs.entries())if(j.rate==='tick'&&j.reads.some(b=>byRate.get(b)==='frame'))
      bad(prog.kernels[i].sp??prog.kernels[i].fn.sp,'a simulation kernel cannot depend on a render frame');
  }
  if(reads.size>6)bad(prog.main.decls.at(-1).sp,'surfaces share a maximum of six GPU storage inputs');
  if(output==='direct')module.solid=solidOutputs(prog,mats,uses,reach,ex);
  // Intern within this typed module only. The emitter's arguments and
  // body still contain the exact f32 bits, uniform and helper identities.
  // Names belong to the author. Keep them, the functions, and all batches.
  if(shareSurfaces&&output==='scene'&&!usesWorld(prog)&&!patches.length){
    const active=new Set(prog.batches.map(b=>b.mat.id)),seen=new Map();
    for(const [i,m] of mats.entries()){
      if(!active.has(i)||m.medium||m.display||m.textures)continue;
      const signature=uses.get(prog.materials[i].fns.surface)?.signature;
      if(!signature)continue;
      const {name,surface:entry,...state}=m;
      const key=JSON.stringify([signature,state]);
      if(seen.has(key))m.surfaceOf=seen.get(key);
      else seen.set(key,i);
    }
  }
  out.push(...structs.values(), ...consts.values(), ...angles.values(), ...fns.values());
  module.code=out.join('\n');
  module.code = link(prog,module,diags,light,carryEye,shareSurfaces,vertexMath);
  if(module.rayCells||motion.cells?.vertex){
    // Screen tiles belong only to direct lighting. The ray stages retain
    // the BVH, face attributes and off-screen lights. Count each stage
    // separately, including the vertex history and optional skin buffers.
    const vertexInputs=module.cells.filter((_,i)=>motion.cells?.vertex&(1<<i)).length;
    const vertex=3+Number(!!prog.cinema)+2*Number(prog.meshes.some(m=>m.decl.pose))+Number(!!module.fields)+vertexInputs;
    const fragment=3+(module.rayCells?.length??0)+Number(!!module.rayFields)+Number(!!prog.cinema?.rayCloud);
    const deform=4+(module.rayDeform?.cells?.length??0)+Number(!!module.rayDeform?.fields);
    const count=Math.max(vertex,fragment,deform);
    // The optional pair must not raise the minimum adapter limit.
    if(prog.cinema?.rayHitCache===true&&fragment+2>Math.max(8,count)){
      const d=prog.main.decls.find(d=>d.k==='cinema');
      diags.warn('W0309',d.spans.get('rayHitCache')??d.sp,
        'the optional first-hit cache needs '+(fragment+2)+' fragment storage buffers',
        'if the device limit is lower the renderer traces the same rays without caching');
    }
    if(count>8){
      module.requiredLimits={...module.requiredLimits,maxStorageBuffersPerShaderStage:count};
      const at=prog.main.decls.find(d=>d.k==='cinema'||d.k==='storage');
      diags.warn('W0308',at.sp,
        'material programs require '+count+' storage buffers in one shader stage',
        'the player requests this adapter limit. Combine related scalar inputs into vectors to stay within eight');
    }
  }
  if(module.rayImages){
    const envSlots=prog.cinema.rayEnvironment?2+(light?1+Number(!!light.transport):0):Number(!!module.rayDeep);
    const slots=8+envSlots+module.rayImages.ids.length+Number(!!module.rayImages.labels);
    if(slots>16){
      module.requiredLimits={...module.requiredLimits,maxSampledTexturesPerShaderStage:Math.max(slots,module.requiredLimits?.maxSampledTexturesPerShaderStage??0)};
      diags.warn('W0305',prog.main.decls.find(d=>d.k==='cinema').sp,
        'secondary shading needs '+slots+' simultaneous image slots including eight scene attachments'+(envSlots?' and '+envSlots+' environment images':''),
        'the player requests a higher device limit. Use an explicit radiance override to exclude a texture from ray shading');
    }
  }
  return module;
}
