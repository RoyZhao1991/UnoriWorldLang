// Retention is an explicit effect at the call boundary. The solver still
// accepts immutable arguments, is checked as pure and never sees state.
// Generated private names cannot alias an author binding in any module.
export function retention(d,decls,bad){
  const initial=d.rows.filter(r=>r.kind==='retain');
  const outputs=d.rows.filter(r=>r.kind==='publish');
  if(!initial.length){
    if(outputs.length)bad(outputs[0].sp,'publish requires retain for an atomic update');
    return null;
  }
  if(!d.rows.some(r=>r.kind==='advance'))bad(initial[0].sp,'retain requires advance and a time step');
  const bodies=d.rows.filter(r=>r.kind==='body');
  const queries=d.rows.filter(r=>r.kind==='solve').map(r=>r.name);
  if(!queries.length)bad(d.nsp,'missing network query','end the network with solve and a list of observations');
  const slots=new Map();
  const reset=d.name+'_reset',from=d.name+'_from';
  if(decls.some(v=>v.name===from))bad(d.nsp,'reserved replacement function '+from);
  const bindings=new Map();
  for(const r of outputs){
    const target=decls.find(t=>t.name===r.name);
    if(target?.k!=='state'||target.port==='input'||d.params.some(p=>p.name===r.name))
      bad(r.sp,'publish needs an unshadowed state or output, found '+r.name);
    if(bindings.has(r.name)||decls.some(t=>t!==d&&t.k==='network'&&t.rows.some(s=>s.kind==='publish'&&s.name===r.name)))
      bad(r.sp,'conflicting publication of '+r.name,'choose one owner for this binding');
    // A publication is a projection, not a callback. Restrict vector
    // construction to result fields to keep every commit non-trapping.
    const project=e=>{
      const path=[];
      while(e.k==='member'){path.unshift(e.name);e=e.a;}
      if(e.k!=='name')bad(r.sp,'publish expects a result field','use a direct field, a probe member, or pack fields as a vector');
      return [e.name,...path];
    };
    const v=r.value;
    const pack=v.k==='call'&&v.f.k==='name'&&['vec2','vec3','vec4'].includes(v.f.name)?v.f.name:null;
    const paths=pack?v.args.map(project):[project(v)];
    const source=paths.map(p=>p.join('.')).join(', ');
    bindings.set(r.name,{target,paths,pack,label:pack?pack+'('+source+')':source,at:r.sp});
  }
  if(decls.some(v=>v.name===reset))bad(d.nsp,'reserved reset function '+reset,'rename this network or the conflicting declaration');
  for(const r of initial){
    if(!bodies.some(b=>b.name===r.name))bad(r.sp,'retain requires a declared body, found '+r.name);
    if(slots.has(r.name))bad(r.sp,'conflicting initial states for '+r.name,'declare a single initial value per body');
    slots.set(r.name,r);
  }
  const rows=d.rows.filter(r=>r.kind!=='retain'&&r.kind!=='publish');
  const clock=rows.find(r=>r.kind==='advance'&&r.name==='tick'&&!d.params.some(p=>p.name==='tick'));
  const params=d.params.slice();
  if(clock){
    // A clock operand must not shadow a same-named constant, nor expose
    // itself to an injection, rule, boundary or author-supplied law.
    const name='$tick$seconds';
    rows[rows.indexOf(clock)]={...clock,name};
    params.push({name,sp:clock.sp,nsp:clock.sp,tyx:{k:'tname',name:'f32',sp:clock.sp}});
  }
  for(const b of bodies){
    if(!slots.has(b.name))bad(b.sp,'missing initial state for '+b.name,'supply retain '+b.name+' = <initial value>');
    // Hidden states evolve even if only a single probe is requested.
    if(!queries.includes(b.name))rows.push({...b,kind:'solve'});
  }
  return {source:{...d,params,rows,retaining:true},slots,reset,from,queries,bindings,clock};
}

export function storedArgument(name,low,sp){
  return {k:'name',name:(low?'$lo$':'$hi$')+name,sp};
}

