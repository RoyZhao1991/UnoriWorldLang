// One fragment ABI for ordinary and finite-choice planar reflections.
// A branch owns its entire expression tree, including normals and lighting.
// Hoisting shade() across the switch changes constant propagation on Metal.
export const footprint='let worldDx=dpdx(o.world); let worldDy=dpdy(o.world); let pixelSpan = max(length(worldDx), length(worldDy));';
export function surfaceCall(fn,textures,attr,bump,flat=false){
  const call=`${fn}(S_core_Fragment(o.world, o.local, normalize(o.normal), v, o.tint, o.uv, F[4].w, d, ${attr?'o.attr':'vec4f(0.0)'}, pixelSpan, worldDx, worldDy)${textures.map(n=>', tex_'+n).join('')}${flat?', o.wl_flat':''})`;
  return bump?`relief(o.world, ${call})`:call;
}
function body(m,call){
  return `
  ${footprint}
  let variance=normal_variance(o.normal);
  let eye = mirrored(F[4].xyz); let ray = eye - o.world;
  let d = length(ray); let v = ray / d;
  let s = ${call};
  ${m.mask?'if(s.opacity_<0.38){discard;}':''}
  return vec4f(${m.display?'s.albedo_':'shade(o, s, v, d, variance).rgb'}, saturate(s.opacity_));
}`;
}
const header=name=>`@fragment fn ${name}(o: VOut) -> @location(0) vec4f {`;
export const mirrorStage=(m,call)=>'\n'+header(m.entry.mf)+body(m,call);

// The web packager also accepts previously compiled WebAssembly. Accept a
// stage only if the same emitter can regenerate its complete declaration.
// Recover a symbol, never copy code out of the payload into a different stage.
function recognize(m,source,meta){
  const textures=(m.textures??[]).map(id=>meta.texturePages?meta.texturePages[m.page]?.indexOf(id):id);
  if(textures.some(n=>!Number.isInteger(n)||n<0))return;
  const fn=source?.match(/\blet s = (?:relief\(o.world, )?([a-zA-Z_]\w*)\(S_core_Fragment\(/)?.[1];
  if(!fn)return;
  const call=surfaceCall(fn,textures,source.includes('o.attr'),m.bump);
  const canonical=mirrorStage(m,call).trim();
  if(source===canonical||source===canonical.replace(/^[ \t]+/gm,'').replace(/\n{2,}/g,'\n'))return call;
}

// This is a packaging decision. The unmodified module and every standalone
// entry remain available for native drivers, custom hosts and the fallback.
export function mirrorPrograms(meta,code){
  if(!meta.reflection||meta.cinema||meta.scenes||meta.universe||meta.patches||
     meta.presentation||meta.cells||meta.output&&meta.output!=='scene'||
     !meta.batches?.length||meta.materials.length<16||typeof code!=='string'||
     code.includes('/*')||/\bwl_mirror_/.test(code)||meta.materials.some(m=>m.medium||m.surfaceOf!=null))return;
  const live=new Set(meta.batches.map(b=>b.mat)),families=new Map();
  const stages=new Map();
  for(const match of code.matchAll(/^@fragment fn (mf_\d+)\([^]*?^\}/gm)){
    if(stages.has(match[1]))return;
    stages.set(match[1],match[0]);
  }
  for(const [i,m] of meta.materials.entries()){
    if(!live.has(i)||!m.entry?.mv||!m.entry.mf||m.display||m.mask)continue;
    const call=recognize(m,stages.get(m.entry.mf),meta);
    if(!call)continue;
    const key=JSON.stringify([m.entry.mv,!!m.blend,!!m.twoSided]);
    if(!families.has(key))families.set(key,[]);
    families.get(key).push({i,call,m});
  }
  const groups=[];
  let saved=0,shader='\n@group(2) @binding(1) var<uniform> wl_mirror_choice:vec4u;\n';
  // Bound worst-case compiler inlining. Singletons retain the old layout.
  for(const rows of families.values())for(let j=0;j<rows.length-1;j+=8){
    const block=rows.slice(j,j+8);
    const ids=block.map(r=>r.i);
    groups.push(ids);
    saved+=ids.length-1;
    shader+=header('wl_mirror_'+ids[0])+'switch wl_mirror_choice.x {\n';
    for(const [k,{i,call,m}] of block.entries()){
      shader+=(k?'case '+i+'u':'default')+': {'+body(m,call)+'\n';
    }
    shader+='}\n}\n';
  }
  if(saved>=8)return {groups,shader};
}
