import assert from 'node:assert/strict';
import test from 'node:test';
import {build,ROOT} from './util.mjs';
import {join} from 'node:path';
import {compile,separateRecords} from '../src/compile.mjs';

const source=(body,count)=>`
storage dst:[i32;${count}]
fn work(x:i32)->i32{var s=x;for k in 0..4{for j in 0..2{s+=k+j}};return s}
fn relay(x:i32)->i32{return work(x*2)}
fn small(x:i32)->i32{return x+4}
compute pack(i,step,dt) tick -> dst {${body}}
`;
function inspect(body,count=259,options={}){
  const b=build(source(body,count),{portable:true,...options});
  assert.deepEqual(b.diags.json(),[]);
  const [job]=b.meta.compute.jobs;
  const report=job.records?[{name:'pack',records:job.records,groups:job.groups}]:undefined;
  assert.deepEqual(b.report.sharedRecords,report);
  return job;
}

test('aligned divisors are inferred through expressions, buffer reads and immutable aliases',()=>{
  for(const [divisor,width] of [[2,2],[3,3],[4,4],[5,5],[6,6],[7,7],[8,8],[9,3],[12,6],[16,8]]){
    const {code,records,groups}=inspect(`let v=i%${divisor};let key=i/${divisor};return v+relay(dst[key]+step)+i32(dt)`);
    assert.equal(records,width);assert.equal(groups,Math.ceil(259/(64*width)));
    assert.ok(code.includes(`id.x<${Math.ceil(259/width)}u`));
    assert.ok(code.indexOf('let record_value_0')<code.indexOf('for(var lane'));
    assert.match(code,/let v_v: i32 = \(record_index % /);
    assert.equal(code.includes('if(record_index>=259i)'),259%width!==0);
  }
  assert.equal(inspect('let q=work(i/6+i/9);return q+i%2').records,3);
  assert.equal(inspect('return work(i/4)+work(i/6)+i').records,2);
  assert.equal(inspect('return work(i/4)+i',4).groups,1);
  assert.equal(inspect('return work(i/3)+i',192).groups,1);
  assert.equal(inspect('return work(i/3)+i',193).groups,2);
});

test('unproven, speculative and cheap kernels retain scalar dispatch',()=>{
  for(const body of [
    'return work(i)','return work(i/11)','return small(i/4)+i','return work(3)+i',
    'return work(i/3+i%2)','return work((i+1)/3)','return work(i/3+i/2)',
    'return work(i/(step+2))','if i>5{return work(i/4)};return 0',
    'var v=work(i/3);v+=i;return v',
    'return if i<1 && work(i/3)>0{1}else{0}'
  ])assert.equal(inspect(body).records,undefined,body);
  for(const options of [{opt:false},{[separateRecords]:true}]){
    const j=inspect('return work(i/4)+i',259,options);
    assert.equal(j.records,undefined);assert.ok(j.code.includes('dst[id.x]'));
  }
  assert.equal(inspect('return work(i/5)+i',3).records,undefined);
});

test('default scheduling leaves a single iterative solve parallel and groups nested work',()=>{
  const read=path=>compile(join(ROOT,path),{portable:true}).meta.compute.jobs[0];
  assert.equal(read('examples/equation-field/main.wl').records,undefined);
  assert.equal(read('tests/equation/search.wl').records,4);
});
