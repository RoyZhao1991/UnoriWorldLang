import assert from 'node:assert/strict';
import {repeatable} from '../../../../../environment/src/opt.mjs';
import {reuseProjections,planKeySharing} from '../../../../../environment/src/shared-keys.mjs';
const local=(id,t='i32')=>({o:'l',t,id});
const c=(v,t='i32')=>({o:'c',v,t});
const ret=(...es)=>({o:'ret',es});
const load={o:'ld',a:c(0),off:4,t:'i32'};
const fn=(body,extra)=>({direct:[],...extra,ir:{body}});
const check=(f,answer)=>{
  const cache=new Map();
  for(let pass=0;pass<2;pass++)assert.equal(repeatable(f,f=>f.ir,cache),answer);
};
const leaf=fn([ret(local(0))]);
const call=(fn,args=[local(0)],outs=[1])=>({o:'call',fn,args,outs});
let count=0;
const test=(f,expected=false)=>{check(f,expected);count++;};
test(leaf,true);
test(fn([call(leaf),ret(local(1))]),true);
test(fn([call(leaf,[load]),ret(local(1))]));
test(fn([call(fn([ret(load)])),ret(local(1))]));
for(const e of [load,{o:'opaque'}, {...local(0),g:[2]}, {o:'b',op:'i32.add',t:'i32',a:c(1),b:load}])test(fn([ret(e)]));
for(const op of ['chk','nz','ovf','trap','st','loop','unknown'])test(fn([{o:op}]));
test(fn([{o:'if',c:local(0),th:[ret(local(0))],el:[ret(load)]}]));
for(const extra of [{fixed:[]},{rtAccess:true},{direct:[{}]},{changeInputs:[]},{decl:{network:{}}},{calls:[{internal:true}]}])test(fn([ret(c(1))],extra));
const a=fn([]),b=fn([call(a)]);a.ir.body.push(call(b));test(a);test(b);test({});
function group(config={},expected=0){
  const owner={locals:Array(80).fill('i32'),body:[]};
  const f=fn([ret(local(2),local(1),local(0))]);
  const v={param:true,k:'local',mut:false,ids:[0,1,2],...config.local};
  const sources=[];
  const sites=Array.from({length:6},(_,i)=>{
    const param=config.distinct?{...v}:v;
    const x={k:'name',ref:param,ty:{words:3}};
    const callee=config.fresh?fn(f.ir.body):f;
    const projection={k:'call',call:{k:'fn',fn:callee},args:[x],ty:{words:3}};
    const exprs=config.nested?null:[projection];
    const outs=[i*3+4,i*3+5,i*3+6];
    const actual=config.reversed?v.ids.slice().reverse():v.ids;
    const source=call(callee,actual.map(id=>local(id)),outs);
    const args=outs.map(id=>local(id));
    if(config.shift)args[1].id++;
    if(config.unknown)args[1].o='opaque';
    sources.push(source);
    owner.body.push(source);
    return {owner,source,args,exprs,mask:[0,1,2],input:args.slice(),record:{index:i}};
  });
  reuseProjections(sites,f=>f.ir);
  const count=sites.filter(s=>s.record.projection).length;
  assert.equal(count,expected);assert.equal(owner.body[0],sources[0]);
  const plans=planKeySharing(sites);
  assert.equal(plans.length,expected?1:0);
  if(expected)for(const s of owner.body.slice(1)){
    assert.equal(s.o,'set');assert.equal(s.e.id,4+(s.id-4)%3);
  }
  return count;
}
const grouped=group({},5);
const rejects=[{local:{mut:true}},{local:{param:false}},{local:{loop:true}},{local:{k:'state'}},{nested:true},{unknown:true},{shift:true},{reversed:true},{fresh:true},{distinct:true}];
for(const config of rejects)group(config);
console.log(JSON.stringify({count,grouped,rejects:rejects.length}));
