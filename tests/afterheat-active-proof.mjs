// Correctness replay. GPU probes read back images, so this is not a timing run.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {ROOT} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {digest} from './scatter-beam.mjs';
import {validate} from '../verify/index.mjs';

const record=process.argv.includes('--record'),browser=record||process.argv.includes('--browser');
const count=record||process.argv.includes('--tokens');
const enc=count&&createRequire(import.meta.url)(process.env.WL_TIKTOKEN??'js-tiktoken').getEncoding('o200k_base');
const report=join(ROOT,'tests/afterheat-active-proof.json');
function inspect(name){
  const file=join(ROOT,'examples',name,'main.wl'),code=readFileSync(file,'utf8');
  const c=compile(file,{verify:validate,portable:true});
  assert.ok(c.proof.ok);
  const source={name,lines:code.trimEnd().split('\n').length,bytes:Buffer.byteLength(code),sha256:digest(code)};
  if(count)source.o200k_base=enc.encode(code).length;
  return {source,build:{wasm:c.wasm.length,sha256:digest(c.wasm),code:c.report.codeBytes,
    stateBytes:c.meta.stateRange[1]-c.meta.stateRange[0]},retained:c.report.networks[0].retained};
}
function run(file,n){
  const text=execFileSync(process.execPath,['--test','--test-reporter=tap',join(ROOT,'tests',file)],{encoding:'utf8'});
  assert.ok(text.includes('# pass '+n+'\n')&&text.includes('# fail 0\n'));
  return text.split('\n').filter(line=>line.startsWith('# {')).map(line=>JSON.parse(line.slice(2)));
}
const result={
  programs:['thermal-history','afterheat-active'].map(inspect),
  references:run('afterheat-active.test.mjs',4),
  rejection:{invalidSteps:9,successfulReplay:600,code:14}
};
assert.equal(result.references.length,2);
if(browser){
  const [live]=run('afterheat-active.browser.test.mjs',1);
  assert.ok(live?.adapter&&!live.adapter.fallback);
  assert.equal(live.frames,8);
  result.browser=live;
}
if(record){
  writeFileSync(report,JSON.stringify({utc:new Date().toISOString(),...result},null,2)+'\n');
}else{
  const saved=JSON.parse(readFileSync(report,'utf8'));
  for(const [i,p] of result.programs.entries()){
    const {source}=saved.programs[i];
    if(!count)delete source.o200k_base;
    assert.deepEqual(p.source,source);
  }
  for(const [i,r] of result.references.entries()){
    for(const k of ['opt','accepted','frames'])assert.equal(r[k],saved.references[i][k]);
  }
}
console.log(JSON.stringify({sources:result.programs.map(p=>p.source),references:result.references,
  adapter:result.browser?.adapter,frames:result.browser?.frames,trace:result.browser?.trace}));
