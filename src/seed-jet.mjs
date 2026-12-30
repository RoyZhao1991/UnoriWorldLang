// Evaluate only exact scalar terms of a generated, straight-line jet.
// Unknown observations, rounded sums/products, exceptional values and
// nontrivial transcendental evaluations stay in the ordinary GPU code.
import {T} from './types.mjs';
import {stepFacts} from './step-facts.mjs';

export function seedJet(jet,seed){
  if(jet.params[0]?.ty!==T.f32||!Number.isFinite(seed)||seed!==0&&Math.abs(seed)<2**-126)return;
  const constants=new Map([[jet.params[0].v,seed]]),calls=[];
  function value(e){
    if(e.ty!==T.f32)return;
    if(e.k==='float')return Math.fround(e.v);
    if(e.k==='name')return constants.get(e.ref);
    if(e.k==='un'&&e.op==='-'&&!e.opfn){
      const a=value(e.a);
      if(a!==undefined)return -a;
    }
    if(e.k==='bin'&&!e.opfn){
      const a=value(e.a),b=value(e.b);
      if(a===undefined||b===undefined)return;
      // Only identities with an exact result. Preserve signed zero.
      if(e.op==='*'&&(a===0||b===0||Math.abs(a)===1||Math.abs(b)===1))return a*b;
      if(e.op==='+'&&(a===0||b===0))return a+b;
      if(e.op==='-'&&(a===0||b===0))return a-b;
    }
    if(e.call?.k==='intr'&&e.args.length===1){
      const a=value(e.args[0]),op=e.call.name;
      if(a===0&&['sin','cos','exp','sqrt'].includes(op)){
        calls.push(op);
        return op==='sin'||op==='sqrt'?a:1;
      }
      if(a===1&&(op==='sqrt'||op==='log')){
        calls.push(op);
        return op==='sqrt'?1:0;
      }
    }
  }
  for(const s of jet.body.body){
    if(s.k==='return')break;
    if(s.k!=='let'||s.mut)return;
    const before=calls.length,x=value(s.e);
    if(x===undefined){calls.length=before;continue;}
    if(!Number.isFinite(x)||(x!==0&&Math.abs(x)<2**-126))return;
    constants.set(s.v,x);
  }
  if(calls.length)return {constants,calls};
}

// Keep the generic declarations intact, including other calls to the same
// solver with a dynamic initial point. The original step/status code is used
// for the first evaluation, every iteration, and the final limit check.
export function seedSpecializer(prog,calls,guards=true,proofs){
  const jets=new Map();
  for(const f of prog.fns){
    const e=f.decl?.equation;
    if(e?.solver&&e.n===1)jets.set(e.solver,e.jet);
  }
  if(!jets.size)return;
  const variants=new Map();
  return (fn,seed,tolerance)=>{
    // Bound code size to one specialization per solver. Other literal
    // seeds still take the ordinary path, even if they differ only by sign.
    const saved=variants.get(fn);
    if(saved)return Object.is(saved.seed,seed)&&(!saved.step||Object.is(saved.tolerance,tolerance))?saved.variant:fn;
    const decl=jets.get(fn.decl);
    const [point,loop]=fn.body.body;
    if(!decl||point?.k!=='let'||point.e.k!=='name'||point.e.ref!==fn.params[0].v||
        loop?.k!=='for'||!loop.equationLoop||loop.lo.k!=='int'||loop.lo.v!==0||loop.hi.k!=='int'||loop.hi.v<1)return fn;
    const jet=prog.fns.find(f=>f.decl===decl);
    const site=loop.body.body[0]?.e?.args?.[1];
    if(!jet||site?.call?.fn!==jet||site.args[0]?.k!=='name'||site.args[0].ref!==point.v)return fn;
    const local=seedJet(jet,seed);
    if(!local)return fn;
    const specialized={...jet,name:jet.name+'$seed',jetConstants:local.constants};
    const step=guards?stepFacts(fn,seed,tolerance):undefined;
    if(step)proofs?.push({solver:fn.name,eliminatedPerStep:step.removed});
    const variant={...fn,name:fn.name+'$seed',firstJet:{loop,site,specialized,step}};
    calls.push(...local.calls);
    variants.set(fn,{seed,tolerance,step,variant});
    return variant;
  };
}
