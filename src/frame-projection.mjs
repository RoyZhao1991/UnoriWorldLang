// The caller has already proved a single writer, matching row domains and
// row-local reads. Track exact scalar identities across the two entry points.
// Only immutable aliases, constructors and swizzles transport an identity.
import {T} from './types.mjs';
import {mathCall} from './math-calls.mjs';

const eligible=new Set(['sin','cos','log','exp','sqrt','atan2']);
// Cheap operations can be part of a matching tree without being a reason
// to join two jobs on their own.
const inner=new Set(['abs','min','max']);
const skip=Symbol();
function fresh(t,stored=false){
  if(!Number.isInteger(t.words)||t.words<1||t.words>4)throw skip;
  return Array.from({length:t.words},()=>({stored}));
}

// Intern only scalar intrinsic calls. Argument edges use object identity
// (including storage symbol and lane), in order. This keeps a chain of
// repeated immutable subtrees linear without expanding it into a string.
export function scalarTerm(table,e,args){
  const op=e.call?.name;
  if(e.call?.k!=='intr'||(!eligible.has(op)&&!inner.has(op))||e.ty!==T.f32||
     e.args.some((a,i)=>a.ty!==T.f32||!args[i]?.[0]))return;
  for(const [arg] of args){
    if(!table.has(arg))table.set(arg,new Map());
    table=table.get(arg);
  }
  if(!table.has(op))table.set(op,{eligible:eligible.has(op)});
  return table.get(op);
}

function project(fn,reads,table,outputs){
  const body=fn.body.body,last=body.at(-1),index=fn.params[0]?.v;
  if(!index||fn.params.length!==1||last?.k!=='return'||!last.e)throw skip;
  const locals=new Map([[index,[index]]]),hits=[];
  function lanes(e){
    if(![T.i32,T.f32,T.vec2,T.vec3,T.vec4].includes(e.ty))throw skip;
    if(e.ref?.k==='local'&&locals.has(e.ref))return locals.get(e.ref);
    if(e.k==='index'&&e.a.ref?.k==='storage'&&e.i.ref===index){
      const binding=e.a.ref;
      if(!reads.has(binding))reads.set(binding,fresh(e.ty,true));
      return reads.get(binding);
    }
    if(e.k==='member'&&e.swz){
      const a=lanes(e.a);
      return e.swz.map(i=>a[i]);
    }
    if(e.ref?.k==='const'||e.k==='float'||e.k==='int')return fresh(e.ty);
    if(e.k==='un'&&e.op==='-'&&!e.opfn){lanes(e.a);return fresh(e.ty);}
    if(e.k==='bin'&&!e.opfn&&['+','-','*','/','%'].includes(e.op)){
      lanes(e.a);lanes(e.b);return fresh(e.ty);
    }
    if(e.k!=='call'||e.image||e.field)throw skip;
    const start=hits.length,args=e.args.map(lanes);
    if(e.call.k==='ctor'&&e.ty.k==='vec'){
      const parts=args.flat();
      return parts.length===1?Array(e.ty.n).fill(parts[0]):parts;
    }
    if(e.call.k==='conv')return fresh(e.ty);
    if(e.call.k!=='intr'||!mathCall(e.call.name))throw skip;
    const value=scalarTerm(table,e,args);
    if(!value)return fresh(e.ty);
    if(outputs&&value.eligible){
      const i=outputs.indexOf(value);
      if(i>=0){
        // The emitter stops at a replaced root. Count only those roots,
        // retaining separate hits in any earlier let initializers.
        hits.length=start;
        hits.push([e,{op:e.call.name,component:'xyzw'[i]}]);
      }
    }
    return [value];
  }
  for(const s of body.slice(0,-1)){
    if(s.k!=='let'||s.mut)throw skip;
    locals.set(s.v,lanes(s.e));
  }
  return {out:lanes(last.e),hits};
}

export function frameProjection(a,b){
  if(a.fn?.ret.k!=='vec'||!b.fn)return new Map();
  const target=a.fn.mod.syms.get(a.target);
  if(target?.k!=='storage')return new Map();
  try{
    const table=new Map(),{out}=project(a.fn,new Map(),table);
    // Only raw f32 lanes may cross the write as leaves. Reading a stored
    // intermediate cannot prove equivalence to a nested call or a multiply
    // and add that the driver could contract on one side of the write.
    const forwarded=out.map(v=>v.stored?v:{});
    const {hits}=project(b.fn,new Map([[target,forwarded]]),table,out);
    return new Map(hits);
  }catch(e){
    if(e!==skip)throw e;
    return new Map();
  }
}
