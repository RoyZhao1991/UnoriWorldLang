// Spatial inference is parametric over a checked WL law library. The
// environment type supplies the module. Nothing here names a material,
// a work, a contact axis or a particular equation for a transfer.
import {storedArgument} from './network-retain.mjs';
import {sumTerms} from './network-plan.mjs';

const spatial=new Set(['body','environment','advance','probe','rule','override']);
const key=(a,b)=>a<b?a+'|'+b:b+'|'+a;
export function inferRelations(d,bad,describePolicy){
  if(!d.rows.some(r=>spatial.has(r.kind)))return null;
  const bodies=d.rows.filter(r=>r.kind==='body'),env=d.rows.filter(r=>r.kind==='environment');
  if(!bodies.length||env.length!==1)
    bad(d.nsp,'spatial inference needs bodies and exactly one environment','declare body names and one environment with their typed parameters');
  if(d.valueType&&d.valueType.name!=='f32')bad(d.nsp,'spatial transfer requires scalar unknowns');
  const rows=d.rows.filter(r=>!spatial.has(r.kind)),all=[...bodies,...env];
  if(bodies.length*(bodies.length+1)/2>512)bad(d.nsp,'spatial candidate graph exceeds 512 links','partition at known boundary conditions');
  const names=new Set(),params=new Map(d.params.map(p=>[p.name,p]));
  for(const r of all){
    if(names.has(r.name))bad(r.sp,'duplicate spatial object '+r.name);
    names.add(r.name);
    if(!params.has(r.name))bad(r.sp,'missing property parameter for '+r.name);
  }
  const steps=d.rows.filter(r=>r.kind==='advance'),step=steps[0];
  if(steps.length>1)bad(steps[1].sp,'duplicate advance statement','one step size applies to the whole connected system');
  if(step){
    if(params.get(step.name)?.tyx.name!=='f32')bad(step.sp,'advance requires a named f32 time step in seconds');
    const queries=rows.filter(r=>r.kind==='solve');
    for(const {name} of bodies)if(queries.some(q=>q.name===name)){
      const clash=queries.find(q=>q.name===name+'_carry');
      if(clash)bad(clash.sp,'reserved compensation field '+clash.name);
    }
  }
  const room=env[0].name,mod=params.get(room).tyx.mod;
  if(!mod)bad(env[0].sp,'environment requires a type from a law module','use an imported environment type with reference, between and exposed functions');
  const policies=new Map(),observed=[];
  for(const r of d.rows){
    if(r.kind==='response'||r.kind==='potential'){
      if(step)bad(r.sp,'nonlinear spatial connections require a steady network','remove advance or separate the nonlinear response');
      if(names.has(r.a)&&names.has(r.b))
        bad(r.sp,'explicit '+r.kind+' conflicts with an inferred interaction','do not define a second transfer on the same spatial pair');
    }
    if(r.kind==='probe'||r.kind==='rule'||r.kind==='override'){
      if(r.a===r.b||!names.has(r.a)||!names.has(r.b))
        bad(r.sp,r.kind+' needs two different declared spatial objects');
      const id=key(r.a,r.b),pair=policies.get(id)??{};
      if(pair[r.kind])bad(r.sp,'conflicting '+r.kind+' on '+r.a+' and '+r.b,
        'combine alternatives in one expression so that only one choice is active');
      pair[r.kind]=r;policies.set(id,pair);
      if(r.kind==='probe'){
        if(!rows.some(t=>t.kind==='solve'&&t.name===r.name))bad(r.sp,'add '+r.name+' to solve or remove the unused probe');
        if(rows.some(t=>t.kind==='solve'&&t.name===r.name+'_info'))
          bad(r.sp,'reserved observation field '+r.name+'_info');
      }
    }
    if((r.kind==='link'||r.kind==='resistance')&&names.has(r.a)&&names.has(r.b))
      bad(r.sp,'explicit link conflicts with an inferred interaction','use override for replacement or rule for local composition');
  }
  const sp=d.nsp;
  const id=(name,at=sp)=>({k:'name',name,sp:at});
  const member=(base,name,at=sp)=>({k:'member',a:id(base,at),name,nsp:at,sp:at});
  const call=(fn,args,at)=>({k:'call',f:member(mod,fn,at),args,sp:at});
  const prelude=[],candidates=[],fields=[],validations=[],seen=new Map();
  const covered=new Map(bodies.map(b=>[b.name,[]]));
  let serial=0;
  function bind(e,at){
    const name='$field'+serial++;
    prelude.push({k:'let',name,nsp:at,sp:at,mut:false,e});
    return name;
  }
  const total=(terms,at)=>{
    const op=k=>(a,b)=>!b?a:!a&&k==='+'?b:id(bind({k:'bin',op:k,a,b,sp:at},at));
    return sumTerms(terms,op('+'),op('-'))||{k:'float',v:0,sp:at};
  };
  // Per-step material state is separate from the inputs to spatial
  // relations. The law library defines this projection in ordinary WL.
  const material=new Map(),history=new Map();
  if(step)for(const {name,sp:at} of bodies){
    const get=fn=>call(fn,[id(name,at)],at);
    material.set(name,bind(get('properties'),at));
    history.set(name,{capacity:get('capacity'),
      previous:d.retaining?storedArgument(name,false,at):get('previous'),
      carry:d.retaining?storedArgument(name,true,at):get('carry')});
  }
  const bodyArg=a=>id(material.get(a)??a);
  const ref=call('reference',[id(room)],env[0].sp);
  rows.push({kind:'fixed',sp:env[0].sp,name:room,value:ref});
  for(const body of bodies)rows.push({kind:'node',sp:body.sp,name:body.name});
  function connect(a,b,boundary,at){
    const {probe,rule,override}=policies.get(key(a,b))??{};
    const ordinal=candidates.length;
    // A probe can reverse the observed flow but never pick a different
    // physical kernel or add a link. Candidate order follows body order.
    const x=probe?.a??a,y=probe?.b??b;
    const property=call(boundary?'surfaceProperties':'jointProperties',[id(room)],at);
    const args=boundary?[bodyArg(a),property,total(covered.get(a),at)]:[bodyArg(a),bodyArg(b),property];
    const rel=call(boundary?'exposed':'between',args,at);
    rel.relation={network:d.name,a,b,index:ordinal};
    const initial=bind(rel,at);
    if(!boundary){
      covered.get(a).push(member(initial,'area'));
      covered.get(b).push(member(initial,'area'));
    }
    let final=initial;
    if(rule||override){
      const choice=r=>r?structuredClone(r.value):call('inherit',[],at);
      final=bind(call('resolve',[id(initial),choice(rule),choice(override)],override?.sp??rule.sp),at);
    }
    validations.push(member(final,'status'));
    const name=probe?.name??'$exchange'+ordinal;
    if(probe){
      const info=name+'_info';
      if(seen.has(info))bad(probe.sp,'duplicate observation '+info);
      seen.set(info,true);
      fields.push({name:info,sp:probe.sp,tyx:{k:'relationResult',name:boundary?'exposed':'between',mod,sp:probe.sp}});
      observed.push({name:info,sp:probe.sp,value:!boundary&&x!==a?
        call('reverse',[id(final)],probe.sp):id(final)});
    }
    const gain=member(final,'gain');
    const reads=new Set(boundary?[a,room]:[a,b,room]);
    function policy(r){
      if(!r)return 'inherit()';
      const v=describePolicy(r.value);
      for(const p of v.reads)reads.add(p);
      return v.label;
    }
    const props=x=>step?'properties('+x+')':x;
    const automatic=boundary?'exposed('+props(a)+', surfaceProperties('+room+'), covered('+a+'))':
      'between('+props(a)+', '+props(b)+', jointProperties('+room+'))';
    const label=(rule||override?'resolve('+automatic+', '+policy(rule)+', '+policy(override)+')':automatic)+'.gain';
    rows.push({kind:'link',name,a:x,b:y,sp:at,asp:at,bsp:at,value:gain,allowZero:true,
      spatial:{native:gain,label,reads:[...reads]}});
    candidates.push({a,b,from:x,to:y,name,boundary,probe:probe?.name??null,
      priority:[...(override?['override']:[]),...(rule?['rule']:[]),'inferred','default']});
  }
  for(let i=0;i<bodies.length;i++)for(let j=i+1;j<bodies.length;j++)
    connect(bodies[i].name,bodies[j].name,false,bodies[i].sp);
  for(const b of bodies)connect(b.name,room,true,b.sp);
  const meta={environment:room,module:mod,bodies:bodies.map(b=>b.name),candidates};
  if(d.bodyInference)meta.bodyInference=d.bodyInference;
  if(step)meta.advance={seconds:step.name,method:'backward Euler',capacity:'capacity',previous:'previous',carry:'carry'};
  return {rows,fields,observed,prelude,validations,meta,history};
}
