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
    if(!m.display||m.varying||m.textures)continue;
    const {surface,displace}=prog.materials[id].fns;
    if(displace&&[...reach(displace)].some(f=>uses.get(f).vertexDetail))continue;
    const body=surface.body.body;
    if(body.length!==1||body[0].k!=='return'||body[0].e?.k!=='struct')continue;
    const fields=body[0].e.fields;
    const get=name=>fields.find(f=>f.name===name)?.value;
    const rgb=get('albedo'),alpha=m.blend&&get('opacity');
    if(!simple(rgb)||(alpha&&!simple(alpha)))continue;
    candidates.set(id,{rgb:emit(rgb),alpha:alpha?'saturate('+emit(alpha)+')':'1.0'});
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

export function specializeDirect(wgsl,prog,plans,batches){
  const eligible=wgsl.solid;
  if(!eligible?.size)return;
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
  const names=['pos.x','pos.y','pos.z','rot.x','rot.y','rot.z','rot.w','scale.x','scale.y','scale.z'];
  return {
    ...(packed?{staticFields:packed.lanes,gpuBytesPerStatic:4*packed.lanes.length}:{}),
    visibility:compact?'single-batch':'general',
    positionOnly:wgsl.mats.filter(m=>m.positionOnly).map(m=>m.name),
    ...(stream?{transformColumns:stream.lanes.map(i=>names[i]),
      gpuBytesPerTransform:4*stream.lanes.length}:{}),
  };
}

export function emitDirect(wgsl,stream,streamMaterial,packed){
  for(const [id,{rgb,alpha}] of wgsl.solid??[]){
    const m=wgsl.mats[id];
    if(!m.positionOnly)continue;
    m.entry.vs='solid_vs_'+id;
    m.entry.fs='solid_fs_'+id;
    // A single-LOD rigid mesh needs no morph endpoint or skinning. Normal
    // and UV are dead here, including in all transitive displacement calls.
    const tint=packed?'instanceTint':'a.tint';
    const move=m.displace?'p+='+m.displace+'(S_core_Vertex(p,local,vec3f(0),'+tint+',F[4].w,vec2f(0)));':'';
    const world=packed?staticVertex(packed):stream&&id===streamMaterial?columnPosition(stream):`let a=insts[visible[id]];
  var p=a.p.xyz+rot(a.rot,local*a.s.xyz);`;
    wgsl.code+=`
@vertex fn ${m.entry.vs}(@location(0) local:vec3f,@builtin(instance_index) id:u32)->@builtin(position) vec4f{
  ${world}
  ${move}
  return project(p);
}
@fragment fn ${m.entry.fs}()->@location(0) vec4f{
  let c=saturate(${rgb});
  let rgb=select(1.055*pow(c,vec3f(1.0/2.4))-0.055,c*12.92,c<vec3f(0.0031308));
  return vec4f(rgb,${alpha});
}
`;
  }
}

// Reconstruct the general transform from the proven bit patterns. Visibility
// is still indexed, so clipping or reordering cannot select the wrong lane.
function columnPosition({values,lanes,stride}){
  const bits=new Uint32Array(new Float32Array(values).buffer);
  const parts=values.map((v,i)=>v===null
    ?'morph['+lanes.indexOf(i)*stride+'u+index]'
    :'bitcast<f32>('+bits[i]+'u)');
  const vec=(i,n)=>'vec'+n+'f('+parts.slice(i,i+n).join(',')+')';
  return 'let index=visible[id];\n  var p='+vec(0,3)+'+rot('+vec(3,4)+',local*'+vec(7,3)+');';
}
