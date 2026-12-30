import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {compile,defaultRead} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {validate} from '../verify/index.mjs';
import './optimization-24h/wave-native/index-math.test.mjs';
import './optimization-24h/wave-native/coupled.test.mjs';

const file=fileURLToPath(new URL('./optimization-24h/wave-native/harmonics.wl',import.meta.url));
const build=options=>compile(file,{portable:true,verify:validate,...options});

test('actual full and partial Wasm arithmetic counts match the compiled plan',()=>{
  const script=fileURLToPath(new URL('./optimization-24h/wave-native/index-count.mjs',import.meta.url));
  execFileSync(process.execPath,[script]);
  execFileSync(process.execPath,[script,'--classic']);
});

test('a missing or declining partition checker keeps the exact scalar executable',()=>{
  const original=build({indexMath:false});
  let checked=0;
  for(const verify of [(a,b)=>validate(a,b),Object.assign((a,b)=>validate(a,b),{
    indexMath(records){checked+=records.length;return false;}
  })]){
    const m=build({verify});
    assert.ok(m.proof.ok);
    assert.equal(m.report.indexMath,undefined);
    assert.equal(m.proof.indexPartitions,undefined);
    assert.deepEqual(m.wasm,original.wasm);
  }
  assert.equal(checked,2);
});

test('release code, with or without the independent checker, runs the same dynamic map',()=>{
  const opts={release:true};
  const base=build({...opts,indexMath:false}),m=build(opts);
  assert.deepEqual(m.wasm,build({...opts,verify:undefined}).wasm);
  assert.equal(m.proof.indexPartitions,2);
  const programs=[base,m].map(instantiate);
  const [start,end]=m.meta.stateRange;
  const [a,b]=programs.map(p=>Buffer.from(p.i32.buffer,start,end-start));
  for(const p of programs)p.init();
  for(let k=0;k<16;k++){
    for(const p of programs)p.tick();
    assert.ok(a.equals(b),'state differs at tick '+k);
  }
});

test('indirect reads of the destination are never treated as stable inputs',()=>{
  const text=readFileSync(file,'utf8').replace('sin(angle-t)','sin(angle-t+amplitude[k%3])');
  const model=build({readFile:p=>p===file?text:defaultRead(p)});
  assert.equal(model.report.indexMath,undefined);
});

test('fixed short loops do not embed an unreachable full-domain table',()=>{
  const text=readFileSync(file,'utf8').replace('0..samples','0..4096');
  const options={readFile:p=>p===file?text:defaultRead(p)};
  const m=build(options);
  assert.equal(m.report.indexMath,undefined);
  assert.deepEqual(m.wasm,build({...options,indexMath:false}).wasm);
});

test('irregular, repeated integer arguments can use an uncompressed map',()=>{
  // Signed i32 overflow breaks the tempting 41-column periodicity.
  const source=readFileSync(file,'utf8').replace('k%251','(k*k)%41');
  const opts={readFile:p=>p===file?source:defaultRead(p)};
  const m=build(opts),base=build({...opts,indexMath:false});
  assert.ok(m.report.indexMath[0].groups.every(g=>g.lookup==='dense'));
  const pair=[m,base].map(instantiate);
  const [start,end]=m.meta.stateRange;
  for(const p of pair){p.init();p.tick();p.tick();}
  const [a,b]=pair.map(p=>Buffer.from(p.i32.buffer,start,end-start));
  assert.ok(a.equals(b));
});

// A non-square field with a cropped last row. The signed offset makes
// absolute and packet-local coordinates distinguishable. Coefficients
// and the live phase are never constants in the source.
function sheet(expression){
  const n=15947;
  const source=readFileSync(file,'utf8').replace('100403',String(n))
    .replace(/    let angle=.*\n    amplitude.*\n/,
      '    let x=f32(k%131-63)*0.0625\n    let y=f32(k/131-58)*0.125\n'+
      '    let angle='+expression+'\n    amplitude[k]=sin(angle-t)\n');
  const opts={readFile:p=>p===file?source:defaultRead(p)};
  const base=build({...opts,indexMath:false}),model=build(opts);
  const [a,b]=[base,model].map(instantiate);
  const [lo,hi]=model.meta.stateRange;
  const view=p=>Buffer.from(p.i32.buffer,lo,hi-lo);
  const slot=k=>model.meta.state['harmonics.'+k].addr/4;
  const plan=model.report.indexMath?.[0];
  const threshold=plan?.packetMinimum??1024;
  for(const [start,count] of [[0,n],[1,threshold],[777,threshold-1],[n-threshold,threshold],
      [134,n-134],[1,n],[0,n+1],[-1,n],[2147483647,threshold],[-2147483648,threshold],
      [22,-1],[n,0],[0,n]]){
    const errors=[];
    for(const p of [a,b]){
      p.init();
      p.i32[slot('first')]=start;p.i32[slot('samples')]=count;
      p.f32[slot('rate')]=Math.cos(start*.02);
      if(p===b&&plan)new Uint8Array(p.i32.buffer,model.report.memoryBytes-plan.scratchBytes,plan.scratchBytes).fill(0xff);
      try{p.tick();errors.push(null);}catch(e){errors.push(e.message);}
    }
    assert.equal(errors[0],errors[1]);
    assert.ok(view(a).equals(view(b)),start+' / '+count+' mismatch');
  }
  return plan;
}

test('lattice recovery and signed offsets agree at packet and trap boundaries',()=>{
  const p=sheet('2.0*x+y');
  assert.ok(p.packetMinimum);
  const grid=sheet('3.0*x+4.0*y');
  assert.equal(grid.groups[0].lookup,'lattice');
  assert.ok(grid.groups[0].slots>=grid.groups[0].classes);
  const packet=sheet('x+2.0*y');
  assert.equal(packet.groups[0].lookup,'lattice');
  assert.ok(packet.packetMinimum);
});

test('mixed index origins cannot use absolute classes in nonzero packets',()=>{
  const p=sheet('x+f32(j%7)*0.125');
  assert.ok(p);
  assert.equal(p.packetMinimum,undefined);
});

test('a nearly quadratic ordinal with a late exception rejects the lattice',()=>{
  const p=sheet('x+2.0*y+f32(k/15946)*0.0625');
  assert.ok(p);
  assert.notEqual(p.groups[0].lookup,'lattice');
});
