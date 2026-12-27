// Smoke every independent authoring entry. Never infer functional acceptance
// from compilation, source length, or the existence of a test.
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {validate} from '../verify/index.mjs';
import {webPage} from '../src/web.mjs';

const read=path=>readFileSync(join(ROOT,path),'utf8');
const review=JSON.parse(read('acceptance/review.json'));
const historical=read('docs/LANGUAGE70.zh-CN.md').split('\n')
  .map(s=>s.split('|').map(x=>x.trim())).filter(x=>/^\d\d\.\d\d$/.test(x[1]));
assert.equal(historical.length,70);
assert.deepEqual(review.map(r=>[r.id,r.requirement]),historical.map(x=>[x[1],x[2]]));
const records=[];
for(const [i,row] of review.entries()){
  const {id,core,evidence,entry}=row;
  const prog='acceptance/'+id.slice(0,2)+'/'+id+'.wl';
  assert.ok(existsSync(join(ROOT,evidence)),id+' evidence');
  if(core)assert.ok(['WL 编程','WL 声明'].includes(entry),id+' needs a pure WL entry');
  const c=compile(join(ROOT,prog),{portable:true,verify:validate});
  const p=instantiate(c);p.init();p.tick();p.view(0,640,360);p.drain();
  const html=webPage(c);
  assert.ok(html.includes('<script'));
  const previous=historical[i][3].startsWith('WL ')&&historical[i][5]==='已实现';
  records.push({id,prog,previous,core,sourceBytes:Buffer.byteLength(read(prog)),
    compileMs:c.ms.total,wasmBytes:c.wasm.byteLength,htmlBytes:Buffer.byteLength(html),
    memoryBytes:c.report.memoryBytes,verified:c.proof?.ok===true,wasmSmoke:true,
    kernels:c.meta.compute?.jobs?.length??0,reads:c.meta.compute?.readbacks?.length??0});
}
const count=k=>records.filter(x=>x[k]).length;
console.log(JSON.stringify({
  note:'Standalone WL compilation, IR verification, Wasm init/tick/view, portable packaging. No GPU emulation in the Wasm smoke test. Core judgments come from the separate review, never from smoke status.',
  baseline:count('previous'),entries:records.length,core:count('core'),proofs:count('verified'),records
},null,2));
