// Forward differentiation of typed WL expressions. The resulting functions
// go back through the normal checker, effects, Wasm and shader lowerings.
// No host callbacks, expression strings or shader text substitutions.
import {T,isFloaty} from './types.mjs';

const library='$equationStd',polynomials='$equationPolynomials';
const kind=(name,sp,mod)=>({k:'tname',name,sp,mod});
const block=(sp,body=[])=>({k:'block',body,sp});

export function declareEquations(decls,diags){
  const added=[];
  let scalar=false;
  for(const d of decls){
    const potential=Object.hasOwn(d.attrs??{},'potential');
    if(!potential&&!Object.hasOwn(d.attrs??{},'equation'))continue;
    if(potential&&(d.attrs.potential!==true||Object.hasOwn(d.attrs,'equation')))
      diags.error('E0460',d.sp,'use @potential without arguments or @equation, independently');
    const budget=potential?true:d.attrs.equation;
    delete d.attrs.potential;
    delete d.attrs.equation;
    const type=d.params?.[0]?.tyx?.name,n=type==='f32'?1:type==='vec2'?2:0;
    if(potential&&(d.k!=='fn'||d.part||!n||d.retx?.name!=='f32'||d.retx.mod||d.params.some((p,i)=>i&&p.tyx?.name!=='f32'||p.tyx.mod))){
      diags.error('E0460',d.sp,'@potential needs an f32 energy of an f32 or vec2 difference and f32 material parameters');continue;
    }
    if(d.k!=='fn'||d.part||!n||(!potential&&d.retx?.name!==type)||d.retx?.mod||
        d.params.some(p=>p.tyx?.mod||!['f32','vec2','vec3','vec4','bool'].includes(p.tyx?.name))){
      diags.error('E0460',d.sp,'@equation needs a scalar or paired residual matching its first argument',
        'use @equation fn balance(q:vec2, load:f32)->vec2 {...} with floating-point parameters or independent bool switches');
      continue;
    }
    if(budget!==true&&(!Number.isInteger(budget)||budget<1||budget>64)){
      diags.error('E0460',d.sp,'@equation update budget must be an integer from 1 to 64');
      continue;
    }
    // Generated helpers always require their unknown/seed. Material parameters
    // retain defaults from the law and are checked in its defining module.
    const sp=d.nsp,params=d.params.map((p,i)=>({name:'_p'+i,tyx:kind(p.tyx.name,p.sp),sp:p.sp,
      ...(i&&p.defaultValue?{defaultValue:structuredClone(p.defaultValue)}:{})}));
    const extra={name:'_tolerance',tyx:kind('f32',sp),sp};
    const add=(suffix,args,result,mod=library)=>{
      const item={k:'fn',name:d.name+suffix,sp,nsp:sp,pub:d.pub,attrs:{},params:args,
        retx:kind(mod===library?result+n:result,sp,mod),body:block(sp),generatedEquation:true};
      added.push(item);
      return item;
    };
    if(potential){
      const accepts=d.attrs.parameters;
      delete d.attrs.parameters;
      const gradient={k:'fn',name:d.name+'_gradient',sp,nsp:sp,pub:d.pub,attrs:{},
        params,retx:kind(type,sp),body:block(sp),generatedGradient:true};
      added.push(gradient);
      d.equation={n,jet:gradient,potential:true,accepts};
      gradient.equation={n,jet:add('_gradient_eval',structuredClone(params),'Jet'),derivativeOf:d.name,accepts};
      continue;
    }
    const jet=add('_eval',params,'Jet');
    const solver=add('_solve',structuredClone([params[0],extra,...params.slice(1)]),'Root');
    const roots=n===1?add('_roots',structuredClone(params.slice(1)),'Roots',polynomials):null;
    const arg=(name,type)=>({name,tyx:kind(type,sp),sp});
    const search=n===2?add('_search',[arg('_lo','vec2'),arg('_hi','vec2'),arg('_tolerance','f32'),
      arg('_trials','i32'),...structuredClone(params.slice(1))],'Candidates'):null;
    scalar||=!!roots;
    const accepts=d.attrs.parameters;
    if(accepts!==undefined){
      delete d.attrs.parameters;
      if(typeof accepts!=='string')
        diags.error('E0460',d.sp,'@parameters needs a named predicate on the material parameters after the unknown');
    }
    d.equation={n,jet,solver,roots,search,budget:budget===true?12:budget,accepts};
  }
  if(!added.length)return decls;
  const sp=added[0].sp;
  // An internal alias cannot capture an author binding. Library instances
  // still share identity with a regular use ... from "std/solve".
  const use=(name,path)=>({k:'use',name,path,sp,nsp:sp,psp:sp,attrs:{}});
  const imports=[use(library,'std/solve')];
  if(scalar)imports.push(use(polynomials,'std/polynomial'));
  return [...imports,...decls,...added];
}

