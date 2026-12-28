import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {ROOT,mem,src,diagnose} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {viewBound} from '../src/dynamic-capacity.mjs';
import {validate} from '../verify/index.mjs';

const lamp='mount kit.Neon(vec3(0.0),vec3(0.001),vec3(1.0))';
const draw='draw kit.Block with kit.Lamp at transform(vec3(0.0),NO_ROTATION,vec3(0.001))';
const program=(view,defs='')=>'use kit from "std/stock"\n'+defs+'\non view(t){'+view+'}';
function make(code,opt=true){
  const c=compile(mem,{...src(code),opt,portable:true,verify:validate});
  if(opt)assert.ok(c.proof.ok);
  return c;
}
function runtime(c){
  const p=instantiate(c);p.init();
  return {p,count:(alpha=0)=>{
    p.view(alpha);
    return p.i32[c.meta.layout.n_dyn.addr>>2];
  }};
}
const slots=c=>c.meta.layout.insts.words/16-c.meta.nStatic;
test('mount in world is distinct from nested mounts and branch maxima in view',()=>{
  const c=make(program('let n=K*2; if t>0.5 {row(n)}else{row(2048)};'+draw,`
program "instances" {draws:7,triangles:32000}
const K:i32=1025
part Twin(){
  ${lamp}
  ${lamp}
}
part ArrayPart(n:i32){
  for j in 2..n+2 {mount Twin()}
}
fn row(n:i32){mount ArrayPart(n)}
world {mount Twin()}`));
  assert.equal(c.prog.program.draws,7);
  assert.equal(c.prog.program.triangles,32000);
  assert.equal(c.meta.nStatic,2);
  assert.deepEqual(c.report.dynamicCapacity,{upper:4101,capacity:4101});
  assert.equal(slots(c),4101);
  const {count}=runtime(c);
  assert.equal(count(1),4101);
  assert.equal(count(0),4097);
  assert.equal(count(1),4101);
});

test('count helper calls inside arguments, direct draws, len and empty ranges in both compilation modes',()=>{
  const text=program(`
    for j in 8..3 {${lamp}}
    for i in 0..len(items) {let _a=pair(point())}
    if false {for z in 0..10000000 {${lamp}}}
  `,`
state items:[i32;2050]=[0;2050]
fn point()->f32 {${draw};return 0.0}
fn pair(_x:f32)->f32 {${draw};return 0.0}`);
  for(const opt of [false,true]){
    const c=make(text,opt);
    assert.equal(slots(c),4100);
    assert.equal(runtime(c).count(),4100);
  }
});

test('leave old layouts unchanged for small, recursive and runtime-controlled work',()=>{
  for(const [text,upper,n] of [
    [program('for i in 0..4096{'+lamp+'}'),4096,4096],
    [program('for i in 0..size{'+lamp+'}','input size:i32=7'),null,7],
    [program('var n=0; while n<9{'+lamp+';n+=1}'),null,9],
    [program('tail(3)','fn tail(n:i32){if n>0{'+lamp+';tail(n-1)}}'),null,3],
    [program(lamp,'fn ignored(){for i in 0..9000{'+lamp+'}}'),1,1]
  ]){
    const c=make(text);
    assert.equal(slots(c),4096);
    assert.equal(viewBound(c.prog).upper,upper);
    if(upper===null)assert.ok(c.report.dynamicCapacity.reason);
    assert.equal(runtime(c).count(),n);
  }
});

test('oversized counts fail before final array allocation, including arithmetic overflow and explicit budgets',()=>{
  const impossible=program('for i in 0..1000000{for j in 0..1000000{for k in 0..1000000{'+lamp+'}}}');
  assert.ok(diagnose(impossible).some(d=>d.code==='E0256'));
  assert.throws(()=>make(impossible),/GPU binding limit/);
  const shared=program('for i in 0..2097152{'+lamp+'}','world{'+lamp+'}');
  assert.throws(()=>make(shared),/2097151 dynamic/);
  const budget=program('for i in 0..65536{'+lamp+'}','universe {budgetMB:1}');
  assert.ok(diagnose(budget).some(d=>d.code==='E0260'));
  assert.throws(()=>make(budget),/byte budget/);
});

test('a real imprint loop and mounted optical geometry fit in the same view',()=>{
  const c=compile(join(ROOT,'examples/optical-route/main.wl'),{portable:true,verify:validate});
  assert.ok(c.proof.ok);
  const {p,count}=runtime(c),ink=c.meta.imprints[0],a=ink.addresses;
  assert.equal(count(),0);
  p.i32[a.status>>2]=1;
  p.f32.set([0,0,1,1],a.fit>>2);
  p.f32.set([0,0,1,0.3],a.box>>2);
  for(let i=0;i<ink.count;i++)p.f32.set([i/ink.count,0.5,0.95,0],(a.points>>2)+4*i);
  assert.ok(ink.count>4096);
  assert.ok(slots(c)>ink.count);
  assert.equal(count(),slots(c));
  assert.equal(count(0.5),slots(c));
  assert.equal(slots(c),c.report.dynamicCapacity.upper);
  p.i32[a.status>>2]=0;
  assert.equal(count(),0);
});
