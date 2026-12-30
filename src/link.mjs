// Link the exact shader sent to the driver at build time. Names are local
// to the compilation, never derived from untrusted file names.
import { readFileSync } from 'node:fs';
import {footprint,surfaceCall,mirrorStage} from './mirror-programs.mjs';
import {coverage} from './ray-mask.mjs';
import {renderTemplate} from './render-functions.mjs';
import {rasterSurface,surfaceModules} from './surface-optics.mjs';
import {rasterMedium} from './medium-optics.mjs';
import {secondaryDirect} from './ray-shading.mjs';
import {cinemaStages} from './cinema.mjs';
import {lightShader} from './light.mjs';
const skinShader=readFileSync(new URL('../runtime/rig.wgsl',import.meta.url),'utf8');
const spectra=readFileSync(new URL('../runtime/spectral.wgsl',import.meta.url),'utf8')+'\n';
// Choose the light layout and both camera libraries together. Link each
// variant once, outside the per-program path.
const renderers=[false,true].flatMap(resolvedSolar=>[false,true].map(spots=>({
  spots,resolvedSolar,lamps:surfaceModules('ray',{spots}).lamps,
  raster:spectra+rasterSurface(renderTemplate,{spots,resolvedSolar})
})));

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

// Only simultaneously sampled images consume slots. Keep one shared
// group for small worlds. Otherwise pack whole material working sets,
// reusing the same texture view even when it occurs on several pages.
function textureLayout(prog,meta,diags,light) {
  if(!prog.textures.length)return 0;
  const labels=+!!meta.labels.length,mirror=+!!prog.reflection,lit=meta.output!=='direct';
  const background=meta.mats.some(m=>m.entry.fs && m.medium==='layer')?(meta.output==='mixed'?3:2):0;
  const reserved=labels+background+(lit?3+mirror+(light?1:0)+(light?.transport?1:0):0);
  const portable=16-reserved;
  const largest=prog.textures.reduce((a,t)=>Math.max(a,t.width,t.height),0);
  if(largest>8192){
    meta.requiredLimits={maxTextureDimension2D:largest};
    diags.warn('W0306',prog.textures.find(t=>t.width===largest||t.height===largest).sp??prog.textures[0].sp,
      'static texture requires a '+largest+' pixel device dimension',
      'the player requests the larger adapter limit without resampling');
  }
  const widest=meta.mats.reduce((n,m)=>Math.max(n,m.textures?.length??0),0);
  if(widest>portable){
    const limits={maxSampledTexturesPerShaderStage:widest+reserved};
    const bindings=6+2*labels+widest+meta.samplers.length+(prog.meshes.some(m=>m.decl.pose)?2:0)+(meta.fields?1:0);
    if(bindings>1000)limits.maxBindingsPerBindGroup=bindings;
    meta.requiredLimits={...meta.requiredLimits,...limits};
    diags.warn('W0305',prog.materials[meta.mats.findIndex(m=>m.textures?.length===widest)].sp,
      'one material needs '+widest+' images plus '+reserved+' scene textures in a single draw',
      'the player requests higher adapter limits. To stay portable, pack channels or split this material');
  }
  const limit=Math.max(portable,widest);
  if(prog.textures.length<=limit)return prog.textures.length;
  const pages=[];
  const ordered=meta.mats.filter(m=>m.textures).sort((a,b)=>b.textures.length-a.textures.length);
  for(const m of ordered){
    let index=pages.findIndex(p=>p.length+m.textures.filter(t=>!p.includes(t)).length<=limit);
    if(index<0)index=pages.push([])-1;
    m.page=index;
    for(const id of m.textures)if(!pages[index].includes(id))pages[index].push(id);
  }
  if(!pages.length)pages.push([]);
  meta.texturePages=pages;
  return pages.reduce((n,p)=>Math.max(n,p.length),0);
}

