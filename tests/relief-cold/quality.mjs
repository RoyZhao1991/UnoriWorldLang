import {join} from 'node:path';
import assert from 'node:assert/strict';
import {ROOT} from '../util.mjs';
import {quality} from '../mesh-relief/verify.mjs';
import {resolved} from './distance.mjs';
import {shared} from './lighting.mjs';
import {compose} from './coverage.mjs';
const [mode,variant='opaque',dir=join(ROOT,'evidence/relief-cold')]=process.argv.slice(2);
assert.ok(['audit','record','require-match'].includes(mode));
assert.ok(['control','opaque','shared','resolved'].includes(variant));
for(const w of process.argv.length>5?process.argv.slice(5).map(Number):[1920,3840]){
  const {summary}=await quality(w,mode==='record',dir,variant,variant==='resolved'?resolved:variant==='shared'?shared:compose);
  console.log(JSON.stringify(summary));
  if(mode==='require-match'&&!summary.eligible)process.exitCode=1;
}
