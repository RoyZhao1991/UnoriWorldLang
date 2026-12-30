import test from 'node:test';
import assert from 'node:assert/strict';
import {encode} from '../src/wasm.mjs';
import {build} from './util.mjs';
import {validate} from '../verify/index.mjs';
import {world} from './optimization-24h/loop-math/witness.mjs';

// A different domain from the guarded particle helpers. No manual
// precomputation, aliases, helper functions or frame-to-frame reuse.
const signal=`
input phase:f32=0.0
input depth:f32=0.5
state samples:[f32;257]=[0.0;257]
on tick(dt){
  for i in 0..257 {
    let x=f32(i-128)*0.0078125
    let y=f32((i*7)%257)*0.00390625
    let rotated=x*cos(phase)-y*sin(phase)
    samples[i]=rotated*exp(-depth)
  }
}
`;
function compile(source,loopMath=true){
  const c=build(source,{portable:true,loopMath,verify:validate});
  assert.ok(c.proof.ok);
  return c;
}
test('continuous rotation and decay use the current two inputs once per step',()=>{
  const a=compile(signal,false),b=compile(signal);
  assert.deepEqual(b.report.ir.loopMath,[{owner:'tick',straight:true,trips:257,terms:64,guards:0}]);
  assert.equal(a.wgsl,b.wgsl);
  assert.deepEqual(a.meta.layout,b.meta.layout);
  const all=[world(a,false),world(b,false),world(a,true),world(b,true)];
  const [,current,old,changed]=all;
  const {state}=a.meta;
  for(let step=0;step<128;step++){
    const p=Math.fround((step-71)*0.04),d=Math.fround((step*73%131)/128);
    for(const w of all){
      w.f32[state['main.phase'].addr/4]=p;
      w.f32[state['main.depth'].addr/4]=d;
      w.tick();
      assert.ok(Buffer.from(w.X.memory.buffer,0,a.ir.memBytes).equals(Buffer.from(all[0].X.memory.buffer,0,a.ir.memBytes)));
    }
    const before=old.read(),after=changed.read();
    assert.deepEqual([before.total,after.total],[17990,1606]);
    assert.deepEqual([before.nearest,after.nearest,before.floor,after.floor],[514,2,257,1]);
    const values=current.state('main.samples');
    for(const [i,value] of values.entries()){
      const exact=((i-128)/128*Math.cos(p)-(i*7%257)/256*Math.sin(p))*Math.exp(-d);
      assert.ok(Math.abs(value-exact)<1e-6);
    }
  }
});
test('inner loops reuse the latest input, including updates by the outer loop',()=>{
  const source=signal.replace('input phase','state phase')
    .replace('for i in','for j in 0..3 { phase+=0.1; for i in')
    .replace('exp(-depth)','exp(-depth) }');
  const a=compile(source,false),b=compile(source);
  assert.equal(b.report.ir.loopMath[0].straight,true);
  const ws=[world(a,true),world(b,true)];
  for(let step=0;step<12;step++){
    for(const w of ws)w.tick();
    assert.deepEqual(ws[0].state('main.samples'),ws[1].state('main.samples'));
    assert.deepEqual(ws.map(w=>w.read().floor),[257*3,3]);
  }
});
test('varying elements, writes, and conditional exits cannot reuse the initial value',()=>{
  const src=signal.replaceAll('input ','state ');
  for(const text of [
    src.replace('samples[i]=','phase+=0.1; depth+=0.1; samples[i]='),
    src.replace('exp(-depth)','exp(-depth);phase+=0.01;depth+=0.01'),
    src.replace('let x=', 'if i==10{break};let x='),
    src.replace('cos(phase)','cos(x)').replace('sin(phase)','sin(y)').replace('exp(-depth)','exp(-x)'),
    src.replace('0..257','0..15'),
  ]){
    const old=compile(text,false),next=build(text,{portable:true});
    assert.equal(next.report.ir.loopMath,undefined);
    assert.deepEqual(next.wasm,old.wasm);
  }
});

// Forge a hoist independently of the optimizer, including writes hidden
// behind calls and an unaligned overlap with only the last byte of the word.
function lifted(off,indirect,early){
  const i=v=>({o:'c',t:'i32',v}),slot={o:'l',id:1,t:'f32'};
  const load={o:'ld',t:'f32',a:i(0),off:64};
  const store={o:'st',t:'i32',a:i(0),off,e:i(7)};
  const side={name:'side',params:0,results:[],locals:[],body:[store]};
  const effect=indirect?{o:'call',fn:side,args:[],outs:[]}:store;
  const use={o:'st',t:'f32',a:i(0),off:96,e:early?slot:load};
  const loop={o:'for',v:0,lo:i(0),hi:i(257),brk:1,cont:2,body:[use,effect]};
  const body=early?[{o:'set',id:1,e:load},loop]:[loop];
  const f={name:'tick',params:0,results:[],locals:['i32','f32'],body};
  return {exports:{tick:f},funcs:[f,side],memBytes:128,sites:[]};
}
test('validator proves disjoint words from original stores and refuses overlapping writes',()=>{
  for(const indirect of [false,true]){
    for(const off of [64,67,68,72]){
      const proof=validate(lifted(off,indirect,false),lifted(off,indirect,true));
      assert.equal(proof.ok,off>=68,JSON.stringify({off,indirect,errors:proof.errors}));
    }
  }
});

test('a call cycle must not conceal a write after the back edge',()=>{
  const c=v=>({o:'c',t:'i32',v}), l=id=>({o:'l',t:'i32',id});
  const fun=(name,params,locals)=>({name,params,locals,results:[],body:[]});
  const a=fun('a',1,['i32']), b=fun('b',1,['i32']);
  const entry=fun('entry',0,['i32','i32','i32']);
  const call=(fn,arg)=>({o:'call',args:[arg],outs:[],fn});
  const st=(e,off)=>({o:'st',t:'i32',a:c(0),off,e});
  const ld={o:'ld',t:'i32',a:c(0),off:4};

  // Terminates for all inputs. The cycle reaches a(0), which just stores 0.
  // A traversal starting at a encounters b -> a before seeing the store.
  // Caching the provisional "no writes" for b makes the later loop unsound.
  a.body=[{o:'if',c:l(0),th:[call(b,c(0))],el:[]},st(l(0),4)];
  b.body=[call(a,l(0))];
  entry.body=[
    call(a,c(0)),
    {o:'for',v:0,lo:c(0),hi:c(16),brk:0,cont:1,
     body:[call(b,c(1)),{o:'set',id:1,e:ld}]},
    st(l(1),8)
  ];
  const original={exports:{entry},funcs:[entry,a,b],sites:[],memBytes:16};
  const forged=structuredClone(original);
  forged.exports.entry.body[1].body[1].e=l(2);
  forged.exports.entry.body.splice(1,0,{o:'set',id:2,e:ld});

  function run(ir){
    const wasm=encode(ir,{memBytes:ir.memBytes});
    const X=new WebAssembly.Instance(new WebAssembly.Module(wasm)).exports;
    X.entry();
    return Array.from(new Int32Array(X.memory.buffer,4,2));
  }
  assert.deepEqual(run(original),[1,1]);
  assert.deepEqual(run(forged),[1,0]);
  assert.equal(validate(original,structuredClone(original)).ok,true);
  const result=validate(original,forged);
  assert.equal(result.ok,false,'a load across a recursive writer must be rejected');
});
