import {blockTangent} from './network-block.mjs';
import {sumTerms} from './network-plan.mjs';

// Resolve laws against ordinary module symbols before checking the generated
// program. Jacobian dimensions follow the declared space of the unknowns.
export function bindResponses(f,err){
  const seen=new Set(),dim=f.decl.network.dimension??1,ty=dim===2?'vec2':'f32';
  for(const {fn,args,guard,origin} of f.decl.responses){
    const imported=fn.k==='member';
    const mod=imported?f.mod.syms.get(fn.a.name)?.target:f.mod;
    const law=mod?.syms.get(fn.name);
    const eq=law?.decl?.equation;
    if(!eq||eq.n!==dim||!!eq.potential!==!!origin.potential||imported&&!law.pub||law.params.length!==args.length+1||
       law.params.some((p,i)=>p.ty.name!==(i?'f32':ty))){
      const need=origin.potential?'potential requires a visible @potential':'response requires a visible @equation';
      err('E0471',fn.sp,need+' with a leading '+ty+' difference and '+args.length+' f32 parameters');
      continue;
    }
    if(!seen.has(law)){
      seen.add(law);
      const name=imported?fn.a.name+'.'+fn.name:fn.name;
      const trace={law:name,parameters:law.params.map(p=>p.name),guard:eq.accepts??null,steps:[]};
      f.decl.network.derivations.push(trace);
      // The second AD pass records both the first derivative and its
      // tangent, using the same operations as the actual execution path.
      const source=eq.potential?eq.jet.equation:eq;
      (source.traces??=[]).push(trace);
    }
    if(eq.accepts){
      delete guard.v;
      Object.assign(guard,{k:'call',f:{...fn,name:eq.accepts},args});
    }
  }
}

// A tangent system has exactly the same graph as the original system.
// Fixed values become zero corrections. Its right hand side is the current
// signed imbalance. Reuse the linear lowerer and its sparse pivot order.
function tangent({name,sp,edges,group,number,helpers,generate,bad}){
  const {fixed,unknown}=group;
  const params=[];
  const input=()=>{
    const name='$a'+params.length;
    params.push({name,sp,tyx:{k:'tname',name:'f32',sp}});
    return name;
  };
  const nodes=fixed.map(name=>({name,fixed:true,expr:0,sp}));
  nodes.push(...unknown.map(name=>({name,fixed:false,sp})));
  const links=edges.map(({name,a,b,allowZero})=>({name,a,b,kind:'link',expr:input(),sp,allowZero}));
  const injections=unknown.map(node=>({node,expr:input(),sp}));
  const fn='$tangent'+number+'_'+name;
  const model={nodes,links,injections,flows:[],queries:unknown,components:[{...group,
    links:links.map(e=>e.name),injections:injections.map((_,i)=>i),outputs:unknown}],
    params:new Map(params.map(p=>[p.name,'f32'])),reserved:new Set()};
  const [type,step]=generate({name:fn,nsp:sp,sp,params,pub:false},model,bad);
  delete step.network;
  helpers.push(type,step);
  return fn;
}

