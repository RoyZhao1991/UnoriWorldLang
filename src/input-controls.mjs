// Input properties describe interaction with a host-owned port. Lower both
// spellings into the same control. Never generate a view, key or clock.
import {checkValue} from '../runtime/values.js';
const properties=['min','max','step','label','unit','readonly','choices','bind'];
const same=(a,b)=>a===b||Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>v===b[i]);
export function validClock(type,bind){
  return bind==='paused'?type==='bool':bind==='index'?['i32','f32'].includes(type):
    type==='f32'&&['elapsed','time','progress','simulation','aspect'].includes(bind);
}
function merge(d,type,fields,at,source,error){
  const f=d.domain.control,refs=d.inputSources;
  for(const [k,v] of Object.entries(fields)){
    const sp=at(k);
    if(!properties.includes(k)){
      if(source==='input')error('E0483',sp,'unknown input property '+k,'use '+properties.join(', '));
      continue;
    }
    if(refs[k]&&!same(f[k],v)){
      error('E0483',sp,'conflicting '+k+' for input '+d.name,'keep one value for the input property',
        [{msg:'other '+k+' declared here',sp:refs[k][0].sp}]);continue;
    }
    (refs[k]??=[]).push({source,sp});f[k]=v;
  }
  const fail=(k,msg,other)=>error('E0483',refs[k].at(-1).sp,msg,null,
    other?[{msg:other+' declared here',sp:refs[other][0].sp}]:[]);
  if('bind' in f&&!validClock(type,f.bind))fail('bind','invalid clock binding or port type');
  const constrained=['choices','min','max','step'].find(k=>k in f);
  if('bind' in f&&constrained)fail('bind','a clock supplies its own domain',constrained);
  if('bind' in f&&f.readonly===false)fail('readonly','a clock binding is read only','bind');
  if('readonly' in f&&typeof f.readonly!=='boolean')fail('readonly','expected a boolean');
  for(const k of ['unit','label'])if(k in f&&typeof f[k]!=='string')fail(k,'expected a string for '+k);
  for(const k of ['min','max','step'])if(k in f){
    if(type==='bool')return fail(k,'a boolean control cannot have '+k);
    try{checkValue(d.name,{type},f[k]);}catch(e){return fail(k,e.message);}
  }
  const stored=v=>type==='f32'&&v!==undefined?Math.fround(v):v;
  if(f.min>f.max)return fail('max','invalid control bounds','min');
  if(f.min<f.max&&stored(f.min)===stored(f.max))return fail('max','bounds round to one f32 value','min');
  if('step' in f&&!(Math.fround(f.step)>0))return fail('step','expected positive step');
  if('choices' in f){
    if(!Array.isArray(f.choices)||!f.choices.length||new Set(f.choices.map(stored)).size!==f.choices.length)
      return fail('choices','expected distinct control choices');
    try{for(const x of f.choices)checkValue(d.name,{type,min:f.min,max:f.max},x);}
    catch(e){return fail('choices',e.message);}
  }
  if(['min','max','choices'].some(k=>k in f)){
    // Initial cells have already been rounded. Compare to stored endpoints.
    // Keep authored decimal values for control stepping and host validation.
    if(d.domain.initial===undefined)return error('E0483',d.e.sp,'bounded input needs a constant initial value');
    try{checkValue(d.name,{type,min:stored(f.min),max:stored(f.max),choices:f.choices?.map(stored)},d.domain.initial);}
    catch(e){error('E0483',d.e.sp,'input initial value '+e.message);}
  }
}
// An array projection is a finite description of host input choices. The
// program may still receive any well-typed raw port value. Never substitute
// a control range for a bounds proof in Wasm or in a shader.
export function projectChoices(s,array,indices,ceval,error){
  const d=s.decl,{value,spans}=d.control,sp=spans.get('choices');
  const fail=(message,help,at=sp)=>error('E0483',at,message,help);
  if(array?.k!=='const'||array.ty.k!=='array')
    return fail('input choices need a constant array','use a scalar array or array.indices');
  const type=s.ty.name;
  if(indices?type!=='i32':array.ty.el!==s.ty)
    return fail(indices?'array indices require an i32 input':
      'expected an array of '+type+' choices, found '+array.ty.name,'use array.indices to select a row');
  // Require an explicit list to bound the size of the expanded metadata
  // by source data, even for extremely large repeat counts.
  const seen=new Set();
  let e=array.decl.e;
  while(e?.ref?.k==='const'&&!seen.has(e.ref)){
    seen.add(e.ref);
    e=e.ref.decl.e;
  }
  if(e?.k!=='array')return fail('input choices need a list of explicit elements');
  if(indices){
    value.choices=e.items.map((_,i)=>i);
    for(const [key,v] of [['min',0],['max',e.items.length-1]])if(!Object.hasOwn(value,key)){
      value[key]=v;spans.set(key,sp);
    }
  }else{
    const choices=[];
    for(const item of e.items){
      let v=ceval(item);
      if(type==='f32'){
        // Literal host metadata keeps the authored decimal until it is
        // written to the f32 port. Preserve that contract through aliases
        // and unary minus. Computed values have only their WL result.
        let src=item,sign=1;
        while(src.ref?.k==='const'||src.k==='un'&&src.op==='-'){
          if(src.ref)src=src.ref.decl.e;
          else{src=src.a;sign=-sign;}
        }
        if(src.k==='float'&&Object.is(Math.fround(sign*src.v),v))v=sign*src.v;
      }
      if(type==='bool'?typeof v!=='boolean':!Number.isFinite(v))
        return fail('input choices need finite compile-time values','use literals or scalar constants',item.sp);
      choices.push(v);
    }
    value.choices=choices;
  }
}
export function declareInput(s,initial,error){
  const d=s.decl,{value,spans}=d.control;
  if(!['bool','i32','f32'].includes(s.ty.name)||d.name in Object.prototype){
    error('E0483',d.sp,'input controls require a named bool, i32 or f32 input');return;
  }
  if(!Object.keys(value).length)error('E0483',spans.get(''),'expected input properties after with');
  const dom=d.domain={initial,keys:[],control:{}};
  d.inputSources={};
  merge(d,s.ty.name,value,k=>spans.get(k),'input',error);
  if(value.bind&&!s.mod.decls.some(d=>d.k==='presentation'))
    error('E0483',spans.get('bind'),'clock binding requires a presentation');
  return dom;
}
export function mergeInput(d,type,controls,story,error){
  if(!d?.inputSources)return;
  const path='controls.'+d.name;
  merge(d,type,controls,k=>story.spans.get(path+'.'+k)??story.spans.get(path)??story.sp,'presentation',error);
}

