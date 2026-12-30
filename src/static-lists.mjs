import {T} from './types.mjs';

// Syntax for a finite expansion only. Evaluate checked integer operations
// using the ordinary WL constant folder, and pass plain data to the same
// validator as hand-written lists. No stage evaluates generated source.
export function expandLists(d,{source,scalar,ceval,record,ports,error}){
  const stop=Symbol(),spans=new Map(),units=new Map(),views=new Map(),ranges=[];
  for(const port of ports)if(port.index!==undefined){
    if(!views.has(port.state))views.set(port.state,[]);
    views.get(port.state).push(port.name);
  }
  let cells=0,chars=0;
  function bad(site,message,help){
    error('E0489',site.sp,message,help);
    throw stop;
  }
  const literal=v=>({k:'int',v,ty:T.i32});
  function integer(e,loop){
    if(e.k==='name'&&loop&&e.name===loop.name)return loop.cursor;
    if(e.k==='bin'&&['+','-','*','/','%'].includes(e.op))
      return {k:'bin',op:e.op,ty:T.i32,a:integer(e.a,loop),b:integer(e.b,loop)};
    if(e.k==='un'&&e.op==='-')return {k:'un',op:'-',ty:T.i32,a:integer(e.a,loop)};
    if(e.k==='call'&&e.f.k==='name'&&e.f.name==='len'&&e.args.length===1)
      return literal(table(e.args[0],loop,'length',e).ty.n);
    if(['int','name','member'].includes(e.k)){
      if(loop&&e.k==='member'){
        let root=e;
        while(root.k==='member')root=root.a;
        if(root.k==='name'&&root.name===loop.name)bad(root,'the loop index is an i32');
      }
      const v=scalar(e);
      if(Number.isInteger(v))return literal(v);
    }
    bad(e,'expected a static i32 expression','use the loop index, array length or integer constants');
  }
  function value(expr,site){
    const v=ceval(expr);
    if(!Number.isInteger(v))bad(site,'undefined static integer operation');
    return v;
  }
  function table(root,loop,kind,site){
    const base=root.k==='member'?root.a:root;
    if(loop&&base.k==='name'&&base.name===loop.name)bad(root,'the loop index is not an array');
    const s=source(root);
    if(s?.ty?.k!=='array'||!['state','const'].includes(s.k))bad(root,'expected a visible array declaration');
    record(s,kind,site.sp);
    return s;
  }
  // Follow only direct constant aliases and type-checked record values.
  // vals is in declaration order, with omitted fields already filled in.
  function column(s,ref,fields){
    if(s.k!=='const'||!s.decl.e.items)
      bad(ref,'a static list cannot read a live value','use binding(output[index]) or an explicit constant array');
    let type=s.ty.el;
    const indices=fields.map(field=>{
      const index=type.k==='struct'?type.fields.findIndex(f=>f.name===field.name):-1;
      if(index<0)bad(field,'no record field '+field.name+' on '+type.name);
      type=type.fields[index].ty;
      return index;
    });
    if(![T.bool,T.i32,T.f32].includes(type))
      bad(fields.at(-1)??ref,'expected a scalar constant, found '+type.name);
    return i=>{
      let item=s.decl.e.items[i];
      for(const index of indices){
        while(item?.ref?.k==='const')item=item.ref.decl.e;
        if(item?.k!=='struct')bad(item??ref,'expected a constant record initializer at index '+i);
        item=item.vals[index];
      }
      const v=ceval(item);
      if(typeof v!=='boolean'&&!Number.isFinite(v))bad(item??ref,'expected a finite compile-time value at index '+i);
      return v;
    };
  }
  function project(e,loop){
    const call=e.k==='call'&&e.f.k==='name'&&e.args.length===1?e.f.name:null;
    if(call==='format'&&e.args[0].k==='str'){
      const fields=e.args[0].parts.map(p=>{
        if(p.labels||p.precision)bad(p.e,'static formatting expects integer fields');
        if(!p.e)return ()=>p.lit;
        const expr=integer(p.e,loop);
        return ()=>value(expr,p.e);
      });
      return ()=>fields.map(get=>get()).join('');
    }
    const binding=call==='binding',arg=binding?e.args[0]:e;
    const component=binding&&arg.k==='member'?arg:null;
    let x=component?component.a:arg;
    const fields=[];
    if(!binding){
      while(x.k==='member'){fields.push(x);x=x.a;}
      fields.reverse();
    }
    if(x.k!=='index'){
      if(binding)bad(arg,'binding needs an indexed output, optionally with one vector component');
      const expr=integer(e,loop);
      return ()=>value(expr,e);
    }
    const ref=x.a;
    const property=!binding&&ref.k==='member'&&['labels','names','paths'].includes(ref.name)&&!source(ref);
    if(property&&fields.length)bad(fields[0],'a projected name, label or path has no record fields');
    const kind=binding?'binding':property?ref.name:'values';
    const usage=fields.length?'values.'+fields.map(f=>f.name).join('.'):kind;
    const s=table(property?ref.a:ref,loop,usage,e);
    const {rowKeys,rowLabels}=s.decl;
    const names=views.get(s);
    let get;
    if(kind==='paths'||binding){
      if(!names)bad(ref,'expected an output array with named rows');
      let suffix='';
      if(component){
        const n='xyzw'.indexOf(component.name);
        if(component.name.length!==1||n<0||s.ty.el.k!=='vec'||n>=s.ty.el.n)
          bad(component,'invalid output component for '+s.ty.el.name);
        suffix='.'+n;
      }
      get=binding?i=>'{outputs.'+names[i]+suffix+'}':i=>'outputs.'+names[i];
    }else if(kind==='names'&&rowKeys)get=i=>rowKeys[i].name;
    else if(kind==='labels'&&rowLabels)get=i=>rowLabels[i].parts.map(p=>p.lit).join('');
    else if(kind==='values')get=column(s,ref,fields);
    else bad(ref,'array '+s.name+' has no '+kind);
    const ordinal=integer(x.i,loop);
    return ()=>{
      const i=value(ordinal,x.i);
      if(i<0||i>=s.ty.n)bad(x.i,'index '+i+' is outside '+s.name+(loop?' at '+loop.name+'='+loop.cursor.v:''));
      return get(i);
    };
  }

  // Rebuild paths as well as data. Siblings after an expansion change
  // position. Each generated leaf still points to its authored expression.
  function copy(v,from,to,loop){
    const sp=d.spans.get(from);
    if(sp)spans.set(to,sp);
    if(d.units.has(from))units.set(to,d.units.get(from));
    if(loop&&++cells>65536)bad(loop,'static lists exceed 65536 generated values');
    const field=loop?.read.get(v)??(d.staticFields?.has(v)?project(d.staticFields.get(v)):null);
    if(field)v=field();
    if(Array.isArray(v)){
      const out=[];
      for(const [i,item] of v.entries()){
        const path=from+'.'+i,emit=bound=>out.push(copy(item,path,to+'.'+out.length,bound));
        const spec=d.iterations.get(item);
        if(!spec){emit(loop);continue;}
        const lo=value(integer(spec.lo),spec.lo),hi=value(integer(spec.hi),spec.hi);
        if(hi<=lo||hi-lo>4096)bad(spec,'a static range must generate 1 to 4096 records');
        ranges.push({list:to,offset:out.length,lo,hi,index:spec.name,sp:spec.sp});
        const bound={...spec,cursor:literal(lo),read:new Map()};
        for(const [slot,e] of spec.fields)bound.read.set(slot,project(e,bound));
        for(let j=lo;j<hi;j++){bound.cursor.v=j;emit(bound);}
      }
      return out;
    }
    if(v&&typeof v==='object'){
      const out={};
      for(const [k,x] of Object.entries(v))out[k]=copy(x,from?from+'.'+k:k,to?to+'.'+k:k,loop);
      return out;
    }
    if(loop&&typeof v==='string'&&(chars+=v.length)>8388608)bad(loop,'static lists exceed the generated text limit');
    return v;
  }
  try{
    d.value=copy(d.value,'','');
    d.spans=spans;
    d.units=units;
    d.ranges=ranges;
    return true;
  }catch(e){
    if(e!==stop)throw e;
    return false;
  }
}