export function emitResponses(ctx){
  const {edges,group,loads,values,queries,program,outputs,coefficient,conditional,evalValue,requireValue,expression,lowerLaw,number,sp,ret}=ctx;
  const {fixed,unknown}=group;
  const {vector,pair}=ctx;
  const steps=64;
  const unit=2**-23;
  const largest=3.4028234663852886e38;
  const id=name=>({k:'name',name,sp});
  const f=v=>({k:'float',v,sp});
  const i=v=>({k:'int',v,sp});
  const member=(name,field)=>({k:'member',a:id(name),name:field,nsp:sp,sp});
  const binary=(op,a,b)=>({k:'bin',op,a,b,sp});
  const add=(a,b)=>binary('+',a,b),sub=(a,b)=>binary('-',a,b),mul=(a,b)=>binary('*',a,b);
  const call=(name,...args)=>({k:'call',f:typeof name==='string'?id(name):name,args,sp});
  const max=(x,y)=>call('max',x,y),abs=x=>call('abs',x);
  const block=body=>({k:'block',body,sp});
  const iff=(c,...body)=>({k:'if',c,a:block(body),b:null,sp});
  const invalid=c=>({k:'un',op:'!',a:c,sp});
  const set=(n,e)=>({k:'assign',target:id(n),op:'=',e,sp});
  let serial=0;
  const fresh=()=>'$n'+number+'v'+serial++;
  function save(list,e,mut=false){
    const name=fresh();
    list.push({k:'let',name,nsp:sp,sp,mut,e});
    return name;
  }
  const lane=(a,name)=>({k:'member',a,name,sp,nsp:sp});
  const and=(a,b)=>binary('&&',a,b);
  const both=(a,check)=>and(check(lane(a,'x')),check(lane(a,'y')));
  const finite=a=>binary('<=',abs(a),f(largest));
  const magnitude=a=>vector?max(abs(lane(a,'x')),abs(lane(a,'y'))):abs(a);
  const validQuantity=a=>vector?both(a,finite):finite(a);
  const fixedPoint=new Map([...values].map(([k,v])=>[k,expression(v)]));
  const base=new Map(),point=new Map(fixedPoint),observed=new Map();
  const inputs=new Map();
  for(const e of edges){
    const {name,kind,offset}=e;
    const shift=offset?evalValue(e.shift,offset.sp):0;
    if(kind==='response'){
      const args=e.args.map(a=>expression(evalValue(a,e.sp)));
      const guard=lowerLaw(e,args);
      program.push(iff(invalid(guard),ret(2)));
      const fn=structuredClone(e.value.f);
      fn.name+=e.potential?'_gradient$sample':'$sample';
      inputs.set(name,{args,fn,shift});
    }else{
      const gain=coefficient(e);
      const slope=kind==='link'?gain:requireValue(save(program,binary('/',f(1),expression(gain))),3,true);
      inputs.set(name,{slope,shift});
    }
    if(queries.includes(name)){
      const slot=save(program,pair(0),true);
      observed.set(name,slot);outputs.set(name,slot);
    }
  }
  for(const [n,v] of values)outputs.set(n,v);
  const loop=[],direct=unknown.length===0;
  const norm=direct?0:save(program,f(0),true);
  let best,solved,finish;
  if(!direct){
    // Start at a real boundary to preserve translation invariance.
    const start=fixedPoint.get(fixed[0]);
    for(const n of unknown){
      const slot=save(program,structuredClone(start),true);
      point.set(n,id(slot));base.set(n,save(program,structuredClone(start),true));
      outputs.set(n,slot);
    }
    best=save(program,f(largest),true);
    finish=save(program,i(0),true);
    solved=save(program,{k:'bool',v:false,sp},true);
  }
  const net=new Map(unknown.map(n=>[n,[]]));
  const slopes=[];
  const activeExtent=(allowZero,gain,value)=>allowZero?
    {k:'ifx',c:binary('>',gain,f(0)),a:value,b:f(0),sp}:value;
  const lowDifference=(x,y)=>{
    const d=sub(x,y),z=sub(x,d);
    return add(sub(x,add(d,z)),sub(z,y));
  };
  for(const e of edges){
    const {name,a,b}=e,input=inputs.get(name);
    let delta=sub(point.get(a),point.get(b));
    if(input.shift!==0)delta=sub(delta,expression(input.shift));
    let q,lower,upper;
    if(e.kind==='response'){
      const jet=save(loop,call(input.fn,delta,...input.args));
      loop.push(iff(invalid(member(jet,'valid')),ret(2)));
      q=member(jet,'value');
      const dx=member(jet,'dx');
      if(vector){
        const dy=member(jet,'dy'),xx=lane(dx,'x'),yx=lane(dx,'y'),xy=lane(dy,'x'),yy=lane(dy,'y');
        // Check the full local Hessian before assembly. Scaling by its
        // largest diagonal keeps the determinant in range. The two
        // mixed partials may differ at the level of floating roundoff.
        const temp=e=>id(save(loop,e));
        const positive=x=>binary('>',x,f(0));
        loop.push(iff(invalid(and(and(both(dx,finite),both(dy,finite)),and(positive(xx),positive(yy)))),ret(6)));
        const scale=temp(max(xx,yy));
        loop.push(iff(invalid(binary('<=',abs(sub(xy,yx)),mul(f(8*unit),scale))),ret(6)));
        const cross=temp(add(mul(f(.5),xy),mul(f(.5),yx)));
        const scaled=a=>temp(binary('/',a,scale));
        const ax=scaled(xx),ay=scaled(yy),c=scaled(cross);
        const det=temp(sub(mul(ax,ay),mul(c,c)));
        loop.push(iff(invalid(positive(det)),ret(6)));
        slopes.push(call('vec4',xx,cross,cross,yy));
        // det / trace bounds the smaller eigenvalue from below. The
        // infinity norm bounds amplification of endpoint rounding.
        lower=mul(scale,binary('/',det,add(ax,ay)));
        upper=add(scale,abs(cross));
      }else{
        loop.push(iff(invalid(and(binary('>',dx,f(0)),binary('<=',dx,f(largest)))),ret(6)));
        slopes.push(dx);lower=upper=dx;
      }
    }else{
      lower=upper=expression(input.slope);
      slopes.push(vector?call('vec4',lower,f(0),f(0),lower):lower);
      q=mul(lower,delta);
    }
    const current=save(loop,q);
    loop.push(iff(invalid(validQuantity(id(current))),ret(3)));
    if(observed.has(name))loop.push(set(observed.get(name),id(current)));
    // An inactive edge contributes no distance to the inverse sensitivity
    // check. Keep its checked flow, including its sign for a reversed probe.
    const span=activeExtent(e.allowZero,lower,delta);
    for(const [n,sign] of [[a,'-'],[b,'+']])net.get(n)?.push({current,lower,upper,delta:span,sign,a,b,shift:input.shift,allowZero:e.allowZero});
  }
  const plan={strategy:direct?'direct response':vector?'damped Newton with coupled sparse elimination':'damped Newton with sparse elimination',
    staticGains:false,trialLimit:direct?1:steps};
  if(direct){program.push(...loop);return {residual:0,plan};}
  const rhs=[];
  loop.push(set(norm,f(0)));
  let accurate={k:'bool',v:true,sp},resolved={k:'bool',v:true,sp};
  const plus=(a,b)=>a===0?b:b===0?a:id(save(loop,add(a,b)));
  const minus=(a,b)=>b===0?a:id(save(loop,sub(a,b)));
  for(const n of unknown){
    const amount=loads.get(n),load=pair(amount);
    const terms=amount===0?[]:[load];
    let scale=magnitude(load),sensitivity=f(0),span=f(0),lost=f(0);
    for(const {sign,current,lower,upper,delta,a,b,shift} of net.get(n)){
      terms.push(sign==='+'?id(current):{k:'un',op:'-',a:id(current),sp});
      scale=add(scale,magnitude(id(current)));
      sensitivity=add(sensitivity,lower);
      span=max(span,magnitude(delta));
      if(amount!==0){
        // TwoDiff restores the low part of a rounded endpoint difference.
        // A tiny applied source can otherwise disappear into opposing
        // currents even when the rounded balance is exactly zero.
        const x=point.get(a),y=point.get(b);
        let correction=lowDifference(x,y);
        if(shift!==0)correction=add(correction,lowDifference(sub(x,y),expression(shift)));
        lost=add(lost,mul(upper,magnitude(correction)));
      }
    }
    const scaleAt=save(loop,scale),width=save(loop,span);
    // Near a flat asymptote even an exact f32 equality can be spurious.
    // Require a half-mantissa margin in the local inverse sensitivity.
    // A zero span at a valid equilibrium needs no nonzero relative scale.
    const margin=binary('>=',mul(sensitivity,id(width)),mul(f(Math.sqrt(unit)),id(scaleAt)));
    resolved=binary('&&',resolved,binary('||',binary('==',id(width),f(0)),margin));
    if(amount!==0)resolved=binary('&&',resolved,binary('||',binary('==',vector?magnitude(load):load,f(0)),
      binary('<=',lost,mul(f(Math.sqrt(unit)),magnitude(load)))));
    const deficit=save(loop,sumTerms(terms,plus,minus));
    loop.push(iff(invalid(validQuantity(id(deficit))),ret(3)));
    const error=magnitude(id(deficit));
    loop.push(set(norm,max(id(norm),error)));
    rhs.push(id(deficit));
    accurate=and(accurate,binary('<=',error,mul(f(8*unit),id(scaleAt))));
    // A large force in one axis cannot mask complete loss of the other.
    if(amount!==0)for(const axis of vector?['x','y']:[null]){
      const requested=axis?lane(load,axis):load;
      const missed=axis?abs(lane(id(deficit),axis)):error;
      accurate=and(accurate,binary('||',binary('==',requested,f(0)),binary('<',missed,abs(requested))));
    }
  }
  // The first correction below the positional roundoff bound can
  // still change a representable point. Evaluate that correction once.
  // Revert and re-evaluate the prior solution if its residual was better,
  // so returned potentials and currents always belong to the same iterate.
  const valid=save(loop,resolved),balanced=save(loop,accurate);
  const rejectLast=binary('||',binary('>',id(norm),id(best)),
    invalid(binary('&&',id(valid),id(balanced))));
  loop.push(iff(binary('&&',binary('==',id(finish),i(1)),rejectLast),
    ...unknown.map(n=>set(point.get(n).name,id(base.get(n)))),
    set(finish,i(2)),{k:'continue',sp}));
  // A floating component can start at exactly zero residual. Require
  // the first tangent factorization even then. Inferred gains are fixed
  // for this solve and every nonlinear tangent is strictly positive, so
  // a later iterate cannot lose a structural path to a reference.
  const trial=conditional?fresh():null;
  const done=binary('||',binary('!=',id(finish),i(0)),binary('==',id(norm),f(0)));
  const finishStep=()=>[iff(invalid(binary('&&',id(valid),id(balanced))),ret(5,norm)),
    set(solved,{k:'bool',v:true,sp}),{k:'break',sp}];
  loop.push(iff(conditional?and(binary('!=',id(trial),i(0)),done):done,...finishStep()));
  const retry=unknown.map(n=>set(point.get(n).name,add(mul(f(.5),id(base.get(n))),mul(f(.5),point.get(n)))));
  loop.push(iff(binary('>',id(norm),id(best)),...retry,{k:'continue',sp}));
  const update=save(loop,call(vector?blockTangent(ctx):tangent(ctx),...slopes,...rhs));
  if(conditional){
    loop.push(iff(binary('==',member(update,'status'),i(11)),ret(11)),
      iff(binary('==',member(update,'status'),i(3)),ret(3)));
    plan.anchoring='first tangent, including zero initial imbalance';
  }
  loop.push(iff(binary('!=',member(update,'status'),i(0)),ret(5,norm)));
  if(conditional)loop.push(iff(binary('==',id(norm),f(0)),...finishStep()));
  let small={k:'bool',v:true,sp};
  for(const axis of vector?['x','y']:[null]){
    const component=a=>abs(axis?lane(a,axis):a);
    const allowance=s=>save(loop,mul(f(8*unit),s));
    const common=conditional?null:allowance([...point.values()].map(component).reduce(max));
    for(const n of unknown){
      let tolerance=common;
      if(conditional){
        // A disabled or separated neighbor must not coarsen the stopping
        // criterion just because it sits at a large unrelated potential.
        let scale=component(point.get(n));
        for(const {a,b,lower,allowZero} of net.get(n)){
          const value=component(point.get(a===n?b:a));
          scale=max(scale,activeExtent(allowZero,lower,value));
        }
        tolerance=allowance(scale);
      }
      small=and(small,binary('<=',component(member(update,n)),id(tolerance)));
    }
  }
  loop.push(iff(binary('&&',id(balanced),small),set(finish,i(1))));
  loop.push(set(best,id(norm)));
  for(const n of unknown){
    loop.push(set(base.get(n),point.get(n)),set(point.get(n).name,add(point.get(n),member(update,n))));
  }
  program.push({k:'for',name:trial??fresh(),nsp:sp,lo:i(0),hi:i(steps),body:block(loop),sp});
  program.push(iff(invalid(id(solved)),ret(5,norm)));
  return {residual:norm,plan};
}