export function wrapRetained(declarations,retained){
  const {source:d,slots,reset,from,queries,bindings,clock}=retained;
  const kernel=declarations.at(-1),sp=d.nsp;
  const id=(name,sp=d.nsp)=>({k:'name',name,sp});
  const block=body=>({k:'block',body,sp});
  const pub=(name,params,retx,body)=>({k:'fn',name,params,retx,body:block(body),pub:d.pub,attrs:{},nsp:sp,sp});
  const read=name=>({k:'member',a:id('$solution'),name,nsp:sp,sp});
  const generated=[],commit=[],clear=[];
  const params=structuredClone(kernel.params);
  if(clock)params.pop();
  const args=params.map(p=>id(p.name,p.sp));
  if(clock)args.push({k:'call',f:id('$tick_seconds',clock.sp),args:[],sp:clock.sp});
  const seedArgs=structuredClone(args);
  const seedName=name=>'$initial$'+name;
  const seeds=Array.from(slots,([name,r])=>({name:seedName(name),sp:r.sp,nsp:r.sp,tyx:{k:'tname',name:'f32',sp:r.sp}}));
  kernel.name='$step$'+d.name;
  kernel.pub=false;
  kernel.params=kernel.params.slice();
  const memory=kernel.network.spatial.bodies;
  for(const name of memory){
    const row=slots.get(name),at=row.sp;
    for(const low of [false,true]){
      const key=storedArgument(name,low,at).name;
      const field=name+(low?'_carry':'');
      const word='$retain$'+d.name+key;
      const ty=()=>({k:'tname',name:'f32',sp:at});
      const initial=()=>low?{k:'float',v:0,sp:at}:structuredClone(row.value);
      generated.push({k:'state',name:word,pub:false,attrs:{},port:null,nsp:at,sp:at,tyx:ty(),e:initial()});
      kernel.params.push({name:key,sp:at,nsp:at,tyx:ty()});
      args.push(id(word,at));
      seedArgs.push(low?initial():id(seedName(name),at));
      const set=e=>({k:'assign',op:'=',target:id(word,at),e,sp:at});
      commit.push(set(read(field)));
      clear.push(set(initial()));
    }
  }
  for(const [name,{target,paths,pack,at}] of bindings){
    const set=e=>({k:'assign',op:'=',target:id(name,at),e,sp:at});
    const values=paths.map(path=>path.reduce((a,key)=>({k:'member',a,name:key,sp:at,nsp:at}),id('$solution',at)));
    commit.push(set(pack?{k:'call',f:id(pack,at),args:values,sp:at}:values[0]));
    clear.push(set(structuredClone(target.e)));
  }
  const step=(name,parameters,values)=>pub(name,parameters,structuredClone(kernel.retx),[
    {k:'let',name:'$solution',sp,nsp:sp,mut:false,tyx:null,e:{k:'call',f:id(kernel.name),args:values,sp,memo:{network:d.name,entry:name}}},
    {k:'if',sp,c:{k:'bin',op:'==',a:read('status'),b:{k:'int',v:0,sp},sp},a:block(structuredClone(commit)),b:null},
    {k:'return',sp,e:id('$solution')}
  ]);
  if(clock){
    const net=kernel.network,key='$tick$seconds';
    net.spatial.advance.seconds='tick';
    for(const row of net.balances)if(row.storage)row.storage.seconds='tick';
    net.dependencies=net.dependencies.map(n=>n===key?'program.tick_rate':n);
    net.inputs=net.inputs.filter(n=>n!==key);
  }
  kernel.network.retained={bodies:memory.slice(),queries,reset,from,seedOrder:[...slots.keys()],words:2*slots.size,
    clock:clock?'program tick':'explicit seconds',inputs:params.map(p=>p.name),
    publish:Object.fromEntries([...bindings].map(([name,b])=>[name,b.label])),
    scope:'module instance',commit:'status == 0',preserves:'potential'};
  return [...declarations,...generated,step(d.name,params,args),
    step(from,[...structuredClone(params),...seeds],seedArgs),pub(reset,[],null,clear)];
}
