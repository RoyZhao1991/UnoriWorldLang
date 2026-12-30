// Device-local immutable pipeline handles. Only a successfully published
// scene can contribute. A new caller never waits on an old native promise.
export function scenePipelines(dev,maxEntries=512,maxUnits=2**21){
  if(!Number.isSafeInteger(maxEntries)||maxEntries<0||!Number.isSafeInteger(maxUnits)||maxUnits<0)
    throw RangeError('Invalid pipeline retention bounds');
  const sources=new Map(),lru=new Set();
  let units=0,closed=false;
  const stats={lookups:0,hits:0,renderHits:0,computeHits:0,bypassed:0,stored:0,evicted:0};
  function plain(x){
    return x!==null&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype;
  }
  // Engine dictionaries only. Preserve order of sequences, type distinctions
  // and negative zero. Unknown handles and non-data properties bypass reuse.
  function data(o){
    if(!plain(o)||Reflect.ownKeys(o).length!==Object.keys(o).length)throw null;
    for(const k of Object.keys(o))if(!('value' in Object.getOwnPropertyDescriptor(o,k)))throw null;
    return o;
  }
  function list(x,fn){
    if(!Array.isArray(x)||x.length+1!==Reflect.ownKeys(x).length||Object.getPrototypeOf(x)!==Array.prototype)throw null;
    const result=[];
    for(let i=0;i<x.length;i++){
      const d=Object.getOwnPropertyDescriptor(x,i);
      if(!d||!('value' in d))throw null;
      result.push(fn(d.value));
    }
    return result;
  }
  function encode(x){
    if(x===undefined)return 'u';
    if(x===null||typeof x==='string'||typeof x==='boolean')return JSON.stringify(x);
    if(typeof x==='number'&&Number.isFinite(x))return Object.is(x,-0)?'-0':String(x);
    if(Array.isArray(x))return '['+list(x,encode).join(',')+']';
    return '{'+Object.keys(data(x)).sort().map(k=>JSON.stringify(k)+':'+encode(x[k])).join(',')+'}';
  }
  function expire(row){
    lru.delete(row);
    const {rows}=sources.get(row.source);
    rows.delete(row.key);
    units-=row.key.length;
    if(!rows.size){sources.delete(row.source);units-=row.source.length;}
    stats.evicted++;
  }
  function trim(){sources.clear();lru.clear();units=0;}
  function store(row){
    const {source,key,pipeline}=row;
    if(!pipeline||closed||!maxEntries||source.length+key.length>maxUnits)return;
    if(sources.get(source)?.rows.has(key))return;
    while(lru.size>=maxEntries||units+key.length+(sources.has(source)?0:source.length)>maxUnits)
      expire(lru.values().next().value);
    if(!sources.has(source)){sources.set(source,{source,rows:new Map()});units+=source.length;}
    const group=sources.get(source);
    row.source=group.source;
    group.rows.set(key,row);
    units+=key.length;lru.add(row);stats.stored++;
  }
  // No closure here retains a scene, its descriptor or its renderer.
  function observe(task,row){
    return task.then(pipeline=>{if(row.source!=null)row.pipeline=pipeline;return pipeline;});
  }
  function attach(programs,probe){
    const modules=new WeakMap(),groups=new WeakMap(),layouts=new WeakMap();
    let pending=[],active=true,candidateUnits=0;
    const candidateSources=new Set();
    function createShaderModule(d){
      const m=programs.createShaderModule(d);
      try{if(typeof data(d).code==='string'&&Object.keys(d).length===1)modules.set(m,d.code);}catch{}
      return m;
    }
    function createBindGroupLayout(d){
      const g=dev.createBindGroupLayout(d);
      try{groups.set(g,encode(d));}catch{}
      return g;
    }
    function createPipelineLayout(d){
      const layout=dev.createPipelineLayout(d);
      try{
        const a=list(data(d).bindGroupLayouts,g=>{
          if(!groups.has(g))throw null;
          return groups.get(g);
        });
        layouts.set(layout,encode({...d,bindGroupLayouts:a}));
      }catch{}
      return layout;
    }
    function compile(d,compute){
      if(!active||closed||programs.closed)throw Error('Inactive scene compilation');
      const issue=compute?programs.createComputePipelineAsync:programs.createRenderPipelineAsync;
      let source,key;
      if(pending)try{
        data(d);
        const v=data(compute?d.compute:d.vertex),f=d.fragment;
        source=modules.get(v.module);
        const layout=d.layout==='auto'?'auto':layouts.get(d.layout);
        if(source!==undefined&&layout!==undefined&&
           (compute?d.vertex===undefined&&f===undefined:d.compute===undefined&&
             (f===undefined||data(f).module===v.module))){
          // Explicit layouts are compared by all group descriptors. For
          // auto, the caller only takes layouts from the returned pipeline.
          const stage={...v,module:undefined};
          key=compute?'c'+encode({...d,layout,compute:stage}):
            'r'+encode({...d,layout,vertex:stage,fragment:f&&{...f,module:undefined}});
        }
      }catch{}
      if(!key||source.length+key.length>maxUnits){stats.bypassed++;return issue(d);}
      const row=sources.get(source)?.rows.get(key);
      stats.lookups++;probe?.(compute?'compute':'render',!!row);
      if(row){
        stats.hits++;stats[compute?'computeHits':'renderHits']++;
        lru.delete(row);lru.add(row);
        return Promise.resolve(row.pipeline);
      }
      // Do not cache synchronous calls: returning a handle is not proof
      // that native validation has completed.
      const task=issue(d);
      if(pending.length>=maxEntries)return task;
      // Bound the unpublished list independently. A large visit must
      // not evict validated entries before it has even been presented.
      const cost=key.length+(candidateSources.has(source)?0:source.length);
      if(candidateUnits+cost>maxUnits)return task;
      candidateUnits+=cost;
      candidateSources.add(source);
      const item={source,key};
      pending.push(item);
      return observe(task,item);
    }
    function commit(){
      if(!pending||!active||closed)return;
      for(const row of pending)store(row);
      candidateSources.clear();
      pending=null;
    }
    function release(){
      active=false;
      candidateSources.clear();
      if(pending)for(const row of pending)row.source=row.key=row.pipeline=null;
      pending=null;
    }
    return {commit,release,createBindGroupLayout,createPipelineLayout,
      programs:{...programs,get closed(){return programs.closed;},createShaderModule,
        createRenderPipelineAsync:d=>compile(d,false),createComputePipelineAsync:d=>compile(d,true)}};
  }
  return {attach,trim,close(){closed=true;trim();},
    report:()=>({...stats,entries:lru.size,sources:sources.size,units,maxEntries,maxUnits,
      rate:stats.lookups?stats.hits/stats.lookups:null})};
}
