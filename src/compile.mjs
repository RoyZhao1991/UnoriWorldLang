import {bakeSamples} from './mesh-samples.mjs';
import {readRig} from './rig.mjs';
import { releaseMetadata, releaseShader } from './release.mjs';
import {dfg} from './dfg.mjs';
import {png,packPbr} from './image.mjs';
// Driver: check -> bake (compile-time Wasm run of mesh and world blocks) -> assets -> final module with embedded data.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { relative, basename } from 'node:path';
import { drainCommands } from '../runtime/vector.js';
export { drainCommands };
import { Diags, CompileError } from './diag.mjs';
import { check } from './check.mjs';
import { lower } from './lower.mjs';
import { optimize, classify, irSize } from './opt.mjs';
import { encode } from './wasm.mjs';
import {usesWorld} from './link.mjs';
import {staticFields} from './static-fields.mjs';
import {specializeDirect,emitDirect,directReport} from './direct.mjs';
import { emitWgsl } from './wgsl.mjs';
import { bakeLight } from './light.mjs';
import { planPatch } from './patch.mjs';
import { parseObj, finish, surfaceSpan, regions, buildLods, meshBounds, buildBvh, LODS } from './mesh.mjs';

const BAKE = { BAKE_V: 262144, BAKE_T: 1572864, BAKE_P: 65536, FIELD_BOXES: 1025 };
const terms=['NOTICE','LICENSE'].map(f=>readFileSync(new URL('../'+f,import.meta.url),'utf8')).join('\n');
export const defaultRead = p => readFileSync(p, 'utf8');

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

export function checkOnly(entry, { readFile = defaultRead,readImage=readFileSync } = {}) {
  const diags = new Diags(); try { const prog = check(entry, readFile, diags);loadImages(prog,diags,readImage); loadRigs(prog,readFile,diags,new Map()); emitWgsl(prog, diags); } catch (e) { if (!(e instanceof CompileError)) throw e; } return diags;
}
export function trapMessage(sites, id, fallback) { const s = sites[id - 1]; return s ? `${s.msg} at ${s.path}:${s.line}:${s.col}` : fallback; }
const siteInfo = (ir, diags) => ir.sites.map(s => ({ msg: s.msg, ...diags.pos(s.sp) }));

