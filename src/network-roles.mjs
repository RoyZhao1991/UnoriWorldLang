// Determine membership before retention allocates histories. Generated calls
// subsequently go through the ordinary type, purity and effect checker.
// Role identity here is the actual struct declaration in a module instance,
// never its spelling, its layout, or a choice made from the observed outputs.
export function inferBodies(d,owner,bad){
  const env=d.rows.filter(r=>r.kind==='environment');
  if(env.length!==1||d.rows.some(r=>r.kind==='body'))return;
  const room=d.params.find(p=>p.name===env[0].name);
  if(!room)bad(env[0].sp,'missing property parameter for '+env[0].name);
  const alias=room.tyx.mod,law=owner?.syms.get(alias)?.target;
  const hint='declare body names explicitly or supply unambiguous public law signatures';
  const reject=(sp,what)=>bad(sp,'cannot infer spatial bodies: '+what,hint);
  if(!law)reject(room.tyx.sp,'environment requires a type from an imported law module');

  function nominal(scope,type){
    if(type?.k!=='tname')return;
    const m=type.mod?scope.syms.get(type.mod)?.target:scope;
    return m?.decls.find(v=>v.k==='struct'&&v.name===type.name&&v.pub);
  }
  const signatures=[];
  function method(name,count){
    const f=law.decls.find(v=>v.name===name&&v.k==='fn'&&v.pub);
    if(!f||f.params.length<count||f.params.slice(count).some(p=>!p.defaultValue))
      reject(env[0].sp,'expected public '+alias+'.'+name+' accepting '+count+' arguments');
    signatures.push(name);
    return f;
  }
  const param=(f,i=0)=>nominal(law,f.params[i].tyx);
  const environment=nominal(owner,room.tyx);
  if(!environment||param(method('reference',1))!==environment)
    reject(room.tyx.sp,'environment type must match the public reference argument');
  const exposed=method('exposed',3),property=param(exposed);
  if(!property)reject(exposed.params[0].sp,'exposed needs a public object type');
  let body=property;
  if(d.rows.some(r=>r.kind==='advance')){
    const project=method('properties',1);
    body=param(project);
    if(!body||nominal(law,project.retx)!==property)
      reject(project.nsp,'properties must project a public object to the type accepted by exposed');
    const capacity=method('capacity',1);
    if(param(capacity)!==body)
      reject(capacity.params[0].sp,'capacity and properties must accept the same object type');
  }
  if(body===environment)reject(room.tyx.sp,'the same type denotes both environment and body');
  const participants=d.params.filter(p=>nominal(owner,p.tyx)===body);
  if(!participants.length)
    reject(env[0].sp,'no parameter has the required object type '+body.name);
  // A lone parameter of the exposed type must not hide a different pair
  // domain. Only a boundary-only library can omit the pair contract.
  if(participants.length>1||law.decls.some(v=>v.pub&&v.name==='between')){
    const pair=method('between',3);
    for(let i=0;i<2;i++)if(param(pair,i)!==property)
      reject(pair.params[i].sp,'both between endpoints must match the object type accepted by exposed');
  }
  // No implicit sorting. Explicit body lists are complete ordered selections,
  // including when more parameters of the selected type exist.
  const type=participants[0].tyx;
  d.bodyInference={type:(type.mod?type.mod+'.':'')+type.name,signatures,order:'parameters'};
  d.rows=[...participants.map(p=>({kind:'body',name:p.name,sp:p.sp})),...d.rows];
}
