import {staticVertex} from './static-fields.mjs';
// Specialize display materials from the checked program, never from the
// author's names, object count or camera. Any ambiguity keeps the full path.
export function solidOutputs(prog,mats,uses,reach,emit){
  const candidates=new Map();
  const simple=e=>{
    if(!e)return false;
    if(['int','float','color','bool'].includes(e.k))return true;
    if(e.k==='name')return e.ref?.k==='uniform'||(e.ref?.k==='const'&&simple(e.ref.decl.e));
    if(e.k==='call')return ['ctor','conv'].includes(e.call?.k)&&e.args.every(simple);
    if(e.k==='member'&&e.swz)return simple(e.a);
    if(e.k==='un')return simple(e.a);
    return e.k==='bin'&&!e.opfn&&simple(e.a)&&simple(e.b);
  };
  for(const [id,m] of mats.entries()){
    // Keep the full interpolation layout for blended varyings. On
    // Metal removing unused interpolants shifted one alpha code at a seam.
    if(!m.display||m.textures||(m.varying&&m.blend))continue;
    const {surface,displace,varying}=prog.materials[id].fns;
    if(varying&&[...reach(varying)].some(f=>uses.get(f).vertexDetail))continue;
    if(displace&&[...reach(displace)].some(f=>uses.get(f).vertexDetail))continue;
    const body=surface.body.body;
    if(body.length!==1||body[0].k!=='return'||body[0].e?.k!=='struct')continue;
    const fields=body[0].e.fields;
    const get=name=>fields.find(f=>f.name===name)?.value;
    const rgb=get('albedo'),alpha=m.blend&&get('opacity');
    // Pass through only swizzles of the actual Fragment parameter.
    // The author varying still runs *after* the original displacement.
    const attr=e=>varying&&e?.k==='member'&&e.swz&&e.a.k==='member'&&
      e.a.name==='attr'&&e.a.a.k==='name'&&e.a.a.name===surface.params[0].name;
    if(!(simple(rgb)||attr(rgb))||(alpha&&!simple(alpha)))continue;
    if(varying&&!attr(rgb))continue;
    candidates.set(id,{rgb:varying?'attributeValue.'+rgb.name:emit(rgb),alpha:alpha?'saturate('+emit(alpha)+')':'1.0'});
  }
  return candidates;
}

// Share only bit-identical positions, keeping primitive order, winding,
// index count, full precision and the bounds used by the visibility pass.
function weld(mesh,lod){
  const bits=new Uint32Array(new Float32Array(mesh.pos).buffer);
  const seen=new Map(),remap=new Uint32Array(bits.length/3);
  for(let i=0;i<remap.length;i++){
    const k=i*3,xyz=bits[k]+','+bits[k+1]+','+bits[k+2];
    if(!seen.has(xyz))seen.set(xyz,i);
    remap[i]=seen.get(xyz);
  }
  if(seen.size===remap.length)return lod;
  return {...lod,idx:lod.idx.map(i=>remap[i])};
}

export function specializeDirect(wgsl,prog,plans,batches,varyingDirect){
  const eligible=wgsl.solid;
  if(!eligible?.size)return;
  if(!varyingDirect)for(const i of eligible.keys())if(wgsl.mats[i].varying)eligible.delete(i);
  const used=new Set(prog.batches.filter(b=>b.reachable).map(b=>b.mat.id));
  const fixed=p=>p.m!=null&&p.lods.length===1&&p.r.rig==null&&!p.r.grids;
  for(const {mesh,mat} of batches)if(!fixed(plans[mesh]))eligible.delete(mat);
  const safe=new Set(),blocked=new Set();
  for(const {mesh,mat} of batches)if(used.has(mat)){
    (eligible.has(mat)?safe:blocked).add(mesh);
  }
  for(const mesh of safe)if(!blocked.has(mesh)){
    const p=plans[mesh];
    p.lods=[weld(p.m,p.lods[0])];
  }
  for(const id of eligible.keys()){
    if(!used.has(id))continue;
    const m=wgsl.mats[id];
    m.positionOnly=true;
  }
}

