// The graph is over resolved symbols, never names. A configured import
// owns a separate set of nodes. Keep the ordinary uniform ABI and order
// only the expression evaluations before the first authored view handler.
export function planViewBindings(bindings,err){
  const pending=new Map(),consumers=new Map(),ready=[];
  for(const u of bindings){
    const reads=u.binding.reads;
    if(!reads.size)ready.push(u);
    else pending.set(u,reads.size);
    for(const source of reads.keys()){
      if(!consumers.has(source))consumers.set(source,[]);
      consumers.get(source).push(u);
    }
  }
  for(const u of ready){
    for(const consumer of consumers.get(u)??[]){
      const count=pending.get(consumer)-1;
      if(count)pending.set(consumer,count);
      else{pending.delete(consumer);ready.push(consumer);}
    }
  }
  if(pending.size){
    // Following unsatisfied edges finds an actual cycle, even when the
    // first blocked entry is only downstream of one.
    const path=new Map();
    let u=pending.keys().next().value;
    while(!path.has(u)){
      path.set(u,path.size);
      u=[...u.binding.reads.keys()].find(v=>pending.has(v));
    }
    const loop=[...path.keys()].slice(path.get(u));
    const name=s=>s.mod.name+'.'+s.name;
    const edges=loop.map((v,i)=>{
      const w=loop[(i+1)%loop.length];
      return {msg:name(v)+' reads '+name(w),sp:v.binding.reads.get(w)};
    });
    err('E0490',edges[0].sp,'cyclic @view dependency through '+name(u),
      'break the cycle or store a previous value in simulation state',edges);
  }
  return ready;
}