export function compile(entry, { readFile = defaultRead, readImage=readFileSync, opt = true, packStatic = true, varyingDirect = true, identityDirect = false, transientDepth = false, emptyDepth = true, passes, noLod = false, verify, portable = false, inspectParts = false, assetNotices = [], release = false } = {}) {
  const T0 = performance.now(), ms = {}, lap = (k, t) => { ms[k] = +(performance.now() - t).toFixed(1); };
  let t = performance.now(); const diags = new Diags(), first = check(entry, readFile, diags); if (diags.errors.length) throw new CompileError(diags); lap('check', t);

  const images=loadImages(first,diags,readImage);
  // ---- stage 1: run `mesh` and `world` blocks at compile time
  t = performance.now();
  const needBake = first.meshes.some(m => m.fn || m.patch) || first.world.length; let baked = { placed: [] }; const raw = new Map();
  const pack=loadRigs(first,readFile,diags,raw);
  for (const m of first.meshes) if (m.file && !raw.has(m.id)) { let txt; try { txt = readFile(m.file); } catch { diags.error('E0250', m.decl.psp, `cannot read mesh file \`${relative(process.cwd(), m.file)}\``, 'the path is relative to this source file'); throw new CompileError(diags); } try { raw.set(m.id, { ...parseObj(txt), crease: 0.6981317, seal: 0, pad: 0, loss: 0 }); } catch (e) { diags.error('E0251', m.decl.psp, `cannot import mesh: ${e.message}`); throw new CompileError(diags); } }
  if (needBake) {
    const d2 = new Diags(), p2 = check(entry, readFile, d2, { ...BAKE, TRACE_SIZE:inspectParts ? BAKE.BAKE_P : 1, N_MESH: Math.max(1, first.meshCount), N_BATCH: 1 }), ir = lower(p2, { bake: true, inspectParts }); optimize(ir);
    const { exports: X } = new WebAssembly.Instance(new WebAssembly.Module(encode(ir, { memBytes: ir.memBytes }))), L = ir.layout, sites = siteInfo(ir, d2);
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
    const n = i32[at('n_placed')], a = at('placed'); for (let k = 0; k < n; k++) baked.placed.push({ i: i32.slice(a + k * 16, a + k * 16 + 16), f: f32.slice(a + k * 16, a + k * 16 + 16) });
    if(first.rayGeometry)for(let k=0;k<n;k++){
      const offset=at('ray_colors')+4*k;
      baked.placed[k].ray=f32.slice(offset,offset+4);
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
  const wgsl = emitWgsl(first, diags, baked.light);
  if (diags.errors.length) throw new CompileError(diags);
  lap('bake', t);

  // ---- stage 2: LODs, bounds, spatial index
  t = performance.now();
  // Keep source batch indices stable for runtime draw instructions. Extra
  // regions are static instances in the existing BVH and all view passes.
  const batchMesh=[], fixed=new Set(), plans=new Array(first.meshCount);
  const sourceInstances=baked.placed.length, clusters=[];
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
  for (let j=0;j<sourceInstances;j++) {
    const {i,f}=baked.placed[j];
    for(const batch of siblings.get(i[3])??[]) {
      const copy=i.slice(); copy[3]=batch;
      baked.placed.push({i:copy,f,ray:baked.placed[j].ray});
    }
  }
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
  if (!baked.placed.some(({i})=>{
    const m=wgsl.mats[batchMesh[i[3]].mat];
    return !m.medium && !m.blend && m.displace;
  })) wgsl.motion.fixedCasters = true;
  const rotate = (q, v) => { const c = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], t = c(q, v).map(x => 2 * x), u = c(q, t); return v.map((x, i) => x + q[3] * t[i] + u[i]); };
  // Transform the centre and the three support vectors once at bake time.
  // A world axis extent is the sum of their absolute projections, bounded
  // above by the original sphere. Keep that sphere for error units.
  const extents=[];
  // Non-casting displacements change view depth locally. A dynamic
  // transform has no compile-time envelope, so keep the full-frame path.
  const bounded=wgsl.motion.casters && !first.batches.some(b=>b.dynamic && b.mat.fns.displace);
  const lo=[Infinity,Infinity,Infinity], hi=lo.map(x=>-x);
  const spheres=baked.placed.map(({i,f})=>{
    const id=batchMesh[i[3]].mesh, c=info.sphere.subarray(4*id,4*id+4);
    const q=f.subarray(4,8),half=plans[id].half;
    const p=rotate(q,[c[0]*f[8],c[1]*f[9],c[2]*f[10]]);
    const radius=c[3]*Math.max(Math.abs(f[8]),Math.abs(f[9]),Math.abs(f[10]));
    const h=[0,0,0];
    for(let k=0;k<3;k++){
      const axis=[0,0,0];axis[k]=half[k]*f[8+k];
      const v=rotate(q,axis);
      for(let j=0;j<3;j++)h[j]+=Math.abs(v[j]);
    }
    extents.push(h.map(x=>Math.min(x,radius)+1e-5*(1+radius)));
    if (bounded && wgsl.mats[batchMesh[i[3]].mat].medium && wgsl.mats[batchMesh[i[3]].mat].displace) {
      const pad=plans[id].r.pad*Math.max(Math.abs(f[8]),Math.abs(f[9]),Math.abs(f[10]));
      for (let j=0;j<3;j++) {
        const mid=f[j]+p[j], reach=h[j]+pad+1e-5*(1+radius+Math.abs(mid));
        lo[j]=Math.min(lo[j],mid-reach); hi[j]=Math.max(hi[j],mid+reach);
      }
    }
    return [f[0]+p[0],f[1]+p[1],f[2]+p[2],radius];
  });
  if(lo.every(Number.isFinite) && hi.every(Number.isFinite))wgsl.motion.region=[...lo,...hi];
  const { order, nodes } = buildBvh(spheres,16,extents);
  lap('assets', t);

  // ---- stage 3: final module
  t = performance.now();
  const dynamic=first.batches.filter(b=>b.dynamic);
  const compact=opt && !first.rt.rawInstances && wgsl.output==='direct' && !order.length && dynamic.length===1 &&
    dynamic[0].mesh.count===1 && info.lods[dynamic[0].mesh.id]===1;
  const single=compact&&wgsl.mats[dynamic[0].mat.id];
  const columns=single.positionOnly&&!single.displace&&!single.varying?4:0;
  const over = { STREAM_COLUMNS:columns, N_CONES:first.rt.spots?32:0, N_FOG:first.localFog?first.program.draws:0, VIEWS: wgsl.output==='direct'?1:first.reflection ? 5 : 4, N_STATIC: order.length, N_NODES: Math.max(1, nodes.length), N_MESH: N, N_BATCH: Math.max(1, batchMesh.length), BUDGET_TRIS: first.program.triangles, LOD_PX: first.program.lod_px };
  const d3 = new Diags(), prog = check(entry, readFile, d3, over), fresh = () => lower(prog,{compact,columns,staticCount:order.length}); let ir = fresh(), proof;
  lap('lower', t); t = performance.now(); if (opt) optimize(ir, passes); else { ir.stats = { irAfter: irSize(ir) }; classify(ir); } lap('optimize', t); t = performance.now();
  if (opt && verify) { // `verify` is supplied by verify/index.mjs; a check it cannot justify is kept, and any other refusal ships the unoptimized code
    const keep = new Set(); for (;;) {
      proof = verify(fresh(), ir); if (proof.ok) break; const n = keep.size; proof.refusedSites.forEach(s => keep.add(s));
      ir = fresh(); if (keep.size === n) { ir.stats = { irAfter: irSize(ir) }; classify(ir); break; } optimize(ir, passes, keep);
    }
    proof.kept = [...keep]; lap('verify', t);
    // A refused optimizer can affect geometry, runtime layout and shader
    // specialization before IR verification. Rebuild the entire reference
    // target and keep the refusal and its witnesses available to callers.
    if(!proof.ok){
      const safe=compile(entry,{readFile,readImage,opt:false,noLod,portable,inspectParts,assetNotices,release});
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
    const inst = new Float32Array(order.length * 16), ii = new Int32Array(inst.buffer), bnd = new Float32Array(order.length * 4), nd = new Float32Array(nodes.length * 9), ndi = new Int32Array(nd.buffer);
    order.forEach((o, k) => { inst.set(baked.placed[o].f, k * 16); ii[k * 16 + 3] = baked.placed[o].i[3]; bnd.set(spheres[o], k * 4); });
    nodes.forEach((n, k) => { nd.set(n.lo, k * 9); ndi[k * 9 + 3] = n.skip; nd.set(n.hi, k * 9 + 4); ndi[k * 9 + 7] = n.first; ndi[k * 9 + 8] = n.count; });
    if(opt&&packStatic&&wgsl.output==='direct'&&!first.rt.rawInstances&&!dynamic.length&&
       batchMesh.length&&batchMesh.every(b=>wgsl.mats[b.mat].positionOnly)){
      packed=staticFields(ii,batchMesh.some(b=>wgsl.mats[b.mat].displace||wgsl.mats[b.mat].varying));
    }
    if(prog.rayGeometry){
      const rays=new Float32Array(order.length*4);
      order.forEach((o,k)=>rays.set(baked.placed[o].ray,4*k));
      put('ray_colors',rays);
    }
    put('insts', inst); put('bounds', bnd); put('half_box',Float32Array.from(order.flatMap(o=>extents[o]))); put('nodes', nd);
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
  const meta = { title: prog.program.title, aspect: prog.program.aspect, tick: ir.tickSeconds, budget: { frame_ms: prog.program.frame_ms, triangles: prog.program.triangles, draws: prog.program.draws }, lodPx: prog.program.lod_px, keys: Object.fromEntries(prog.keys), strings: prog.strings, materials: wgsl.mats, sky: wgsl.sky, skySlots: wgsl.skySlots, motion: wgsl.motion, clock: wgsl.clock,
    sourceInstances, clusters, nStatic: order.length, nodes: nodes.length, lodLevels: LODS, batches: batchMesh, meshes: table, vertices: nv, layout: pick, state: Object.fromEntries(Object.entries(L).filter(([k]) => k.startsWith('state:')).map(([k, v]) => [k.slice(6), v])), stateRange: ir.stateRange, sites: siteInfo(ir, d3) };
  if(prog.rayGeometry){
    pick.ray_colors=L.ray_colors;
    for(const b of first.batches)if(b.ray){
      for(let i=0;i<b.mesh.count;i++){
        const id=b.mesh.id+i;
        for(const k of clusters.find(c=>c.mesh===id)?.regions??[id]){
          if(!table[k].lods[0][1]){
            diags.error('E0266',b.mesh.sp,'radiance needs at least one nondegenerate triangle');
            throw new CompileError(diags);
          }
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
    }
    if(prog.observe)meta.observe=prog.observe.addr;
    if(prog.checkpoint)meta.checkpoint={save:prog.checkpoint.save.addr,load:prog.checkpoint.load.addr};
    if(prog.cinema)meta.cinema=prog.cinema;
    if(wgsl.rayGradients)meta.rayGradients=true;
    if(wgsl.rayMedia)meta.rayMedia=true;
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
    if(prog.storage.some(b=>b.immutable)){
      const hash=createHash('sha256');
      for(const f of d3.files)hash.update(f.text).update('\0');
      for(const seg of data)hash.update(seg.bytes);
      meta.compute.constants=hash.digest('hex');
    }
    if(prog.readbacks.length)meta.compute.readbacks=prog.readbacks.map(({dst,index,flag,...r})=>
      ({...r,addr:dst.addr,index:index?.addr,flag:flag?.addr}));
    if(wgsl.cells)meta.cells=wgsl.cells;
  }
  if(wgsl.fields){
    meta.fields=wgsl.fields.map(({name,base})=>({base,...L['state:'+name]}));
    meta.fieldBinding=wgsl.fieldBinding;
    if(wgsl.fieldSky)meta.fieldSky=true;
  }
  if (baked.light) meta.lightGrid = baked.light.size;
  if (baked.light?.transport) meta.transport = baked.light.transport;
  if(wgsl.samplers.length)meta.samplers=wgsl.samplers;
  if(wgsl.texturePages)meta.texturePages=wgsl.texturePages;
  if(wgsl.requiredLimits)meta.requiredLimits=wgsl.requiredLimits;
  if(wgsl.output!=='scene')meta.output=wgsl.output;
  if(transientDepth && meta.output==='direct')meta.transientDepth=true;
  if(prog.program.transparent)meta.transparent=true;
  if(prog.presentation){meta.presentation=prog.presentation;meta.rewind=ir.stateRange;}
  const ports=prog.states.filter(s=>s.decl.port);
  if(ports.length)meta.ports=ports.map(s=>({name:s.name,key:s.mod.name+'.'+s.name,mode:s.decl.port}));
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
  if (prog.rain) meta.rain = true;
  // Sky and non-writing particle draws cannot alter view distance or
  // cast shadows. Leave actual depth testing, MSAA, bloom and grading on.
  if(opt&&emptyDepth&&!meta.batches.length&&!meta.cinema&&!meta.shafts&&!meta.rain&&!meta.reflection&&
      !meta.dof&&!meta.layout.fog_regions&&!meta.materials.some(m=>m.reflect||m.medium))meta.emptyDepth=true;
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
  const notices=[...new Set([...pack.notices,...assetNotices,terms])].join('\n\n');
  // An HTML transport has one readable copy in the enclosing page.
  if (!portable) images['world.notices']=enc.encode(notices);
  if (meta.batches.length && meta.output!=='direct') images['world.dfg']=dfg();
  const packedParents=cat(Uint32Array,parents,nv);
  // Do not strip source information used by the compiler's own diagnostics or proof.
  const packedMeta = enc.encode(JSON.stringify(release ? releaseMetadata(meta) : meta));
  const shader = enc.encode(release ? releaseShader(wgsl.code) : wgsl.code);
  function moduleWith(v,i,p,mask,assets=images) {
    return encode(ir,{memBytes:ir.memBytes,data,names:!release,custom:{
      ...(mask?{'world.cold':mask}:{}),
      ...assets,'world.meta':packedMeta, 'world.wgsl':shader,
      'world.parents':wire(p,4), 'world.vertices':wire(v,32), 'world.indices':wire(i,short?2:4),
      ...(baked.light ? {'world.light':baked.light.pixels} : {}),
      ...(meta.transport ? {'world.transfer':wire(baked.light.transfer,4)} : {})
    }});
  }
  const wasm=moduleWith(vertices,indices,packedParents);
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
  return { wasm, streaming, notices, release, meta, ir, proof, prog, parts:baked.parts ?? [], wgsl: wgsl.code, diags, bakeLog: baked.log ?? [], obligations: user, ms,
    report: { ...(prog.presentation?{presentation:{chapters:prog.presentation.chapters.map(c=>c.id),controls:prog.presentation.controls,objects:prog.presentation.objects}}:{}),source: diags.files.filter(f => !/(^|\/)lib\//.test(f.path)).map(f => f.path), ms, wasmBytes: wasm.length, codeBytes: codeSize(wasm), ir: ir.stats, sites: Object.fromEntries(['retained', 'proved', 'eliminated', 'unreachable'].map(k => [k, user.filter(o => o.status === k).length])), meshes: first.meshCount, vertices: nv, trianglesLod0: table.reduce((s, r) => s + r.lods[0][1] / 3, 0), lodTriangles: Array.from({ length: LODS }, (_, k) => table.reduce((s, r) => s + (r.lods[k]?.[1] ?? 0) / 3, 0)), staticInstances: sourceInstances, regionalInstances: order.length, bvhNodes: nodes.length, memoryBytes: ir.memBytes,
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

// Keep coarse indices, their vertices and all of their morph targets in
// the base module. Each fine page is independently lossless and relocatable.
function detailPages(meta,vertices,indices,parents,mask,wire) {
  const Index=meta.indexFormat==='uint16'?Uint16Array:Uint32Array;
  const idx=new Index(indices.buffer), parent=new Uint32Array(parents.buffer);
  const keep=new Uint8Array(meta.vertices), parts=[];
  for(const [id,m] of meta.meshes.entries()) {
    const [start,n]=m.lods[0];
    if(m.grids || m.ray || m.lods.length<2 || n<768)continue;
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
