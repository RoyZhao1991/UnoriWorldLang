// Link the exact shader sent to the driver at build time. Names are local
// to the compilation, never derived from untrusted file names.
import { readFileSync } from 'node:fs';
import {lightShader} from './light.mjs';
const skinShader=readFileSync(new URL('../runtime/rig.wgsl',import.meta.url),'utf8');
const renderer = readFileSync(new URL('../runtime/render.wgsl',import.meta.url),'utf8');

// Patch functions are ordinary checked WL functions, lowered to WGSL. A grid
// cache entry belongs to one device, surface, variant and resolution.
function patchKernel(patches) {
  if (!patches.length) return '';
  return `
struct PatchGrid { resolution: vec2u, kind: u32, variant: u32, spans: vec2u, coarse: vec2u, level:u32 }
@group(0) @binding(9) var<uniform> grid: PatchGrid;
@group(0) @binding(8) var<storage, read_write> vertices: array<vec4u>;
fn sample_patch(uv: vec2f) -> vec3f {
  switch grid.kind {
    ${patches.map(p=>`case ${p.id}u: { return ${p.fn}(${p.indexed?'i32(grid.variant), ':''}uv.x, uv.y); }`).join('\n')}
    default: {return vec3f(0.0);}
  }
}
fn gridNormal(uv:vec2f,lo:vec2f,hi:vec2f) -> u32 {
  let h = vec2f(0.0005,0.0);
  let du = sample_patch(min(uv+h.xy,hi)) - sample_patch(max(uv-h.xy,lo));
  let dv = sample_patch(min(uv+h.yx,hi)) - sample_patch(max(uv-h.yx,lo));
  let n = safe_normalize3(cross(du,dv));
  let a = n.xy/max(dot(abs(n),vec3f(1.0)),1e-10);
  let folded = (1.0-abs(a.yx))*select(vec2f(-1.0),vec2f(1.0),a>=vec2f(0.0));
  return pack2x16snorm(select(folded,a,n.z>=0.0));
}
@compute @workgroup_size(64) fn grid_vertices(@builtin(global_invocation_id) id: vec3u) {
  // Adjacent spans share exact positions but have separate edge normals.
  let dims = grid.resolution + grid.spans;
  if (id.x >= dims.x*dims.y) {return;}
  let xy = vec2u(id.x%dims.x, id.x/dims.x);
  let span = xy / (grid.resolution/grid.spans + vec2u(1));
  let uv = vec2f(xy-span) / vec2f(grid.resolution);
  let lo = vec2f(span)/vec2f(grid.spans);
  let hi = vec2f(span+vec2u(1))/vec2f(grid.spans);
  let pos = sample_patch(uv);
  let code=gridNormal(uv,lo,hi);
  var targetPos=pos;
  var parentUV=uv;
  var parentNormal=code;
  if(grid.level!=0u){
    // Monotone, onto maps of the two axes collapse entire rows and
    // columns. Every surviving cell keeps the parent's exact diagonal.
    let xy2=((xy-span)*grid.coarse+grid.resolution/2u)/grid.resolution;
    parentUV=vec2f(xy2)/vec2f(grid.coarse);
    if(any(parentUV!=uv)){
      targetPos=sample_patch(parentUV);
      parentNormal=gridNormal(parentUV,lo,hi);
    }
  }
  vertices[3u*id.x]=vec4u(bitcast<vec3u>(pos),code);
  vertices[3u*id.x+1u]=bitcast<vec4u>(vec4f(uv,targetPos.xy));
  vertices[3u*id.x+2u]=vec4u(bitcast<u32>(targetPos.z),(parentNormal&0xfffffff8u)|grid.level,bitcast<vec2u>(parentUV));
}`;
}


export function checkSymbols(code, entries) {
  const symbols = new Set();
  for (const [,name] of code.replace(/\/\/[^\n]*/g,'').matchAll(/\b(?:fn|struct)\s+([a-zA-Z_][a-zA-Z_0-9]*)/g)) {
    if (symbols.has(name)) return 'duplicate shader symbol '+name;
    symbols.add(name);
  }
  for (const e of entries) if (!symbols.has(e)) return 'missing shader entry '+e;
}

