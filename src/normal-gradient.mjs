// Forward-mode differentiation of a checked Medium closure. Keep both
// directional columns in lockstep with the primal. A missing column pair
// means no world-position dependence, even if the value varies per draw.
export function normalGradient(fn,{ex,ty},name){
  const param=fn?.params?.[0];
  if(fn?.params?.length!==1||param.ty.name!=='Fragment'||fn.ret.name!=='Medium'||fn.ret.mod!==param.ty.mod)return null;
  const env=new Map(),code=[],unsupported=Symbol();
  const reject=()=>{throw unsupported;};
  let serial=0;
  const emit=s=>code.push('  '+s);
  function bind(value,mut=false){
    const id='ng'+serial++;
    emit((mut?'var ':'let ')+id+' = '+value+';');
    return id;
  }
  const pair=f=>[f(0),f(1)];
  const zero=t=>ty(t)+'(0.)';
  function operation(value,args,derivative){
    const v=bind(value);
    const d=args.some(a=>a.d)?pair(j=>bind(derivative(j,v))):null;
    return {v,d,face:args.some(a=>a.face),bound:true};
  }
  function expr(e){
    if(!['vec','f32','bool','i32'].includes(e?.ty?.k))reject();
    if(e.k==='member'&&e.a.ref===param.v){
      if(e.name==='world')return {v:'point',d:['dx','dy']};
      if(e.name==='normal')return {v:'face',face:true};
      if(e.name==='tint')return {v:'tint'};
      reject();
    }
    if(e.ref?.k==='local')return env.get(e.ref)??reject();
    if((e.cv!==undefined&&e.k!=='call')||e.ref?.k==='uniform'||['float','int','bool','color'].includes(e.k))
      return {v:ex(e),always:e.k==='bool'&&e.v};
    if(e.ref?.k==='const')return expr(e.ref.decl.e);
    if(e.k==='member'&&e.swz){
      const a=expr(e.a);
      return {v:a.v+'.'+e.name,d:a.d?.map(s=>s+'.'+e.name),face:a.face};
    }
    if(e.k==='un'&&(e.op==='-'||e.op==='!')){
      const a=expr(e.a);
      return operation(e.op+a.v,[a],j=>'-'+a.d[j]);
    }
    if(e.k==='bin'&&!e.opfn){
      const a=expr(e.a),b=expr(e.b),op=e.op;
      if(!['+','-','*','/','>','>=','<','<=','==','!=','&&','||'].includes(op))reject();
      if(op==='/'&&!(e.b.k==='float'&&Math.abs(e.b.v)>=1.17549435e-38))reject();
      return operation(a.v+' '+op+' '+b.v,[a,b],j=>{
        const x=a.d?.[j],y=b.d?.[j];
        if(op==='*')return x&&y?x+' * '+b.v+' + '+a.v+' * '+y:x?x+' * '+b.v:a.v+' * '+y;
        if(op==='/')return x+' / '+b.v;
        if(op!=='+'&&op!=='-')reject();
        return x&&y?x+' '+op+' '+y:x??(op==='-'?'-':'')+y;
      });
    }
    if(e.k==='ifx'){
      const c=expr(e.c);
      if(c.d)reject();
      const a=expr(e.a),b=expr(e.b);
      const select=(x,y)=>'select('+y+', '+x+', '+c.v+')';
      return operation(select(a.v,b.v),[a,b,c],j=>select(a.d?.[j]??zero(e.ty),b.d?.[j]??zero(e.ty)));
    }
    if(e.k!=='call'||e.image||e.field||!['intr','ctor'].includes(e.call?.k))reject();
    const args=e.args.map(expr),[a,b]=args;
    if(e.call.k==='ctor'){
      const ctor=fields=>ty(e.ty)+'('+fields.join(', ')+')';
      return operation(ctor(args.map(x=>x.v)),args,j=>ctor(args.map((x,i)=>x.d?.[j]??zero(e.args[i].ty))));
    }
    const op=e.call.name;
    if(op==='sin'||op==='cos'){
      const scale=a.d&&bind((op==='sin'?'cos(':'-sin(')+a.v+')');
      return operation(op+'('+a.v+')',[a],j=>scale+' * '+a.d[j]);
    }
    if(op==='dot'||op==='cross'){
      const f=(x,y)=>op+'('+x+', '+y+')';
      return operation(f(a.v,b.v),args,j=>[a.d&&f(a.d[j],b.v),b.d&&f(a.v,b.d[j])].filter(Boolean).join(' + '));
    }
    if(op==='normalize'){
      let inv;
      if(a.d){
        const len2=bind('dot('+a.v+', '+a.v+')');
        // A zero normal requests the general path at this crossing.
        emit('if(!('+len2+' > 1e-30)){return NormalGradient();}');
        inv=bind('inverseSqrt('+len2+')');
      }
      return operation('safe_normalize'+e.ty.n+'('+a.v+')',[a],(j,n)=>
        '('+a.d[j]+' - '+n+' * dot('+n+', '+a.d[j]+')) * '+inv);
    }
    reject();
  }

  // Typed local identity preserves shadowing. A mutable local reserves
  // both columns before a branch can assign a spatially varying value.
  function statement(s,byFace=false){
    if(s.k==='let'){
      const a=expr(s.e),t=s.v.ty;
      if(t!==s.e.ty)reject();
      if(!s.mut&&a.bound){env.set(s.v,a);return;}
      const v=bind(a.v,s.mut),float=t.k==='f32'||t.k==='vec';
      const slots=(a.d||s.mut&&float)?pair(j=>bind(a.d?.[j]??zero(t),s.mut)):null;
      env.set(s.v,{v,slots,d:a.d&&slots,face:a.face,always:!s.mut&&a.always});
    }else if(s.k==='assign'&&s.op==='='&&s.target.k==='name'){
      const dst=env.get(s.target.ref),a=expr(s.e);
      if(!dst||s.target.ty!==s.e.ty)reject();
      if(dst.slots){
        for(const j of [0,1])emit(dst.slots[j]+' = '+(a.d?.[j]??zero(s.e.ty))+';');
        if(a.d)dst.d=dst.slots;
      }
      emit(dst.v+' = '+a.v+';');
      dst.face||=byFace||a.face;
    }else if(s.k==='if'){
      const c=expr(s.c);
      if(c.d)reject();
      emit('if('+c.v+'){');
      for(const child of s.a.body)statement(child,byFace||c.face);
      if(s.b){
        emit('}else{');
        for(const child of s.b.body)statement(child,byFace||c.face);
      }
      emit('}');
    }else reject();
  }
  try{
    const body=fn.body.body,last=body.at(-1);
    if(last?.k!=='return'||last.e.k!=='struct'||last.e.ty!==fn.ret)return null;
    for(const s of body.slice(0,-1))statement(s);
    const fields=new Map(last.e.fields.map(f=>[f.name,f.value]));
    if(!fields.has('normal')||!fields.has('boundary'))return null;
    // Validate the rest of the closure, but do not emit extinction,
    // reflectance or other primal values already evaluated by rayCross.
    const mark=code.length;
    for(const [field,e] of fields)if(field!=='normal'){
      const a=expr(e);
      if(field==='boundary'&&!a.always)return null;
      if(field==='ior'&&(a.d||a.face))return null;
    }
    code.length=mark;
    const n=expr(fields.get('normal'));
    emit('return NormalGradient('+[n.v,...(n.d??['vec3f(0.)','vec3f(0.)'])].join(', ')+');');
    return 'fn '+name+'(point:vec3f,face:vec3f,tint:vec4f,dx:vec3f,dy:vec3f)->NormalGradient{\n'+code.join('\n')+'\n}';
  }catch(e){
    if(e===unsupported)return null;
    throw e;
  }
}
