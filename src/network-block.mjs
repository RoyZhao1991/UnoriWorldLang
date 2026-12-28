// Sparse LDL^T of the *coupled* tangent of a vec2 potential network.
// A Hessian contributes H to each free endpoint and -H between them.
// Fixed endpoints have zero correction and contribute no additional DOFs.
// Once a block is eliminated, the fill blocks need not be symmetric
// individually. Only the full scalar matrix retains its symmetry.
import {sumTerms} from './network-plan.mjs';

export function blockTangent({name,sp,edges,group,number,helpers,bad}){
  const {unknown,steps}=group;
  const first=new Map(unknown.map((node,i)=>[node,2*i]));
  const width=2*unknown.length;
  if(edges.length*4+width>1000)
    bad(sp,'vector tangent exceeds 1000 scalar arguments after lowering',
      'combine parallel laws or split the component at known physical boundaries');

  // Use the existing minimum-fill order. Within each pivot, eliminate x
  // first and then y. Pre-count the triangular updates before emitting AST.
  const schedule=[];
  let work=0;
  for(const {pivot,neighbors} of steps){
    const p=first.get(pivot),tail=[];
    for(const node of neighbors)if(first.has(node)){
      const i=first.get(node);
      tail.push(i,i+1);
    }
    work+=(tail.length+1)**2;
    schedule.push([p,[p+1,...tail]],[p+1,tail]);
  }
  if(work>16384)
    bad(sp,'vector tangent exceeds the sparse expansion budget',
      'split the component at known physical boundaries');

  const fn='$block'+number+'_'+name,struct='$Step'+number+'_'+name;
  const params=[],program=[];
  const type=name=>({k:'tname',name,sp});
  const id=name=>({k:'name',name,sp});
  const f=v=>({k:'float',v,sp});
  const lane=(a,name)=>({k:'member',a,name,nsp:sp,sp});
  const ctor=(name,...args)=>({k:'call',f:id(name),args,sp});
  const binary=(op,a,b)=>({k:'bin',op,a,b,sp});
  const mul=(a,b)=>binary('*',a,b),div=(a,b)=>binary('/',a,b);
  const sub=(a,b)=>binary('-',a,b),add=(a,b)=>binary('+',a,b);
  const neg=a=>({k:'un',op:'-',a,sp});
  const and=(a,b)=>binary('&&',a,b);
  const ret=e=>({k:'return',e,sp});
  const result=solution=>({k:'struct',name:id(struct),sp,fields:[
    {name:'status',sp,value:{k:'int',v:solution?0:1,sp}},
    ...unknown.map((name,i)=>({name,sp,value:solution?
      ctor('vec2',solution[2*i],solution[2*i+1]):ctor('vec2',f(0))}))
  ]});
  function param(t){
    const name='$a'+params.length;
    params.push({name,sp,tyx:type(t)});
    return id(name);
  }
  function save(e){
    const name='$s'+program.length;
    program.push({k:'let',name,nsp:sp,sp,mut:false,e});
    return id(name);
  }
  const failure=save(result(null));
  function requireValid(c){
    program.push({k:'if',sp,c:{k:'un',op:'!',a:c,sp},
      a:{k:'block',body:[ret(failure)],sp},b:null});
  }
  const sum=terms=>sumTerms(terms,(a,b)=>a===0?b:save(add(a,b)),(a,b)=>save(sub(a,b)));

  // A scalar slot is named independent of elimination order. Keep the
  // original link order for compensated addition of parallel contributions.
  const key=(i,j)=>Math.min(i,j)*width+Math.max(i,j);
  const terms=new Map();
  function append(i,j,v){
    const k=key(i,j);
    if(!terms.has(k))terms.set(k,[]);
    terms.get(k).push(v);
  }
  for(const {a,b} of edges){
    const u=first.get(a),v=first.get(b),h=param('vec4');
    // The caller has already checked symmetry and averaged the mixed
    // partials. Both inner lanes contain that same rounded value.
    const xx=lane(h,'x'),xy=lane(h,'y'),yy=lane(h,'w');
    for(const i of [u,v])if(i!==undefined){
      append(i,i,xx);append(i,i+1,xy);append(i+1,i+1,yy);
    }
    if(u!==undefined&&v!==undefined){
      append(u,v,neg(xx));append(u,v+1,neg(xy));
      append(u+1,v,neg(xy));append(u+1,v+1,neg(yy));
    }
  }
  const matrix=new Map([...terms].map(([k,list])=>[k,sum(list)]));
  const rhs=[];
  for(let i=0;i<unknown.length;i++){
    const q=param('vec2');
    rhs.push([lane(q,'x')],[lane(q,'y')]);
  }
  const initial=rhs.map((_,i)=>matrix.get(key(i,i)));
  const reverse=[];
  const minimum=f(2**-126),maximum=f((2-2**-23)*2**127);
  for(const [p,tail] of schedule){
    const d=matrix.get(key(p,p)),b=sum(rhs[p]);
    // Reject a collapsed Schur pivot even when it rounded to a small
    // positive number. Compare with the same DOF before elimination so
    // independent changes of axis scale do not create a false singularity.
    let valid=and(binary('>=',d,minimum),binary('<=',d,maximum));
    if(d!==initial[p])valid=and(valid,binary('>=',d,mul(f(Math.sqrt(2**-23)),initial[p])));
    requireValid(valid);
    const row=tail.map(i=>matrix.get(key(i,p)));
    reverse.push({p,d,b,tail,row});
    for(let j=0;j<tail.length;j++){
      const i=tail[j],factor=save(div(row[j],d));
      rhs[i].push(save(neg(mul(factor,b))));
      for(let k=j;k<tail.length;k++){
        const pos=key(i,tail[k]),a=matrix.get(pos),update=mul(factor,row[k]);
        matrix.set(pos,save(a?sub(a,update):neg(update)));
      }
    }
  }
  const solution=[];
  for(const {p,d,b,tail,row} of reverse.reverse()){
    const numerator=sum([b,...tail.map((j,i)=>save(neg(mul(row[i],solution[j]))))]);
    const x=solution[p]=save(div(numerator,d)),magnitude=ctor('abs',x);
    requireValid(and(binary('<=',magnitude,maximum),
      binary('||',binary('==',numerator,f(0)),binary('>=',magnitude,minimum))));
  }
  program.push(ret(result(solution)));
  helpers.push({k:'struct',name:struct,nsp:sp,sp,pub:false,attrs:{},
    fields:['status',...unknown].map((name,i)=>({name,sp,tyx:type(i?'vec2':'i32')}))},
    {k:'fn',name:fn,nsp:sp,sp,pub:false,attrs:{},params,retx:type(struct),
      body:{k:'block',body:program,sp}});
  return fn;
}
