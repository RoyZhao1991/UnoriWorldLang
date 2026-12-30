// A retained tree must be closed under a change of program. In particular,
// a pure function can still refer to another module's constants or signatures.
// Admit only local bindings, value literals and intrinsic operations. A new
// syntax node or type is a cache miss until its dependencies are understood.
import {T,BUILTIN_TYPES} from './types.mjs';

const primitive=t=>t===T.void||BUILTIN_TYPES[t?.name]===t&&!!t;

function closed(fn,core,math){
  if(fn.rtAccess||fn.direct.length||fn.fixed||fn.calls.some(c=>c.fn?.mod!==core))return;
  const intrinsics=new Set();
  function expr(e){
    if(!primitive(e.ty)||e.opfn||e.rowIndex||e.domainField)return false;
    switch(e.k){
      case 'name':return e.ref?.k==='local';
      case 'member':return !e.ref&&!!e.swz&&expr(e.a);
      case 'color':case 'float':case 'int':case 'bool':return true;
      case 'un':return expr(e.a);
      case 'bin':return expr(e.a)&&expr(e.b);
      case 'ifx':return expr(e.c)&&expr(e.a)&&expr(e.b);
      case 'call':
        if(e.call?.k==='intr'&&math.has(e.call.name))intrinsics.add(e.call.name);
        else if(e.call?.k!=='ctor'&&e.call?.k!=='conv')return false;
        return e.f.k==='name'&&(e.call.k==='intr'||Object.hasOwn(BUILTIN_TYPES,e.f.name))&&e.args.every(expr);
      default:return false;
    }
  }
  function stmt(s){
    switch(s.k){
      case 'block':return s.body.every(stmt);
      case 'let':return (!s.tyx||!s.tyx.mod&&s.tyx.name===s.v.ty.name)&&primitive(s.v.ty)&&expr(s.e);
      case 'assign':return !s.opfn&&expr(s.target)&&expr(s.e);
      case 'if':return expr(s.c)&&stmt(s.a)&&(!s.b||stmt(s.b));
      case 'for':return expr(s.lo)&&expr(s.hi)&&stmt(s.body);
      case 'return':return !s.e||expr(s.e);
      case 'continue':case 'break':return true;
      default:return false;
    }
  }
  if(stmt(fn.body))return [...intrinsics];
}

// Only the last dependency traversal is retained. Store at most one binding per
// declaration in each lexical cache entry, even with many configured imports.
export function functionChecks(previous,files,detail){
  const authored=new WeakMap(),next=new Map();
  const stats={checked:0,reused:0,retained:0,skippedBlocks:0,reparsed:0,misses:{}};
  if(detail)stats.functions=[];
  function report(fn,path,reason){
    if(reason==='reused')stats.reused++;
    else{
      stats.checked++;
      stats.misses[reason]=(stats.misses[reason]??0)+1;
    }
    if(detail)stats.functions.push({path,name:fn.name,result:reason});
  }
  // Only the parser calls this hook. A matching block is provisional until
  // name resolution finishes. Never pass it to a mutating body checker.
  function reader(diags,file,tokens,parseBlock){
    const {path,text}=diags.files[file],lex=files.get(path);
    const prior=lex?.file===file&&lex.text===text?previous.get(path):undefined;
    return (d,start)=>{
      const old=prior?.get(d.name);
      if(old&&old.file===file&&old.begin===d.sp[1]&&
         tokens[start]?.sp[1]===old.body.sp[1]&&
         tokens[start+old.length-1]?.sp[2]===old.end&&text.startsWith(old.source,old.begin)){
        authored.set(d,{length:old.length,parse:()=>parseBlock(start)});
        d.body=old.body;
        stats.skippedBlocks++;
        return start+old.length;
      }
      const {block,end}=parseBlock(start);
      d.body=block;
      authored.set(d,{length:end-start});
      return end;
    };
  }
  function check(fn,diags,body,math,core,lookup){
    const d=fn.decl;
    const read=authored.get(d);
    if(!read)return body(fn);
    const file=fn.mod.file,{path,text}=diags.files[file],lex=files.get(path);
    function fresh(){
      if(read.parse){
        fn.body=d.body=read.parse().block;
        stats.reparsed++;
      }
      body(fn);
    }
    const reject=reason=>{fresh();report(fn,path,reason);};
    if(!lex||lex.file!==file||lex.text!==text)return reject('outside-cache');
    if(d.equation||d.part||Object.keys(fn.attrs).length||!primitive(fn.ret)||
       d.retx&&(d.retx.mod||d.retx.name!==fn.ret.name)||
       fn.params.some(p=>p.defaultValue||!primitive(p.ty)||p.tyx.mod||p.tyx.name!==p.ty.name))return reject('signature');
    const before=diags.list.length,begin=d.sp[1],end=fn.body.sp[2];
    const old=previous.get(path)?.get(fn.name);
    let reason='cold';
    if(old){
      if(old.file!==file||old.begin!==begin)reason='moved';
      else if(end!==old.end||!text.startsWith(old.source,begin))reason='edited';
      else if(old.intrinsics.some(n=>lookup(fn.mod,n))||
        old.calls.some(c=>core.syms.get(c.name)?.k!=='fn'))reason='binding';
      else {
        // Intrinsics like sin also register calls to the current core module.
        // Rebind those edges so effect checking never follows a prior program.
        fn.body=d.body=old.body;
        fn.params.forEach((p,i)=>{p.v=old.locals[i];});
        for(const c of old.calls)fn.calls.push({fn:core.syms.get(c.name),sp:c.sp});
        retain(path,fn.name,old);
        report(fn,path,'reused');
        return;
      }
    }
    fresh();
    if(diags.list.length!==before)return report(fn,path,'diagnostic');
    const intrinsics=closed(fn,core,math);
    if(!intrinsics)return report(fn,path,'dependencies');
    retain(path,fn.name,{file,begin,end,length:read.length,source:text.slice(begin,end),intrinsics,
      body:fn.body,locals:fn.params.map(p=>p.v),calls:fn.calls.map(c=>({name:c.fn.name,sp:c.sp}))});
    report(fn,path,reason);
  }
  function retain(path,name,entry){
    if(!next.has(path))next.set(path,new Map());
    next.get(path).set(name,entry);
    stats.retained++;
  }
  return {reader,check,next,stats};
}