// Register only the network projections referenced by object relations.
// Unrelated ordinary equations retain the same function and shader indices.
export function declareResponseSamples(order,define){
  for(const m of order)for(const d of m.decls)for(const {fn} of d.responses??[]){
    const mod=fn.k==='member'?m.syms.get(fn.a.name)?.target:m;
    const law=mod?.syms.get(fn.name)?.decl;
    const source=law?.equation?.potential?law.equation.jet:law;
    const eq=source?.equation;
    if(!eq||eq.sample)continue;
    const sp=source.nsp,name=source.name+'$sample';
    const decl={k:'fn',name,sp,nsp:sp,pub:source.pub,attrs:{},generatedEquation:true,
      params:structuredClone(eq.jet.params),retx:kind('Response'+eq.n,sp,library),body:block(sp)};
    eq.sample=decl;
    mod.decls.push(decl);
    define(mod,{k:'fn',name,sp,pub:source.pub,decl,ty:null});
  }
}

// Render an inspectable, bounded straight-line program from the actual
// derivative operations. Repeated subexpressions keep names to avoid
// exponential expansion, and dead primal terms are not printed.
function explainDerivative(body,result,trace){
  const refs=new Map(trace.parameters.map((p,i)=>['_p'+i,p]));
  const defs=new Map(body.filter(s=>s.k==='let').map(s=>[s.name,s.e]));
  const tex=e=>{
    if(e.k==='name'){
      if(!refs.has(e.name)&&defs.has(e.name)){
        const value=tex(defs.get(e.name));
        // Keep short fragments inline, especially a difference or a product.
        if(value.length<32)refs.set(e.name,value);
        else{
          const id='%'+(trace.steps.length+1);
          trace.steps.push(id+' = '+value);
          refs.set(e.name,id);
        }
      }
      return refs.get(e.name)??e.name;
    }
    if(e.k==='bin')return '('+tex(e.a)+' '+e.op+' '+tex(e.b)+')';
    if(e.k==='un')return e.op+tex(e.a);
    if(e.k==='member')return tex(e.a)+'.'+e.name;
    if(e.k==='call')return tex(e.f)+'('+e.args.map(tex).join(', ')+')';
    return String(e.v);
  };
  const q=tex(result.value),g=tex(result.dx);
  if(result.dy){
    const h=tex(result.dy);
    trace.steps.push('flow = '+q,'tangent.x = '+g,'tangent.y = '+h);
  }else trace.steps.push('flow = '+q,'tangent = '+g);
}