// Inspection only. Field order is core.Transform after scalar lowering.
// A variable column is a candidate for upload. Only a dirty span is sent.
export function directReport(wgsl,stream,compact,packed){
  const names=['pos.x','pos.y','pos.z','rot.x','rot.y','rot.z','rot.w','scale.x','scale.y','scale.z','tint.x','tint.y','tint.z','tint.w'];
  return {
    ...(packed?{staticFields:packed.lanes,gpuBytesPerStatic:4*packed.lanes.length}:{}),
    ...(packed&&wgsl.mats.some(m=>m.entry.identity)?{identityDirect:true}:{}),
    visibility:compact?'single-batch':'general',
    positionOnly:wgsl.mats.filter(m=>m.positionOnly).map(m=>m.name),
    ...(stream?{transformColumns:stream.lanes.map(i=>names[i]),
      gpuBytesPerTransform:4*stream.lanes.length}:{}),
  };
}

export function emitDirect(wgsl,stream,streamMaterial,packed,identityDirect=false){
  for(const [id,{rgb,alpha}] of wgsl.solid??[]){
    const m=wgsl.mats[id];
    if(!m.positionOnly)continue;
    m.entry.vs='solid_vs_'+id;
    m.entry.fs='solid_fs_'+id;
    // A single-LOD rigid mesh needs no morph endpoint or skinning. Normal
    // and UV are dead here, including in all transitive displacement calls.
    const tint=packed||(id===streamMaterial&&stream?.aliases)?'instanceTint':'a.tint';
    const move=m.displace?'p+='+m.displace+'(S_core_Vertex(p,local,vec3f(0),'+tint+',F[4].w,vec2f(0)));':'';
    const world=packed?staticVertex(packed):stream&&id===streamMaterial?columnPosition(stream):`let a=insts[visible[id]];
  var p=a.p.xyz+rot(a.rot,local*a.s.xyz);`;
    const out=m.varying?'DisplayVertex_'+id:'@builtin(position) vec4f';
    if(m.varying)wgsl.code+='\nstruct '+out+' { @builtin(position) p:vec4f, @location(5) attr:vec4f }\n';
    const result=m.varying?out+'(project(p),'+m.varying+'(S_core_Vertex(p,local,vec3f(0),'+tint+',F[4].w,vec2f(0))))':'project(p)';
    const vertex=(name,position)=>`
@vertex fn ${name}(@location(0) local:vec3f,@builtin(instance_index) id:u32)->${out}{
  ${position}
  ${move}
  return ${result};
}`;
    // Keep the indexed shader for any clipped or reordered list. Both
    // variants use exactly the same displacement, projection and fragment.
    wgsl.code+=vertex(m.entry.vs,world);
    if(packed&&identityDirect){
      m.entry.identity='solid_identity_vs_'+id;
      wgsl.code+=vertex(m.entry.identity,staticVertex(packed,'id'));
    }
    wgsl.code+=`
@fragment fn ${m.entry.fs}(${m.varying?'@location(5) attributeValue:vec4f':''})->@location(0) vec4f{
  let c=saturate(${rgb});
  let rgb=select(1.055*pow(c,vec3f(1.0/2.4))-0.055,c*12.92,c<vec3f(0.0031308));
  return vec4f(rgb,${alpha});
}
`;
  }
}

// Reconstruct the general transform from the proven bit patterns. Visibility
// is still indexed, so clipping or reordering cannot select the wrong lane.
function columnPosition({values,lanes,stride,aliases}){
  const bits=new Uint32Array(new Float32Array(values).buffer);
  const parts=values.map((v,i)=>v===null
    ?'morph['+lanes.indexOf(aliases?.[i]??i)*stride+'u+index]'
    :'bitcast<f32>('+bits[i]+'u)');
  const vec=(i,n)=>'vec'+n+'f('+parts.slice(i,i+n).join(',')+')';
  const tint=aliases?'\n  let instanceTint='+vec(10,4)+';':'';
  return 'let index=visible[id];\n  var p='+vec(0,3)+'+rot('+vec(3,4)+',local*'+vec(7,3)+');'+tint;
}
