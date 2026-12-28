// Reduce repeated evaluation across adjacent output elements. A width W
// on an expression means the value is invariant for every contiguous
// [k*W,(k+1)*W) block. Width zero means independent of the first parameter.
// Divisors are only inferred for a non-negative, unmodified dispatch index.
// A compute stage reads a snapshot, including reads of its own destination.
const gcd=(a,b)=>b?gcd(b,a%b):a;
const maxRecords=8;

// The profitability test never determines correctness. In particular, a
// cheap, per-element projection is usually better left fully parallel.
function substantial(f,visited=new Set()){
  if(!f||visited.has(f))return false;
  visited.add(f);
  const work=body=>body?.body?.some(s=>s.k==='for'||s.k==='if'&&(work(s.a)||work(s.b)));
  return f.body?.body?.length>=12||work(f.body)||f.calls.some(c=>substantial(c.fn,visited));
}

// On light kernels register lifetimes and serial stores can dominate.
// Default to grouping work with nested iteration, including loops reached
// through calls. The differential build also tests smaller workloads.
function nestedWork(fn){
  const seen=new Map();
  function body(f,outer){
    if(!f?.body)return false;
    const mask=outer?2:1;
    if(seen.get(f)&mask)return false;
    seen.set(f,(seen.get(f)??0)|mask);
    function calls(e,loop){
      if(!e)return false;
      if(e.call?.k==='fn'&&body(e.call.fn,loop))return true;
      return !!(calls(e.a,loop)||calls(e.b,loop)||calls(e.c,loop)||calls(e.i,loop)||
        (e.args??e.vals)?.some(a=>calls(a,loop)));
    }
    function walk(b,loop){
      return b?.body?.some(s=>s.k==='for'?loop||walk(s.body,true):
        s.k==='if'?calls(s.c,loop)||walk(s.a,loop)||walk(s.b,loop):calls(s.e,loop));
    }
    return walk(f.body,outer);
  }
  return body(fn,false);
}

export function recordPlan(fn,count,mode='auto'){
  const statements=fn.body.body,lets=statements.slice(0,-1),last=statements.at(-1);
  if(last?.k!=='return'||!last.e||lets.some(s=>s.k!=='let'||s.mut))return;
  const index=fn.params[0].v,vars=new Map(fn.params.map((p,i)=>[p.v,i?0:1]));
  const widths=new Map(),children=new Map(),worth=new Set();
  const skip=Symbol();
  function visit(e){
    if(widths.has(e))return widths.get(e);
    let width=0,nodes=[];
    if(e.ref?.k==='local'){
      if(!vars.has(e.ref))throw skip;
      width=vars.get(e.ref);
    }else if(e.ref?.k==='storage'||e.ref?.k==='const'||['int','float','bool','color'].includes(e.k)){
      // No lane dependence in a buffer binding, unlike its subscript.
    }else if(e.k==='index')nodes=[e.a,e.i];
    else if(e.k==='un'||e.k==='member')nodes=[e.a];
    else if(e.k==='struct')nodes=e.vals;
    else if(e.k==='call'&&!e.image&&!e.field)nodes=e.args;
    else if(e.k==='bin'&&!e.opfn&&!['&&','||'].includes(e.op)){
      if(e.a.ref===index&&e.b.k==='int'&&e.op==='/'&&e.b.v>0&&e.b.v<=0x7fffffff)
        width=e.b.v;
      else nodes=[e.a,e.b];
    }else throw skip; // No speculation across guards or control flow.
    for(const x of nodes)width=gcd(width,visit(x));
    if(width>1&&e.call?.k==='fn'&&
       (mode==='force'?substantial(e.call.fn):nestedWork(e.call.fn)))worth.add(e);
    widths.set(e,width);children.set(e,nodes);
    return width;
  }
  try{
    for(const s of lets)vars.set(s.v,visit(s.e));
    visit(last.e);
  }catch(e){if(e===skip)return;throw e;}
  if(!worth.size)return;
  // Don't turn a very wide row into one serial thread. Choose a common
  // aligned subdivision, leaving unrelated computations lane-dependent.
  let records=1,best=0;
  for(let n=2;n<=Math.min(count,maxRecords);n++){
    let score=0;
    for(const e of worth)if(widths.get(e)%n===0)score+=1-1/n;
    if(score>best){best=score;records=n;}
  }
  if(records===1)return;
  const shared=[],perLane=[],common=e=>widths.get(e)%records===0;
  function split(e){
    if(common(e)&&worth.has(e))shared.push({e});
    else for(const a of children.get(e))split(a);
  }
  for(const s of lets){
    if(common(s.e))shared.push(s);
    else{split(s.e);perLane.push(s);}
  }
  split(last.e);
  return {records,index,shared,perLane,result:last.e,count,
    invocations:Math.ceil(count/records),groups:Math.ceil(count/(64*records))};
}

// Reuse the ordinary WGSL expression emitter and its typed declarations.
// No generated shader is parsed or edited. A partial final group uses the
// same guarded destination indices as the per-element fallback.
export function emitRecords(plan,scope,{ex,ty,local}){
  const {shared,perLane,index,result,records,count}=plan;
  const lines=['{'];
  const names=scope.recordNames=new Map();
  let serial=0;
  for(const {e,name} of shared){
    const id=name?local(name):'record_value_'+serial++;
    lines.push('  let '+id+': '+ty(e.ty)+' = '+ex(e)+';');
    if(!name)names.set(e,id);
  }
  const base=local(index.name);
  scope.recordIndex={index,name:'record_index'};
  lines.push('  for(var lane=0i;lane<'+records+'i;lane++){',
    '    let record_index = '+base+' + lane;');
  if(count%records)lines.push('    if(record_index>='+count+'i){break;}');
  for(const s of perLane)lines.push('    let '+local(s.name)+': '+ty(s.e.ty)+' = '+ex(s.e)+';');
  lines.push('    dst[record_index] = '+ex(result)+';','  }','}');
  return lines.join('\n');
}
