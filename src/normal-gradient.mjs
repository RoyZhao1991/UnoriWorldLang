// Forward-mode differentiation of a checked Medium closure. Keep both
// directional columns in lockstep with the primal. A missing column pair
// means no world-position dependence, even if the value varies per draw.
export function normalGradient(fn,{ex,ty,bindLiterals=true},name,stats={}){
  const param=fn?.params?.[0];
  if(fn?.params?.length!==1||param.ty.name!=='Fragment'||fn.ret.name!=='Medium'||fn.ret.mod!==param.ty.mod)return null;
  const code=[],unsupported=Symbol(),fragment=Symbol();
  let env=new Map([[param.v,fragment]]),calls=0,expanded=0;
  // These are expansion limits on generated derivatives, never language
  // limits. A large call tree keeps the existing finite-difference solve.
  const active=new Set([fn]);
  const reject=(node,reason='unsupported-expression')=>{
    // Report the innermost operation before unwinding the call frames.
    const current=[...active].at(-1);
    stats.fallback={reason,scope:current.name,sp:node?.sp??current.sp};
    throw unsupported;
  };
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
  // Interpret only the typed, side-effect-free subset below. Bind arguments
  // in the caller, then give each invocation its own local identities. The
  // derivative and primal are emitted together in the enclosing WGSL scope.
  function invoke(e){
    const f=e.call.fn;
    if(!f?.body?.body||f.ret!==e.ty||e.args.length!==f.params.length||active.has(f))reject(e);
    if(++calls>128||active.size>16)reject(e,'expansion-limit');
    const frame=new Map();
    for(const [i,p] of f.params.entries()){
      const a=e.args[i];
      if(p.ty!==a.ty||!p.v)reject(e);
      const value=expr(a);
      const literal=a.cv!==undefined||a.ref?.k==='const'||['float','int','bool','color'].includes(a.k);
      frame.set(p.v,bindLiterals&&literal&&!value.bound?
        {...value,v:bind(value.v),bound:true}:value);
    }
    const caller=env;
    env=frame;
    active.add(f);
    try{return evaluate(f);}
    finally{env=caller;active.delete(f);}
  }
  function expr(e){
    if(calls&&++expanded>4096)reject(e,'expansion-limit');
    if(e.ty===param.ty){
      if(env.get(e.ref)!==fragment)reject(e);
      return fragment;
    }
    if(!['vec','f32','bool','i32'].includes(e?.ty?.k))reject(e);
    if(e.k==='member'&&env.get(e.a.ref)===fragment){
      if(e.name==='world')return {v:'point',d:['dx','dy']};
      if(e.name==='normal')return {v:'face',face:true};
      if(e.name==='tint')return {v:'tint'};
      reject(e,'fragment-field');
    }
    if(e.ref?.k==='local')return env.get(e.ref)??reject(e);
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
      const a=expr(e.a),op=e.op;
      if(op==='&&'||op==='||'){
        if(a.d)reject(e,'spatial-control');
        const v=bind(a.v,true);
        emit('if('+(op==='||'?'!':'')+v+'){');
        const b=expr(e.b);
        if(b.d)reject(e,'spatial-control');
        emit(v+' = '+b.v+';');
        emit('}');
        return {v,face:a.face||b.face,bound:true};
      }
      const b=expr(e.b);
      if(!['+','-','*','/','>','>=','<','<=','==','!='].includes(op))reject(e);
      if(op==='/'&&!(e.b.k==='float'&&Math.abs(e.b.v)>=1.17549435e-38))reject(e);
      return operation(a.v+' '+op+' '+b.v,[a,b],j=>{
        const x=a.d?.[j],y=b.d?.[j];
        if(op==='*')return x&&y?x+' * '+b.v+' + '+a.v+' * '+y:x?x+' * '+b.v:a.v+' * '+y;
        if(op==='/')return x+' / '+b.v;
        if(op!=='+'&&op!=='-')reject(e,'spatial-control');
        return x&&y?x+' '+op+' '+y:x??(op==='-'?'-':'')+y;
      });
    }
    if(e.k==='ifx'){
      const c=expr(e.c);
      if(c.d)reject(e.c,'spatial-control');
      const a=expr(e.a),b=expr(e.b);
      const select=(x,y)=>'select('+y+', '+x+', '+c.v+')';
      return operation(select(a.v,b.v),[a,b,c],j=>select(a.d?.[j]??zero(e.ty),b.d?.[j]??zero(e.ty)));
    }
    if(e.k!=='call'||e.image||e.field)reject(e);
    if(e.call?.k==='fn')return invoke(e);
    if(!['intr','ctor'].includes(e.call?.k))reject(e);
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
    reject(e,'unsupported-intrinsic');
  }

  // Typed local identity preserves shadowing. A mutable local reserves
  // both columns before a branch can assign a spatially varying value.
  function statement(s,byFace=false){
    if(s.k==='let'){
      const a=expr(s.e),t=s.v.ty;
      if(t!==s.e.ty)reject(s,'unsupported-statement');
      if(a===fragment){
        if(s.mut)reject(s,'unsupported-statement');
        env.set(s.v,a);return;
      }
      if(!s.mut&&a.bound){env.set(s.v,a);return;}
      const v=bind(a.v,s.mut),float=t.k==='f32'||t.k==='vec';
      const slots=(a.d||s.mut&&float)?pair(j=>bind(a.d?.[j]??zero(t),s.mut)):null;
      env.set(s.v,{v,slots,d:a.d&&slots,face:a.face,always:!s.mut&&a.always});
    }else if(s.k==='assign'&&s.op==='='&&s.target.k==='name'){
      const dst=env.get(s.target.ref),a=expr(s.e);
      if(!dst||dst===fragment||s.target.ty!==s.e.ty)reject(s,'unsupported-statement');
      if(dst.slots){
        for(const j of [0,1])emit(dst.slots[j]+' = '+(a.d?.[j]??zero(s.e.ty))+';');
        if(a.d)dst.d=dst.slots;
      }
      emit(dst.v+' = '+a.v+';');
      dst.face||=byFace||a.face;
    }else if(s.k==='if'){
      const c=expr(s.c);
      if(c.d)reject(s.c,'spatial-control');
      emit('if('+c.v+'){');
      for(const child of s.a.body)statement(child,byFace||c.face);
      if(s.b){
        emit('}else{');
        for(const child of s.b.body)statement(child,byFace||c.face);
      }
      emit('}');
    }else reject(s,'unsupported-statement');
  }
  function evaluate(f){
    const body=f.body.body,last=body.at(-1);
    if(last?.k!=='return'||last.e?.ty!==f.ret)reject(last,'nonterminal-return');
    for(const s of body.slice(0,-1))statement(s);
    if(f.ret!==fn.ret)return expr(last.e);
    // A material may delegate the entire closure to a module. Validate its
    // fields in the callee's scope, including non-spatial index and boundary.
    if(last.e.k==='call'&&last.e.call?.k==='fn')return invoke(last.e);
    if(last.e.k!=='struct')reject(last.e,'medium-result');
    const fields=new Map(last.e.fields.map(f=>[f.name,f.value]));
    if(!fields.has('normal')||!fields.has('boundary'))reject(last.e,'medium-fields');
    // Validate the rest of the closure, but do not emit extinction,
    // reflectance or other primal values already evaluated by rayCross.
    const mark=code.length;
    for(const [field,e] of fields)if(field!=='normal'){
      const a=expr(e);
      if(field==='boundary'&&!a.always)reject(e,'unproved-boundary');
      if(field==='ior'&&(a.d||a.face))reject(e,'varying-index');
    }
    code.length=mark;
    return expr(fields.get('normal'));
  }
  try{
    const n=evaluate(fn);
    stats.spatialConstant=!n.d;
    stats.calls=calls;
    emit('return NormalGradient('+[n.v,...(n.d??['vec3f(0.)','vec3f(0.)'])].join(', ')+');');
    return 'fn '+name+'(point:vec3f,face:vec3f,tint:vec4f,dx:vec3f,dy:vec3f)->NormalGradient{\n'+code.join('\n')+'\n}';
  }catch(e){
    if(e===unsupported)return null;
    throw e;
  }
}
