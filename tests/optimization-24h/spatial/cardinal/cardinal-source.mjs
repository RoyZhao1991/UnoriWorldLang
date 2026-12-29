import assert from 'node:assert/strict';
import {compile as reference} from '../../../../src/compile.mjs';
export const project=process.env.WL_TEST_VARIANT;
export const {compile:candidate}=await import('../../../../../'+project+'/src/compile.mjs');
import {validate} from '../../../../verify/index.mjs';
import {instantiate} from '../../../../wl.mjs';
import {ports} from '../../../../runtime/ports.js';
import {mem,src,VIEW} from '../../../util.mjs';
import {source,cases,measure,check} from '../../../oriented-contact-cases.mjs';
export function trial(compiler,opt=true,code=source){
  const c=compiler(mem,{...src(code+VIEW),portable:true,verify:validate,opt});
  assert.deepEqual(c.diags.json(),[]);
  if(opt)assert.ok(c.proof.ok);
  const world=instantiate(c);world.init();
  const {api}=ports(world);
  const state=Buffer.from(world.X.memory.buffer).subarray(...c.meta.stateRange);
  return {c,world,state,run([centerA,halfA,turnA,centerB,halfB,turnB]){
    api.write({centerA,halfA,turnA,centerB,halfB,turnB});
    world.tick();
    const r=api.read();
    return [...r.classification,...r.patch,...r.direction];
  }};
}
export function confirm(opt){
  const duo=[reference,candidate].map(v=>trial(v,opt));
  const report=measure();
  for(const row of cases()){
    const actual=duo.map(w=>w.run(row.data));
    check(report,row,actual[1]);
    assert.deepEqual(actual[0],actual[1]);
    assert.deepEqual(duo[0].state,duo[1].state);
  }
  return {opt,bytes:duo.map(v=>v.c.wasm.length),report};
}
