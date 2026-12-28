// Split off just the induction value singled out by a direct pure callee.
// The remaining trip count stays dynamic to the back end; no arithmetic,
// branch order, object count or spans are changed. Only checked WL trees.
import {emitWgsl} from '../../src/wgsl.mjs';
import {withShader} from '../orbit-optimization/lift.mjs';

function transfers(b){
  // Moving a break into a different loop would change its destination.
  // Reject nested loops and unhandled control shapes conservatively.
  return b.body.some(s=>s.k==='if'?transfers(s.a)||(s.b&&(s.b.k!=='block'||transfers(s.b))):
    !['let','assign','expr','return'].includes(s.k));
}
export function analyze({prog}){
  if(!prog.sky)return;
  const pure=f=>!!f?.body&&!f.direct.length&&f.calls.every(c=>pure(c.fn));
  const reachable=new Set();
  function visit(f){
    if(!f?.body||reachable.has(f))return;
    reachable.add(f);
    for(const c of f.calls)visit(c.fn);
  }
  visit(prog.sky);
  for(const owner of reachable)for(const loop of owner.body.body){
    if(loop.k!=='for'||loop.lo.k!=='int'||loop.hi.k!=='int'||loop.lo.v<0||
       loop.hi.v>2147483647||loop.hi.v-loop.lo.v<3||transfers(loop.body))continue;
    const [binding,...rest]=loop.body.body;
    if(binding?.k!=='let'||binding.e?.call?.k!=='fn')continue;
    const call=binding.e,fn=call.call.fn;
    if(!pure(fn))continue;
    const [guard,...suffix]=fn.body.body;
    if(guard?.k!=='if'||guard.b||guard.c.k!=='bin'||guard.c.op!=='=='||
       guard.c.a.k!=='name'||guard.c.a.ty?.name!=='i32'||guard.c.b.k!=='int'||
       guard.c.b.v!==loop.lo.v||guard.a.body.length!==1||guard.a.body[0].k!=='return'||
       suffix.at(-1)?.k!=='return')continue;
    const axis=fn.params.findIndex(p=>p.v===guard.c.a.ref);
    if(call.args[axis]?.k!=='name'||call.args[axis].ref!==loop.v)continue;
    const first={...fn,name:fn.name+'_head',body:guard.a};
    const tail={...fn,name:fn.name+'_tail',body:{...fn.body,body:suffix}};
    const next={...loop.lo,v:loop.lo.v+1};
    const span=(lo,hi,callee)=>{
      const e={...call,f:{...call.f,name:callee.name},call:{...call.call,fn:callee}};
      return {...loop,lo,hi,body:{...loop.body,body:[{...binding,e},...rest]}};
    };
    const body={...owner.body,body:owner.body.body.flatMap(s=>s===loop?
      [span(loop.lo,next,first),span(next,loop.hi,tail)]:[s])};
    const plan={kind:'peel first induction value',caller:owner.name,callee:fn.name,axis,
      split:[loop.lo.v,next.v,loop.hi.v]};
    return {owner,body,first,tail,plan};
  }
}

export function peel(stock){
  const found=analyze(stock);
  if(!found)return {compiled:stock};
  const {prog,diags}=stock,{owner,body,first,tail,plan}=found;
  if(emitWgsl(prog,diags).code!==stock.wgsl)return {compiled:stock};
  const original=owner.body;
  let code;
  try{
    owner.body=body;
    code=emitWgsl({...prog,fns:[...prog.fns,first,tail]},diags).code;
  }finally{owner.body=original;}
  if(diags.errors.length||code===stock.wgsl)return {compiled:stock};
  return {plan,compiled:withShader(stock,code)};
}
