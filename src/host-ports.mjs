import {T} from './types.mjs';

const allowed=new Set([T.f32,T.i32,T.bool,T.vec2,T.vec3,T.vec4]);

// One checked view per public name. Only state symbols own memory. A
// projected name is never installed as a second variable in WL scope.
export function hostPorts(main,states,stateType,error){
  const ports=[],seen=new Map();
  for(const state of states){
    const {decl,mod}=state,mode=decl.port;
    if(!mode)continue;
    const ty=stateType(state);
    const rows=mode==='output'&&ty.k==='array'&&decl.rowKeys;
    const el=rows?ty.el:ty;
    if(mod!==main||!allowed.has(el)){
      error('E0232',state.sp,'host ports need a scalar or vector in the main module',
        'for multiple outputs give each scalar or vector row a unique public name');
      continue;
    }
    const add=(name,sp,index)=>ports.push({name,sp,index,state,decl,mode,type:el.name,words:el.words});
    if(!rows){add(state.name,state.sp);continue;}
    for(const [index,{name,sp}] of rows.entries()){
      const other=main.syms.get(name);
      const prior=other?.sp??seen.get(name);
      if(prior||name in Object.prototype){
        error('E0488',sp,'output row name '+name+' is already in use or reserved',
          'choose a distinct public name',prior?[{msg:'conflicting declaration',sp:prior}]:[]);
        continue;
      }
      seen.set(name,sp);
      add(name,sp,index);
    }
  }
  return ports;
}

export function bindPorts(meta,ports){
  if(!ports.length)return;
  let groups;
  meta.ports=ports.map(({state,name,mode,type,words,index})=>{
    const prefix=state.mod.name+'.',key=prefix+name;
    if(index!==undefined){
      const base=prefix+state.name;
      groups??=new Map();
      if(!groups.has(base))groups.set(base,[]);
      groups.get(base).push([key,{addr:meta.state[base].addr+index*words*4,words,type}]);
    }
    return {name,key,mode};
  });
  if(groups)meta.state=Object.fromEntries(Object.entries(meta.state).flatMap(pair=>groups.get(pair[0])??[pair]));
}
