// Optimize a scalar predicate of a vector result, not the vector itself.
// If every write to the projected component switches the predicate from
// its initial answer to the same new answer, the first write decides it.
// Work only on the checked, side-effect-free fragment subset. No WGSL edits.
import {T} from '../../src/types.mjs';
import {emitWgsl} from '../../src/wgsl.mjs';
import {withShader} from '../orbit-optimization/lift.mjs';

const shape={
  block:['body'],let:['e'],assign:['target','e'],if:['c','a','b'],for:['lo','hi','body'],return:['e'],
  member:['a'],bin:['a','b'],un:['a'],ifx:['c','a','b'],call:['args'],
  int:[],float:[],bool:[],name:[],color:[]
};
// References (types, bindings and declarations) are intentionally shared.
// Rewrite a checked node by identity, with no identifier substitution.
function map(node,change){
  if(!node)return node;
  if(Array.isArray(node))return node.map(n=>map(n,change));
  const repl=change.get(node);
  if(repl)return repl;
  const v={...node};
  for(const key of shape[v.k])v[key]=map(v[key],change);
  return v;
}
function scan(fn){
  if(!fn.body||fn.direct.some(d=>d.eff!=='uniform.read'))return;
  const nodes=[];
  function visit(x){
    if(!x)return true;
    if(Array.isArray(x))return x.every(visit);
    if(!Object.hasOwn(shape,x.k)||x.image||x.field||x.opfn)return false;
    if(x.k==='name'&&!['local','uniform'].includes(x.ref?.k))return false;
    if(x.k==='assign'&&x.target.k!=='name')return false;
    if(x.k==='call'&&!['conv','ctor','fn','intr'].includes(x.call?.k))return false;
    nodes.push(x);
    return shape[x.k].every(k=>visit(x[k]));
  }
  if(visit(fn.body))return nodes;
}

const value=x=>x?.k==='float'?Math.fround(x.v):x?.k==='un'&&x.op==='-'&&x.a.k==='float'?-Math.fround(x.a.v):NaN;
function interval(e,loops){
  const v=value(e);
  if(Number.isFinite(v))return [v,v];
  if(e.ty!==T.f32||e.call?.k!=='conv'||e.args[0].k!=='name')return;
  const loop=loops.get(e.args[0].ref);
  if(!loop||loop.lo.k!=='int'||loop.hi.k!=='int'||loop.lo.v>=loop.hi.v||loop.hi.v>2147483647)return;
  return [Math.fround(loop.lo.v),Math.fround(loop.hi.v-1)];
}
const comparisons=new Map([['<',(a,b)=>a<b],['<=',(a,b)=>a<=b],['>',(a,b)=>a>b],['>=',(a,b)=>a>=b]]);

function project(callee,comparison,closure){
  const slot=comparison.a.swz[0],op=comparisons.get(comparison.op),limit=value(comparison.b);
  if(!op||!Number.isFinite(limit))return;
  const nodes=closure.get(callee);
  if(!nodes)return;
  const checked=new Set();
  function safe(f){
    if(checked.has(f))return true;
    checked.add(f);
    return !!closure.get(f)?.every(x=>x.call?.k!=='fn'||safe(x.call.fn));
  }
  if(!safe(callee))return;
  const returns=nodes.filter(s=>s.k==='return');
  const ref=returns[0]?.e?.args?.[slot]?.ref;
  // Reject packed component constructors, alternate return values, and
  // indirect assignments, for which index and alias analysis would differ.
  if(!ref?.mut||ref.ty!==T.f32||!returns.every(({e})=>e?.call?.k==='ctor'&&
      e.args.length===callee.ret.words&&e.args.every(t=>t.k==='name'&&t.ty===T.f32)&&e.args[slot].ref===ref))return;
  const initial=value(callee.body.body.find(s=>s.k==='let'&&s.v===ref)?.e);
  if(!Number.isFinite(initial))return;
  const start=op(initial,limit);
  const writes=nodes.filter(s=>s.k==='assign'&&s.target.ref===ref);
  const loops=new Map(nodes.filter(x=>x.k==='for').map(x=>[x.v,x]));
  const intervals=[];
  for(const s of writes){
    if(s.op!=='=')return;
    const range=interval(s.e,loops);
    if(!range||range.some(v=>op(v,limit)===start))return;
    intervals.push(range);
  }
  if(!writes.length)return;
  const changes=new Map();
  const answer=(sp,v)=>({k:'return',sp,e:{k:'bool',sp,v,ty:T.bool}});
  for(const r of returns)changes.set(r,answer(r.sp,start));
  for(const s of writes)changes.set(s,answer(s.sp,!start));
  // Tail statements after a deciding write are unreachable in this clone.
  // Require the write to end its block, to avoid stale WGSL diagnostics.
  if(nodes.some(x=>x.k==='block'&&x.body.slice(0,-1).some(s=>changes.has(s))))return;
  const fn={...callee,name:callee.name+'_predicate',body:map(callee.body,changes),ret:T.bool};
  return {fn,proof:{slot,comparison:comparison.op,limit,initial,start,intervals}};
}

export function analyze(prog){
  if(!prog.sky)return;
  const closure=new Map();
  function follow(f){
    if(closure.has(f))return;
    const nodes=scan(f);
    closure.set(f,nodes);
    for(const n of nodes??[])if(n.call?.k==='fn')follow(n.call.fn);
  }
  follow(prog.sky);
  for(const [caller,nodes] of closure){
    if(!nodes)continue;
    for(const s of nodes){
      if(s.k!=='let'||s.mut||s.e?.call?.k!=='fn'||s.e.ty.k!=='vec')continue;
      const uses=nodes.filter(v=>v.k==='name'&&v.ref===s.v);
      if(uses.length!==1)continue;
      const cmp=nodes.find(v=>v.k==='bin'&&v.a?.k==='member'&&v.a.a===uses[0]&&v.a.swz?.length===1);
      if(!cmp)continue;
      const callee=s.e.call.fn;
      const projection=project(callee,cmp,closure);
      if(!projection)continue;
      const {fn,proof}=projection;
      const fresh={...s.v,ty:T.bool};
      const binding={...s,v:fresh,e:{...s.e,call:{...s.e.call,fn},f:{...s.e.f,ref:fn},ty:T.bool}};
      const access={...uses[0],ref:fresh,ty:T.bool};
      const body=map(caller.body,new Map([[s,binding],[cmp,access]]));
      return {caller,fn,body,plan:{kind:'terminal predicate',caller:caller.name,callee:callee.name,local:s.name,...proof}};
    }
  }
}

export function specialize(stock){
  const {prog,diags}=stock;
  const p=analyze(prog);
  if(!p||emitWgsl(prog,diags).code!==stock.wgsl)return {compiled:stock};
  const {caller,fn,body,plan}=p;
  const before=caller.body;
  // The emitter resolves functions by identity. Restore the original graph
  // immediately after emitting this independent program.
  let code;
  try{
    caller.body=body;
    code=emitWgsl({...prog,fns:[...prog.fns,fn]},diags).code;
  }finally{caller.body=before;}
  if(diags.errors.length||code===stock.wgsl)return {compiled:stock};
  return {compiled:withShader(stock,code),plan};
}
