// Count append operations between view_begin and view_end. A part reached
// from world writes only baked placements. The same part reached from view
// calls draw_inst at every place. Count call sites, not distinct batches.
import {T} from './types.mjs';

const limit=Number.MAX_SAFE_INTEGER;
const add=(a,b)=>Math.min(limit,a+b);
const times=(a,b)=>Math.min(limit,a*b);

// Keep i32 overflow and trap rules of the checked language. Only immutable
// bindings and compile-time array lengths qualify, never a state's initializer.
function scalar(e,env){
  if(!e)return;
  switch(e.k){
    case 'int':return e.v|0;
    case 'bool':return e.v;
    case 'name':case 'member':
      if(e.ref?.k==='local')return env.get(e.ref);
      if(e.ref?.k==='const'&&(e.ty===T.i32||e.ty===T.bool)){
        if(!env.has(e.ref))env.set(e.ref,scalar(e.ref.decl.e,env));
        return env.get(e.ref);
      }
      break;
    case 'call':if(e.call.k==='intr'&&e.call.name==='len')return e.cv;break;
    case 'un':{
      const a=scalar(e.a,env);
      if(a!==undefined)return e.op==='!'?!a:-a|0;
      break;
    }
    case 'bin':{
      if(e.opfn)return;
      const a=scalar(e.a,env),b=scalar(e.b,env);
      if(a===undefined||b===undefined)return;
      switch(e.op){
        case '+':return a+b|0;
        case '-':return a-b|0;
        case '*':return Math.imul(a,b);
        case '/':if(b&&!(a===-2147483648&&b===-1))return a/b|0;break;
        case '%':if(b)return a%b;break;
        case '<<':return a<<b;
        case '>>':return a>>b;
        case '&':return a&b;
        case '|':return a|b;
        case '^':return a^b;
        case '<':return a<b;
        case '>':return a>b;
        case '<=':return a<=b;
        case '>=':return a>=b;
        case '==':return a===b;
        case '!=':return a!==b;
        case '&&':return a&&b;
        case '||':return a||b;
      }
      break;
    }
    case 'ifx':{
      const c=scalar(e.c,env);
      if(c!==undefined)return scalar(c?e.a:e.b,env);
    }
  }
}

export function viewBound(prog){
  const append=prog.rt.syms.get('draw_inst');
  // Avoid walking arithmetic, unrelated recursion or unbounded loops in
  // helpers that cannot draw. Process the reverse call graph to a fixed point.
  const drawing=new Set([append]),parents=new Map();
  for(const f of prog.fns){
    if(f.draws?.size)drawing.add(f);
    for(const {fn,internal} of f.calls)if(fn&&!internal){
      if(!parents.has(fn))parents.set(fn,new Set());
      parents.get(fn).add(f);
    }
  }
  for(const f of drawing)for(const parent of parents.get(f)??[])drawing.add(parent);
  const active=new Set(),cache=new Map();
  let reason;
  const unknown=why=>{reason??=why;return NaN;};
  function invoke(f,args,outer){
    if(!drawing.has(f))return 0;
    if(f===append)return 1;
    if(active.has(f))return unknown('recursive draw helper');
    const values=f.params.map((p,i)=>p.ty===T.i32||p.ty===T.bool?scalar(args[i],outer):undefined);
    const key=JSON.stringify(values);
    if(!cache.has(f))cache.set(f,new Map());
    const calls=cache.get(f);
    if(calls.has(key))return calls.get(key);
    // A chain of nested helpers can fan out into exponentially many distinct
    // constant argument combinations. Fall back before expanding that tree.
    if(calls.size>=256)return unknown('too many distinct draw bounds');
    active.add(f);
    const env=new Map(f.params.map((p,i)=>[p.v,values[i]]));
    const cost=count(f.body,env);
    active.delete(f);
    calls.set(key,cost);
    return cost;
  }
  function count(e,env){
    if(!e)return 0;
    const visit=x=>count(x,env);
    const list=items=>items.reduce((n,x)=>add(n,visit(x)),0);
    switch(e.k){
      case 'block':{
        let n=0;
        for(const s of e.body){
          n=add(n,visit(s));
          if(s.k==='return'||s.k==='break'||s.k==='continue')break;
        }
        return n;
      }
      case 'if':case 'ifx':{
        const c=scalar(e.c,env);
        return add(visit(e.c),c===undefined?Math.max(visit(e.a),visit(e.b)):visit(c?e.a:e.b));
      }
      case 'for':{
        const lo=scalar(e.lo,env),hi=scalar(e.hi,env),once=list([e.lo,e.hi]);
        if(lo>=hi)return once;
        const n=visit(e.body);
        if(n===0)return once;
        if(lo===undefined||hi===undefined)return unknown('dynamic for range');
        return add(once,times(hi-lo,n));
      }
      case 'while':
        if(scalar(e.c,env)===false)return visit(e.c);
        return list([e.c,e.body])===0?0:unknown('dynamic while range');
      case 'draw':return add(1,list([e.idx,e.at,e.tint,e.radiance]));
      case 'scene':case 'struct':return list(e.vals);
      case 'expr':case 'return':return visit(e.e);
      case 'let':
        if(!e.mut&&(e.v.ty===T.i32||e.v.ty===T.bool))env.set(e.v,scalar(e.e,env));
        return visit(e.e);
      case 'call':return add(list(e.args),invoke(e.call.fn,e.args,env));
      case 'assign':return list([e.target,e.e]);
      case 'bin':return list([e.a,e.b]);
      case 'index':return list([e.a,e.i]);
      case 'un':case 'member':return visit(e.a);
      case 'str':return list(e.parts.map(x=>x.e));
      case 'name':case 'int':case 'float':case 'color':case 'bool':
      case 'break':case 'continue':return 0;
      default:return unknown('unsupported draw context');
    }
  }
  const upper=prog.handlers.filter(h=>h.on==='view').reduce((n,h)=>add(n,invoke(h.fn,[],new Map())),0);
  return Number.isNaN(upper)?{upper:null,reason}:{upper};
}

// This renderer binds the complete Inst array and does not request a
// larger maxStorageBufferBindingSize from the adapter. Reject a proven
// excess before creating the Wasm arrays or multiplying their i32 lengths.
const bindingBytes=128*1024*1024;
export function dynamicCapacity(prog,layout,diags){
  const base=prog.rt.syms.get('MAX_DYN').decl.e.v;
  const {upper,reason}=viewBound(prog);
  if(upper===null)return {upper,capacity:base,reason,guard:'runtime instance bounds'};
  if(upper<=base)return;
  const instBytes=prog.rt.syms.get('Inst').ty.words*4;
  const total=upper+layout.N_STATIC;
  const bytes=total*instBytes;
  const at=prog.handlers.find(h=>h.on==='view').fn.sp;
  if(bytes>bindingBytes){
    diags.error('E0256',at,'view instance bound exceeds the portable GPU binding limit of '+bindingBytes+' bytes',
      'at most '+(Math.floor(bindingBytes/instBytes)-layout.N_STATIC)+' dynamic instances fit alongside the static placements');
    return;
  }
  const budget=(prog.universe?.budgetMB??512)*1048576;
  // Include both visibility and morph arrays for all views. A compact
  // stream can be refused during lowering, so reserve the full path.
  const storage=bytes+total*layout.VIEWS*8+(prog.computeBytes??0);
  if(storage>budget){
    diags.error('E0260',at,'view instance and compute storage needs '+storage+' bytes, exceeding the '+budget+' byte budget',
      'check the view loop bounds and the universe storage budget');
    return;
  }
  return {upper,capacity:upper};
}