export function usesWorld(prog){
  return !!(prog.universe||prog.residency?.length||prog.cinema||prog.cloud||prog.storage?.length||prog.observe||prog.checkpoint);
}

// The main view uses a single draw-invariant camera origin. The flat
// route forwards the same f32 bits, without any perspective interpolation.
// Mirror, shadow and motion stages keep their own camera definitions.
function eyeBinding(carry){
  const origin='F[4].xyz';
  return carry
    ? {field:', @location(8) @interpolate(flat) eye: vec3f',write:`o.eye=${origin}; `,read:'o.eye'}
    : {field:'',write:'',read:origin};
}

export function link(prog,meta,diags,light,carryEye=false,pruneOptics=false,vertexMath=null) {
  const eye=eyeBinding(carryEye&&meta.output!=='direct');
  // Slots 0..8 cover the raster payload, authored attribute, plane,
  // motion and optional eye. An integer flat varying preserves all bits.
  const flat=vertexMath?', @location(9) @interpolate(flat) wl_flat: u32':'';
  if (!usesWorld(prog) && !meta.mats.length && !meta.sky && !prog.localFog && !meta.patches.length) return meta.code;
  const stages=prog.reflection ? ['vs','sh','fs','mv','mf'] : ['vs','sh','fs'];
  // Displacement and user varyings select the vertex program. Share it across
  // different surface finishes, including the entire depth-only pipeline.
  const vertices = new Map(),lifted=new Map();
  const vertexKey=m=>[m.displace,m.varying].join('/');
  const interfaces=new Set(prog.batches.filter(b=>b.reachable && b.mat.decl.medium).map(b=>b.mat.id));
  for (const [i,m] of meta.mats.entries()) {
    if(m.surfaceOf!=null){
      m.entry={...meta.mats[m.surfaceOf].entry};
      continue;
    }
    const key=vertexKey(m);
    // An unused imported material can own this group's vertex entry.
    if(vertexMath?.has(m.surface))lifted.set(key,vertexMath.get(m.surface));
    if (!vertices.has(key)) vertices.set(key,m);
    const v = vertices.get(key).entry;
    m.entry = Object.fromEntries(stages.filter(k=>!m.medium || (k!=='mf' && (k!=='fs'||interfaces.has(i)))).map(k=>[k,v && k!=='fs' && k!=='mf' ? v[k] : k+'_'+i]));
  }
  const vtx = 'S_core_Vertex';
  const vertex=`${vtx}(o.world, o.local, o.normal, o.tint, F[4].w, o.uv)`;
  const moved = m => m.displace ? `o.world += ${m.displace}(${vertex});` : '';
  const attrs=meta.mats.some(m=>m.varying);
  // Compute the footprint in uniform control flow.
  // No new varying or per-frame uniform. Unused fields can be eliminated.
  const slots=textureLayout(prog,meta,diags,light);
  const surface=m=>surfaceCall(m.surface,(m.textures??[]).map(id=>
    meta.texturePages?meta.texturePages[m.page].indexOf(id):id),attrs,m.bump,vertexMath?.has(m.surface));
  // Measure the original plane, before vertex waves move the interface.
  // A parallel sheet at another height must not pick up the same capture.
  const plane=prog.reflection && interfaces.size;
  const vertexCode = [...vertices.values()].map(m => {
    const calc=vertexMath&&lifted.get(vertexKey(m));
    const lift=calc?'o.wl_flat=bitcast<u32>('+calc+'); ':'';
    const emit = (k,expr) => `@vertex fn ${m.entry[k]}(v: VIn) -> VOut {
  var o = vertex_base(v); ${k==='vs'?eye.write+lift:''}${plane?'o.plane=mirror_distance(o.world);':''} ${moved(m)} ${m.varying?`o.attr=${m.varying}(${vertex});`:''} o.pos = ${expr}; return o;
}`;
    return `${emit('vs','project(o.world)')}
@vertex fn ${m.entry.sh}(v: VIn) -> @builtin(position) vec4f {
  var o = vertex_base(v); ${moved(m)} return project_shadow(o.world);
}
${prog.reflection ? emit('mv','project_mirror(o.world)') : ''}`;
  }).join('\n');
  const mirrorStages=m=>prog.reflection&&!m.medium?mirrorStage(m,surface(m)):'';
  const labelShader=(group,slot)=>`
@group(${group}) @binding(${slot}) var labels: texture_2d_array<f32>;
@group(${group}) @binding(${slot+1}) var labelSampler: sampler;
fn label_mask(p:vec2f, i:i32, lod:f32) -> f32 {
  return textureSampleLevel(labels, labelSampler, p, i, lod).r;
}
`;
  const labels=meta.labels.length?labelShader(0,6):'';
  if(meta.rayImages?.labels){
    const {ids,filters}=meta.rayImages;
    meta.rayShader=labelShader(1,ids.length+filters.length)+meta.rayShader;
  }
  const mixed=meta.output==='mixed';
  const firstImage=labels?8:6;
  const images=[
    ...Array.from({length:slots},(_,i)=>`@group(0) @binding(${firstImage+i}) var tex_${i}: texture_2d<f32>;`),
    ...meta.samplers.map((_,i)=>`@group(0) @binding(${firstImage+slots+i}) var filter_${i}: sampler;`)
  ].join('\n');
  const screen=meta.output!=='direct' && meta.mats.some(m=>m.reflect);
  // A resolved colour attachment keeps the actual multisample depth in tile
  // memory. Only programs with polished surfaces export a ray and its weight.
  const outputs=`
  @location(0) scene:vec4f, @location(1) view:vec4f,
  ${screen?'@location(2) coupling:vec4f,':''}
  ${mixed?'@location('+(screen?3:2)+') display:vec4f,':''}`;
  // The same four MSAA samples gate colour, radiance, display and depth.
  // No coverage output on a continuous interface or ordinary solid.
  const pair=meta.output==='direct'?'':`struct Layers {${outputs}}`+
    (meta.mats.some(m=>m.mask)?`
struct Porous {${outputs} @builtin(sample_mask) mask:u32 }
fn coverage_mask(a:f32)->u32 {
  return ${coverage};
}`:'');
  function finish(m){
    const opacity=m.blend?'saturate(s.opacity_)':'1.0';
    if(meta.output==='direct')return `let c=saturate(s.albedo_);
  let rgb=select(1.055*pow(c,vec3f(1.0/2.4))-0.055,c*12.92,c<vec3f(0.0031308));
  return vec4f(rgb,${opacity});`;
    if(m.medium) return `let z=clamp(1.0/max(o.pos.w,0.000016),0.0,62000.0);
  let light=${m.medium==='deep'?'infinite_medium(o,s,v,d)':'transmit(o,s,v,d,z)'};
  return ${m.mask?'Porous':'Layers'}(vec4f(light,1.0),${screen?'vec4f(z,0.0,0.0,0.0),vec4f(0.0,0.0,0.0,1.0)':'vec4f(floor(z),fract(z),0.0,0.0)'}${mixed?(m.medium==='deep'?',vec4f(0.0)':',passedDisplay'):''}${m.mask?',coverage_mask(s.coverage_)':''});`;
    const body=m.display?'':`let base = shade(o, s, v, d, normal_variance(o.normal));
  let result = ${prog.reflection ? 'coat(o, s, v, base)' : 'base'};`;
    const plane=m.display?'vec3f(0.0)':'result.rgb';
    const ui=m.display?`vec4f(saturate(s.albedo_),${opacity})`:`vec4f(vec3f(0.0),${m.blend?opacity:'0.0'})`;
    const ray=m.reflect?'rayData':'vec3f(0.0)';
    // RGB is the ray response. A negative tag carries the distance to
    // a translucent reflector without touching opaque scene depth.
    const veil=m.reflect&&m.blend;
    const coupling=veil?`rayWeight*${opacity},-z`:`${m.reflect?'rayWeight':'vec3f(0.0)'},${opacity}`;
    return body+`
  let z=clamp(1.0/max(o.pos.w,0.000016),0.0,62000.0);
  ${veil?'if(s.opacity_<=0.0){discard;}':''}return ${m.mask?'Porous':'Layers'}(vec4f(${plane},${opacity}), ${screen?`vec4f(z,${ray}),vec4f(${coupling})`:'vec4f(floor(z),fract(z),0.0,0.0)'}${mixed?', '+ui:''}${m.mask?',coverage_mask(s.opacity_)':''});`;
  }
  const rigs=prog.meshes.some(m=>m.decl.pose);
  const sb=firstImage+slots+meta.samplers.length;
  const fieldBinding=Math.max(10,sb+(rigs?2:0));
  const grid=binding=>`
@group(0) @binding(${binding}) var<storage,read> sampled_cells:array<vec4f>;
fn grid_sample(start:u32,width:u32,height:u32,uv:vec2f)->vec4f {
  let extent=vec2u(width-1u,height-1u);
  let p=saturate(uv)*vec2f(extent);
  let a=min(vec2u(p),extent-1u);
  let t=p-vec2f(a);
  let i=start+a.y*width+a.x;
  return mix(mix(sampled_cells[i],sampled_cells[i+1u],t.x),
             mix(sampled_cells[i+width],sampled_cells[i+width+1u],t.x),t.y);
}
`;
  const field=meta.fields?grid(fieldBinding):'';
  if(meta.fields)meta.fieldBinding=fieldBinding;
  // Bind the original raster snapshot, including the same cell offsets.
  // Cinema reserves 18..22 for the optional environment and light grids.
  if(meta.rayFields)meta.rayShader=grid(23)+meta.rayShader;
  if(meta.rayDeform?.fields)meta.rayDeform.code=grid(7)+meta.rayDeform.code;
  const skin=rigs?skinShader.replace('SKIN_DATA',sb).replace('SKIN_POSE',sb+1):'';
  // Levels 1..4 are reserved for geometric transitions, 7 for rigged vertices.
  const applySkin=rigs?'if(level==7u){let pose=deform(v.collapse>>3u,v.pos,normal);point=pose[0];normal=pose[1];}':'';
  const rays='const SCREEN_RAYS='+screen+'; var<private> rayData:vec3f; var<private> rayWeight:vec3f;\n';
  // Both scene statements and explicit setters resolve to the same
  // function. Keep conditional and indirect calls, skip only runtime defaults.
  const usesSetter=name=>{
    const setter=prog.rt.syms.get(name);
    return prog.fns.some(f=>f.mod!==prog.rt && f.calls?.some(c=>c.fn===setter));
  };
  meta.volumes=screen && (usesSetter('reflection_box') || usesSetter('reflection_sphere'));
  const lighting=`const LIQUID=${meta.optical.has('film_weight')}; const COATED=${meta.optical.has('clearcoat')}; const BRUSHED=${meta.optical.has('anisotropy')}; const FIBRES=${meta.optical.has('sheen')}; const TRANSLUCENT=${meta.optical.has('scatter')}; const LOCAL_LIGHTS=${usesSetter('set_light')}; const HEIGHT_FOG=${usesSetter('set_fog')};\n`;
  const renderer=renderers[(prog.resolvedSolar?2:0)+Number(!!prog.rt.spots)];
  if(meta.rayShader)meta.rayShader+='\n'+secondaryDirect(lighting,renderer,prog.cinema.reflectionLayers,meta.rayMedia,prog.cinema.rayEnvironment?lightShader(light,'ray'):null,meta.rayPlan?.features.solarCaustics,prog.cinema.raySunPaths,meta.rayBrushed,meta.rayPlan?.features.solarDiskSamples,meta.rayPlan?.features.solarDiskTransition,meta.rayPlan?.features.solarSearch==='guided');
  const optics=interfaces.size?rasterMedium({
    interfaceWGSL:meta.interfaceWGSL,
    spots:renderer.spots,emitters:usesSetter('set_light'),planar:prog.reflection,
    background:meta.mats.some(m=>m.entry.fs && m.medium==='layer'),display:mixed
  }):'';
  const cinema=prog.cinema && meta.output!=='direct';
  const cells=(meta.cells??[]).map((b,i)=>{
    b.binding=fieldBinding+1+i;
    return '@group(0) @binding('+b.binding+') var<storage,read> '+b.id+':array<'+b.type+'>;\n';
  }).join('');
  const inputs=(slots,group)=>slots.map((index,binding)=>{
    const b=meta.cells[index];
    return '@group('+group+') @binding('+binding+') var<storage,read> '+b.id+':array<'+b.type+'>;\n';
  }).join('');
  if(meta.rayCells)meta.rayShader=inputs(meta.rayCells,meta.rayImages?2:1)+meta.rayShader;
  if(meta.rayDeform?.cells)meta.rayDeform.code=inputs(meta.rayDeform.cells,1)+meta.rayDeform.code;
  // The Surface default is zero. The typed emitter marks every nonzero
  // constructor, indirect expression or assignment, even in a helper.
  // No value inferred from the initial frame is safe for this decision.
  const omitSpectra=pruneOptics&&!meta.optical.has('spectrum')&&!usesWorld(prog)&&
    !interfaces.size&&!meta.rayShader&&meta.output==='scene';
  const raster=omitSpectra?(renderer.analytic??=rasterSurface(renderTemplate,{
    spots:renderer.spots,resolvedSolar:renderer.resolvedSolar,spectral:false
  })):renderer.raster;
  const code = cells + field + optics + lighting + rays + skin + images + pair + labels + lightShader(light) + '\n' + raster
    .replace(/\/\*particle\*\/([\s\S]*?)\/\*end-particle\*\//g,meta.optical.has('particle')?'$1':'')
    .replace(/\/\*penumbra\*\/([\s\S]*?)\/\*end-penumbra\*\//g,prog.penumbra?'$1':'').replace(/\/\*mapped\*\/([\s\S]*?)\/\*end-mapped\*\//,meta.mapped?'$1':'').replace('/*deform*/',applySkin).replace('/*attr*/',(attrs?', @location(5) attr: vec4f':'')+(plane?', @location(6) plane: f32':'')+(cinema?', @location(7) previous: vec4f':'')+eye.field+flat).replace('U_COUNT', String(Math.max(1,prog.uniforms.length))) + '\n' + meta.code + patchKernel(meta.patches) + `\nfn user_sky(d: vec3f, lighting: bool) -> vec3f { return ${meta.sky ? meta.sky + (prog.sky.params.length === 2 ? '(d,lighting)' : '(d)') : 'mix(vec3f(0.02), vec3f(0.08, 0.1, 0.14), clamp(d.y * 0.5 + 0.5, 0.0, 1.0))'}; }\n` + vertexCode + meta.mats.filter(m=>m.entry.fs&&m.surfaceOf==null).map(m => `
@fragment fn ${m.entry.fs}(o: VOut) -> ${meta.output==='direct'?'@location(0) vec4f':m.mask?'Porous':'Layers'} { ${footprint} let ray = ${eye.read} - o.world; let d = length(ray); let v = ray / d; let s = ${surface(m)};
  ${finish(m)}
}${mirrorStages(m)}`).join('')+(cinema?cinemaStages({mats:meta.mats,vertex,moved,footprint,surface,oit:prog.cinema.oit,mirrored:prog.reflection}):'');

  const error = checkSymbols(code,meta.mats.flatMap(m=>Object.values(m.entry)));
  if (error) diags.error('E0242',prog.materials[0]?.sp ?? [prog.main.file,0,0],error);
  return code;
}
