// A differentiated material has already passed the closed, pure expression
// check and its call-tree budget. Keep arithmetic in the same lexical block
// as the analytic expansion. A GPU call boundary can otherwise change which
// terms are contracted in the primal and move a ray to another root.
export function primalBindings(ex,ty){
  let serial=0,locals=new Map(),lines,lazy=false;
  function bind(type,value){
    const name='wl_arg_'+serial++;
    lines.push('let '+name+': '+ty(type)+' = '+value+';');
    return name;
  }
  return {
    local:ref=>locals.get(ref),
    statement(emit,indent){
      const outer=lines;
      lines=[];
      try{
        const result=emit();
        return lines.map(line=>indent+line+'\n').join('')+result;
      }finally{lines=outer;}
    },
    // Strict let bindings must never escape the right side of && or ||.
    // Retain ordinary calls there, still resolving the surrounding locals.
    guarded(emit){
      const prev=lazy;
      lazy=true;
      try{return emit();}finally{lazy=prev;}
    },
    invoke(e){
      if(lazy)return;
      const f=e.call.fn,body=f.body.body;
      // Preserve all control flow and mutations in ordinary WGSL functions.
      if(body.at(-1)?.k!=='return'||!body.slice(0,-1).every(s=>s.k==='let'&&!s.mut))return;
      const caller=locals,frame=new Map();
      for(const [i,p] of f.params.entries()){
        const a=e.args[i],value=ex(a);
        // Materialize even literals. WGSL constant expressions have
        // different overflow semantics from runtime function parameters.
        frame.set(p.v,bind(p.ty,value));
      }
      locals=frame;
      try{
        for(const s of body.slice(0,-1))frame.set(s.v,bind(s.v.ty,ex(s.e)));
        return ex(body.at(-1).e);
      }finally{locals=caller;}
    }
  };
}