export function lowerEquation(fn,diags,prepare){
  const {n,jet,solver,roots,search,budget}=fn.decl.equation;
  const sp=fn.sp,columns=Array.from({length:n},(_,i)=>i);
  const name=(name,sp0=sp)=>({k:'name',name,sp:sp0});
  const member=(a,name)=>({k:'member',a,name,nsp:a.sp,sp:a.sp});
  const std=k=>member(name(library),k);
  const num=v=>({k:'float',v,sp}),int=v=>({k:'int',v,sp});
  const invoke=(f,...args)=>({k:'call',f:typeof f==='string'?name(f):f,args,sp});
  const neg=a=>({k:'un',op:'-',a,sp});
  const bin=(op,a,b)=>({k:'bin',op,a,b,sp});
  const mul=(a,b)=>bin('*',a,b),div=(a,b)=>bin('/',a,b);
  const sum=(x,y,op='+')=>x&&y?bin(op,x,y):x??(y&&op==='-'?neg(y):y);
  const zero=t=>t===T.f32?num(0):invoke(t.name,num(0));
  const value=(type,fields)=>({k:'struct',name:std(type+n),sp,
    fields:Object.entries(fields).map(([name,value])=>({name,sp,value}))});
  const local=(id,e,mut=false)=>({k:'let',name:id,e,mut,sp,nsp:sp});
  const ret=e=>({k:'return',e,sp});
  const bad=Symbol();
  function reject(e,reason){
    diags.error('E0461',e?.sp??sp,reason,
      'use pure floating-point expressions, immutable lets and one final return. Pass varying inputs explicitly');
    throw bad;
  }
  const body=jet.body.body;
  let count=0,visits=0,branches=0;
  function bind(e){
    const id='_term'+count++;
    body.push(local(id,e));
    return name(id);
  }
  // degree 0 is independent of the unknown, 1 is affine, 2 is general.
  // Parameter dependence does not disqualify an affine solve.
  const fixed=v=>({v,degree:0});
  function operation(v,degree,rule){
    const out=bind(v);
    return {v:out,degree,d:degree?columns.map(i=>bind(rule(i,out))):undefined};
  }
  // Guard operands are SSA names or literals. Preserve them through
  // inlining and the second derivative without repeating the primal law.
  const guards=[];
  const guard=(kind,args,predicate)=>guards.push({kind,args,predicate});
  const active=new Set();
  function evaluate(f,args){
    if(f.decl?.generatedGradient&&f!==fn&&!prepare(f))throw bad;
    if(active.has(f)||active.size>=16||!f.body?.body||f.decl?.generatedEquation)
      reject(f,'recursive or unavailable equation helper');
    const scope=new Map(f.params.map((p,i)=>[p.v,args[i]]));
    active.add(f);
    const eq=f.decl?.equation;
    if(f!==fn&&eq?.accepts)guard('predicate',args.slice(1).map(a=>a.v),f.mod.syms.get(eq.accepts));
    const names=eq?.guards?new Map(f.params.map((p,i)=>[p.name,args[i].v])):null;
    function expr(e){
      if(++visits>4096)reject(e,'equation expansion exceeds 4096 expressions');
      if(e.ty===T.bool){
        if(e.ref?.k==='local'&&scope.has(e.ref))return scope.get(e.ref);
        if(e.k==='bool')return fixed({k:'bool',v:e.v,sp:e.sp});
        if(e.k==='un'&&e.op==='!')return fixed(bind({k:'un',op:'!',a:expr(e.a).v,sp:e.sp}));
        if(e.k==='bin'&&['&&','||'].includes(e.op))return fixed(bind(bin(e.op,expr(e.a).v,expr(e.b).v)));
        reject(e,'equation selection requires an independent bool parameter, not a comparison inside the law');
      }
      if(!isFloaty(e.ty))reject(e,'expected a floating-point expression');
      if(e.k==='ifx'){
        // Hold the switch fixed throughout differentiation and solve. The
        // unselected arm must not evaluate, even when it has a bad domain.
        // No executable branch escapes into the polynomial projection.
        if(fn.decl.equation.potential||fn.decl.equation.derivativeOf||fn.decl.equation.traces)
          reject(e,'switches are not supported in potential or network response derivatives');
        // Preserve the same branch boundary when the author calls the
        // original function directly from a CPU view or a GPU kernel.
        e.equationChoice=true;
        const c=expr(e.c).v;
        const arm=node=>{
          const before=body.length;
          const out=expr(node);
          return {out,code:body.splice(before)};
        };
        const yes=arm(e.a),no=arm(e.b);
        const degree=Math.max(yes.out.degree,no.out.degree);
        function join(get){
          const id='_term'+count++;
          body.push(local(id,zero(e.ty),true));
          for(const {out,code} of [yes,no]){
            code.push({k:'assign',op:'=',target:name(id),e:get(out)??zero(e.ty),sp:e.sp});
          }
          return name(id);
        }
        const v=join(t=>t.v),d=degree?columns.map(i=>join(t=>t.d?.[i])):undefined;
        body.push({k:'if',c,a:block(e.a.sp,yes.code),b:block(e.b.sp,no.code),sp:e.sp});
        branches++;
        return {v,d,degree};
      }
      if(e.ref?.k==='local')return scope.get(e.ref)??reject(e,'unbound equation input');
      if(e.k==='float')return fixed(num(e.v));
      if(e.ref?.k==='const')return expr(e.ref.decl.e);
      if(e.k==='member'&&e.swz){
        const a=expr(e.a);
        return operation(member(a.v,e.name),a.degree,i=>member(a.d[i],e.name));
      }
      if(e.k==='un'&&e.op==='-'){
        const a=expr(e.a);
        return operation(neg(a.v),a.degree,i=>neg(a.d[i]));
      }
      if(e.k==='bin'&&!e.opfn&&['+','-','*','/'].includes(e.op)){
        const a=expr(e.a),b=expr(e.b),op=e.op;
        if(op==='/'&&e.b.ty===T.f32)guard('denominator',[b.v]);
        const degree=op==='*'?Math.min(2,a.degree+b.degree):
          op==='/'&&b.degree?2:Math.max(a.degree,b.degree);
        return operation(bin(op,a.v,b.v),degree,(i,v)=>{
          const x=a.d?.[i],y=b.d?.[i];
          if(op==='*')return sum(x&&mul(x,b.v),y&&mul(a.v,y));
          if(op==='/')return div(sum(x,y&&mul(v,y),'-'),b.v);
          return sum(x,y,op);
        });
      }
      if(e.k!=='call'||e.image||e.field)reject(e,'unsupported operation or captured state in equation');
      const args=e.args.map(expr),values=args.map(a=>a.v);
      if(e.call.k==='fn')return evaluate(e.call.fn,args);
      if(e.call.k==='ctor'&&e.ty.k==='vec')return operation(invoke(e.ty.name,...values),
        Math.max(...args.map(a=>a.degree)),i=>invoke(e.ty.name,...args.map((a,k)=>a.d?.[i]??zero(e.args[k].ty))));
      if(e.call.k!=='intr')reject(e,'unsupported equation call');
      const op=e.call.name,[a,b]=args;
      if(op==='dot'||op==='cross')return operation(invoke(op,...values),Math.min(2,a.degree+b.degree),
        i=>sum(a.d&&invoke(op,a.d[i],b.v),b.d&&invoke(op,a.v,b.d[i])));
      if(!['sin','cos','exp','log','sqrt','length','normalize'].includes(op))
        reject(e,'no smooth derivative rule for '+op);
      if(e.ty===T.f32&&(op==='log'||op==='sqrt'))guard(op,[a.v]);
      let factor;
      return operation(invoke(op,a.v),a.degree?2:0,(i,v)=>{
        const dx=a.d[i];
        if(op==='length')return div(invoke('dot',a.v,dx),v);
        if(op==='normalize'){
          factor??=bind(invoke('length',a.v));
          return div(bin('-',dx,mul(v,invoke('dot',v,dx))),factor);
        }
        if(op==='log')return div(dx,a.v);
        if(op==='sqrt')return div(dx,mul(num(2),v));
        if(op==='exp')return mul(dx,v);
        factor??=bind(op==='sin'?invoke('cos',a.v):neg(invoke('sin',a.v)));
        return mul(dx,factor);
      });
    }
    try{
      const ss=f.body.body;
      for(const s of ss){
        if(s.k==='let'&&!s.mut){
          const t=expr(s.e);
          scope.set(s.v,t);names?.set(s.name,t.v);
        }else if(s.k==='return'&&s===ss.at(-1)&&s.e){
          const out=expr(s.e);
          if(eq?.potential)guard('finite',[out.v]);
          for(const g of eq?.guards??[]){
            const vars=g.args.map(x=>x.k==='name'?names.get(x.name):x);
            guard(g.kind,vars,g.predicate);
          }
          return out;
        }
        else reject(s,'equations require straight-line, immutable functions');
      }
      reject(f,'missing equation result');
    }finally{active.delete(f);}
  }
  try{
    const args=jet.params.map(p=>fixed(name(p.name)));
    args[0].degree=1;
    args[0].d=n===1?[num(1)]:[invoke('vec2',num(1),num(0)),invoke('vec2',num(0),num(1))];
    const out=evaluate(fn,args);
    const result={value:out.v,dx:out.d?.[0]??zero(fn.ret)};
    if(n===2)result.dy=out.d?.[1]??zero(fn.ret);
    // The gradient of a potential is an ordinary scalar or vector WL function.
    // Its checked body goes back through this same differentiator to give
    // the tangent used by every incident node, including imported laws.
    if(fn.decl.equation.potential){
      jet.equation.guards=guards;
      body.push(ret(n===1?result.dx:invoke('vec2',result.dx,result.dy)));
      return {module:fn.mod.name,name:fn.name,dimension:n,strategy:'potential gradient',gradient:jet.name};
    }
    const {traces,sample}=fn.decl.equation;
    for(const trace of traces??[])explainDerivative(body,result,trace);
    if(traces?.length&&sample){
      // Keep the public _eval Jet stable. Only a law used on an edge has
      // this checked projection, with one straight-line computation.
      const conditions=[],seen=new Set();
      for(const {kind,args,predicate} of guards){
        const key=kind+':'+args.map(x=>x.name??x.v).join(',');
        if(!predicate&&seen.has(key))continue;
        seen.add(key);
        const vars=structuredClone(args),x=vars[0];
        if(predicate)conditions.push({...invoke(predicate.name,...vars),predicate});
        else if(kind==='finite')conditions.push(bin('<=',invoke('abs',x),num(3.4028234663852886e38)));
        else conditions.push(bin(kind==='log'?'>':kind==='sqrt'?'>=':'!=',x,num(0)));
      }
      const valid=conditions.reduce((a,b)=>bin('&&',a,b),{k:'bool',v:true,sp});
      sample.body.body.push(...structuredClone(body),ret(value('Response',{...structuredClone(result),valid})));
    }
    body.push(ret(value('Jet',result)));
    if(fn.decl.equation.derivativeOf)
      return {module:fn.mod.name,name:fn.name,dimension:n,strategy:'potential curvature',derivativeOf:fn.decl.equation.derivativeOf};


    // Project the primal SSA onto coefficients in ascending degree. Walk
    // only dependencies of the returned value, never derivative temporaries.
    // A denominator must be independent of the unknown. No degree truncation.
    function polynomial(){
      const defs=new Map(body.filter(x=>x.k==='let').map(x=>[x.name,x.e]));
      const vars=new Map([['_p0',[null,num(1)]]]);
      const program=roots.body.body;
      const unsupported=Symbol();
      let id=0;
      function save(e){
        if(!e||e.k==='name'||e.k==='float')return e;
        const k='_coefficient'+id++;
        program.push(local(k,e));
        return name(k);
      }
      const poly=(fn,...xs)=>invoke(member(name(polynomials),fn),...xs);
      function guarded(op,a,b){
        if(!a||!b)return sum(a,b,op);
        if((op==='*'||op==='/')&&b.k==='float'&&b.v===1)return a;
        if(op==='*'&&a.k==='float'&&a.v===1)return b;
        const check=op==='*'?poly('cleanProduct',a,b):op==='/'?poly('cleanDivision',a,b):
          poly('cleanSum',a,op==='-'?neg(b):b);
        const unresolved={k:'struct',name:member(name(polynomials),'Roots'),sp,fields:[]};
        program.push({k:'if',c:{k:'un',op:'!',a:check,sp},a:block(sp,[ret(unresolved)]),sp});
        return save(bin(op,a,b));
      }
      function expand(e){
        if(branches)throw unsupported;
        if(e.k==='float')return [e];
        if(e.k==='name'){
          if(vars.has(e.name))return vars.get(e.name);
          if(!defs.has(e.name))return [name(e.name)];
          const parts=expand(defs.get(e.name)).map(save);
          vars.set(e.name,parts);
          return parts;
        }
        if(e.k==='un')return expand(e.a).map(t=>t&&neg(t));
        if(e.k==='bin'){
          const a=expand(e.a),b=expand(e.b);
          // Independent subexpressions have the author's ordinary f32
          // semantics. Moving the unknown must not silently round a
          // new coefficient across a discriminant boundary.
          if(a.length===1&&b.length===1)return [bin(e.op,a[0],b[0])];
          if(e.op==='*'){
            if(a.length+b.length>5)throw unsupported;
            const c=Array(a.length+b.length-1).fill(null);
            for(const [i,x] of a.entries())if(x)for(const [j,y] of b.entries())if(y)
              c[i+j]=guarded('+',c[i+j],guarded('*',x,y));
            return c;
          }
          if(e.op==='/'){
            if(b.length!==1)throw unsupported;
            return a.map(x=>x&&guarded('/',x,b[0]));
          }
          return Array.from({length:Math.max(a.length,b.length)},(_,i)=>guarded(e.op,a[i],b[i]));
        }
        function independent(x){
          const a=expand(x);
          if(a.length!==1)throw unsupported;
          return a[0];
        }
        if(e.k==='call')return [invoke(e.f.name,...e.args.map(independent))];
        if(e.k==='member')return [member(independent(e.a),e.name)];
        throw unsupported;
      }
      // Find an explicit local origin in the primal DAG. In (x-c)^2,
      // c*c can round before the roots are even classified. Translate
      // the unknown first and keep the displacement local throughout.
      function shift(){
        const seen=new Set();
        function locate(e){
          if(!e||seen.has(e))return;
          seen.add(e);
          if(e.k==='name')return locate(defs.get(e.name));
          if(e.k==='bin'&&(e.op==='-'||e.op==='+')&&e.a.k==='name'&&e.a.name==='_p0'){
            const other=expand(e.b);
            if(other.length===1)return {arg:e.b,subtract:e.op==='-'};
          }
          return locate(e.a)??locate(e.b);
        }
        // Independence analysis must not leak its provisional coefficients.
        const candidate=locate(out.v);
        program.length=0;vars.clear();id=0;
        return candidate;
      }
      try{
        // Retain the original parameter expression, never a temporary
        // belonging to the exploratory pass.
        const source=shift();
        vars.set('_p0',[null,num(1)]);
        const offset=source?expand(source.arg)[0]:null;
        const origin=source?save(source.subtract?offset:neg(offset)):null;
        if(origin)vars.set('_p0',[origin,num(1)]);
        const p=expand(out.v);
        const c=invoke('vec4',...[0,1,2,3].map(i=>p[i]??num(0)));
        const result=poly('real',c);
        program.push(ret(origin?poly('translate',result,origin):result));
        return p.length-1;
      }catch(e){
        if(e!==unsupported)throw e;
        // Keep this signature available to give an error at the call site.
        // An unsupported projection must never dispatch to a polynomial.
        roots.unsupportedRoots=true;
        program.length=0;
        program.push(ret({k:'struct',name:member(name(polynomials),'Roots'),sp,
          fields:[['points',invoke('vec3',num(0))],['count',int(0)],['status',int(3)]]
            .map(([name,value])=>({name,sp,value}))}));
      }
    }
    const degree=roots?polynomial():undefined;

    const max=out.degree<2?1:budget;
    const at=(point,it)=>invoke(std('step'+n),point,invoke(jet.name,point,...jet.params.slice(1).map(p=>name(p.name))),
      name('_tolerance'),it);
    const done=step=>({k:'if',c:bin('!=',member(step,'status'),std('CONTINUE')),a:block(sp,[ret(step)]),sp});
    const start=name('_p0'),point=name('_point'),step=name('_step'),last=name('_last');
    const ss=solver.body.body;
    if(max===1){
      ss.push(local('_step',at(start,int(0))),done(step),local('_point',member(step,'point')));
    }else{
      ss.push(local('_point',start,true),{k:'for',equationLoop:true,name:'_iteration',nsp:sp,lo:int(0),hi:int(max),sp,
        body:block(sp,[local('_step',at(point,name('_iteration'))),done(step),
          {k:'assign',op:'=',target:point,e:member(step,'point'),sp}])});
    }
    ss.push(local('_last',at(point,int(max))),done(last),
      ret(value('Root',{point,residual:member(last,'residual'),det:member(last,'det'),
        status:std('LIMIT'),iterations:int(max)})));
    if(search){
      const lo=name('_lo'),hi=name('_hi'),eps=name('_tolerance'),trials=name('_trials');
      const list=name('_list'),q=name('_candidate');
      const first=invoke(std('proposal'),list,lo,hi);
      const guess=name('_guess'),offset=name('_offset');
      const args=()=>jet.params.slice(1).map(p=>name(p.name));
      const alternate=invoke(std('partner'),list,lo,hi,offset,invoke(jet.name,offset,...args()),guess);
      const probes=out.degree<2?[]:[local('_guess',first,true),{
        k:'if',c:bin('==',member(list,'probe'),int(2)),sp,
        a:block(sp,[local('_offset',invoke(std('offsetProbe'),list,lo,hi)),
          {k:'assign',op:'=',target:guess,e:alternate,sp}])}];
      const update=invoke(solver.name,out.degree<2?first:guess,eps,...args());
      const next=invoke(std('admit'),list,q,lo,hi,eps);
      // An affine map needs one proposal. A nonlinear map retains the
      // caller's explicit trial budget, including all branch proposals.
      search.body.body.push(local('_list',invoke(std('beginSearch'),lo,hi,eps,trials),true),
        {k:'if',c:bin('==',member(list,'status'),std('INVALID')),a:block(sp,[ret(list)]),sp},
        {k:'for',name:'_trial',nsp:sp,lo:int(0),hi:out.degree<2?int(1):trials,sp,
          body:block(sp,[...probes,local('_candidate',update),{k:'assign',op:'=',target:list,e:next,sp}])},
        ret(list));
    }
    return {module:fn.mod.name,name:fn.name,dimension:n,strategy:out.degree<2?'affine':'newton',updates:max,...(branches?{branches}:{}),
      ...(degree!==undefined?{polynomialDegree:degree}:{})};
  }catch(e){if(e!==bad)throw e;}
}
