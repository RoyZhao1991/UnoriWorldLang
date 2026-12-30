import {scalarTerm} from './frame-projection.mjs';
import {T} from './types.mjs';

// A public compute buffer may have been edited, restored or replaced since
// its producer ran. Treat every lane as an independent input. Only values
// read by the same invocation of a straight-line surface are interchangeable.
export function pixelBindings(fn,lift){
  const body=fn.body.body,input=fn.params[0]?.v;
  if(!input||fn.params.length!==1||body.at(-1)?.k!=='return'||
     body.slice(0,-1).some(s=>s.k!=='let'||s.mut||s.roundPotential))return;
  const sources=new Map(),storage=new Map(),locals=new Map(),terms=new Map(),calls=[];
  function read(map,key,t){
    if(![T.f32,T.vec2,T.vec3,T.vec4].includes(t))return;
    if(!map.has(key))map.set(key,Array.from({length:t.words},()=>({})));
    return map.get(key);
  }
  function visit(e){
    if(!e||e.fullCoverage||e.cv!==undefined)return;
    if(e.ref?.k==='local')return locals.get(e.ref);
    if(e.ref?.k==='uniform')return read(sources,e.ref,e.ty);
    if(e.k==='member'){
      if(e.swz){
        const base=visit(e.a);
        return base&&e.swz.map(i=>base[i]);
      }
      if(e.a.ref===input)return read(sources,e.name,e.ty);
      return;
    }
    if(e.k==='index'&&e.a.ref?.k==='storage'&&!e.openRow){
      const key=e.i.k==='int'?e.i.v:e.i.ref;
      if(e.i.k!=='int'&&!(e.i.k==='name'&&locals.has(key)&&e.i.ty===T.i32))return;
      const symbol=e.a.ref;
      if(!storage.has(symbol))storage.set(symbol,new Map());
      return read(storage.get(symbol),key,e.ty);
    }
    // Look through eager arithmetic for calls, never through the resulting
    // value. In particular no multiply/add is contracted or materialized.
    if(e.k==='bin'&&!e.opfn&&e.op!=='&&'&&e.op!=='||'){visit(e.a);visit(e.b);return;}
    if(e.k==='un'&&!e.opfn){visit(e.a);return;}
    if(e.k==='struct'){for(const field of e.vals)visit(field);return;}
    if(e.k!=='call'||e.image||e.field||!['intr','ctor'].includes(e.call.k))return;
    const mark=calls.length,args=e.args.map(visit);
    const value=scalarTerm(terms,e,args);
    if(!value)return;
    if(value.eligible){
      // A local such as q=cos(x) can hide a second spelling of a
      // forwarded sin(cos(x)). All those uses must use the same stage.
      if(lift){
        (value.sites??=[]).push(e);
        if(lift.has(e))value.flat=true;
      }
      // A repeated outer root removes the need for all its children at
      // this site. Avoid temporaries for calls left with just one use.
      if(value.first)calls.length=mark;
      else value.first=e;
      calls.push([e,value]);
    }
    return [value];
  }
  for(const s of body){
    const lanes=visit(s.e);
    if(s.k==='let'){
      locals.set(s.v,lanes);
      if(lanes?.[0]?.first===s.e)lanes[0].alias=s.name;
    }
  }
  const plan=new Map();
  let serial=0;
  for(const [e,t] of calls){
    if(t.flat){
      if(e===t.first)for(const site of t.sites)lift.add(site);
      continue;
    }
    if(e===t.first)continue;
    if(!plan.has(t.first))plan.set(t.first,{id:serial++,alias:t.alias});
    plan.set(e,plan.get(t.first));
  }
  if(plan.size)return plan;
}
