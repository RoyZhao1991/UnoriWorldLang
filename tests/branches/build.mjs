import {join} from 'node:path';
import {ROOT} from '../util.mjs';
import {editions} from '../projection/editions.mjs';
import assert from 'node:assert/strict';

export async function pair(){
  process.env.WL_FIELD='1';
  const field=await editions();
  const {info,pages}=await editions(false,[join(ROOT,'evidence/branches/solver.patch')]);
  assert.deepEqual(info.trace,field.info.trace);
  assert.equal(info.source,field.info.source);
  return {pages:{trace:pages.trace,field:field.pages.projected,projected:pages.projected},
    info:{...info,previous:field.info.projected}};
}
