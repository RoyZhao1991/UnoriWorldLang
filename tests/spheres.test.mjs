import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cases,runner,check} from './spheres-cases.mjs';

test('continuous solid spheres match exact projected geometry and adjacent times',()=>{
  const debug=runner(false),release=runner(true);
  assert.deepEqual(debug.plan,release.plan);
  const stats={total:0,normal:0,nonfinite:0,volume:0,subnormal:0,time:0,hits:0,instant:0,subUlp:0,initial:new Set()};
  for(const {name,input,expected,category} of cases()){
    const actual=release.run(input);
    const tag=name+' '+JSON.stringify({input,actual});
    assert.deepEqual(actual,debug.run(input),tag);
    check(actual,expected,tag);
    stats.total++;stats[category]++;
    const [status,hit,initial,instant]=actual.flags;
    if(status===0)stats.initial.add(initial);
    stats.hits+=hit;stats.instant+=instant;
    if(hit&&!instant&&actual.times[1]>=actual.times[2])stats.subUlp++;
  }
  const initial=[...stats.initial].sort();
  assert.deepEqual(initial,[0,1,4,5,6,7]);
  assert.ok(stats.hits>250&&stats.instant>20&&stats.subUlp>10);
  console.log(JSON.stringify({...stats,initial,wasm:[debug.wasm.length,release.wasm.length],wgsl:release.plan.jobs[0].code.length}));
});
