import {indexMath as planIndexMath} from './index-math.mjs';
import {linkMaskPlans} from './mask-motion.mjs';
import {frameProjection} from './frame-projection.mjs';
import {seedSpecializer} from './seed-jet.mjs';
import {frameMath,framePairs} from './frame-math.mjs';
import {checkSceneEntry,visitScenes,linkScenes,collectSceneDiagnostics,sceneNotices,sceneProof} from './scene-link.mjs';
import {expandRegions,placementBounds,orderPlacements} from './bake-layout.mjs';
import {dynamicCapacity} from './dynamic-capacity.mjs';
import {bakeSamples} from './mesh-samples.mjs';
import {readRig} from './rig.mjs';
import { releaseMetadata, releaseShader } from './release.mjs';
import {bindPorts} from './host-ports.mjs';
import {vectorCoverage} from './vector-font.mjs';
import {dfg} from './dfg.mjs';
import {png,packPbr} from './image.mjs';
// Driver: check -> bake (compile-time Wasm run of mesh and world blocks) -> assets -> final module with embedded data.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { relative, basename, resolve, sep } from 'node:path';
import { drainCommands } from '../runtime/vector.js';
export { drainCommands };
import { Diags, CompileError } from './diag.mjs';
import { check, LIB } from './check.mjs';
import {presentationAssets} from './presentation.mjs';
import { lower } from './lower.mjs';
import { optimize, classify, irSize } from './opt.mjs';
import { encode } from './wasm.mjs';
import {usesWorld} from './link.mjs';
import {staticFields} from './static-fields.mjs';
import {specializeDirect,emitDirect,directReport} from './direct.mjs';
import { emitWgsl, rasterUniformSlots } from './wgsl.mjs';
import {functionChecks} from './check-functions.mjs';
import {contextQuery,describeContext} from './edit-context.mjs';
import {contextInputs} from './context-inputs.mjs';
import {generalSolarPath,solarLowering} from './ray-focus.mjs';
import {referenceInterface} from './medium-optics.mjs';
import { bakeLight } from './light.mjs';
import { planPatch } from './patch.mjs';
import { parseObj, finish, surfaceSpan, regions, buildLods, meshBounds, buildBvh, LODS } from './mesh.mjs';

const BAKE = { BAKE_V: 262144, BAKE_T: 1572864, BAKE_P: 65536, FIELD_BOXES: 1025 };
const terms=['NOTICE','LICENSE'].map(f=>readFileSync(new URL('../'+f,import.meta.url),'utf8')).join('\n');
export const defaultRead = p => readFileSync(p, 'utf8');
// A virtual filesystem can change either the Grade defaults or the ABI
// that writes them. Check the exact sources used by the final lowering.
const coreSource=defaultRead(resolve(LIB,'core.wl'));
const runtimeSource=defaultRead(resolve(LIB,'rt.wl'));

// Unchanged meshes keep their LODs while this process lives, so `wl run` recompiles logic edits quickly.
const cache = new Map();
function processed(r, noLod, spatial) {
  const h = createHash('sha1'); for (const a of [r.pos, r.nrm, r.uv, r.idx, [r.crease, r.seal, r.loss, +noLod, +spatial]]) h.update(Float32Array.from(a)); const key = h.digest('hex');
  if (cache.size > 4096) cache.clear();
  if (!cache.has(key)) {
    const source=finish(r,r.crease);
    const parts=spatial ? regions(source) : [source];
    cache.set(key,parts.map(m=>({m,lods:noLod ? [{idx:Uint32Array.from(m.idx),err:0}] : buildLods(m,r.seal>0,r.loss)})));
  }
  return cache.get(key);
}

function loadImages(prog,diags,readImage){
  const images={};
  for(const t of prog.textures){
    if(!t.file||t.packed)continue;
    try {
      const {width,height,rgba}=png(readImage(t.file));
      Object.assign(t,{width,height});
      if(t.detail){
        const normal=png(readImage(t.detail.file)),orm=png(readImage(t.orm));
        if(!packPbr({width,height,rgba},normal,orm,t.decl.convention)){
          t.mask={...t.detail,name:t.name+'.orm',file:t.orm,id:prog.textures.length,width:orm.width,height:orm.height};
          prog.textures.push(t.mask);
          images['world.image'+t.mask.id]=orm.rgba;
        }else t.detail.moments=true;
        Object.assign(t.detail,{width:normal.width,height:normal.height});
        images['world.image'+t.detail.id]=normal.rgba;
      }
      images['world.image'+t.id]=rgba;
    } catch(e){
      diags.error('E0251',t.sp,'cannot import texture '+t.name+': '+(e.code??e.message));
    }
  }
  if(diags.errors.length)throw new CompileError(diags);
  return images;
}

function loadRigs(prog,readFile,diags,raw){
  const pack={rigs:[],floats:0,words:[],notices:new Set()};
  for(const m of prog.meshes)if(m.file?.endsWith('.wlrig')||m.decl.pose||m.decl.morph){
    try {raw.set(m.id,readRig(readFile(m.file),m,prog,pack));}
    catch(e){diags.error('E0251',m.decl.psp,'invalid rig '+m.name+': '+e.message);}
  }
  if(diags.errors.length)throw new CompileError(diags);
  return pack;
}

export function checkOnly(entry, opts) { return checkWithStreams(entry, opts); }

// Keep clean token streams and closed, checked functions from the previous
// traversal. Ordinary checks always rebuild module scopes and check effects
// and assets. An unchanged read-only context query can share one snapshot.
export function createCheckSession(entry, opts = {}) {
  const { maxCachedFiles = 128, maxCachedChars = 2_000_000 } = opts;
  for (const [key, n] of Object.entries({ maxCachedFiles, maxCachedChars }))
    if (!Number.isSafeInteger(n) || n < 0) throw new RangeError(key + ' must be a nonnegative safe integer');
  let previous = new Map(), functions = new Map(), lastQuery;
  function copySources(source){
    const d=new Diags();
    for(const {path,text}of source.files)d.addFile(path,text);
    if(source.list.length)d.list=structuredClone(source.list);
    return d;
  }
  function run(request) {
    const prior=lastQuery;
    lastQuery=undefined;
    // Only a read-only request can consume a retained check. A normal
    // check always runs in full, even for an edit that changed no text.
    const track=(request||opts.contextCache==='checks')&&(opts.semantic??opts.explain);
    const inputs=track&&opts.contextCache!==false?
      contextInputs(opts,defaultRead,request?prior?.inputs:undefined,maxCachedFiles,maxCachedChars):null;
    if(inputs?.hit){
      const d=copySources(prior.sources);
      d.context=describeContext(request,prior.prog,d,prior.indexes);
      d.incremental={lexed:[],reused:[...previous.keys()],cachedFiles:previous.size,
        cachedChars:prior.chars,contextReused:true};
      lastQuery=prior;
      return d;
    }
    const next = new Map(), lexed = [], reused = [];
    let cachedChars = 0;
    const streams = (text, file, diagnostics, lex) => {
      const { path } = diagnostics.files[file];
      if(streams.contextIndexes&&!resolve(path).startsWith(LIB+sep))streams.contextIndexes.authored.push(file);
      const prior = next.get(path) ?? previous.get(path);
      const before = diagnostics.list.length;
      let tokens;
      if (prior?.text === text) {
        reused.push(path);
        // Import edits and configured instances can change the file index.
        // Relocate spans without modifying other instances or older results.
        tokens = prior.file === file ? prior.tokens : prior.tokens.map(t =>
          ({ ...t, sp: [file, t.sp[1], t.sp[2]] }));
      } else {
        lexed.push(path);
        tokens = lex(text, file, diagnostics);
      }
      if (before === diagnostics.list.length && !next.has(path) &&
          next.size < maxCachedFiles && cachedChars + text.length <= maxCachedChars) {
        next.set(path, { text, file, tokens });
        cachedChars += text.length;
      }
      return tokens;
    };
    if (opts.semantic ?? opts.explain) streams.functions = functionChecks(functions, next, opts.explain);
    if(request)streams.context=request;
    if(request||inputs)streams.captureBindings=true;
    if(inputs||request?.source)streams.contextIndexes={authored:[]};
    const diags = checkWithStreams(entry, inputs?.loaders??opts, streams);
    if(inputs&&streams.contextProgram){
      const captured=inputs.snapshot();
      if(captured)lastQuery={inputs:captured,prog:streams.contextProgram,
        indexes:streams.contextIndexes,sources:copySources(diags),chars:cachedChars};
    }
    // Diagnostics may reference token spans. Do not expose mutable cache
    // entries to the caller, even for syntax errors or diagnostic notes.
    if (diags.list.length) diags.list = structuredClone(diags.list);
    previous = next;
    diags.incremental = { lexed, reused, cachedFiles: next.size, cachedChars };
    if (streams.functions) {
      functions = streams.functions.next;
      diags.incremental.semantic = streams.functions.stats;
    }
    return diags;
  }
  const check=()=>run();
  check.context=value=>{
    const q=contextQuery(value,entry);
    if(q.source)q.compact=opts.sourcePages;
    return run(q);
  };
  return check;
}

