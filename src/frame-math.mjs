// A checked, ordinary kernel with only an index argument is a function
// of its index and entry storage. The read set includes called functions.
// Find which frame outputs can survive a new frame. Do not assume that a
// producer declared later ran before its consumer, even for an acyclic graph.
export function frameMath({buffers,jobs,live},clockFree){
  const untimed=new Set(clockFree);
  const fields=new Map(buffers.map(b=>[b.name,b]));
  const unavailable=new Set(live?.map(x=>x.name));
  const writers=new Map();
  for(const j of jobs){
    if(j.reads.includes(j.target))unavailable.add(j.target);
    if(j.rate!=='frame')continue;
    if(writers.has(j.target))unavailable.add(j.target);
    writers.set(j.target,j);
  }
  const order=new Map(jobs.map((j,i)=>[j,i]));
  const reusable=new Set(),plan=[];
  for(const [index,j] of jobs.entries()){
    if(j.rate!=='frame')continue;
    const dst=fields.get(j.target);
    const lanes=Math.ceil(dst.count/(j.records??1));
    const reason=j.inverse||j.rank?'primitive':
      !untimed.has(index)?'clock':
      unavailable.has(j.target)?'feedback-or-multiple-writers':
      j.reads.some(name=>unavailable.has(name))?'untracked-input':
      j.reads.some(name=>order.get(writers.get(name))>=index)?'previous-frame':
      j.reads.some(name=>writers.has(name)&&!reusable.has(name))?'always-written':
      lanes<64?'small-workload':null;
    if(!reason)reusable.add(j.target);
    plan.push({index,name:j.name,target:j.target,reads:j.reads,
      ...(!j.inverse&&!j.rank?{lanes}:{}),...(reason?{reason}:{})});
  }
  return plan;
}

// Record all uses while the checked expression emitter walks the kernel
// and its callees. An input is row-local only if *every* occurrence is
// a direct read of that invocation's own row, with no clamp at the end.
// Rebinding a slice is valid only when the index has no other uses.
// Absolute indices can still recompute a prefix from invocation zero.
export function rowDependencies(index){
  const occurrences=new Map(),direct=new Map();
  let uses=0;
  return {
    visit(e){
      if(e.ref===index)uses++;
      if(e.ref?.k==='storage')occurrences.set(e.ref,(occurrences.get(e.ref)??0)+1);
      if(e.k==='index'&&e.a.ref?.k==='storage'&&e.i.ref===index)
        direct.set(e.a.ref,(direct.get(e.a.ref)??0)+1);
    },
    plan(reads,count){
      if(count<128)return;
      const inputs=[];
      let covered=0;
      for(const [i,s] of [...reads.keys()].entries()){
        const n=direct.get(s);
        if(!n||n!==occurrences.get(s)||!Number.isInteger(s.ty.n)||s.ty.n<count)continue;
        inputs.push(i);
        covered+=n;
      }
      if(inputs.length)return {inputs,relative:uses===covered};
    }
  };
}

// A pair has the same invalidation frontier only for two consecutive,
// single-writer, pure maps on exactly the same row domain. Storage remains
// public: a third job (or the host) may still read either result.
export function* framePairs(plan,ranges,{buffers,jobs}){
  const byName=new Map(buffers.map(b=>[b.name,b]));
  const writers=new Map();
  for(const j of jobs)writers.set(j.target,(writers.get(j.target)??0)+1);
  for(let i=0;i<plan.length-1;i++){
    const a=plan[i],b=plan[i+1];
    if(a.reason||b.reason||b.index!==a.index+1||!ranges[a.index]?.relative||!ranges[b.index]?.relative||
       a.reads.length>6||ranges[a.index].inputs.length!==a.reads.length||
       b.reads.length!==1||b.reads[0]!==a.target||writers.get(a.target)!==1||writers.get(b.target)!==1||
       byName.get(a.target).count!==byName.get(b.target).count||a.reads.includes(b.target))continue;
    yield {a,b};
  }
}
