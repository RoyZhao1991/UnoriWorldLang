// Frozen page digests belong to the pre-optimization packaging runtime.
import assert from 'node:assert/strict';
import {withBaseline} from './archive.mjs';
const suites=process.argv.length>2?process.argv.slice(2):['relief','sprint-orbit-base','first'];
assert.ok(suites.every(k=>['relief','sprint-orbit-base','first'].includes(k)));
const extra=[];
if(suites.includes('relief'))extra.push('evidence/mesh-relief','evidence/relief-cold',
  'evidence/relief-schedule','evidence/relief-pass');
if(suites.includes('sprint-orbit-base'))extra.push('evidence/sprint-orbit-base');
if(suites.includes('first'))extra.push('evidence/orbit-edit/first');
await withBaseline(({node})=>{
  if(suites.includes('relief')){
    node('tests/mesh-relief/audit.mjs');
    node('tests/relief-cold/audit.mjs');
    node('tests/relief-schedule/run.mjs','audit');
    node('tests/relief-pass/run.mjs','audit','shadows,bloom');
    node('tests/relief-pass/run.mjs','audit','shadows,bloom,cinema');
  }
  if(suites.includes('sprint-orbit-base'))
    node('tests/industry-orbit/run.mjs','audit','evidence/sprint-orbit-base','1920','3840');
  if(suites.includes('first'))node('tests/relief-cost/first.mjs','--first');
},extra);
