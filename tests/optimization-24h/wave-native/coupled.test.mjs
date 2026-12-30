// Cross-check dynamic joint dependencies through the public Wasm ABI.
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {compile,defaultRead} from '../../../src/compile.mjs';
import {instantiate} from '../../../wl.mjs';
import {validate} from '../../../verify/index.mjs';

const file=fileURLToPath(new URL('./coupled.wl',import.meta.url));
const source=readFileSync(file,'utf8');
const N=71139,cols=313,f=Math.fround;
const u='f32(k%313%23-11)*0.0625',v='f32((k/313)%11-5)*0.125';
const formula='sin(x*slopeX+y*slopeY+t)';

// Evaluate the plane-wave phase directly in binary64 without pre-grouping.
const plane=(k,a,b,t)=>Math.sin((k%cols%23-11)*a/16+(Math.floor(k/cols)%11-5)*b/8+t);
const drive={expected:plane,classes:253};
const signed={
  text:source.replace(u,'f32(k%2*2-1)*0.0').replace(v,'f32((k/313)%2*2-1)*0.0')
    .replace('    drive[k]='+formula,'    let z=x*slopeX+y*slopeY\n    drive[k]=z*(2.0+cos(z+t))'),
  classes:4,zero:true,
  expected:(k,a,b)=>(k%2?0:-0)*a+(Math.floor(k/cols)%2?0:-0)*b
};
// The first column contains only the tuple (0,0), so folding rows solely
// by their first element would conflate the remaining ten row classes.
const shear={
  text:source.replace(u,'f32(k%313%23)*0.0625').replace(v,'x*f32((k/313)%11)*0.0625'),
  classes:1+22*11,
  expected:(k,a,b,t)=>Math.sin((k%cols%23)/16*(a+(Math.floor(k/cols)%11)*b/16)+t)
};
// Marginal repetition alone says nothing about the joint tuple count.
const unique={
  text:source.replace(u,'f32(k%313-150)*0.00390625').replace(v,'f32(k/313-110)*0.0078125'),
  expected:(k,a,b,t)=>Math.sin((k%cols-150)*a/256+(Math.floor(k/cols)-110)*b/128+t)
};
// An earlier iteration can change the next iteration's live coefficient.
const feedback={
  text:source.replace('  let t=phase','  let t=phase\n  var gain=slopeX')
    .replace('    drive[k]=','    gain+=0.00000762939453125\n    drive[k]=').replace('x*slopeX','x*gain'),
  expected:(k,a,b,t,j)=>plane(k,a+(j+1)/131072,b,t)
};
const written={
  text:source.replace('input slopeX','output slopeX')
    .replace('    drive[k]=','    slopeX+=0.00000762939453125\n    drive[k]='),
  expected:feedback.expected
};