function checkWithStreams(entry, { readFile = defaultRead,readImage=readFileSync,readAsset } = {}, streams) {
  const diags = new Diags(),assets=presentationAssets(readAsset);
  let prog;
  try {
    prog = check(entry, readFile, diags, undefined, streams, assets);
    loadImages(prog,diags,readImage);
    loadRigs(prog,readFile,diags,new Map());
    const shader=emitWgsl(prog, diags);
    if(prog.universe?.scenes&&!diags.errors.length){
      checkSceneEntry(prog,shader,diags);
      visitScenes(prog,diags,readFile,(path,readChild,selector)=>{
        const child=check(path,readChild,diags,undefined,undefined,assets,selector);
        loadImages(child,diags,readImage);
        loadRigs(child,readChild,diags,new Map());
        const shader=emitWgsl(child,diags);
        if(!diags.errors.length)checkSceneEntry(child,shader,diags);
        if(!diags.errors.length&&(child.batches.some(b=>b.dynamic)||child.rt.rawInstances))
          dynamicCapacity(child,{N_STATIC:0,VIEWS:1},diags);
        if(diags.errors.length)throw new CompileError(diags);
        return {prog:child};
      });
    }
    // Before baking we know neither the number of static regions nor
    // whether the direct output path will be selected. Check the minimum.
    if(!diags.errors.length&&(prog.batches.some(b=>b.dynamic)||prog.rt.rawInstances))
      dynamicCapacity(prog,{N_STATIC:0,VIEWS:1},diags);
  } catch (e) { if (!(e instanceof CompileError)) throw e; }
  if(streams?.captureBindings){
    const valid=diags.errors.length?null:prog;
    if(streams.context)diags.context=describeContext(streams.context,valid,diags,streams.contextIndexes);
    if(streams.contextIndexes)streams.contextProgram=valid;
  }
  return diags;
}
export function trapMessage(sites, id, fallback) { const s = sites[id - 1]; return s ? `${s.msg} at ${s.path}:${s.line}:${s.col}` : fallback; }
const siteInfo = (ir, diags) => ir.sites.map(s => ({ msg: s.msg, ...diags.pos(s.sp) }));

