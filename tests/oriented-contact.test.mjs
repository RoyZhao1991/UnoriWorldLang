import test from 'node:test';
import {cases,check,measure,wasm} from './oriented-contact-cases.mjs';

test('oriented contact: independent polygon clipping, oblique planes, one ULP and free rotations',t=>{
  const rows=cases();
  for(const opt of [true,false]){
    const run=wasm(opt),report=measure();
    for(const row of rows)check(report,row,run(row.data));
    t.diagnostic(JSON.stringify({opt,...report}));
  }
});