// Existing control declarations keep their original behavior. An input
// opting into a contract also checks proposals at their authored sites.
export function checkProposal(node,path,inputs,controls,error){
  if(node.kind==='control'&&inputs.get(node.control)?.control){
    const f=controls[node.control];
    if(f.readonly||f.bind)error(path+'.control','read only control '+node.control);
    const min=node.min??f.min??0,max=node.max??f.max??100,step=node.step??f.step??1;
    if(min>max)error(path,'invalid local bounds');
    for(const k of ['min','max','step'])if(k in node){
      if(f.type==='bool'){error(path+'.'+k,'boolean controls have no '+k);continue;}
      if(k==='step'&&!(Math.fround(node[k])>0)){error(path+'.step','expected positive step');continue;}
      try{checkValue(node.control,k==='step'?{type:f.type}:f,node[k]);}
      catch(e){error(path+'.'+k,e.message);}
    }
    if(Array.isArray(f.choices)){
      // Numeric controls are sliders. Check integer proposals in O(choices),
      // including the default bounds, without enumerating the entire interval.
      if(f.type==='i32'&&step>0&&min<=max&&f.choices.filter(v=>v>=min&&v<=max&&(v-min)%step===0).length!==Math.floor((max-min)/step)+1)
        error(path,'slider can propose a disallowed choice','narrow the bounds, adjust the step or use explicit actions');
      if(f.type==='bool'&&f.choices.length<2)error(path,'checkbox cannot propose both values');
    }
  }
  if(node.kind!=='action'||node.actions!=null&&!Array.isArray(node.actions))return;
  for(const [i,a] of (node.actions??[node]).entries()){
    if(a?.action!=='set')continue;
    for(const [name,value] of Object.entries(a.changes??{}))if(inputs.get(name)?.control){
      const at=path+(node.actions?'.actions.'+i:'')+'.changes.'+name;
      const f=controls[name];
      if(f.bind||f.readonly)error(at,'read only control '+name);
      else try{checkValue(name,f,value);}catch(e){error(at,e.message);}
    }
  }
}
