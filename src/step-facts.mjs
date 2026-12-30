// Prove a loop-invariant scalar predicate inductively. A successful transition
// must publish either its input point or an immutable value that passed the
// very same checked predicate. No assumption about the physical equation.
import {T} from './types.mjs';

const named=(e,v)=>!!v&&e?.k==='name'&&e.ref===v;
const member=(e,v,k)=>e?.k==='member'&&e.name===k&&named(e.a,v);
const block=s=>s?.a?.body;
const returns=(s,v)=>s?.k==='return'&&named(s.e,v);
const predicate=e=>e?.k==='un'&&e.op==='!'&&!e.opfn&&e.a.call?.k==='fn'&&e.a.args.length===1?e.a:null;

// Only interpret a pure boolean predicate on the actual f32 operand bits.
// Unknown operators and free symbols make the proof fail closed.
function accepts(fn,x){
  if(fn.params.length!==1||fn.params[0].ty!==T.f32||fn.ret!==T.bool)return false;
  const source=fn.params[0].v;
  const bits=new Int32Array(new Float32Array([x]).buffer)[0],locals=new Map();
  function known(e){
    if(e.k==='name')return locals.get(e.ref);
    if(e.k==='int'&&e.v===(e.v|0))return e.v;
    if(e.call?.k==='intr'&&e.call.name==='bits'&&named(e.args[0],source))return bits;
    if(e.k!=='bin'||e.opfn)return;
    const a=known(e.a),b=known(e.b);
    if(a===undefined||b===undefined)return;
    switch(e.op){
      case '&':return a&b;
      case '==':return a===b;
      case '>=':return a>=b;
      case '<':return a<b;
      case '&&':return a&&b;
      case '||':return a||b;
    }
  }
  for(const s of fn.body.body){
    if(s.k==='return')return known(s.e)===true;
    if(s.k!=='let'||s.mut)return false;
    const n=known(s.e);
    if(n===undefined)return false;
    locals.set(s.v,n);
  }
  return false;
}

export function stepFacts(fn,seed,tolerance){
  if(!Number.isFinite(tolerance)||tolerance<0||tolerance>0&&tolerance<2**-126)return;
  const [point,loop,last]=fn.body.body;
  if(point?.k!=='let'||!point.mut||loop?.k!=='for'||!loop.equationLoop||last?.k!=='let'||
     !named(point.e,fn.params[0]?.v)||loop.lo.k!=='int'||loop.lo.v!==0||loop.hi.k!=='int'||
     !(loop.hi.v>0&&loop.hi.v<=0x7fffffff)||loop.body.body.length!==3)return;
  const [attempt,stop,advance]=loop.body.body;
  const step=attempt.e?.call?.fn;
  if(attempt.k!=='let'||attempt.mut||!step||step.params.length!==4||last.e?.call?.fn!==step||
     stop.k!=='if'||stop.b||block(stop)?.length!==1||!returns(block(stop)[0],attempt.v)||
     advance.k!=='assign'||advance.op!=='='||!named(advance.target,point.v)||
     !member(advance.e,attempt.v,'point'))return;
  for(const call of [attempt.e,last.e]){
    if(call.args?.length!==4||!named(call.args[0],point.v)||!named(call.args[2],fn.params[1]?.v))return;
  }
  if(!named(attempt.e.args[3],loop.v)||last.e.args[3].k!=='int'||last.e.args[3].v!==loop.hi.v)return;
  const [p,,eps,it]=step.params.map(p=>p.v),body=step.body.body;
  const [root,entry]=body,write=body.at(-2);
  const slot=step.ret.fields?.findIndex(f=>f.name==='point')??-1;
  if(root?.k!=='let'||root.e.k!=='struct'||slot<0||!named(root.e.vals[slot],p)||
     entry?.k!=='if'||write?.k!=='assign'||write.op!=='='||!member(write.target,root.v,'point')||
     write.e.k!=='name'||write.e.ref?.mut!==false||!returns(body.at(-1),root.v))return;
  // The only other writes may change status. No condition can bypass a
  // guard to reach the final assignment, nor return another point.
  const proven=new Set();
  const status=s=>s.k==='assign'&&member(s.target,root.v,'status');
  for(const s of body.slice(1,-2)){
    if(s.k==='let'&&!s.mut||status(s))continue;
    if(s.k!=='if'||s.b||!returns(block(s).at(-1),root.v)||!block(s).slice(0,-1).every(status))return;
    const test=predicate(s.c);
    if(test&&named(test.args[0],write.e.ref))proven.add(test.call.fn);
  }
  let removed=0;
  function reduce(e){
    if(e.k==='bin'&&e.op==='||'&&!e.opfn){
      const a=reduce(e.a),b=reduce(e.b);
      return a&&b?{...e,a,b}:a??b;
    }
    const test=predicate(e);
    if(test&&(named(test.args[0],p)&&proven.has(test.call.fn)&&accepts(test.call.fn,seed)||
              named(test.args[0],eps)&&accepts(test.call.fn,tolerance))||
       e.k==='bin'&&e.op==='<'&&!e.opfn&&e.b.v===0&&['int','float'].includes(e.b.k)&&
         (named(e.a,it)||named(e.a,eps))){
      removed++;return;
    }
    return e;
  }
  const c=reduce(entry.c);
  if(!removed||!c)return;
  const steps=body.map(s=>s===entry?{...s,c}:s);
  return {sites:new Set([attempt.e,last.e]),removed,specialized:{...step,name:step.name+'$checked',body:{...step.body,body:steps}},original:step};
}