function exercise(t,spec){
  if(spec.text)assert.notEqual(spec.text,source);
  const readFile=p=>p===file?(spec.text??source):defaultRead(p);
  const [scalar,model]=[false,true].map(indexMath=>{
    const m=compile(file,{readFile,indexMath,verify:validate,portable:true});
    assert.ok(m.proof.ok);
    assert.equal(m.obligations.find(x=>x.msg==='index out of range for [f32; '+N+']')?.status,'retained');
    return m;
  });
  assert.equal(scalar.report.indexMath,undefined);
  assert.deepEqual(model.meta.stateRange,scalar.meta.stateRange);
  assert.deepEqual(model.meta.state,scalar.meta.state);
  const [start,end]=model.meta.stateRange;
  const slot=name=>model.meta.state['coupled.'+name].addr/4;
  const base=slot('drive');
  const pair=[scalar,model].map(instantiate);
  const [a,b]=pair.map(p=>Buffer.from(p.i32.buffer,start,end-start));
  let steps=0,checked=0,traps=0,maxError=0,negative=0;
  const same=()=>assert.ok(a.equals(b),'world bytes differ at step '+steps);
  function reset(){
    for(const p of pair)p.init();
    same();
  }
  function step(first,count,ax,ay,rate,trap=false){
    steps++;
    const ref=pair[0],prev=ref.i32.slice(base,base+N);
    const phase=f(ref.f32[slot('phase')]+f(rate));
    const errors=[];
    for(const p of pair){
      p.i32[slot('first')]=first;
      p.i32[slot('samples')]=count;
      p.f32[slot('slopeX')]=ax;
      p.f32[slot('slopeY')]=ay;
      p.f32[slot('rate')]=rate;
      try{p.tick();}catch(e){errors.push(e.message);}
    }
    if(trap){
      traps++;
      assert.equal(errors.length,2);
      assert.match(errors[0],/trap: index out of range/);
      assert.equal(errors[0],errors[1]);
    }else assert.deepEqual(errors,[]);
    same();
    assert.equal(ref.f32[slot('phase')],phase);
    const lo=first>=0&&first<N?first:0;
    const hi=first>=0&&first<N?Math.min(first+count,N):0;
    // The write of slopeX on the trapping iteration precedes the
    // out-of-range store. Don't speculate or roll it back.
    if(spec===written)assert.equal(ref.f32[slot('slopeX')],f(ax+(hi-lo+Number(trap))/131072));
    assert.deepEqual(ref.i32.subarray(base,base+lo),prev.subarray(0,lo));
    assert.deepEqual(ref.i32.subarray(base+hi,base+N),prev.subarray(hi));
    for(let k=lo;k<hi;k++){
      const expected=spec.expected(k,f(ax),f(ay),phase,k-lo);
      const actual=ref.f32[base+k];
      if(spec.zero){
        if(Object.is(actual,-0))negative++;
        if(!Object.is(actual,expected))assert.fail('zero sign at '+k+' step '+steps);
      }
      const error=Math.abs(actual-expected);
      if(!(error<2e-6))assert.fail('error '+error+' at '+k+' step '+steps);
      maxError=Math.max(maxError,error);
    }
    checked+=hi-lo;
  }
  reset();
  // Initially every dynamic angle is equal. The next steps split that
  // accidental equality along each axis separately, then change both.
  step(0,N,0,0,0);
  step(0,N,1,0,0);
  step(0,N,0,-1,0);
  for(const p of pair){
    p.i32[base]=0x80000000;
    p.i32[base+N-1]=0x7fc00521;
  }
  step(37,2351,-0,-0,.25);
  step(N,0,-1,-1,-.125);
  step(N-1,1,1,1,.125);
  for(let i=0;i<20;i++){
    const count=i%2===0?N:(i*4567+71)%N;
    const first=(i*1237+917)%(N-count+1);
    // Dyadic slopes make the feedback recurrence exactly representable.
    const x=spec===feedback||spec===written?(i-12)/8:1.9*Math.sin(i*.13);
    step(first,count,x,1.8*Math.cos(i*.27),.063-i*.007);
  }
  for(const first of [-1,N-4,1,2147483647,-2147483648,0]){
    reset();
    step(first,first===0?N+1:N,1.25,-.75,.25,true);
  }
  if(spec.zero)assert.ok(negative>0&&negative<checked);
  const plans=model.report.indexMath??[];
  const classes=plans.flatMap(p=>p.groups.map(g=>g.classes));
  t.diagnostic(JSON.stringify({steps,checked,traps,maxError,negative,classes}));
  assert.deepEqual(classes,spec.classes?[spec.classes]:[]);
  if(spec.classes){
    assert.ok(model.proof.indexPartitions>0,'no checked partition');
    assert.notEqual(model.report.codeBytes,scalar.report.codeBytes,'same emitted code size');
  }
}

test('independent steering slopes split initially identical dynamic angles',t=>exercise(t,drive));
test('joint classes preserve the sign bits of both zero inputs',t=>exercise(t,signed));
test('a common first tuple cannot certify equal rows',t=>exercise(t,shear));
test('a unique tuple per element retains scalar computation',t=>exercise(t,unique));
test('a loop-carried coefficient retains per-iteration assignments',t=>exercise(t,feedback));
test('observable coefficient writes on trapping iterations survive',t=>exercise(t,written));

test('separate absolute and packet-local inputs cannot share the full-sweep mapping',t=>{
  exercise(t,{
    text:source.replace('k%313%23','j%313%23'),
    classes:253,
    expected:(k,a,b,t,j)=>Math.sin((j%cols%23-11)*a/16+(Math.floor(k/cols)%11-5)*b/8+t)
  });
});

test('nonfinite live inputs do not pollute later calls or untouched NaN payloads',()=>{
  const programs=[false,true].map(indexMath=>compile(file,{verify:validate,indexMath}));
  const [left,right]=programs.map(instantiate);
  const addr=k=>programs[0].meta.state['coupled.'+k].addr/4;
  const off=addr('drive');
  const partial=programs[1].report.indexMath[0].packetMinimum;
  assert.ok(partial>0);
  for(const p of [left,right])p.init();
  for(const slope of [Infinity,NaN,-Infinity,1.5]){
    for(const p of [left,right]){
      p.i32[off]=0x7fc12345;
      p.i32[addr('first')]=7;
      p.i32[addr('samples')]=partial;
      p.f32[addr('slopeX')]=slope;
      p.tick();
      assert.equal(p.i32[off],0x7fc12345);
    }
    for(let j=off;j<off+N;j++){
      if(Number.isNaN(left.f32[j])&&Number.isNaN(right.f32[j]))continue;
      assert.equal(left.i32[j],right.i32[j]);
    }
    if(Number.isFinite(slope))assert.ok(Number.isFinite(right.f32[off+7]));
  }
});
