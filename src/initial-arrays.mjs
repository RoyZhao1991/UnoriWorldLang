// Constant scalars are inlined, but arrays live in Wasm memory. Allocating
// their slots in declaration order is part of the ABI. Only the stores may
// move, and only behind the values they read. Follow checked bindings, not
// names (including default fields and configured instances of one module).
export function initialArrays(consts,err){
  const ordered=[],pending=new Map(),done=new Set(),path=[];
  const label=s=>s.mod.name+'.'+s.name;
  function reads(owner){
    const seen=new Set(),out=new Map();
    function helper(fn){
      if(!fn?.body||seen.has(fn))return;
      seen.add(fn);
      block(fn.body);
    }
    function expr(e){
      if(!e)return;
      if(e.ref){
        const s=e.ref;
        if(s.k!=='const')return;
        if(s.ty.k==='array'){
          if(!out.has(s))out.set(s,e.sp);
        }else if(!seen.has(s)){
          seen.add(s);
          expr(s.decl.e);
        }
        return;
      }
      // len is lowered to a literal and does not even load the array.
      if(e.call?.k==='intr'&&e.call.name==='len')return;
      helper(e.call?.fn);
      helper(e.opfn);
      expr(e.c);
      if(e.k==='ifx'&&e.c.k==='bool')return expr(e.c.v?e.a:e.b);
      expr(e.a);
      if(e.k==='bin'&&e.a.k==='bool'&&
          (e.op==='&&'&&!e.a.v||e.op==='||'&&e.a.v))return;
      expr(e.b);
      expr(e.i);
      for(const value of e.vals??e.args??e.items??[])expr(value);
    }
    function block(b){
      for(const s of b?.body??[]){
        expr(s.e);expr(s.target);expr(s.c);expr(s.lo);expr(s.hi);
        helper(s.opfn);
        if(s.k==='if'){
          if(s.c.k==='bool')block(s.c.v?s.a:s.b);
          else{block(s.a);block(s.b);}
        }
        if(s.k==='for'||s.k==='while')block(s.body);
        if(s.k==='return'||s.k==='break'||s.k==='continue')break;
      }
    }
    if(!owner.decl.attrs.baked&&!owner.meshSample)expr(owner.decl.e);
    return out;
  }
  // Iterative DFS keeps long chains of references off the JS call stack.
  function enter(s){
    pending.set(s,path.length);
    path.push({s,edges:reads(s).entries()});
  }
  for(const s of consts){
    if(s.ty.k!=='array'||done.has(s))continue;
    enter(s);
    while(path.length){
      const top=path.at(-1),edge=top.edges.next();
      if(edge.done){
        ordered.push(top.s);done.add(top.s);pending.delete(top.s);path.pop();
        continue;
      }
      const [next,sp]=edge.value;
      if(done.has(next))continue;
      if(pending.has(next)){
        const cycle=path.slice(pending.get(next)).map(p=>p.s);
        err('E0208',sp,'cyclic array initialization: '+[...cycle,next].map(label).join(' -> '),
          'make one value independent or move the feedback to state',
          cycle.map(c=>({sp:c.sp,msg:label(c)+' declared here'})));
        return;
      }
      enter(next);
    }
  }
  return ordered;
}
