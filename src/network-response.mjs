import {sumTerms} from './network-plan.mjs';

// Resolve laws against ordinary module symbols before checking the generated
// program. Only an actual scalar @equation can provide this Jacobian.
export function bindResponses(f,err){
  const seen=new Set();
  for(const {fn,args,guard,origin} of f.decl.responses){
    const imported=fn.k==='member';
    const mod=imported?f.mod.syms.get(fn.a.name)?.target:f.mod;
    const law=mod?.syms.get(fn.name);
    const eq=law?.decl?.equation;
    if(!eq||eq.n!==1||!!eq.potential!==!!origin.potential||imported&&!law.pub||law.params.length!==args.length+1||
       law.params.some(p=>p.ty.name!=='f32')){
      const need=origin.potential?'potential requires a visible scalar @potential':'response requires a visible scalar @equation';
      err('E0471',fn.sp,need+' with a leading f32 difference and '+args.length+' f32 parameters');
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
  const links=edges.map(({name,a,b})=>({name,a,b,kind:'link',expr:input(),sp}));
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
  const {edges,group,loads,values,queries,program,outputs,read,evalValue,requireValue,expression,lowerLaw,number,sp,ret}=ctx;
  const {fixed,unknown}=group;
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
      const gain=requireValue(read(e),2,true);
      const slope=kind==='link'?gain:requireValue(save(program,binary('/',f(1),expression(gain))),3,true);
      inputs.set(name,{slope,shift});
    }
    if(queries.includes(name)){
      const slot=save(program,f(0),true);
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
  const lowDifference=(x,y)=>{
    const d=sub(x,y),z=sub(x,d);
    return add(sub(x,add(d,z)),sub(z,y));
  };
  for(const e of edges){
    const {name,a,b}=e,input=inputs.get(name);
    let delta=sub(point.get(a),point.get(b));
    if(input.shift!==0)delta=sub(delta,expression(input.shift));
    let q;
    if(e.kind==='response'){
      const jet=save(loop,call(input.fn,delta,...input.args));
      loop.push(iff(invalid(member(jet,'valid')),ret(2)));
      const good=binary('&&',binary('>',member(jet,'dx'),f(0)),binary('<=',member(jet,'dx'),f(largest)));
      loop.push(iff(invalid(good),ret(6)));
      slopes.push(member(jet,'dx'));q=member(jet,'value');
    }else{
      slopes.push(expression(input.slope));q=mul(expression(input.slope),delta);
    }
    const current=save(loop,q);
    loop.push(iff(invalid(binary('<=',abs(id(current)),f(largest))),ret(3)));
    if(observed.has(name))loop.push(set(observed.get(name),id(current)));
    const tangent=slopes.at(-1);
    for(const [n,sign] of [[a,'-'],[b,'+']])net.get(n)?.push({current,tangent,delta,sign,a,b,shift:input.shift});
  }
  const plan={strategy:direct?'direct response':'damped Newton with sparse elimination',
    staticGains:false,trialLimit:direct?1:steps};
  if(direct){program.push(...loop);return {residual:0,plan};}
  const rhs=[];
  loop.push(set(norm,f(0)));
  let accurate={k:'bool',v:true,sp},resolved={k:'bool',v:true,sp};
  const plus=(a,b)=>a===0?b:b===0?a:id(save(loop,add(a,b)));
  const minus=(a,b)=>b===0?a:id(save(loop,sub(a,b)));
  for(const n of unknown){
    const amount=loads.get(n),load=expression(amount);
    const terms=amount===0?[]:[load];
    let scale=abs(load),sensitivity=f(0),span=f(0),lost=f(0);
    for(const {sign,current,tangent,delta,a,b,shift} of net.get(n)){
      terms.push(sign==='+'?id(current):{k:'un',op:'-',a:id(current),sp});
      scale=add(scale,abs(id(current)));
      sensitivity=add(sensitivity,tangent);
      span=max(span,abs(delta));
      if(amount!==0){
        // TwoDiff restores the low part of a rounded endpoint difference.
        // A tiny applied source can otherwise disappear into opposing
        // currents even when the rounded balance is exactly zero.
        const x=point.get(a),y=point.get(b);
        let correction=lowDifference(x,y);
        if(shift!==0)correction=add(correction,lowDifference(sub(x,y),expression(shift)));
        lost=add(lost,mul(tangent,abs(correction)));
      }
    }
    const scaleAt=save(loop,scale),width=save(loop,span);
    // Near a flat asymptote even an exact f32 equality can be spurious.
    // Require a half-mantissa margin in the local inverse sensitivity.
    // A zero span at a valid equilibrium needs no nonzero relative scale.
    const margin=binary('>=',mul(sensitivity,id(width)),mul(f(Math.sqrt(unit)),id(scaleAt)));
    resolved=binary('&&',resolved,binary('||',binary('==',id(width),f(0)),margin));
    if(amount!==0)resolved=binary('&&',resolved,binary('||',binary('==',load,f(0)),
      binary('<=',lost,mul(f(Math.sqrt(unit)),abs(load)))));
    const deficit=save(loop,sumTerms(terms,plus,minus));
    loop.push(iff(invalid(binary('<=',abs(id(deficit)),f(largest))),ret(3)));
    loop.push(set(norm,max(id(norm),abs(id(deficit)))));
    rhs.push(id(deficit));
    accurate=binary('&&',accurate,binary('<=',abs(id(deficit)),mul(f(8*unit),id(scaleAt))));
    if(amount!==0)accurate=binary('&&',accurate,binary('||',
      binary('==',load,f(0)),binary('<',abs(id(deficit)),abs(load))));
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
  loop.push(iff(binary('||',binary('!=',id(finish),i(0)),binary('==',id(norm),f(0))),
    iff(invalid(binary('&&',id(valid),id(balanced))),ret(5,norm)),
    set(solved,{k:'bool',v:true,sp}),{k:'break',sp}));
  const retry=unknown.map(n=>set(point.get(n).name,add(mul(f(.5),id(base.get(n))),mul(f(.5),point.get(n)))));
  loop.push(iff(binary('>',id(norm),id(best)),...retry,{k:'continue',sp}));
  const update=save(loop,call(tangent(ctx),...slopes,...rhs));
  loop.push(iff(binary('!=',member(update,'status'),i(0)),ret(5,norm)));
  let small={k:'bool',v:true,sp};
  const scale=[...point.values()].map(abs).reduce(max);
  const tolerance=save(loop,mul(f(8*unit),scale));
  for(const n of unknown)small=binary('&&',small,binary('<=',abs(member(update,n)),id(tolerance)));
  loop.push(iff(binary('&&',id(balanced),small),set(finish,i(1))));
  loop.push(set(best,id(norm)));
  for(const n of unknown){
    loop.push(set(base.get(n),point.get(n)),set(point.get(n).name,add(point.get(n),member(update,n))));
  }
  program.push({k:'for',name:fresh(),nsp:sp,lo:i(0),hi:i(steps),body:block(loop),sp});
  program.push(iff(invalid(id(solved)),ret(5,norm)));
  return {residual:norm,plan};
}