// Internal differential build target. It is not part of the WL author API.
export const flatEye=Symbol('flatEye');
export const separateRecords=Symbol('one output per invocation');
// Internal comparison with archives from before explicit HDR conversion.
export const implicitSolarStore=Symbol('implicit HDR store');
export function compile(entry,options={}){
  return compileEntry(entry,options);
}
function compileEntry(entry,options,selector,parentNotices,assets=presentationAssets(options.readAsset)){
  const { readFile = defaultRead, readImage=readFileSync, readAsset, opt = true, [separateRecords]:scalarDispatch, stableShaderNames = false, packStatic = true, varyingDirect = true, tintColumns = true, inferVariance = false, terminalDeep = true, forkMode = 'auto', [referenceInterface]:interfaceWGSL, [generalSolarPath]:generalFocus, [solarLowering]:solar, [implicitSolarStore]:implicitStore, [flatEye]:carryEye = false, identityDirect = false, transientDepth = false, emptyDepth = true, passes, noLod = false, verify, portable = false, inspectParts = false, assetNotices = [], release = false } = options;
  const T0 = performance.now(), ms = {}, lap = (k, t) => { ms[k] = +(performance.now() - t).toFixed(1); };
  const streams = [];
  const checkPass = (diags, overrides) => check(entry, readFile, diags, overrides, streams, assets,selector);
  let t = performance.now(); const diags = new Diags(), first = checkPass(diags); if (diags.errors.length) throw new CompileError(diags); lap('check', t);

  const images=loadImages(first,diags,readImage);
  const bakeLocals=[],runtimeLocals=[];
  // ---- stage 1: run `mesh` and `world` blocks at compile time
  t = performance.now();
  const needBake = first.meshes.some(m => m.fn || m.patch) || first.world.length; const baked = { placed: new Int32Array(0) }; const raw = new Map();
  const pack=loadRigs(first,readFile,diags,raw);
  for (const m of first.meshes) if (m.file && !raw.has(m.id)) { let txt; try { txt = readFile(m.file); } catch { diags.error('E0250', m.decl.psp, `cannot read mesh file \`${relative(process.cwd(), m.file)}\``, 'the path is relative to this source file'); throw new CompileError(diags); } try { raw.set(m.id, { ...parseObj(txt), crease: 0.6981317, seal: 0, pad: 0, loss: 0 }); } catch (e) { diags.error('E0251', m.decl.psp, `cannot import mesh: ${e.message}`); throw new CompileError(diags); } }
  if (needBake) {
    const d2 = new Diags(), p2 = checkPass(d2, { ...BAKE, TRACE_SIZE:inspectParts ? BAKE.BAKE_P : 1, N_MESH: Math.max(1, first.meshCount), N_BATCH: 1 }), ir = lower(p2, { bake: true, inspectParts }); optimize(ir);
    const { exports: X } = new WebAssembly.Instance(new WebAssembly.Module(encode(ir, { memBytes: ir.memBytes, localPlans:bakeLocals }))), L = ir.layout, sites = siteInfo(ir, d2);
    const i32 = new Int32Array(X.memory.buffer), f32 = new Float32Array(X.memory.buffer), at = n => L[n].addr >> 2;
    const guard = (sp, what, f) => { try { f(); } catch (e) { const s = ir.sites[i32[0] - 1]; diags.error('E0252', s && diags.files[s.sp[0]] && !diags.files[s.sp[0]].path.includes('lib/') ? s.sp : sp, `${what} failed at compile time: ${s ? trapMessage(sites, i32[0]) : e.message}`); throw new CompileError(diags); } };
    X.init();
    for (const m of first.meshes) if (m.fn) for (let k = 0; k < m.count; k++) {
      guard(m.sp, `mesh \`${m.name}${m.decl.count ? `[${k}]` : ''}\``, () => X.bake_mesh(m.id + k));
      const nv = i32[at('n_vert')], ni = i32[at('n_idx')], o = at('mesh_opt'), bad = i32.subarray(at('mt'), at('mt') + ni).find(i => i < 0 || i >= nv);
      if (!ni || bad !== undefined) { diags.error('E0253', m.sp, ni ? `mesh \`${m.name}\` uses vertex ${bad}, but only ${nv} exist` : `mesh \`${m.name}\` has no triangles`, 'build it with `vert`, `tri` and `quad`'); throw new CompileError(diags); }
      const grab = (n, c) => Array.from(f32.subarray(at(n), at(n) + c)); raw.set(m.id + k, { pos: grab('mv', nv * 3), nrm: grab('mn', nv * 3), uv: grab('mu', nv * 2), idx: Array.from(i32.subarray(at('mt'), at('mt') + ni)), crease: f32[o], seal: f32[o + 1], pad: f32[o + 2], loss: f32[o + 3] });
    }
    for (const m of first.meshes) if (m.patch) {
      const sample = X['sample_'+m.id], xyz = f32.subarray(1,4);
      for (let k=0;k<m.count;k++) guard(m.sp, `patch ${m.name}`, () => {
        const plan = planPatch((u,v)=>{ sample(k,u,v); return xyz; }, noLod, m.spans);
        raw.set(m.id+k,{...plan, patch:m.id, variant:k, pad:0});
      });
    }
    guard(first.world[0]?.sp ?? [0, 0, 1], '`world`', () => X.bake_world());
    if (L.field_n && i32[at('field_n')]) {
      const base = at('field_boxes');
      try {
        baked.light = bakeLight(f32.subarray(base,base+10*i32[at('field_n')]));
      } catch(e) {
        diags.error('E0255',first.world[0].sp,e.message);
        throw new CompileError(diags);
      }
    }
    const n=i32[at('n_placed')],a=at('placed');
    baked.placed=i32.slice(a,a+n*16);
    if(first.rayGeometry&&n){
      const offset=at('ray_colors');
      baked.colors=i32.slice(offset,offset+n*4);
    }
    if (inspectParts) {
      baked.parts = [];
      const stack = [], base = at('assembly'), stride = L.assembly.words / BAKE.BAKE_P;
      for (let i = 0; i < i32[at('assembly_n')]; i++) {
        while (stack.length && stack.at(-1).end <= i) stack.pop();
        const p = base + stride*i, part = p2.parts[i32[p]-1];
        const entry = { part:part.mod.name+'.'+part.name, instances:i32[p+2]-i32[p+1],
          pos:[...f32.subarray(p+4,p+7)], rot:[...f32.subarray(p+7,p+11)], scale:f32[p+11], children:[] };
        (stack.at(-1)?.children ?? baked.parts).push(entry);
        stack.push({end:i32[p+3], children:entry.children});
      }
    }
    baked.log = drainCommands(i32, f32, L, p2.strings).prints;
  }
  const wgsl = emitWgsl(first, diags, baked.light, null, {stableShaderNames,inferVariance,terminalDeep,forkMode,interfaceWGSL,generalFocus,solar,carryEye,shareSurfaces:opt,pixelShare:opt&&options.pixelShare!==false,pixelLift:opt&&options.pixelLift===true,groupRecords:opt&&!scalarDispatch&&(scalarDispatch===false?'force':'auto')});
  if (diags.errors.length) throw new CompileError(diags);
  lap('bake', t);

  // ---- stage 2: LODs, bounds, spatial index
  t = performance.now();
  // Keep source batch indices stable for runtime draw instructions. Extra
  // regions are static instances in the existing BVH and all view passes.
  const batchMesh=[], fixed=new Set(), plans=new Array(first.meshCount);
  const sourceInstances=baked.placed.length/16, clusters=[];
  for (const b of first.batches) for (let k=0;k<b.mesh.count;k++) {
    const mesh=b.mesh.id+k;
    batchMesh.push({mesh,mat:b.mat.id});
    if (b.dynamic || wgsl.mats[b.mat.id].blend) fixed.add(mesh);
  }
  const siblings=new Map();
  for (let id=0;id<first.meshCount;id++) {
    const r=raw.get(id);
    if(r.rig!=null){plans[id]={r,m:r,lods:[{idx:r.idx,err:0}]};continue;}
    if (r.grids) {plans[id]={r}; continue;}
    const parts=processed(r,noLod,!noLod && !fixed.has(id));
    plans[id]={r,...parts[0]};
    if (parts.length===1) continue;
    const ids=parts.slice(1).map(part=>plans.push({r,...part})-1);
    clusters.push({mesh:id,regions:[id,...ids]});
    batchMesh.forEach(({mesh,mat},i)=>{
      if (mesh===id) siblings.set(i,ids.map(m=>batchMesh.push({mesh:m,mat})-1));
    });
  }
  const placements=expandRegions(baked.placed,baked.colors,siblings);
  if(opt&&!first.rt.rawInstances)specializeDirect(wgsl,first,plans,batchMesh,varyingDirect);
  const N = Math.max(1, plans.length), info = { sphere: new Float32Array(N * 4), lods: new Int32Array(N), err: new Float32Array(N * LODS), tris: new Int32Array(N * LODS) }, verts = [], parents = [], index = [], table = []; let nv = 0, ni = 0;
  for (const [id,plan] of plans.entries()) {
    const {r}=plan;
    if (r.grids) {
      plan.half=r.half;
      info.sphere.set(r.bounds,id*4);
      info.lods[id]=r.grids.length;
      const lods=r.grids.map(({u,v,err},l)=>{
        info.err[id*LODS+l]=err/r.bounds[3];
        info.tris[id*LODS+l]=2*u*v;
        return [0,6*u*v];
      });
      table.push({base:0, patch:r.patch, variant:r.variant, spans:r.spans, grids:r.grids, lods});
      continue;
    }
    const { m, lods } = plan, {sphere:s,half}=meshBounds(m.pos,r.pad), rad=s[3];
    plan.half=half;
    info.sphere.set([s[0], s[1], s[2], rad], id * 4); info.lods[id] = lods.length; const row = { base: nv, lods: [] };
    if(r.rig!=null) row.rig=r.rig;
    lods.forEach((l, k) => { info.err[id * LODS + k] = k ? (l.err + r.loss) / rad : 0; info.tris[id * LODS + k] = l.idx.length / 3; row.lods.push([ni, l.idx.length]); index.push(l.idx); ni += l.idx.length; });
    const n = m.pos.length / 3, b = new Float32Array(n * 8); for (let i = 0; i < n; i++) b.set([m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2], m.nrm[i * 3], m.nrm[i * 3 + 1], m.nrm[i * 3 + 2], m.uv[i * 2], m.uv[i * 2 + 1]], i * 8);
    verts.push(b); parents.push(lods[0].parent ?? new Uint32Array(n)); nv += n; table.push(row);
  }
  for (const b of first.batches) if (b.mat.fns.displace && Array.from({ length: b.mesh.count }, (_, k) => raw.get(b.mesh.id + k)).some(r => !(r.pad > 0))) diags.error('E0254', b.mesh.decl.psp ?? b.mesh.sp, `mesh \`${b.mesh.name}\` is displaced by material \`${b.mat.name}\` but gives no bound`, b.mesh.file ? 'imported meshes cannot be displaced yet; build this one in a `mesh` block' : 'call `displaced(bound, lod_error)` in the mesh so culling and detail selection stay correct');
  if (diags.errors.length) throw new CompileError(diags);
  // The depth-only shader is insensitive to the surface finish. Share
  // one visible range per mesh and vertex entry across opaque finishes.
  const shadowGroups = new Map();
  const shadowBatch = Int32Array.from(batchMesh, ({mesh,mat},i) => {
    const m = wgsl.mats[mat];
    // Negative entries never cast. Refractive interfaces also never
    // appear in the planar capture which they sample themselves.
    if (m.medium) return -2;
    if (m.blend) return -1;
    const key = mesh + '/' + m.entry.sh;
    if (!shadowGroups.has(key)) shadowGroups.set(key, i);
    return shadowGroups.get(key);
  });
  // A moving dynamic caster dirties its swept footprint, not the whole
  // cascade. Static displacements have no per-frame dirty tracking.
  const bounded=wgsl.motion.casters && !first.batches.some(b=>b.dynamic && b.mat.fns.displace);
  const {spheres,extents,fixedCasters,region}=placementBounds(placements.words,plans,info.sphere,batchMesh,wgsl.mats,bounded);
  if(fixedCasters)wgsl.motion.fixedCasters=true;
  if(region)wgsl.motion.region=region;
  const { order, nodes } = buildBvh(spheres,16,extents);
  lap('assets', t);

  // ---- stage 3: final module
  t = performance.now();
  const dynamic=first.batches.filter(b=>b.dynamic);
  const compact=opt && !first.rt.rawInstances && wgsl.output==='direct' && !order.length && dynamic.length===1 &&
    dynamic[0].mesh.count===1 && info.lods[dynamic[0].mesh.id]===1;
  const single=compact&&wgsl.mats[dynamic[0].mat.id];
  const columns=single.positionOnly&&!single.displace&&(!single.varying||tintColumns)?4:0;
  const streamTint=!!(columns&&single.varying);
  const over = { STREAM_COLUMNS:columns, N_CONES:first.rt.spots?32:0, N_FOG:first.localFog?first.program.draws:0, VIEWS: wgsl.output==='direct'?1:first.reflection ? 5 : 4, N_STATIC: order.length, N_NODES: Math.max(1, nodes.length), N_MESH: N, N_BATCH: Math.max(1, batchMesh.length), BUDGET_TRIS: first.program.triangles, LOD_PX: first.program.lod_px };
  const capacity=dynamic.length||first.rt.rawInstances?dynamicCapacity(first,over,diags):undefined;
  if(diags.errors.length)throw new CompileError(diags);
  if(capacity?.upper!=null)over.MAX_DYN=capacity.capacity;
  let d3=new Diags(),prog=checkPass(d3,over);
  const fresh=()=>lower(prog,{compact,columns:over.STREAM_COLUMNS,streamTint,staticCount:order.length});
  let ir=fresh(),proof;
  // A stream is optional. Drop the speculative columns from the checked
  // memory layout on rejection, including the program used for verification.
  if(streamTint&&!ir.stream){
    over.STREAM_COLUMNS=0;
    d3=new Diags();
    prog=checkPass(d3,over);
    ir=fresh();
  }
  const loopMath=options.loopMath!==false;
  lap('lower', t); t = performance.now(); if (opt) optimize(ir, passes, undefined, loopMath); else { ir.stats = { irAfter: irSize(ir) }; classify(ir); } lap('optimize', t); t = performance.now();
  if (opt && verify) { // `verify` is supplied by verify/index.mjs; a check it cannot justify is kept, and any other refusal ships the unoptimized code
    const keep = new Set(); for (;;) {
      proof = verify(fresh(), ir); if (proof.ok) break;
      if(ir.stats.loopMath){
        // A verifier may not support conditional precomputation. Try the
        // existing optimized program, with all its original proof obligations.
        ir=fresh();optimize(ir,passes,keep,false);
        proof=verify(fresh(),ir);
        if(proof.ok)break;
      }
      const n = keep.size; proof.refusedSites.forEach(s => keep.add(s));
      ir = fresh(); if (keep.size === n) { ir.stats = { irAfter: irSize(ir) }; classify(ir); break; } optimize(ir, passes, keep, loopMath);
    }
    proof.kept = [...keep]; lap('verify', t);
    // A refused optimizer can affect geometry, runtime layout and shader
    // specialization before IR verification. Rebuild the entire reference
    // target and keep the refusal and its witnesses available to callers.
    if(!proof.ok){
      const safe=compileEntry(entry,{readFile,readImage,readAsset,opt:false,stableShaderNames,noLod,portable,inspectParts,assetNotices,release},selector,parentNotices,assets);
      safe.proof=proof;
      safe.ms.verify=ms.verify;
      safe.ms.total=+(performance.now()-T0).toFixed(1);
      return safe;
    }
  } t = performance.now();
  const L = ir.layout, data = [], put = (name, view) => data.push({ addr: L[name].addr, bytes: new Uint8Array(view.buffer, view.byteOffset, view.byteLength) });
  data.push(...bakeSamples(prog,raw,d3));
  if(d3.errors.length)throw new CompileError(d3);
  let packed;
  if (order.length) {
    const {inst,rays,bounds,half}=orderPlacements(placements,order,spheres,extents);
    const nd=new Float32Array(nodes.length*9),ndi=new Int32Array(nd.buffer);
    nodes.forEach((n, k) => { nd.set(n.lo, k * 9); ndi[k * 9 + 3] = n.skip; nd.set(n.hi, k * 9 + 4); ndi[k * 9 + 7] = n.first; ndi[k * 9 + 8] = n.count; });
    if(opt&&packStatic&&wgsl.output==='direct'&&!first.rt.rawInstances&&!dynamic.length&&
       batchMesh.length&&batchMesh.every(b=>wgsl.mats[b.mat].positionOnly)){
      packed=staticFields(inst,batchMesh.some(b=>wgsl.mats[b.mat].displace||wgsl.mats[b.mat].varying));
    }
    if(prog.rayGeometry)put('ray_colors',rays);
    put('insts',inst);put('bounds',bounds);put('half_box',half);put('nodes',nd);
  }
  put('mesh_sphere', info.sphere); put('mesh_lods', info.lods); put('lod_err', info.err); put('lod_tris', info.tris); if (batchMesh.length) put('batch_mesh', Int32Array.from(batchMesh, b => b.mesh));
  if (batchMesh.length) put('shadow_batch', shadowBatch);
  const pick = Object.fromEntries(['insts', 'frame', 'lights', 'uniforms', 'visible', 'morph', 'n_visible', 'first', 'count', 'stats', 'opts', 'cmd', 'cmd_n', 'n_dyn', 'bounds', 'half_box', 'planes', 'cam', 'batch_mesh', 'lod_err', 'mesh_lods', 'lod_tris'].map(k => [k, L[k]]));
  emitDirect(wgsl,ir.stream,dynamic[0]?.mat.id,packed,identityDirect);
  if(packed)pick.staticFields=packed.lanes;
  if(opt&&wgsl.output==='direct')pick.visibility_revision=L.visibility_revision;
  if(ir.stream)pick.columns={...L.columns,stride:ir.stream.stride,count:ir.stream.lanes.length};
  if(wgsl.volumes)pick.proxy_rays=L.proxy_rays;
  if(first.localFog)pick.fog_regions=L.fog_regions;
  if(first.rt.spots)pick.cones=L.cones;
  const cat = (C, list, len) => { const o = new C(len); let p = 0; for (const x of list) { o.set(x, p); p += x.length; } return new Uint8Array(o.buffer); };
  let framePlan;
  const meta = { title: prog.program.title, aspect: prog.program.aspect, tick: ir.tickSeconds, budget: { frame_ms: prog.program.frame_ms, triangles: prog.program.triangles, draws: prog.program.draws }, lodPx: prog.program.lod_px, keys: Object.fromEntries(prog.keys), strings: prog.strings, materials: wgsl.mats, sky: wgsl.sky, skySlots: wgsl.skySlots, motion: wgsl.motion, clock: wgsl.clock,
    sourceInstances, clusters, nStatic: order.length, nodes: nodes.length, lodLevels: LODS, batches: batchMesh, meshes: table, vertices: nv, layout: pick, state: Object.fromEntries(Object.entries(L).filter(([k]) => k.startsWith('state:')).map(([k, v]) => [k.slice(6), v])), stateRange: ir.stateRange, sites: siteInfo(ir, d3) };
  if(opt&&wgsl.uniformReads){
    const slots=rasterUniformSlots(wgsl,prog);
    if(slots)meta.rasterUniforms=slots;
  }
  if(ir.touch)meta.touch=ir.touch;
  if(ir.sceneCarry)meta.sceneCarry=ir.sceneCarry;
  // A linked leaf can explicitly repeat the root declaration. Compare
  // the full snapshot, so different files and paths may share the face.
  if(prog.vectorFont&&!selector?.parentFont?.bytes.equals(prog.vectorFont.bytes)){
    const {bytes,format}=prog.vectorFont;
    images['world.font']=bytes;
    meta.vectorFont={format,bytes:bytes.length,id:createHash('sha256').update(bytes).digest('hex')};
  }
  if(prog.rayGeometry){
    pick.ray_colors=L.ray_colors;
    for(const b of first.batches)if(b.ray){
      for(let i=0;i<b.mesh.count;i++){
        if(b.mesh.decl.patch&&!b.allPatches&&!b.patchIds?.has(i))continue;
        const id=b.mesh.id+i;
        for(const k of clusters.find(c=>c.mesh===id)?.regions??[id]){
          if(!table[k].lods[0][1]){
            diags.error('E0266',b.mesh.sp,'radiance needs at least one nondegenerate triangle');
            throw new CompileError(diags);
          }
          if(table[k].grids&&!table[k].ray)(meta.rayPatches??=[]).push(k);
          table[k].ray=true;
        }
      }
    }
  }
  if(usesWorld(prog)){
    meta.universe=prog.universe??{};
    meta.rewind=ir.stateRange;
    if(prog.residency.length){
      // Physical prefix sizes are known before the optional fine pages
      // leave the compiler. Count vertices once across all coarser levels.
      if(meta.universe.geometryBytes)for(const [id,{m,lods}] of plans.entries()){
        if(!m||!lods)continue;
        const seen=new Uint8Array(m.pos.length/3),prefix=[];
        let count=0;
        for(let k=lods.length-1;k>=0;k--){
          for(const v of lods[k].idx)if(!seen[v]){seen[v]=1;count++;}
          prefix[k]=48*count;
        }
        table[id].prefix=prefix;
      }
      const groups=new Map(clusters.map(c=>[c.mesh,c.regions]));
      meta.residency=prog.residency.flatMap(({mesh,want,status})=>
        Array.from({length:mesh.count},(_,i)=>({ids:groups.get(mesh.id+i)??[mesh.id+i],
          want:want.addr+4*i,status:status.addr+4*i})));
      // Only an explicit owner can opt a reflected mesh into paging.
      // Make the same decision in local and portable builds, per region.
      const rayPages=meta.residency.flatMap(r=>r.ids).filter(id=>table[id].ray&&canPage(table[id]));
      if(rayPages.length)meta.rayResidency=rayPages;
    }
    if(prog.observe)meta.observe=prog.observe.addr;
    if(prog.checkpoint)meta.checkpoint={save:prog.checkpoint.save.addr,load:prog.checkpoint.load.addr};
    if(prog.cinema)meta.cinema=prog.cinema;
    if(wgsl.rayGradients)meta.rayGradients=true;
    if(wgsl.rayMedia)meta.rayMedia=true;
    if(wgsl.rayDeep)meta.rayDeep=true;
    if(wgsl.rayLeafGroups)meta.rayLeafGroups=true;
    if(wgsl.rayPlan?.features.solarCaustics&&!implicitStore)meta.raySolarRound=true;
    if(wgsl.rayPlan?.features.solarDiskSamples)meta.raySolarDisk=true;
    const charts=wgsl.rayPlan?.features.solarDiskTransition;
    if(charts)meta.raySolarCharts=[Math.fround(charts[0]),Math.fround(charts[1])];
    if(wgsl.rayForkArea)meta.rayForkArea=true;
    if(wgsl.rayDeferred)meta.rayDeferred=true;
    if(wgsl.rayDeform){
      const d=wgsl.rayDeform;
      meta.rayDeform=release?{...d,code:releaseShader(d.code)}:d;
    }
    if(wgsl.rayImages)meta.rayImages=wgsl.rayImages;
    if(wgsl.rayShader)meta.rayShader=release?releaseShader(wgsl.rayShader):wgsl.rayShader;
    if(prog.cinemaLights){
      const {data,count,capacity}=prog.cinemaLights;
      meta.cinemaLights={addr:data.addr,count:count.addr,capacity};
    }
    if(prog.cloud)meta.cloud=prog.cloud;
    if(prog.storage.length)meta.compute={buffers:prog.storage.map(b=>{
      if(!b.source)return b;
      const symbol=prog.main.syms.get(prog.main.syms.get(b.name).decl.source);
      return {...b,addr:symbol.addr};
    }),jobs:wgsl.jobs};
    if(prog.viewInputs)meta.compute.viewInputs=true;
    // Scheduling hints are deliberately outside the checkpoint schema.
    if(wgsl.clockFree?.length)meta.clockFree=wgsl.clockFree;
    if(wgsl.inverseTables){
      for(const {name,atlas,live} of wgsl.inverseTables){
        if(live){
          const {length,domain,config,inputs,values}=live;
          const bindings=inputs.map(({state,indices})=>{
            const symbol=prog.main.syms.get(state);
            if(!Number.isInteger(symbol?.addr))throw Error('Missing live inverse state address');
            return {addr:symbol.addr,indices};
          });
          // The host must seed start-stage inputs before createCompute's
          // initial submit. Later stages upload directly on a parameter change.
          const initial=wgsl.jobs.some(j=>j.inverse?.table===name&&j.rate==='start');
          const count=initial?length:0,addr=initial?Math.ceil(ir.memBytes/16)*16:0;
          if(initial)ir.memBytes=addr+count*16;
          (meta.compute.live??=[]).push({name,domain,config,inputs:bindings,values});
          meta.compute.buffers.push({name,type:'vec4',count,capacity:length,width:4,immutable:true,addr});
          continue;
        }
        const addr=Math.ceil(ir.memBytes/16)*16;
        ir.memBytes=addr+atlas.byteLength;
        data.push({addr,bytes:new Uint8Array(atlas.buffer,atlas.byteOffset,atlas.byteLength)});
        meta.compute.buffers.push({name,type:'vec4',count:atlas.length/4,width:4,immutable:true,addr});
      }
    }
    if(opt&&options.frameReuse!==false&&wgsl.jobs?.length){
      framePlan=frameMath(meta.compute,meta.clockFree);
      for(const p of framePlan){
        if(p.reason)continue;
        (meta.frameReuse??=[]).push(p.index);
        const range=options.frameRanges!==false&&wgsl.frameRanges?.[p.index];
        if(range){
          p.range=range;
          (meta.frameRanges??={})[p.index]=range;
        }
      }
      if(meta.frameReuse&&options.frameEncoder===false)meta.separateFrame=true;
      if(meta.frameRanges&&options.frameShare!==false){
        let used=-1;
        for(const {a,b} of framePairs(framePlan,meta.frameRanges,meta.compute)){
          if(a.index===used)continue;
          const start=first.kernels[a.index],next=first.kernels[b.index];
          const projection=frameProjection(start,next);
          const calls=[],proofs=[];
          const seed=options.seedStep!==false&&seedSpecializer(first,calls,options.seedGuards!==false,proofs);
          if(!projection.size&&!seed)continue;
          const merged=emitWgsl(first,diags,baked.light,start,{stableShaderNames,pair:{next,projection,seed}});
          if(diags.errors.length)throw new CompileError(diags);
          if(!projection.size&&!calls.length)continue;
          if(merged.reads.length!==a.reads.length||merged.reads.some((v,i)=>v!==a.reads[i]))continue;
          // Keep both original jobs and their checkpoint identity. Only
          // runtimes that understand the optional execution plan use it.
          meta.frameRanges[a.index]={...a.range,joined:merged.code};
          used=b.index;
          const ops=new Set([...projection.values()].map(x=>x.op));
          a.shared={with:b.index,...(ops.size?{op:[...ops].join(','),eliminated:projection.size}:{}),
            ...(calls.length?{initial:calls}:{}),...(proofs.length?{invariantChecks:proofs}:{})};
        }
      }
    }
    if(wgsl.inverseTables||prog.storage.some(b=>b.immutable)){
      const hash=createHash('sha256');
      for(const f of d3.files)hash.update(f.text).update('\0');
      for(const seg of data)hash.update(seg.bytes);
      meta.compute.constants=hash.digest('hex');
    }
    if(prog.readbacks.length)meta.compute.readbacks=prog.readbacks.map(({dst,index,flag,...r})=>
      ({...r,addr:dst.addr,index:index?.addr,flag:flag?.addr}));
    if(wgsl.cells)meta.cells=wgsl.cells;
    if(wgsl.rayCells)meta.rayCells=wgsl.rayCells;
    if(wgsl.rayParticle)meta.rayParticle=true;
    if(wgsl.rayShader&&prog.cinemaLights?.capacity>256)meta.rayLightWords=true;
  }
  if(wgsl.fields){
    // The final layout is lowered from a fresh check. Match the module
    // instance, since separate imports can share both file and state names.
    const modules=new Map(prog.modules.map(m=>[m.id,m]));
    meta.fields=wgsl.fields.map(({moduleId,name,base})=>{
      const s=modules.get(moduleId).syms.get(name);
      return {base,addr:s.addr,words:s.ty.words,type:s.ty.name,...(s.inkField?{imprint:true}:{})};
    });
    meta.fieldBinding=wgsl.fieldBinding;
    if(wgsl.fieldSky)meta.fieldSky=true;
    if(wgsl.rayFields)meta.rayFields=wgsl.rayFields;
  }
  if (baked.light) meta.lightGrid = baked.light.size;
  if (baked.light?.transport) meta.transport = baked.light.transport;
  if(wgsl.samplers.length)meta.samplers=wgsl.samplers;
  if(wgsl.texturePages)meta.texturePages=wgsl.texturePages;
  if(wgsl.requiredLimits)meta.requiredLimits=wgsl.requiredLimits;
  if(wgsl.output!=='scene')meta.output=wgsl.output;
  if(transientDepth && meta.output==='direct')meta.transientDepth=true;
  if(prog.program.transparent)meta.transparent=true;
  if(prog.presentation){
    meta.presentation=prog.presentation;
    meta.rewind=ir.stateRange;
    const keys=prog.domains?.flatMap(d=>d.reset?[...d.keys,d.reset]:d.keys);
    if(keys?.length)meta.presentation={...meta.presentation,boundKeys:[...new Set(keys)]};
  }
  if(prog.layoutFits)meta.layoutFits=prog.layoutFits.map(({ratio},i)=>({ratio,addr:L['fit:'+i].addr}));
  if(prog.imprints)meta.imprints=prog.imprints.map(({slots,...item})=>({
    ...item,addresses:Object.fromEntries(Object.entries(slots).map(([key,name])=>[key,L['imprint:'+name].addr]))
  }));
  bindPorts(meta,prog.ports);
  for(const {mesh,mat} of batchMesh){
    const refs=wgsl.mats[mat].textures;
    if(plans[mesh].m && refs?.some(i=>first.textures[i].paint && first.textures[i].decl.filter!=='nearest'))
      table[mesh].uvSpan??=surfaceSpan(plans[mesh].m);
  }
  if(first.textures.length)meta.textures=first.textures.map(t=>{
    const {id,name,width,height}=t;
    const {filter,space,address}=t.decl;
    const kind=t.paint?'paint':t.file?'image':'external';
    const row={id,name,kind,width,height,filter,space,address};
    if(t.moments&&filter==='mipmap')row.moments=true;
    if(t.paint&&!t.paint.dynamicPaint)row.constant=true;
    return row;
  });
  if(pack.rigs.length){
    meta.rigs=pack.rigs;
    meta.skinFloats=pack.floats;
    images['world.skin']=new Uint8Array(Uint32Array.from(pack.words).buffer);
  }
  if (wgsl.labels.length) meta.labels = wgsl.labels;
  if (wgsl.patches.length) meta.patches = wgsl.patches;
  if (prog.reflection) meta.reflection = true;
  if (prog.shafts) meta.shafts = true;
  if (prog.rt.dof) meta.dof = true;
  const neutral=opt&&meta.output!=='direct'&&!prog.rt.dynamicBalance&&
      d3.files[prog.core.file].text===coreSource&&d3.files[prog.rt.file].text===runtimeSource&&
      !prog.states.some(s=>s.rt&&s.name==='frame'&&s.mod!==prog.rt);
  if(neutral&&options.gradeFacts!==false)meta.neutralBalance=true;
  if (prog.rain) meta.rain = true;
  // Sky and non-writing particle draws cannot alter view distance or
  // cast shadows. Leave actual depth testing, MSAA, bloom and grading on.
  // Static output transforms consume no scene geometry. A host may
  // still enable temporal controls, so keep its full control interface.
  const outputOnly=meta.cinema&&!meta.cloud&&!meta.materials.length&&
    Object.keys(meta.cinema).length>0&&Object.keys(meta.cinema).every(k=>['curve','gamut','headroom'].includes(k));
  if(opt&&emptyDepth&&!meta.batches.length&&(!meta.cinema||outputOnly)&&!meta.shafts&&!meta.rain&&!meta.reflection&&
      !meta.dof&&!meta.layout.fog_regions&&!meta.materials.some(m=>m.reflect||m.medium))meta.emptyDepth=true;
  // A view-stable projection and fixed coverage make full-resolution
  // bilateral reconstruction reusable. Treat this as a cost hint only.
  // The runtime still invalidates on every change to resolved depth/AO.
  if(opt&&options.cacheVisibility===true&&meta.compute&&meta.batches.length&&
     !meta.cinema&&!meta.shafts&&!meta.reflection&&!meta.rigs&&!meta.patches&&
     !meta.layout.fog_regions&&!meta.dof&&!meta.rain&&!meta.emptyDepth&&
     meta.motion.fixedCasters&&!meta.motion.clock&&!meta.motion.slots.length&&
     !first.batches.some(b=>b.dynamic)&&!meta.materials.some(m=>m.reflect||m.medium||m.blend)){
    const literal=e=>['int','float','bool'].includes(e.k)||
      (e.k==='un'&&literal(e.a))||
      (e.k==='call'&&['ctor','conv'].includes(e.call?.k)&&e.args.every(literal));
    const cameras=prog.handlers.filter(h=>h.on==='view').flatMap(h=>h.fn.body.body)
      .filter(s=>s.k==='scene'&&s.name==='camera');
    if(cameras.length===1&&cameras[0].fields.every(f=>literal(f.value))){
      meta.cacheVisibility=true;
      // The cached AO is already at pixel resolution. Without any camera
      // immersion there is no remaining consumer for the depth sample.
      // On Metal, specializing out immersion can change rounding by one
      // display code when a non-neutral balance follows the bloom mix.
      if(neutral&&!prog.rt.mayImmerse&&options.depthDemand!==false)meta.dryGrade=true;
    }
  }
  if (portable) for (const site of meta.sites) site.path = basename(site.path);
  // Indices are local to a mesh. The union of the scene may have many
  // more than 65536 vertices and still fit. Queue writes need 4-byte alignment.
  const short = index.every(a => a.every(i => i <= 65535));
  meta.indexFormat = short ? 'uint16' : 'uint32';
  const indices = short ? cat(Uint16Array,index,ni+(ni&1)) : cat(Uint32Array,index,ni);
  const vertices = cat(Float32Array, verts, nv * 8);
  // Group equal-significance bytes, then difference adjacent values before
  // gzip. No quantization. Only the portable target needs a wire layout.
  if (portable && vertices.length + indices.length >= 65536) meta.deltaPlanes = true;
  function wire(bytes,stride) {
    if (!meta.deltaPlanes) return bytes;
    const out = new Uint8Array(bytes.length);
    let k = 0;
    for (let i=0;i<stride;i++) {
      let prev = 0;
      for (let j=i;j<bytes.length;j+=stride) {
        out[k++] = bytes[j] - prev;
        prev = bytes[j];
      }
    }
    return out;
  }
  const enc = new TextEncoder();
  const masks=[wgsl.maskMotion??null];
  const fontReports=[];
  const font=prog.vectorFont??selector?.parentFont;
  if(font)fontReports.push({entry:0,inherited:!prog.vectorFont,...vectorCoverage(prog,font)});
  if(prog.universe?.scenes){
    const mergeDiagnostics=collectSceneDiagnostics(diags);
    const children=visitScenes(prog,diags,readFile,(path,readFile,key,fontEntry)=>{
      // Keep the transport and link information. Discard each child's IR,
      // mesh bake scratch and diagnostic context before compiling the next.
      const child=compileEntry(path,{...options,readFile},key,pack.notices,assets);
      const {meta,wasm,proof,prog:entry,inversePrograms}=child;
      for(const row of child.report.vectorFonts??[])fontReports.push({...row,entry:fontEntry});
      mergeDiagnostics(child.diags);
      masks.push(child.maskPlans?.[0]??null);
      return {meta,wasm,proof,sceneRanges:child.sceneRanges,prog:{program:entry.program},inversePrograms,verifyMs:child.ms.verify,
        obligations:proof&&child.obligations.map(({id,lib,status})=>({id,lib,status}))};
    });
    meta.scenes=linkScenes(prog,meta,children,images,diags);
    meta.universe={...meta.universe};
    delete meta.universe.scenes;
    if(proof)proof=sceneProof(proof,ms,meta.scenes.rows,children);
  }
  const notices=sceneNotices(pack.notices,assetNotices,terms,parentNotices);
  // An HTML transport has one readable copy in the enclosing page.
  if (!portable) images['world.notices']=enc.encode(notices);
  if (meta.batches.length && meta.output!=='direct') images['world.dfg']=dfg();
  const packedParents=cat(Uint32Array,parents,nv);
  // Do not strip source information used by the compiler's own diagnostics or proof.
  const packedMeta = enc.encode(JSON.stringify(release ? releaseMetadata(meta) : meta));
  const shader = enc.encode(release ? releaseShader(wgsl.code) : wgsl.code);
  const indexMath=opt&&options.indexMath!==false?planIndexMath(ir,verify,{
    lattice:options.indexLattice!==false,packets:options.indexPackets!==false
  }):undefined;
  if(indexMath){
    ir.memBytes=indexMath.memBytes;
    if(proof)proof.indexPartitions=indexMath.report.reduce((sum,x)=>sum+x.groups.reduce((n,g)=>n+g.arguments,0),0);
  }
  function moduleWith(v,i,p,mask,assets=images,localPlans,customRanges) {
    return encode(ir,{memBytes:ir.memBytes,data,indexMath,names:!release,localPlans,customRanges,custom:{
      ...(mask?{'world.cold':mask}:{}),
      ...assets,'world.meta':packedMeta, 'world.wgsl':shader,
      'world.parents':wire(p,4), 'world.vertices':wire(v,32), 'world.indices':wire(i,short?2:4),
      ...(baked.light ? {'world.light':baked.light.pixels} : {}),
      ...(meta.transport ? {'world.transfer':wire(baked.light.transfer,4)} : {})
    }});
  }
  const sceneRanges=(meta.scenes&&portable||selector!==undefined&&meta.textures)?new Map():undefined;
  const wasm=moduleWith(vertices,indices,packedParents,undefined,images,runtimeLocals,sceneRanges);
  // Only the browser target separates detail. The stand-alone module
  // remains a complete reproducible reference for byte-for-byte tests.
  // Preserve the self-contained Wasm ABI. In HTML, large immutable maps
  // can decompress independently while the smaller core starts the GPU.
  const separate=portable && first.textures.some(t=>t.file && t.width*t.height>=16384);
  const streaming = meta.deltaPlanes || separate ? () => {
    const assets=separate?{...images}:images,rasters=[];
    if(separate)for(const t of first.textures)if(t.file){
      const key='world.image'+t.id;
      rasters.push([t.id,assets[key]]);
      delete assets[key];
    }
    const core=()=>({wasm:separate?moduleWith(vertices,indices,packedParents,null,assets):wasm,parts:[],rasters});
    if(!meta.deltaPlanes)return core();
    const v=vertices.slice(), p=packedParents.slice(), i=indices.slice();
    const mask=new Uint8Array(nv);
    const parts=detailPages(meta,v,i,p,mask,wire);
    if(!parts.length)return core();
    // Compact retained rows before differencing: holes destroy locality.
    let n=0;
    for(let k=0;k<nv;k++)if(!mask[k]) {
      v.copyWithin(n*32,k*32,k*32+32);
      p.copyWithin(n*4,k*4,k*4+4);
      n++;
    }
    return {wasm:moduleWith(v.subarray(0,n*32),i,p.subarray(0,n*4),mask,assets),parts,rasters};
  } : null;
  lap('encode', t); ms.total = +(performance.now() - T0).toFixed(1);
  const user = ir.sites.map((s, i) => ({ ...s, id: i + 1, status: ir.status.get(i + 1), lib: d3.files[s.sp[0]].path.includes('lib/') }));
  const inversePrograms=wgsl.inverseTables?.filter(t=>t.live).map(t=>t.source);
  const maskPlans=linkMaskPlans(wasm,meta,masks);
  return { wasm, ...(maskPlans?{maskPlans}:{}), streaming, ...(sceneRanges?{sceneRanges}:{}), notices, release, meta, ir, proof, prog, inversePrograms, parts:baked.parts ?? [], wgsl: wgsl.code, diags, bakeLog: baked.log ?? [], obligations: user, ms,
    report: { ...(meta.scenes?{scenes:meta.sceneCarry?{...meta.scenes,carry:meta.sceneCarry.fields}:meta.scenes}:{}),...(prog.presentation?{presentation:{chapters:prog.presentation.chapters.map(c=>c.id),controls:prog.presentation.controls,objects:prog.presentation.objects}}:{}),source: diags.files.filter(f => !/(^|\/)lib\//.test(f.path)).map(f => f.path), ms, wasmBytes: wasm.length, codeBytes: codeSize(wasm), ir: ir.stats, sites: Object.fromEntries(['retained', 'proved', 'eliminated', 'unreachable'].map(k => [k, user.filter(o => o.status === k).length])), meshes: first.meshCount, vertices: nv, trianglesLod0: table.reduce((s, r) => s + r.lods[0][1] / 3, 0), lodTriangles: Array.from({ length: LODS }, (_, k) => table.reduce((s, r) => s + (r.lods[k]?.[1] ?? 0) / 3, 0)), staticInstances: sourceInstances, regionalInstances: order.length, bvhNodes: nodes.length, memoryBytes: ir.memBytes,
      ...(fontReports.length?{vectorFonts:fontReports}:{}),
      ...(framePlan?.length?{frameMath:framePlan}:{}),
      ...(options.cacheVisibility?{visibilityCache:{enabled:!!meta.cacheVisibility,
        bytesPerPixel:meta.cacheVisibility?4:0,gradeDepthEliminated:!!meta.dryGrade}}:{}),
      ...(indexMath?{indexMath:indexMath.report}:{}),
      ...(bakeLocals.length||runtimeLocals.length?{wasmLocals:{bake:bakeLocals,runtime:runtimeLocals}}:{}),
      ...(opt&&wgsl.rayUnlit?{rayUnlit:true}:{}),
      ...(wgsl.jobs?.some(j=>j.records)?{sharedRecords:wgsl.jobs.filter(j=>j.records).map(
        ({name,records,groups})=>({name,records,groups}))}:{}),
      ...(prog.imprints?{imprints:prog.imprints.map(({slots,...item})=>({...item,slots:Object.values(slots)}))}:{}),
      ...(prog.layoutFits?{layoutFits:prog.layoutFits.map(({ratio})=>({ratio,objective:'maximize uniform scale',
        inside:'presentation body',exclude:['intro','content','callout zones'],whenEmpty:'zero rectangle'}))}:{}),
      ...(prog.dataOnly?{dataOnly:true}:{}),
      ...(capacity?{dynamicCapacity:capacity}:{}),
      ...(ir.relations?{relationCache:ir.relations}:{}),
      ...(ir.solutions?{solutionCache:ir.solutions}:{}),
      ...(prog.networks?.length?{networks:prog.networks}:{}),
      ...(prog.domains?.length?{domains:prog.domains}:{}),
      ...(prog.viewBindings?.length?{viewBindings:prog.viewBindings.map(u=>({
        name:u.mod.name+'.'+u.name,slot:u.slot,type:u.ty.name,
        ...(u.binding.params.length?{interpolation:u.binding.params[0].name}:{}),
        after:[...u.binding.reads.keys()].map(v=>v.mod.name+'.'+v.name)
      }))}:{}),
      ...(prog.staticLists?{staticLists:prog.staticLists.map(({sp,...range})=>({...range,at:diags.pos(sp)}))}:{}),
      ...(prog.opticalModels?.length?{opticalModels:prog.opticalModels}:{}),
      ...(prog.onChange?{onChange:prog.onChange}:{}),
      ...(prog.equations?{equations:prog.equations}:{}),
      ...(wgsl.rayPlan?{rayPlan:wgsl.rayPlan}:{}),
      ...(wgsl.output==='direct'?{direct:directReport(wgsl,ir.stream,compact,packed)}:{}),
      geometry: {
        clusters,
        backingBytes: vertices.byteLength+indices.byteLength+packedParents.byteLength,
        indexPages: table.reduce((n,m)=>n+(m.grids?0:m.lods.length),0),
        formulaLevels: table.reduce((n,m)=>n+(m.grids?.length??0),0)
      },
      lighting: {
        cells: meta.lightGrid?.reduce((n,k)=>n*k,1)??0,
        staticBytes: baked.light?.pixels.byteLength??0,
        transferBytes: baked.light?.transfer?.byteLength??0,
        reflectors: meta.transport?.disks.length??0
      }
    } };
}
function codeSize(b) { let p = 8; const u = () => { let r = 0, s = 0, x; do { x = b[p++]; r |= (x & 127) << s; s += 7; } while (x & 128); return r >>> 0; }; while (p < b.length) { const id = b[p++], n = u(); if (id === 10) return n; p += n; } return 0; }

