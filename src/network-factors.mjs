// Count pair updates that actually contribute to a later pivot. Do not
// count fixed/fixed pairs. Keys and most outputs of a reuse block scale
// with the assembled edges; the benefit scales with these pair updates.
export function factorChoice({steps,unknown,storage,gains,policy='auto'}){
  const updates=steps.reduce((sum,{neighbors})=>{
    const n=neighbors.length,fixed=neighbors.filter(a=>!unknown.has(a)).length;
    return sum+(n*(n-1)-fixed*(fixed-1))/2;
  },0);
  const assembled=gains.size;
  const skip=policy==='off'?'author':
    [...unknown].some(n=>!storage.has(n))?'no positive storage proof':
    2*updates<3*assembled?'insufficient pair updates':null;
  return {policy,updates,assembled,skip};
}

// Extract the scalar elimination subgraph reached only from the assembled
// coefficients. Keep both source vectors, histories, observations and the
// final residual in their original solve. No law or call can be moved here.
function scalar(e,available){
  switch(e.k){
    case 'float':return true;
    case 'name':return available===null||available.has(e.name);
    case 'bin':return scalar(e.a,available)&&scalar(e.b,available);
    case 'un':return scalar(e.a,available);
    case 'ifx':return scalar(e.c,available)&&scalar(e.a,available)&&scalar(e.b,available);
    default:return false;
  }
}
function references(statements,select){
  const found=new Set(),stack=statements.slice();
  while(stack.length){
    const s=stack.pop();
    if(s.k==='name'&&select.has(s.name))found.add(s.name);
    for(const k in s){
      const v=s[k];
      if(k!=='sp'&&k!=='nsp'&&v&&typeof v==='object')stack.push(v);
    }
  }
  return [...found];
}

export function factorProgram({stage,program,helpers,ret,name,sp}){
  const id=name=>({k:'name',name,sp});
  const int=v=>({k:'int',v,sp});
  const type=name=>({k:'tname',name,sp});
  const block=body=>({k:'block',body,sp});
  const letValue=(name,e)=>({k:'let',name,nsp:sp,sp,mut:false,e});
  const bin=(op,a,b)=>({k:'bin',op,a,b,sp});
  const {start,end,roots}=stage,pending=[];
  const available=new Set(roots),body=[],outside=[],defs=new Set();
  let guards=0;
  for(let i=start;i<end;i++){
    const s=program[i];
    if(s.k==='if'){
      const failure=s.a.body[0],fields=failure?.e?.fields;
      const status=fields?.[0]?.value,residual=fields?.[1]?.value;
      if(!scalar(s.c,available)||s.b||s.a.body.length!==1||failure.k!=='return'||
         status?.k!=='int'||status.v!==3||residual?.k!=='float'||residual.v!==0)return;
      // Merge equal-sized guard groups as soon as their inputs exist.
      // A binary carry keeps both live guard values and depth logarithmic.
      let current=s.c;
      for(let bit=1;bit&guards;bit<<=1)current=bin('||',pending.pop(),current);
      const tag='$guard'+guards;
      body.push(letValue(tag,current));
      pending.push(id(tag));
      guards++;
    }else if(s.k==='let'&&!s.mut&&s.tyx?.name==='f32'&&scalar(s.e,available)){
      available.add(s.name);
      defs.add(s.name);
      body.push(s);
    }else if(s.k==='let'&&!s.mut&&s.tyx?.name==='f32'&&scalar(s.e,null)){
      // RHS arithmetic may be delayed, but a call or a checked integer
      // operation must never move past a guard that can return early.
      outside.push(s);
    }else return;
  }
  const outputs=references(outside.concat(program.slice(end)),defs);
  const inputs=references(body.map(s=>s.e),new Set(roots));
  // The scalar ABI allows 1,000 inputs and results, including status.
  if(!guards||!inputs.length||!outputs.length||inputs.length>1000||outputs.length>=1000)return;
  const struct='$Factors$'+name,fn='$factor$'+name;
  const member=name=>({k:'member',a:id('$factors'),name,nsp:sp,sp});
  const fields=['status',...outputs];
  // All internal failures have the same observable result. The selected
  // scalar f32 operations cannot trap. A failed factorization is rejected
  // before any of its values can affect a solution or retained state.
  body.push(letValue('$fault',{k:'ifx',sp,c:pending.reverse().reduce((a,b)=>bin('||',b,a)),a:int(3),b:int(0)}));
  body.push({k:'return',sp,e:{k:'struct',name:id(struct),sp,
    fields:fields.map((name,i)=>({name,sp,value:id(i?name:'$fault')}))}});
  helpers.push({k:'struct',name:struct,nsp:sp,sp,pub:false,attrs:{},
    fields:fields.map((name,i)=>({name,sp,tyx:type(i?'f32':'i32')}))},
    {k:'fn',name:fn,pub:false,attrs:{},sp,nsp:sp,
      params:inputs.map(name=>({name,sp,nsp:sp,tyx:type('f32')})),
      retx:type(struct),body:block(body)});
  const call={k:'call',f:id(fn),args:inputs.map(id),sp,memo:{network:name,entry:fn,stage:'factor',inline:true}};
  const reject={k:'if',sp,c:bin('!=',member('status'),int(0)),a:block([ret(member('status'))]),b:null};
  program.splice(start,end-start,letValue('$factors',call),reject,...outputs.map(n=>letValue(n,member(n))),...outside);
  return {entry:fn,inputs:inputs.length,outputs:outputs.length,operations:defs.size,guards,
    key:'bitwise assembled gains including storage / time step'};
}
