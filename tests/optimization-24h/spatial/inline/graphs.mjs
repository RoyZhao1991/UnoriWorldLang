// Exercise mixed-size, cyclic and repeated call subgraphs. The binary
// executes finite recursion by decreasing the first parameter per edge.
// A separate integer evaluator checks each path, including first trap.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {optimize as old} from '../../../../src/opt.mjs';
import {optimize as trial} from '../../../../../reuse/src/opt.mjs';
import {encode} from '../../../../src/wasm.mjs';
import {rng} from '../../../util.mjs';
const seed=409631;
const random=rng(seed);
const int=n=>Math.floor(random()*n);
const I=v=>({o:'c',t:'i32',v});
const L=id=>({o:'l',t:'i32',id});
const B=(op,a,b)=>({o:'b',op:'i32.'+op,t:'i32',a,b});
const ret=e=>({o:'ret',es:[e]});
const graphCount=192;
const root=createHash('sha256');
const out={seed,graphCount,functions:0,edges:0,checks:0,self:0,recursive:0,
  runs:0,skipped:0,completed:0,trapped:0,maxNodes:0,maxExpanded:0};
function generate(n){
  const funcs=Array.from({length:n},(_,i)=>({
    name:'test'+i,params:3,locals:['i32','i32','i32'],results:['i32'],labels:0,body:[]
  }));
  const sites=[],model=[];
  for(const [index,f] of funcs.entries()){
    const edges=Array.from({length:int(4)},()=>int(n));
    const base=int(17)-8,k=1+int(7),salt=int(65536);
    const guard=int(4)===0?sites.push({}):0;
    model.push({edges,base,k,salt,guard});
    const nested=[];
    let v=1;
    if(guard)nested.push({o:'nz',e:L(2),site:guard});
    for(const j of edges){
      const id=f.locals.push('i32')-1;
      nested.push({o:'call',fn:funcs[j],outs:[id],
        args:[B('sub',L(0),I(1)),B('add',L(v),I(base)),L(2)]});
      v=id;
    }
    const mul=B('mul',L(v),I(k));
    nested.push(ret(B('add',mul,I(salt))));
    f.body.push({o:'if',c:B('le_s',L(0),I(0)),th:[ret(B('add',L(1),I(base)))],el:[]});
    if(int(2))f.body.push({o:'block',lab:f.labels++,body:nested});
    else f.body.push(...nested);
    out.functions++;
    out.edges+=edges.length;
    if(edges.includes(index))out.self++;
  }
  const reaches=(i,j,seen)=>{
    if(seen.has(i))return false;
    seen.add(i);return model[i].edges.some(k=>k===j||reaches(k,j,seen));
  };
  out.recursive+=model.filter((_,i)=>reaches(i,i,new Set())).length;
  out.checks+=sites.length;
  const exports={first:funcs[0],last:funcs.at(-1)};
  for(let i=n-1;i>0;i--){const j=int(i+1);[funcs[i],funcs[j]]=[funcs[j],funcs[i]];}
  return {module:{funcs,sites,exports},model};
}
function expected(model,i,depth,value,guardInput){
  const {edges,base,k,salt,guard}=model[i];
  if(depth<=0)return (value+base)|0;
  if(guard&&!guardInput)throw guard;
  for(const next of edges)value=expected(model,next,depth-1,(value+base)|0,guardInput);
  return (Math.imul(value,k)+salt)|0;
}
for(let i=0;i<graphCount;i++){
  const {module,model}=generate(1+int(7));
  for(const passes of [{inline:true},undefined]){
    const runs=[old,trial].map(optimize=>{
      const m=optimize(structuredClone(module),passes);
      const code=encode(m,{memBytes:65536});
      const topology=JSON.stringify(m.funcs,(key,x)=>key==='fn'?x.name:x);
      return {code,topology,status:m.status,stats:m.stats};
    });
    assert.deepEqual(runs[0],runs[1]);
    const {code,stats}=runs[1];
    out.maxNodes=Math.max(out.maxNodes,stats.irBefore);
    out.maxExpanded=Math.max(out.maxExpanded,stats.irAfter);
    root.update(code);
    const {exports:X}=new WebAssembly.Instance(new WebAssembly.Module(code));
    const memory=new Int32Array(X.memory.buffer);
    for(const [name,index] of [['first',0],['last',model.length-1]])
      for(const d of [-1,0,1,3,5])for(const input of [-2147483648,0,2147483647])for(const g of [0,1]){
        out.runs++;if(d<=0)out.skipped++;
        let value,trap;
        try{value=expected(model,index,d,input,g);}catch(e){trap=e;}
        memory[0]=0;
        if(trap){
          assert.throws(()=>X[name](d,input,g),WebAssembly.RuntimeError);
          assert.equal(memory[0],trap);out.trapped++;
        }else{
          assert.equal(X[name](d,input,g),value);
          assert.equal(memory[0],0);out.completed++;
        }
      }
  }
}
assert.equal(out.runs,out.completed+out.trapped);
assert.ok(out.trapped&&out.self&&out.recursive>out.self);
console.log(JSON.stringify({...out,digest:root.digest('hex')}));