function canPage(m){return !m.grids&&m.lods.length>1&&m.lods[0][1]>=768;}

// Keep coarse indices, their vertices and all of their morph targets in
// the base module. Each fine page is independently lossless and relocatable.
function detailPages(meta,vertices,indices,parents,mask,wire) {
  const Index=meta.indexFormat==='uint16'?Uint16Array:Uint32Array;
  const idx=new Index(indices.buffer), parent=new Uint32Array(parents.buffer);
  const keep=new Uint8Array(meta.vertices), parts=[];
  const optional=new Set(meta.rayResidency);
  for(const [id,m] of meta.meshes.entries()) {
    if(!canPage(m) || (m.ray&&!optional.has(id)))continue;
    const [start,n]=m.lods[0];
    for(const [a,len] of m.lods.slice(1))for(let j=a;j<a+len;j++){
      let v=m.base+idx[j];
      while(!keep[v]) {
        keep[v]=1;
        if(!parent[v])break;
        v=m.base+((parent[v]&0x7fffffff)>>>3);
      }
    }
    const ids=[];
    for(let j=start;j<start+n;j++){
      const v=m.base+idx[j];
      if(!keep[v]) {keep[v]=1; ids.push(v);}
    }
    ids.sort((a,b)=>a-b);
    const width=Index.BYTES_PER_ELEMENT, split=40*ids.length;
    const page=new Uint8Array(split+n*width);
    const words=new Uint32Array(page.buffer,0,ids.length*10);
    for(const [j,v] of ids.entries()){
      words[10*j]=v;
      words[10*j+1]=parent[v]; mask[v]=1;
      page.set(vertices.subarray(32*v,32*v+32),40*j+8);
    }
    page.set(wire(page.subarray(0,split),40));
    page.set(wire(indices.subarray(start*width,(start+n)*width),width),split);
    idx.fill(0,start,start+n);
    parts.push({id,split,page});
  }
  return parts;
}
