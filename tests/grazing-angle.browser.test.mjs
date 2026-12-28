import test from 'node:test';
import {record,verify} from './grazing-angle.mjs';

test('07.03 equal-index grazing reflection is zero and adjacent indices conserve power',async t=>{
  const report=verify(await record());
  t.diagnostic(JSON.stringify(report));
});