export function link(prog,meta,diags,light) {
  if (!meta.mats.length && !meta.sky && !meta.patches.length) return meta.code;
  const stages=prog.reflection ? ['vs','sh','fs','mv','mf'] : ['vs','sh','fs'];
  // Displacement and user varyings select the vertex program. Share it across
  // different surface finishes, including the entire depth-only pipeline.
  const vertices = new Map();
  for (const [i,m] of meta.mats.entries()) {
    const key=[m.displace,m.varying].join('/');
    if (!vertices.has(key)) vertices.set(key,m);
    const v = vertices.get(key).entry;
    m.entry = Object.fromEntries(stages.map(k=>[k,v && k!=='fs' && k!=='mf' ? v[k] : k+'_'+i]));
  }
  const frag = 'S_core_Fragment', vtx = 'S_core_Vertex';
  const vertex=`${vtx}(o.world, o.local, o.normal, o.tint, F[4].w, o.uv)`;
  const moved = m => m.displace ? `o.world += ${m.displace}(${vertex});` : '';
  const attrs=meta.mats.some(m=>m.varying);
  // Derivatives need uniform control flow, including before the mirror clip.
  // No new varying or per-frame uniform. Unused fields can be eliminated.
  const footprint = 'let pixelSpan = max(length(dpdx(o.world)), length(dpdy(o.world)));';
  const surface = m => `${m.surface}(${frag}(o.world, o.local, normalize(o.normal), v, o.tint, o.uv, F[4].w, d, ${attrs?`o.attr`:`vec4f(0.0)`}, pixelSpan))`;
  const vertexCode = [...vertices.values()].map(m => {
    const emit = (k,expr) => `@vertex fn ${m.entry[k]}(v: VIn) -> VOut {
  var o = vertex_base(v); ${moved(m)} ${m.varying?`o.attr=${m.varying}(${vertex});`:''} o.pos = project(${expr}); return o;
}`;
    return `${emit('vs','o.world')}
@vertex fn ${m.entry.sh}(v: VIn) -> @builtin(position) vec4f {
  var o = vertex_base(v); ${moved(m)} return project_shadow(o.world);
}
${prog.reflection ? emit('mv','mirrored(o.world)') : ''}`;
  }).join('\n');
  const mirrorStages = m => prog.reflection ? `
@fragment fn ${m.entry.mf}(o: VOut) -> @location(0) vec4f {
  ${footprint}
  if (o.world.y <= F[24].x + 0.0001) { discard; }
  let eye = mirrored(F[4].xyz); let ray = eye - o.world;
  let d = length(ray); let v = ray / d;
  let s = ${surface(m)};
  return vec4f(${m.display?'s.albedo_':'shade(o, s, v, d).rgb'}, saturate(s.opacity_));
}` : '';
  const labels = meta.labels.length ? `
@group(0) @binding(6) var labels: texture_2d_array<f32>;
@group(0) @binding(7) var labelSampler: sampler;
fn label_mask(p:vec2f, i:i32, lod:f32) -> f32 {
  return textureSampleLevel(labels, labelSampler, p, i, lod).r;
}
` : '';
  const mixed=meta.output==='mixed';
  const images=prog.textures.map(({id})=>{
    const slot=(labels?8:6)+2*id;
    return `@group(0) @binding(${slot}) var image_${id}: texture_2d<f32>;
@group(0) @binding(${slot+1}) var smp_${id}: sampler;`;
  }).join('\n');
  const pair=mixed?'struct Layers { @location(0) scene:vec4f, @location(1) display:vec4f }':'';
  function finish(m){
    const opacity=m.blend?'saturate(s.opacity_)':'1.0';
    if(m.display) {
      if(!mixed)return `let c=saturate(s.albedo_);
  let rgb=select(1.055*pow(c,vec3f(1.0/2.4))-0.055,c*12.92,c<vec3f(0.0031308));
  return vec4f(rgb,${opacity});`;
      return `return Layers(vec4f(vec3f(0.0),${opacity}),vec4f(saturate(s.albedo_),${opacity}));`;
    }
    const body=`let base = shade(o, s, v, d);
  let result = ${prog.reflection ? 'coat(o, s, v, base)' : 'base'};`;
    return body+(mixed?`return Layers(vec4f(result.rgb,${opacity}), vec4f(vec3f(0.0),${m.blend?opacity:'0.0'}));`:'return vec4f(result.rgb, saturate(s.opacity_));');
  }
  const rigs=prog.meshes.some(m=>m.decl.pose);
  const sb=(meta.labels.length?8:6)+2*prog.textures.length;
  const skin=rigs?skinShader.replace('SKIN_DATA',sb).replace('SKIN_POSE',sb+1):'';
  // Levels 1..4 are reserved for geometric transitions, 7 for rigged vertices.
  const applySkin=rigs?'if(level==7u){let pose=deform(v.collapse>>3u,v.pos,normal);point=pose[0];normal=pose[1];}':'';
  const code = skin + images + pair + labels + lightShader(light) + '\n' + renderer.replace('/*deform*/',applySkin).replace('/*attr*/',attrs?', @location(5) attr: vec4f':'').replace('U_COUNT', String(Math.max(1,prog.uniforms.length))) + '\n' + meta.code + patchKernel(meta.patches) + `\nfn user_sky(d: vec3f, lighting: bool) -> vec3f { return ${meta.sky ? meta.sky + (prog.sky.params.length === 2 ? '(d,lighting)' : '(d)') : 'mix(vec3f(0.02), vec3f(0.08, 0.1, 0.14), clamp(d.y * 0.5 + 0.5, 0.0, 1.0))'}; }\n` + vertexCode + meta.mats.map(m => `
@fragment fn ${m.entry.fs}(o: VOut) -> ${mixed?'Layers':'@location(0) vec4f'} { ${footprint} let ray = F[4].xyz - o.world; let d = length(ray); let v = ray / d; let s = ${surface(m)};
  ${finish(m)}
}${mirrorStages(m)}`).join('');

  const error = checkSymbols(code,meta.mats.flatMap(m=>Object.values(m.entry)));
  if (error) diags.error('E0242',prog.materials[0]?.sp ?? [prog.main.file,0,0],error);
  return code;
}
