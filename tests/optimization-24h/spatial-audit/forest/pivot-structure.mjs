import assert from 'node:assert/strict';
import {factorProgram as base} from '../cohort-portable-proof/main-roles/src/network-factors.mjs';
import {factorProgram as pivot} from './pivot/src/network-factors.mjs';
const id=name=>({k:'name',name});
const literal=v=>({k:'float',v});
function trial(construct,rows,problem){
 const pivots=new Set(),program=[],helpers=[];
 let n=0;
 for(const width of rows){
  for(let i=0;i<width;i++){
   const index=n++,name='g'+index;
   const e=id('u');
   program.push({k:'let',name,mut:false,e,tyx:{name:'f32'}});
   program.push({k:'if',c:{k:'bin',op:'==',a:id(name),b:literal(index)},a:{body:[{k:'return',e:{fields:[{value:{k:'int',v:3}},{value:literal(0)}]}}]}});
  }
  pivots.add(program.length);
 }
 const stage={roots:['u'],start:0,end:program.length,pivots};
 const target=program.at(-1);
 if(problem==='status')target.a.body[0].e.fields[0].value.v=4;
 if(problem==='residual')target.a.body[0].e.fields[1].value.v=1;
 if(problem==='mutation')program.at(-2).mut=true;
 if(problem==='call')target.c={k:'call',f:id('f'),args:[]};
 if(problem==='else')target.b={body:[]};
 if(problem==='missing')target.c.a=id('outside');
 program.push({k:'return',e:id('g0')});
 const r=construct({stage,program,helpers,ret:v=>v,name:'test'});
 if(problem){assert.equal(r,undefined);assert.equal(helpers.length,0);return;}
 assert.equal(r.guards,n);
 const body=helpers[1].body.body;
 const tags=new Map(body.filter(s=>s.name?.startsWith('$guard')).map(s=>[s.name,s.e]));
 const fault=body.find(s=>s.name==='$fault');
 assert.equal(fault.e.a.v,3);assert.equal(fault.e.b.v,0);
 const indices=[];
 function walk(e){
  if(e.k==='name')return walk(tags.get(e.name));
  if(e.op==='||')return 1+Math.max(walk(e.a),walk(e.b));
  assert.equal(e.op,'==');assert.equal(e.a.name,'g'+e.b.v);
  indices.push(e.b.v);return 0;
 }
 const depth=walk(fault.e.c);
 assert.deepEqual(indices,Array.from({length:n},(_,i)=>i));
 if(construct===pivot){
  assert.equal(tags.size,rows.filter(Boolean).length);
  assert.ok(depth<=Math.ceil(Math.log2(Math.max(...rows)))+Math.ceil(Math.log2(tags.size)));
 }
 return {checks:n,tags:tags.size,depth};
}
const records=[];
for(const sizes of [[1],[0,1,0,10,2,0],[2,3,5,7,11,13],Array.from({length:31},(_,i)=>1+(31-i)*(30-i)/2)]){
 records.push({sizes,old:trial(base,sizes),next:trial(pivot,sizes)});
}
const refusals=['status','residual','mutation','call','else','missing'];
for(const reason of refusals)for(const fn of [base,pivot])trial(fn,[1,1,1],reason);
console.log(JSON.stringify({utc:new Date(),records,refusals}));
