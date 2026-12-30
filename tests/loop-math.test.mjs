import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from './util.mjs';
import {instantiate} from '../wl.mjs';
import {validate} from '../verify/index.mjs';

const program=`
state power:f32=0.42
state bins:[f32;37]=[0.0;37]
state average:f32=0.0
fn response(x:f32,voltage:f32)->f32{
  if voltage<=0.0 {return x}
  if voltage>4.0 {return -x}
  let ratio=exp(-voltage*0.5)
  return (x*ratio+voltage)*sin(voltage)+cos(voltage)
}
on tick(dt){
  let v=power
  average=response(0.5,v)
  for i in 0..37 {
    let y=f32(i)
    bins[i]=response(y,v)
  }
}
`;
const verified=(src,options={})=>{
  const c=build(src,{portable:true,verify:validate,...options});
  assert.equal(c.proof.ok,true,JSON.stringify(c.proof.errors));
  return c;
};

test('CPU math depends on the current step, not the loop index or a previous call',()=>{
  const old=verified(program,{loopMath:false}),current=verified(program);
  const [a,b]=[old,current].map(c=>instantiate(c));
  assert.equal(old.report.ir.loopMath,undefined);
  assert.deepEqual(current.report.ir.loopMath,[{owner:'tick',callee:'main.response',trips:37,guards:2,terms:65}]);
  assert.equal(old.wgsl,current.wgsl);
  assert.deepEqual(old.meta.layout,current.meta.layout);
  a.init();b.init();
  const index=current.meta.state['main.power'].addr/4;
  const bits=[0,0x80000000,0x3f800000,0x40800000,0x40800001,0x7fc00001,1,0x7f800000,0xff800000];
  let seed=1;
  for(let i=0;i<100;i++){seed=Math.imul(seed,1664525)+1013904223;bits.push(seed);}
  for(const word of bits){
    a.i32[index]=b.i32[index]=word;
    a.tick();b.tick();
    assert.deepEqual(a.i32,b.i32);
  }
});

test('varying guards, mutable arguments, storage reads, effects and short loops keep the original binary',()=>{
  for(const src of [
    program.replace('voltage<=','x<='),
    program.replace('let v=','var v=').replace('let y=', 'v+=0.1; let y='),
    program.replace('let ratio=', 'let ratio=power*'),
    program.replace('let ratio=', 'power+=0.1; let ratio='),
    program.replace('0..37','0..12'),
    program.replace('let y=', 'if i==17 {break};let y='),
    program.replace('let ratio=', 'let ratio=f32(100/i32(voltage+2.0))*'),
  ]){
    const a=verified(src),b=verified(src,{loopMath:false});
    assert.equal(a.report.ir.loopMath,undefined,src);
    assert.deepEqual(a.wasm,b.wasm);
  }
});

test('independent validation rejects altered guarded terms and falls back to the original optimizer',()=>{
  const old=verified(program,{loopMath:false});
  let attempts=0;
  const c=verified(program,{verify(a,b){
    attempts++;
    if(!b.stats.loopMath)return validate(a,b);
    const corrupt=change=>{
      const m=structuredClone(b);
      const body=m.exports.tick.body;
      const i=body.findIndex(x=>x.o==='for');
      const gate=body[i-1];
      assert.equal(gate.o,'if');
      change(gate,m);
      assert.equal(validate(a,m).ok,false);
    };
    corrupt(q=>{[q.th,q.el]=[q.el,q.th];});
    corrupt(q=>{q.el.push({o:'trap',site:1});});
    corrupt(q=>{q.el.push({o:'st',t:'i32',off:0,a:q.c,e:q.c});});
    corrupt(q=>{q.el[0].e={o:'ld',t:'i32',off:0,a:q.c};});
    corrupt(q=>{q.el[0].e={o:'b',op:'i32.div_s',t:'i32',a:q.c,b:q.c};});
    corrupt(q=>{
      const inner=q.el.find(x=>x.o==='if');
      const term=inner.el.find(s=>s.o==='set'&&s.e.t==='f32');
      term.e={o:'c',v:.75,t:'f32'};
    });
    return {ok:false,refusedSites:[],errors:[{message:'unsupported prelude'}]};
  }});
  assert.equal(attempts,2);
  assert.equal(c.report.ir.loopMath,undefined);
  assert.deepEqual(c.wasm,old.wasm);
});
