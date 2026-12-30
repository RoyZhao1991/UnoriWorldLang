import {T} from './types.mjs';
import {scalarTerm} from './frame-projection.mjs';

// Only consider uniforms bound or assigned during view evaluation. A
// material cannot modify their values between vertex and fragment work.
function viewInputs(prog){
  const inputs=new Set(prog.uniforms.filter(s=>s.binding));
  function block(b){
    for(const s of b.body){
      if(s.k==='assign'){
        let x=s.target;
        while(x.k==='member'&&!x.ref)x=x.a;
        if(x.ref?.k==='uniform')inputs.add(x.ref);
      }else if(s.k==='if'){block(s.a);if(s.b)block(s.b);}
      else if(s.k==='for'||s.k==='while')block(s.body);
    }
  }
  for(const f of prog.fns)if(f.body&&f.direct?.some(d=>d.eff==='uniform.write'))block(f.body);
  return inputs;
}

// Keep this subset defined even for a triangle without covered samples.
// atan2 retains the emitter's explicit treatment of the vertical axis.
const cost=new Map([['sin',1],['cos',1],['atan2',2],['abs',0],['min',0],['max',0]]);
function candidates(fn,inputs,leaves,terms){
  const list=fn.body.body,last=list.at(-1);
  if(last?.k!=='return'||last.e?.k!=='struct'||list.slice(0,-1).some(s=>
    s.k!=='let'||s.mut||s.roundPotential))return;
  const locals=new Map(),found=new Map();
  function visit(e){
    if(!e||e.cv!==undefined||e.fullCoverage)return;
    if(e.ref?.k==='local')return locals.get(e.ref);
    if(inputs.has(e.ref)&&[T.f32,T.vec2,T.vec3,T.vec4].includes(e.ty)){
      if(!leaves.has(e.ref))leaves.set(e.ref,Array.from({length:e.ty.words},(_,i)=>({
        raw:true,cost:0,expr:e.ty===T.f32?e:{k:'member',a:e,swz:[i],name:'xyzw'[i],ty:T.f32}
      })));
      return leaves.get(e.ref);
    }
    if(e.k==='member'&&e.swz){
      const base=visit(e.a);
      return base&&e.swz.map(i=>base[i]);
    }
    if(e.k==='struct'){for(const x of e.vals)visit(x);return;}
    // Arithmetic and short-circuit boundaries are never moved.
    if(e.k==='bin'&&!e.opfn&&e.op!=='&&'&&e.op!=='||'){visit(e.a);visit(e.b);return;}
    if(e.k==='un'&&!e.opfn){visit(e.a);return;}
    if(e.k!=='call'||e.image||e.field||!['ctor','intr'].includes(e.call.k))return;
    const args=e.args.map(visit),op=e.call.name;
    if(!cost.has(op))return;
    const term=scalarTerm(terms,e,args);
    if(!term)return;
    // A detached typed tree uses the same WGSL lowering as the original
    // call, but contains no fragment-local identifiers or arithmetic.
    term.expr??={...e,args:args.map(([a])=>a.expr)};
    term.cost??=cost.get(op)+args.reduce((sum,[a])=>sum+a.cost,0);
    if(term.eligible&&term.cost>=2){
      if(!found.has(term))found.set(term,new Set());
      found.get(term).add(e);
    }
    return [term];
  }
  for(const s of list){
    const lanes=visit(s.e);
    if(s.k==='let'&&lanes?.every(v=>v.raw))locals.set(s.v,lanes);
  }
  return found;
}

// The vertex stage is shared by displacement and authored varying identity.
// Preserve that partition, including its shadow entry. Every material in a
// partition must agree on the same expression over the same uniform slots.
// Limit the extra flat interface to a single word for the whole module.
export function pixelLifts(prog){
  if(!prog.uniforms.length||!prog.batches.length||prog.cinema||prog.reflection)return;
  const active=new Set(prog.batches.filter(b=>b.reachable).map(b=>b.mat));
  if(!active.size)return;
  for(const {decl:d} of active)if(d.medium||d.display||d.twoSided||d.blend)return;
  const inputs=viewInputs(prog);
  if(!inputs.size)return;
  const groups=new Map(),leaves=new Map(),terms=new Map(),plan=new Map();
  for(const {fns:{surface,displace=null,varying=null}} of active){
    const options=candidates(surface,inputs,leaves,terms);
    if(!options?.size)return;
    if(!groups.has(displace))groups.set(displace,new Map());
    const group=groups.get(displace);
    if(!group.has(varying))group.set(varying,[]);
    group.get(varying).push({surface,options});
  }
  for(const group of groups.values())for(const rows of group.values()){
    let best;
    for(const term of rows[0].options.keys())
      if((!best||term.cost>best.cost)&&rows.every(r=>r.options.has(term)))best=term;
    if(!best)return;
    for(const {surface,options} of rows)plan.set(surface,{expr:best.expr,sites:options.get(best)});
  }
  if(!prog.fns.some(f=>f.calls?.some(c=>plan.has(c.fn))))return plan;
}
