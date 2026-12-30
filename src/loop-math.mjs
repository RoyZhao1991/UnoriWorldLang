// Split scalar computations in a fixed-trip loop into per-entry and per-iteration terms.
// Inputs are scalarized, checked IR *after* ordinary inlining and folding.
const children=['th','el','body'];
const operands=['a','b','c'];
const arithmetic=/^f32\.(add|sub|mul|div|sqrt|nearest|floor|ceil|trunc|abs|min|max|neg)$/;
const reference=(id,t)=>({o:'l',id,t});
const scalar=e=>(e.t==='i32'||e.t==='f32')&&!e.g?.length;
function writes(list,ids) {
  for(const s of list){
    if(s.o==='set')ids.add(s.id);
    if(s.o==='for')ids.add(s.v);
    if(s.outs)for(const id of s.outs)ids.add(id);
    for(const k of children)if(s[k])writes(s[k],ids);
  }
}
function stops(s){
  return ['br','ret','trap'].includes(s.o)||children.some(k=>s[k]?.some(stops));
}
function map(e,visit) {
  let n=e;
  for(const k of operands)if(e[k]?.o){
    const part=visit(e[k]);
    if(part!==e[k]){if(n===e)n={...e};n[k]=part;}
  }
  return n;
}
const localOp=e=>scalar(e)&&['l','c','u','b','sel'].includes(e.o)&&
  e.op!=='i32.div_s'&&e.op!=='i32.rem_s';
