import assert from 'node:assert/strict';
import test from 'node:test';
import {encode} from '../src/wasm.mjs';
import {optimize} from '../src/opt.mjs';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {mem,src} from './util.mjs';
import {line} from './optimization-24h/spatial/cases.mjs';

const local=id=>({o:'l',id}),int=v=>({o:'c',v,t:'i32'});
const put=(id,e)=>({o:'set',id,e});
const plus=(a,b)=>({o:'b',op:'i32.add',a,b});
const ret=(...es)=>({o:'ret',es});
function run(f,extra=[]){
 const ir={funcs:[...extra,f],exports:{main:f}},localPlans=[];
 const wasm=encode(ir,{memBytes:65536,localPlans});
 assert.deepEqual(encode(ir,{memBytes:65536}),wasm);
 const {exports:x}=new WebAssembly.Instance(new WebAssembly.Module(wasm));
 return {x,localPlans};
}

test('physical Wasm slots respect branch exits, loop backedges, zeroes, call results and traps',()=>{
 const pair={name:'pair',params:1,locals:['i32'],results:['i32','f32'],
   body:[ret(plus(local(0),int(3)),{o:'c',t:'f32',v:-0})]};
 const locals=['i32','i32','i32','i32','i32','i32','i32','f32','i32','i32','f64'];
 const f={name:'walk',params:2,locals,results:['i32','i32','f32','f64'],body:[
   put(8,int(99)),put(9,local(8)),
   {o:'if',c:local(1),th:[put(2,int(7))],el:[]},
   {o:'for',v:3,lo:int(0),hi:local(0),brk:'exit',cont:'again',body:[
     put(4,plus(local(3),local(2))),
     {o:'if',c:local(1),th:[put(5,plus(local(5),local(4)))],el:[put(5,plus(local(5),int(1)))]},
     put(9,int(400))]},
   {o:'nz',site:44,e:local(0)},
   {o:'call',fn:pair,args:[local(5)],outs:[6,7]},
   ret(local(6),local(2),local(7),local(10))]};
 const plain=run(f,[pair]);
 assert.deepEqual(plain.localPlans,[]);
 const big={...f,locals:locals.concat(Array(50001-locals.length).fill('i32'))};
 const packed=run(big,[pair]);
 assert.equal(packed.localPlans.length,1);
 const [plan]=packed.localPlans;
 assert.ok(plan.physical<=locals.length&&plan.fitsBudget);
 assert.equal(plan.index,1);
 assert.equal(plan.parameters,2);
 for(const x of [plain.x,packed.x]){
   for(const n of [1,2,5,17]){
     assert.deepEqual(x.main(n,1),[3+7*n+n*(n-1)/2,7,-0,0]);
     assert.deepEqual(x.main(n,0),[3+n,0,-0,0]);
   }
   assert.throws(()=>x.main(0,1),WebAssembly.RuntimeError);
   assert.equal(new Int32Array(x.memory.buffer)[0],44);
 }
 assert.equal(big.locals.length,50001);
});

test('budget includes parameters and irreducible live sets are reported',()=>{
 const f={name:'empty',params:1,locals:Array(50000).fill('i32'),results:[],body:[]};
 assert.deepEqual(run(f).localPlans,[]);
 f.locals.push('i32');
 assert.equal(run(f).localPlans[0].physical,1);
 // All slots live through the writes and read before initialization.
 // The budget describes a target host. Do not require every host to reject it.
 f.body=f.locals.slice(1).map((_,i)=>put(0,plus(local(0),local(i+1))));
 const localPlans=[];
 encode({funcs:[f],exports:{}},{memBytes:65536,localPlans});
 assert.deepEqual(localPlans,[{name:'empty',index:0,parameters:1,logical:50001,physical:50001,budget:50000,fitsBudget:false}]);
});

test('a generated network can execute without the IR optimizer and exposes its allocation',()=>{
 const code=line(20,{attribute:'@factor_reuse(auto) '});
 const c=compile(mem,{...src(code),opt:false});
 assert.deepEqual(c.report.wasmLocals.bake,[]);
 const [plan]=c.report.wasmLocals.runtime;
 const f=c.ir.funcs[plan.index];
 assert.equal(plan.name,f.name);
 assert.equal(plan.parameters,f.params);
 assert.equal(plan.logical,f.locals.length);
 assert.ok(plan.logical>plan.budget&&plan.physical<plan.budget&&plan.fitsBudget);
 assert.ok(WebAssembly.validate(c.wasm));
 const w=instantiate(c);
 w.init();w.tick();
 assert.equal(compile(mem,src(line(2))).report.wasmLocals,undefined);
});

test('inlining and folding large regions preserve order before physical allocation',()=>{
 const n=150000;
 const f={name:'calculate',params:1,locals:Array(n).fill('i32'),labels:0,results:['i32'],
   body:[put(n-1,plus(local(0),int(9))),ret({...local(n-1),t:'i32'})]};
 const store=v=>({o:'st',t:'i32',a:int(0),off:4,e:int(v)});
 const main={name:'entry',params:1,locals:['i32','i32'],labels:0,results:['i32'],
   body:[{o:'call',fn:f,args:[local(0)],outs:[1]},ret(local(1))]};
 const ir={funcs:[main,f],exports:{main},sites:[]};
 optimize(ir,{inline:true});
 assert.equal(ir.funcs.length,1);
 assert.equal(run(main).x.main(12),21);
 // Keep the two cases separate so the inline caller itself is small.
 const stores=Array.from({length:n},(_,i)=>store(i));
 main.body=[{o:'if',c:int(1),th:stores,el:[store(-1)]},ret(local(0))];
 optimize(ir,{fold:true});
 assert.equal(main.body.length,n+1);
 for(let i=0;i<n;i++)assert.equal(main.body[i].e.v,i);
});
