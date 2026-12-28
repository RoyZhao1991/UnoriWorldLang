// An explicitly invoked CPU change handler. Reuse the checker's resolved
// call graph and state identities, including configured copies of modules.
import {T} from './types.mjs';

const supported=new Set([T.bool,T.i32,T.f32,T.vec2,T.vec3,T.vec4]);
const key=s=>s.mod.name+'.'+s.name;
export function checkChanges(fns,options,readbacks,diags){
  const handlers=fns.filter(f=>Object.hasOwn(f.attrs??{},'on_change'));
  if(!handlers.length)return;
  const bad=(sp,msg,help)=>diags.error('E0465',sp,msg,help);
  const writers=new Map();
  for(const f of fns)for(const e of f.direct){
    if(e.eff!=='state.write'||!e.state)continue;
    if(!writers.has(e.state))writers.set(e.state,new Set());
    writers.get(e.state).add(f);
  }
  const external=new Set([...readbacks.map(r=>r.dst),...Object.values(options.checkpoint??{})]);
  for(const root of handlers){
    if(root.attrs.on_change!==true||root.params.length||root.ret!==T.void||root.decl?.part){
      bad(root.sp,'@on_change needs a CPU function with no parameters or return value','use @on_change fn refresh(){...}');continue;
    }
    const before=diags.list.length;
    const reads=new Set(),writes=new Set(),seen=new Set(),active=new Set();
    function visit(f,sp){
      if(active.has(f))return bad(sp,'@on_change cannot depend on a recursive call');
      if(seen.has(f))return;
      seen.add(f);active.add(f);
      if(f!==root&&Object.hasOwn(f.attrs??{},'on_change'))bad(sp,'call each @on_change function explicitly outside the other');
      if(f.rtAccess)bad(sp,'@on_change cannot depend on runtime buffers');
      for(const e of f.fixed??f.direct){
        const s=e.state;
        if(!s){
          bad(f===root?e.sp:sp,'@on_change cannot call code that '+e.what,
            'pass varying values through scalar or vector state, keep scheduling and events in the caller');
          continue;
        }
        if(!supported.has(s.ty)||s.rt||s.decl.attrs.trace)bad(e.sp,'@on_change needs a bool, i32, f32 or vector state');
        if(e.eff==='state.read')reads.add(s);
        else if(f!==root)bad(sp,'@on_change helpers cannot write state','move the assignment to the annotated function');
        else if(writers.get(s).size!==1||external.has(s))bad(e.sp,'@on_change needs exclusive write access to '+key(s));
        else writes.add(s);
      }
      for(const c of f.calls)if(c.fn&&!c.internal)visit(c.fn,c.sp);
      active.delete(f);
    }
    visit(root,root.sp);
    // An owned counter or intermediate is a result, never its own trigger.
    // No external code can mutate it between invocations.
    const inputs=[...reads].filter(s=>!writes.has(s));
    if(!writes.size||!inputs.length){
      if(diags.list.length===before)bad(root.sp,'@on_change needs both a read-only state dependency and an exclusively written result');
      continue;
    }
    root.changeInputs=inputs;
    (options.onChange??=[]).push({module:root.mod.name,name:root.name,
      inputs:inputs.map(key),writes:[...writes].map(key),snapshotBytes:4*(1+inputs.reduce((n,s)=>n+s.ty.words,0))});
  }
}
