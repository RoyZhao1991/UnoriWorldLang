// Eligibility is solely a fact about the effective matrix and the
// already-chosen pivot order. All original relations are still evaluated.
export function startForest(steps,fixed,gains,edge){
  if(fixed.length!==1)return;
  const sections=new Map(),inputs=new Map(),rows=[];
  for(let i=0;i<steps.length;i++){
    const {pivot,neighbors}=steps[i];
    if(neighbors.length!==steps.length-i||neighbors[0]!==fixed[0])return;
    const row=[];
    for(let j=i+1;j<steps.length;j++){
      const key=edge(pivot,steps[j].pivot),g=gains.get(key);
      if(typeof g!=='string')return;
      row.push(g);inputs.set(key,g);
    }
    rows.push(row);
    if(row.length>1)sections.set(pivot,{next:steps[i+1].pivot,tests:[],copy:new Map(),width:row.length});
  }
  if(sections.size)return {sections,rows,inputs};
}

export function forestPlan(forest,inputs,body,references){
  const slot=new Map(inputs.map((name,i)=>[name,i]));
  const rows=forest.rows.map(row=>row.map(x=>slot.get(x)));
  if(rows.flat().some(j=>j===undefined))return;
  const groups=[],discard=new Set(),always=[];
  let next=0;
  for(const {first,last,copy,tests,width} of forest.sections.values()){
    if(!(first>=next&&last>first)||tests.length!==width*(width-1)/2||copy.size!==width-1)return;
    for(;next<first;next++)always.push(body[next]);
    const exports=[];
    for(;next<last;next++){
      const s=body[next];
      if(!copy.has(s.name)){discard.add(s.name);continue;}
      const input=slot.get(copy.get(s.name));
      if(input===undefined)return;
      exports.push([next,input]);
    }
    if(exports.length!==copy.size)return;
    groups.push({first,last,exports});
    next++;
  }
  // Reject CSE reaching into an intermediate value from any statement
  // that executes even on a sparse path, including returned fields.
  if(references(always.concat(body.slice(next)),discard).length)return;
  return {rows,groups};
}

export function emitForest({rows,groups},callee,list,{L,B,U,I,cmp,iadd,into,emit,stmt,newLocal}){
  const slot=i=>list[i].v.ids[0];
  const arg=i=>L(callee.params[i].v.ids[0]);
  const bits=i=>U('i32.reinterpret_f32','i32',arg(i));
  const or=(a,b)=>B('i32.or','i32',a,b);
  const dense=newLocal('i32');
  function signs(from,to){
    if(to===from+1)return rows[from].map(bits).reduce(or);
    const mid=(from+to)>>1;
    return or(signs(from,mid),signs(mid,to));
  }
  const sign=cmp('i32.lt_s',signs(0,rows.length-1),I(0));
  const excess=rows.filter(row=>row.length>1).map(row=>{
    const zeros=row.map(i=>U('i32.eqz','i32',bits(i))).reduce(iadd);
    return cmp('i32.lt_s',zeros,I(row.length-1));
  });
  emit({o:'set',id:dense,e:excess.reduce(or,sign)});
  let i=0;
  for(const {first,last,exports} of groups){
    while(i<first)stmt(list[i++]);
    const th=into(()=>{while(i<=last)stmt(list[i++]);});
    const el=exports.map(([out,incoming])=>({o:'set',id:slot(out),e:arg(incoming)}));
    el.push({o:'set',id:slot(last),e:I(0)});
    emit({o:'if',c:L(dense),th,el});
  }
  while(i<list.length-1)stmt(list[i++]);
}