function analyze(c,f,mutated,limit=0){
  const straight=c.o==='for',embedded=straight||c.o==='block',g=embedded?c:c.fn;
  if(g.body.length>128)return;
  if(!embedded){
    if(!g.pure||g.body.at(-1)?.o!=='ret'||g.params!==c.args.length)return;
    if(!c.outs.length||new Set(c.outs).size!==c.outs.length)return;
    if(c.args.some(a=>!scalar(a)||!['l','c'].includes(a.o)||c.outs.includes(a.id)))return;
  }
  const varying=new Set(),values=embedded?[]:c.args.slice(),types=[],base=f.locals.length;
  const invariant=e=>{
    if(e.o==='l')return !mutated.has(e.id)&&!varying.has(e.id);
    return operands.every(k=>!e[k]?.o||invariant(e[k]));
  };
  if(!embedded&&!c.args.some(invariant))return;
  const pre=[],body=[],lab=f.labels;
  let valid=true,work=0,guards=0,path=pre;
  // An unsigned Wasm base plus the immediate store offset cannot reach
  // bytes below the offset. Only a straight-line loop has a positive limit.
  function subst(e){
    if(e.o==='ld'&&scalar(e)&&e.a.o==='c'&&e.a.v===0&&e.off>=0&&e.off+4<=limit)return e;
    if(!localOp(e))valid=false;
    if(e.o!=='l')return map(e,subst);
    if(!embedded&&!values[e.id])valid=false;
    return values[e.id]??e;
  }
  function cost(e){
    if(arithmetic.test(e.op))work++;
    for(const k of operands)if(e[k]?.o)cost(e[k]);
  }
  function letValue(e,where){
    const id=base+types.length;
    types.push(e.t);where.push({o:'set',id,e});
    if(where===body)varying.add(id);else cost(e);
    return reference(id,e.t);
  }
  function separate(e){
    return arithmetic.test(e.op)&&invariant(e)?letValue(e,path):map(e,separate);
  }
  function result(r,early){
    if(r.es.length!==c.outs.length)valid=false;
    return r.es.map((e,i)=>({o:'set',id:c.outs[i],e:early?subst(e):separate(subst(e))}));
  }
  for(const s of g.body){
    // Preserve stores, checks and potentially aliased loads in place.
    // Independent local math on either side can still be shared.
    if(straight&&s.o!=='set'){
      if(!['st','chk','nz','ovf'].includes(s.o))return;
      body.push(s);
      continue;
    }
    if(embedded&&s.o==='set'){
      // Keep all existing writes, including loop-carried values and exit results.
      // Only substitute an alias after its dominating direct assignment.
      const e=subst(s.e);
      if(straight&&!valid){
        values[s.id]=undefined;
        body.push(s);
        valid=true;
        continue;
      }
      const stable=invariant(e);
      const rhs=stable?(e.o==='l'||e.o==='c'?e:letValue(e,path)):separate(e);
      values[s.id]=stable?rhs:undefined;
      body.push({...s,e:rhs});
    }else if(s.o==='set'&&!values[s.id]){
      const e=subst(s.e);
      values[s.id]=invariant(e)?letValue(e,path):letValue(separate(e),body);
    }else if(s.o==='if'&&!s.el.length){
      if(embedded){
        const exit=s.th.at(-1);
        if(exit?.o!=='br'||exit.lab!==c.lab)return;
        for(const line of s.th.slice(0,-1)){
          if(line.o!=='set')return;
          subst(line.e);
        }
      }else if(s.th.length!==1||s.th[0].o!=='ret')return;
      // The same early exit applies to every iteration. Nothing below its
      // matching guard is run in the prelude when the caller returns early.
      const e=subst(s.c);
      if(!valid||!invariant(e))return;
      const condition=letValue(e,path),next=[];
      path.push({o:'if',c:condition,th:[],el:next});
      body.push({o:'if',c:condition,th:embedded?s.th:[...result(s.th[0],true),{o:'br',lab}],el:[]});
      path=next;guards++;
    }else if(!embedded&&s===g.body.at(-1))body.push(...result(s,false));
    else return;
    if(!valid)return;
  }
  // Limit instruction growth, including large vector returns and callers
  // already close to the Wasm local allocation budget.
  if(work<12||types.length>256||base+types.length>50000||c.outs?.length>32)return;
  f.locals.push(...types);
  if(straight)return {pre,body,work};
  if(embedded)return {pre,replacement:[{...c,body}],work,guards};
  if(guards)f.labels++;
  return {pre,replacement:guards?[{o:'block',lab,body}]:body,work,guards};
}
const candidate=s=>s.o==='call'||(s.o==='block'&&s.inlinedFrom);
export function splitCalls(m) {
  const sites=[];
  function transform(list,f){
    const result=[];
    for(const s of list) {
      for(const k of children)if(s[k])s[k]=transform(s[k],f);
      if(s.o==='for'&&s.lo.o==='c'&&s.hi.o==='c'&&s.hi.v-s.lo.v>=16){
        const calls=s.body.some(candidate);
        if(!calls&&(s.body.length>128||s.body.some(x=>!['set','st','chk','nz','ovf'].includes(x.o)))){
          result.push(s);
          continue;
        }
        const modified=new Set([s.v]);
        writes(s.body,modified);
        if(!calls){
          let limit=m.memBytes;
          for(const x of s.body)if(x.o==='st')limit=Math.min(limit,x.off);
          const straight=analyze(s,f,modified,limit);
          if(straight){
            result.push(...straight.pre);
            s.body=straight.body;
            sites.push({owner:f.name,straight:true,trips:s.hi.v-s.lo.v,terms:straight.work,guards:0});
          }
          result.push(s);
          continue;
        }
        let canReach=true;
        s.body=s.body.flatMap(c=>{
          const parts=canReach&&candidate(c)&&analyze(c,f,modified);
          if(stops(c))canReach=false;
          if(!parts)return [c];
          result.push(...parts.pre);
          sites.push({owner:f.name,callee:c.inlinedFrom??c.fn.name,...(c.o==='block'?{inlined:true}:{}),trips:s.hi.v-s.lo.v,terms:parts.work,guards:parts.guards});
          return parts.replacement;
        });
      }
      result.push(s);
    }
    return result;
  }
  for(const f of m.funcs)f.body=transform(f.body,f);
  return sites;
}
