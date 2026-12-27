// Lower checked sample_mesh and match_samples constants into immutable
// Wasm data segments. Keep authoring and compute on the same vec4 layout.
// Reuse the local geometry algorithms also used by the offline converter.
import {createSpatial} from '../runtime/spatial.js';

const {sample,match}=createSpatial();
const MAX_ROWS=4194240;
const MAX_BYTES=256*1024*1024;

export function bakeSamples(prog,raw,diags){
  const entries=prog.consts.filter(s=>s.meshSample);
  if(!entries.length)return [];
  const fail=(s,message)=>diags.error('E0262',s.decl.e.sp,message);
  let bytes=0;
  for(const s of entries){
    const n=s.ty.n;
    if(!Number.isSafeInteger(n)||n<1||n>MAX_ROWS){
      fail(s,'sample arrays require 1..'+MAX_ROWS+' vec4 records');
      return [];
    }
    bytes+=16*n;
    if(bytes>MAX_BYTES){
      fail(s,'total baked sample data must fit 256 MiB');
      return [];
    }
  }
  // Two passes also permit references to source arrays declared later.
  // Retain xyz only until the last consumer and never materialize an AST
  // literal or an object per point, even for million-element imports.
  const uses=new Map(),xyz=new Map(),segments=[];
  for(const {meshSample:d} of entries)if(!d.mesh){
    for(const t of [d.left,d.right])uses.set(t,(uses.get(t)??0)+1);
  }
  function add(s,out){
    segments.push({addr:s.addr,bytes:new Uint8Array(out.buffer)});
  }
  for(const s of entries){
    const {mesh,index=0,mode,view}=s.meshSample;
    if(!mesh)continue;
    const geometry=raw.get(mesh.id+index);
    if(!geometry?.pos||!geometry.idx){
      fail(s,'sample_mesh requires indexed triangles, use a mesh block or an imported mesh');
      continue;
    }
    const n=s.ty.n;
    if(s.meshSample.triangles){
      // Preserve original triangle order, including deliberately repeated
      // corners. Primitive IDs are stable across renderer LOD and BVH passes.
      if(n!==geometry.idx.length){
        fail(s,'mesh_triangles('+mesh.name+') requires [vec4; '+geometry.idx.length+']');continue;
      }
      const out=new Float32Array(4*n);
      for(let i=0;i<n;i++){
        const k=geometry.idx[i]*3;
        out[4*i]=geometry.pos[k];out[4*i+1]=geometry.pos[k+1];
        out[4*i+2]=geometry.pos[k+2];out[4*i+3]=1;
      }
      if(!out.every(Number.isFinite))fail(s,'mesh_triangles needs finite f32 positions');
      else add(s,out);
      continue;
    }
    try{
      const a=sample(geometry,n,mode,{view:view??[0,0,1]});
      if(!a.every(Number.isFinite))throw RangeError('sampled point outside finite f32 range');
      const out=new Float32Array(4*n);
      for(let i=0;i<n;i++){
        out[4*i]=a[3*i];out[4*i+1]=a[3*i+1];out[4*i+2]=a[3*i+2];out[4*i+3]=1;
      }
      if(uses.has(s))xyz.set(s,a);
      add(s,out);
    }catch(e){
      if(!(e instanceof RangeError))throw e;
      fail(s,'sample_mesh('+mesh.name+', "'+mode+'"): '+e.message);
    }
  }
  for(const s of entries){
    const {mesh,left,right}=s.meshSample;
    if(mesh)continue;
    if(!left?.meshSample?.mesh||!right?.meshSample?.mesh){
      fail(s,'match_samples expects two sample_mesh constants');
      continue;
    }
    if(!xyz.has(left)||!xyz.has(right))continue; // diagnosed at the source
    const n=s.ty.n;
    if(n!==Math.max(left.ty.n,right.ty.n)){
      fail(s,'match_samples requires as many rows as the larger input');
      continue;
    }
    const {source,target,multiplicityA,multiplicityB}=match(xyz.get(left),xyz.get(right));
    for(const t of [left,right]){
      const next=uses.get(t)-1;
      if(!next)xyz.delete(t);
      uses.set(t,next);
    }
    // Every integer fits the exact f32 integer range by the source limit.
    const out=new Float32Array(4*n);
    for(let i=0;i<n;i++){
      const a=source[i],b=target[i];
      out[4*i]=a;out[4*i+1]=b;out[4*i+2]=multiplicityA[a];out[4*i+3]=multiplicityB[b];
    }
    add(s,out);
  }
  return segments;
}
