import assert from 'node:assert/strict';
import {cohortPlan,emitCohort} from './main-roles-group/src/cohort.mjs';
import {repeatable} from './main-roles-group/src/opt.mjs';
const L=id=>({o:'l',id,t:'i32'});
const I=v=>({o:'c',v,t:'i32'});
const put=(id,e)=>({o:'set',id,e});
const read={o:'ld',a:I(0),off:12,t:'i32'};
const ret=e=>({o:'ret',es:[e]});
const check={o:'nz',e:L(2),site:1};
const fn=(body=[ret(L(2))])=>({direct:[],ir:{body}});
const call=f=>({o:'call',fn:f,args:[L(0),L(1),L(2)],outs:[7]});
const lookup=f=>f.ir;
function model(count=5){
  const owner={src:{decl:{network:{}}},locals:Array(48).fill('i32'),params:3,body:[]};
  const callee=fn();
  const sites=Array.from({length:count},(_,index)=>{
    const branch={o:'if',c:I(0),th:[],el:[call(callee)]};
    owner.body.push(branch);
    return {branch,callee,owner,args:[L(0),L(1),L(2)],relation:{},exprs:[],mask:[0,1,2],
      record:{base:128+index*32,index,inputs:2,sharedKeys:[{base:32000,lane:0,first:0,width:2}]}};
  });
  const group={site:sites[0],base:32000,uses:sites.map(site=>({site,first:0})),input:[L(0),L(1)]};
  const mid=s=>owner.body.splice(1,0,s);
  const project=()=>cohortPlan(owner,sites,[group],lookup);
  return {owner,sites,group,callee,mid,project};
}
const list=[];
function test(label,mutate,eligible=false,n=5){
  const m=model(n);
  mutate(m);
  const plan=m.project();
  assert.equal(Boolean(plan),eligible,label);
  if(plan){
    assert.equal(plan.selected.length,n);
    const snapshot=structuredClone(m.owner);
    emitCohort(plan,m.owner,new Map(),{take:()=>null});
    assert.deepEqual(m.owner,snapshot);
  }
  list.push({label,eligible});
}
test('exact cost boundary',()=>{},false,4);
test('over cost boundary',()=>{},true);
test('alias',({sites,mid})=>{mid(put(5,L(1)));sites[1].args[1]=L(5);},true);
test('new material',({sites,mid})=>{mid(put(5,L(2)));sites[1].args[1]=L(5);});
test('mask unknown',({sites})=>{sites[1].mask=null;});
test('different caller',({sites})=>{sites[1].owner={};});
test('missing site',({owner})=>{owner.body.pop();});
test('inactive branch',({sites})=>{sites[1].branch.th=[ret(L(2))];});
test('top-level owner unknown',({owner})=>{delete owner.src;});
test('control flow barrier',({mid})=>mid({o:'if',c:I(1),th:[],el:[]}));
test('key from interior load',({mid,sites})=>{mid(put(5,read));sites[1].args[2]=L(5);});
test('key from interior call',({mid,sites})=>{mid(call(fn()));sites[1].args[2]=L(7);});
test('foreign state access',({callee})=>{callee.direct.push({eff:'storage.read'});});
test('state reached by a callee',({callee})=>{callee.ir.body.push(call(fn([ret(read)])));});
test('array update',({callee})=>{callee.ir.body.push({o:'st',e:L(0),a:I(0)});});
test('parameter changed',({mid})=>mid(put(0,I(1))));
test('write to previous alias',({mid})=>{mid(put(7,L(0)));mid(put(7,I(2)));});
test('recursive callee',({callee})=>{callee.ir.body.push(call(callee));});
test('implicit fixed effect',({callee})=>{callee.fixed=[];});
test('implicit internal call',({callee})=>{callee.calls=[{internal:true}];});
test('opaque expression',({callee})=>{callee.ir.body.push(ret({o:'x'}));});
test('nested network',({callee})=>{callee.decl={network:{}};});
test('effectful policy',({mid})=>{const f=fn();f.changeInputs=[];mid(call(f));});
test('checked policy in place',({mid})=>mid(call(fn([check,ret(L(2))]))),true);
test('relation trap',({callee})=>{
  callee.ir.body.unshift(check);
  assert.equal(repeatable(callee,lookup,new Map()),false);
},true);
console.log(JSON.stringify({count:list.length,list}));
