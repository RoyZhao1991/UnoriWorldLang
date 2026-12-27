import {T} from './types.mjs';

// Recognize only constant initializers. Ordinary user functions with these
// names keep their normal resolution. Collect first to support forward refs.
export function sampleDeclarations(consts,type,err){
  const entries=new Map();
  let bytes=0;
  for(const s of consts){
    const e=s.decl.e;
    if(e.k!=='call'||e.f.k!=='name'||s.mod.syms.has(e.f.name)||
       !['sample_mesh','match_samples','mesh_triangles'].includes(e.f.name))continue;
    const t=s.ty=type(s.decl.tyx,s.mod);
    s.decl.attrs.baked=true;
    if(t.k!=='array'||t.el!==T.vec4||t.n>4194240){
      err('E0262',s.sp,'expected a [vec4; count] constant with 1..4194240 elements');continue;
    }
    bytes+=t.n*16;
    if(bytes>256*1024*1024){err('E0262',s.sp,'baked sample storage exceeds 256 MiB');continue;}
    entries.set(s,e);
  }
  for(const [s,e] of entries){
    const fail=msg=>err('E0262',e.sp,msg);
    const get=a=>{
      if(a?.k==='name')return s.mod.syms.get(a.name);
      if(a?.k==='member'&&a.a.k==='name'){
        const ns=s.mod.syms.get(a.a.name),value=ns?.target?.syms.get(a.name);
        if(ns?.k==='module'&&value?.pub)return value;
      }
    };
    const [a,b,c]=e.args;
    if(e.f.name==='match_samples'){
      const left=get(a),right=get(b);
      if(e.args.length!==2||entries.get(left)?.f.name!=='sample_mesh'||
         entries.get(right)?.f.name!=='sample_mesh'){
        fail('match_samples expects two sample_mesh constants');continue;
      }
      const n=Math.max(left.ty.n,right.ty.n);
      if(s.ty.n!==n){fail('match_samples result must have type [vec4; '+n+']');continue;}
      s.meshSample={left,right};
      continue;
    }
    const mesh=get(a?.k==='index'?a.a:a);
    if(!mesh||mesh.k!=='mesh'||mesh.decl.patch){
      fail(e.f.name+' needs an indexed triangle mesh');continue;
    }
    const indexed=a.k==='index';
    if(indexed!==!!mesh.decl.count||(indexed&&a.i.k!=='int')){
      fail('select a mesh array element with a literal integer index, or pass a single mesh');continue;
    }
    const index=indexed?a.i.v:0;
    if(e.f.name==='mesh_triangles'){
      if(e.args.length!==1){fail('mesh_triangles takes a single mesh');continue;}
      s.meshSample={mesh,index,triangles:true};
      continue;
    }
    if(b?.k!=='str'||!['surface','wire','outline','volume'].includes(b.v)||e.args.length>3){
      fail('expected surface, wire, outline or volume as the sampling mode');continue;
    }
    let view;
    if(c){
      const scalar=v=>v.k==='float'?v.v:v.k==='un'&&v.op==='-'&&v.a.k==='float'?-v.a.v:NaN;
      if(b.v==='outline'&&c.k==='call'&&c.f.k==='name'&&c.f.name==='vec3')view=c.args.map(scalar);
      if(view?.length!==3||!view.every(Number.isFinite)||!Math.hypot(...view)){
        fail('outline accepts an optional nonzero vec3 direction of three literal floats');continue;
      }
    }
    s.meshSample={mesh,index,mode:b.v,view};
  }
  return entries;
}
